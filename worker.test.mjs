import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { observation, observations, registerVoiceCommands, sendVoiceInstructions, voiceInstructions } from './worker.mjs'

const message = (role, text) => ({ kind: 'message', role, text })
const prompt = message('user', '架空の返事をしてください。')
const phrase = '青いペンを机に置きました。'

function setupFixture(kind = 'chat', entries = [], sendError) {
  const target = { id: 'fixture', environment: 'paired' }
  const stored = new Map()
  const sent = []
  const orca = {
    host: { call: async (name, { key, value }) => {
      if (name === 'storage.set') stored.set(key, value)
      if (name === 'storage.delete') stored.delete(key)
      return { value: stored.get(key) ?? null }
    } }
  }
  function cli([, verb, ...args]) {
    if (verb === 'send') {
      sent.push(args)
      if (sendError) throw sendError
      return {}
    }
    if (verb === 'show') {
      return { kind, orcaSessionId: target.id, places: [{ kind, orcaSessionId: target.id }] }
    }
    return { kind, orcaSessionId: target.id, entries, source: kind === 'chat' ? 'chat' : 'transcript' }
  }
  return { sent, setup: () => sendVoiceInstructions(orca, target, new AbortController().signal, cli) }
}

test('sends one setup message to the selected paired chat', async () => {
  const { sent, setup } = setupFixture()
  await setup()
  await setup()
  assert.deepEqual(sent, [['orca_session_id:fixture', '--environment', 'paired', '--text', voiceInstructions]])
})

test('leaves already prepared chats and terminal sessions alone', async () => {
  for (const fixture of [
    setupFixture('chat', [message('user', voiceInstructions)]),
    setupFixture('chat', [message('assistant', '🔊 ' + phrase)]),
    setupFixture('terminal')
  ]) {
    await fixture.setup()
    assert.deepEqual(fixture.sent, [])
  }
})

test('an unconfirmed send is not retried automatically', async () => {
  const fixture = setupFixture('chat', [], Error('request timed out'))
  await assert.rejects(fixture.setup(), /timed out/)
  assert.match(await fixture.setup(), /could not be confirmed/)
  assert.equal(fixture.sent.length, 1)
})

test('only the marked, completed assistant reply from the latest turn is eligible', () => {
  const reply = message('assistant', '🔊 ' + phrase + '\n詳細です。')
  const place = { state: 'done', lastAssistantMessage: reply.text }
  const page = { kind: 'chat', state: 'done', entries: [prompt, reply] }
  assert.equal(observation(place, page).spoken, phrase)
  assert.equal(observation({ ...place, state: 'working' }, page).spoken, phrase)
  assert.equal(observation({ ...place, state: 'working' }, { ...page, kind: 'terminal' }), null)
  assert.equal(observation(place, { ...page, entries: [prompt, reply, prompt] }), null)
  assert.equal(observation(place, { ...page, entries: [reply] }), null)
  const link = message('assistant', '🔊 https://example.com')
  assert.equal(observation({ ...place, lastAssistantMessage: link.text },
    { ...page, entries: [prompt, link] }).spoken, null)
})

test('reads the marked first line when Orca flattens or shortens the preview', () => {
  const reply = message('assistant', '🔊 ' + phrase + '\n\n画面に詳しい説明を残します。')
  const page = { kind: 'chat', state: 'done', entries: [prompt, reply] }
  const place = { state: 'done', lastAssistantMessage: reply.text.replace(/\s+/g, ' ') }
  assert.equal(observation(place, page).spoken, phrase)
  assert.equal(observation({ ...place, lastAssistantMessage: '🔊 ' + phrase + '…' }, page).spoken, phrase)
  assert.equal(observation(place, { ...page, state: 'working' }).spoken, phrase)
})

test('reads a completed chat reply when more than a page of tools follows its user message', () => {
  const reply = message('assistant', '🔊 ' + phrase + '\n\n画面に詳しい説明を残します。')
  const entries = [prompt, ...Array.from({ length: 46 }, () => ({ kind: 'tool' })), reply].slice(-40)
  const page = { kind: 'chat', state: 'done', limited: true, entries }
  const place = { state: 'done' }
  assert.equal(observation(place, page).spoken, phrase)
  assert.equal(observation(place, { ...page, limited: false }), null)
  assert.equal(observation(place, { ...page, kind: 'terminal' }), null)
  assert.equal(observation(place, { ...page, state: 'working' }), null)
  assert.equal(observation({ state: 'working' }, { ...page, state: 'working' }), null)
})

test('a pending approval is spoken as a generic notice and resolved approval is silent', () => {
  const approval = { kind: 'approval', pending: true, text: '秘密の引数' }
  const place = { state: 'blocked' }
  const page = { kind: 'chat', entries: [prompt, approval] }
  assert.equal(observation(place, page).spoken, '承認待ちです。')
  assert.equal(observation(place, { ...page, entries: [prompt, { ...approval, pending: false }] }), null)
})

test('only a closed, safe line from the current chat turn plays during generation', () => {
  const place = { state: 'working' }
  const read = (text, kind = 'chat') => observation(place, {
    kind, state: 'working', entries: [prompt, message('assistant', text)]
  })
  assert.equal(read('🔊 ' + phrase), null)
  assert.equal(read('🔊 ' + phrase + '\n').spoken, phrase)
  assert.equal(read('🔊 ' + phrase + '\n詳細').spoken, phrase)
  assert.equal(read('🔊 https://example.com\n詳細'), null)
  assert.equal(read('🔊 ' + phrase + '\n詳細', 'terminal'), null)
})

test('streams a reply once and catches a completed reply when a newer question arrives', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const playbackLog = t.mock.method(console, 'info', () => {})
  const commands = {}
  const panels = {}
  const played = []
  const older = message('assistant', '🔊 古い返事です。')
  const next = message('user', '次の質問です。')
  const reply = message('assistant', '🔊 ' + phrase)
  const draft = message('assistant', '🔊 まだ作業中です。')
  const history = [message('user', '前の質問です。'), older, prompt]
  let snapshot = { state: 'working', entries: history }
  const orca = {
    host: { call: async name => name === 'settings.get'
      ? { settings: { rate: 350 } } : { value: { id: 'fixture', environment: 'paired' } } },
    commands: { register: (id, fn) => { commands[id] = fn } },
    panels: { handle: (id, fn) => { panels[id] = fn }, post() {} }
  }
  const dispose = registerVoiceCommands(orca, async () =>
    observations({ state: snapshot.state }, { kind: 'chat', ...snapshot }),
  async text => { played.push(text) })
  t.after(dispose)
  async function poll() {
    t.mock.timers.tick(4000)
    await setImmediate()
  }

  await commands['voice.toggle']()
  await setImmediate()
  assert.deepEqual(played, [])
  snapshot = { state: 'working', entries: [...history, reply] }
  await poll()
  assert.deepEqual(played, [])
  snapshot = { state: 'working', entries: [...history, { ...reply, text: reply.text + '\n詳' }] }
  await poll()
  assert.deepEqual(played, [phrase])
  const finished = { ...reply, text: reply.text + '\n詳細です。' }
  snapshot = { state: 'done', entries: [...history, finished] }
  await poll()
  snapshot = { state: 'working', entries: [...history, finished, next, draft] }
  await poll()
  await poll()
  assert.deepEqual(played, [phrase])
  assert.deepEqual(await panels['voice.playbackStatus'](), { result: 'played', completed: 1 })
  const diagnostics = playbackLog.mock.calls.map(({ arguments: [line] }) => JSON.parse(line))
  assert.match(diagnostics[0].reply, /^[a-f0-9]{64}$/)
  assert.deepEqual(diagnostics, ['playing', 'played'].map(state => ({
    event: 'voice.playback', reply: diagnostics[0].reply, state
  })))

  snapshot = { state: 'working', entries: [...history, finished, next,
    message('assistant', '🔊 次の返事です。'), message('user', 'もう一つ質問です。')] }
  await poll()
  assert.deepEqual(played, [phrase, '次の返事です。'])
})

test('baseline, duplicate, mute, reconnect and stop suppress playback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const commands = {}
  const played = []
  let event = { key: 'old', spoken: '履歴です。' }
  const orca = {
    host: { call: async (name) => {
      if (name === 'settings.get') return { settings: { rate: 350 } }
      if (name === 'storage.get') return { value: { id: 'fixture', environment: 'local' } }
      return {}
    } },
    commands: { register: (id, fn) => { commands[id] = fn } }
  }
  const dispose = registerVoiceCommands(orca, async () => {
    if (!event) throw Error()
    return event
  }, async (text, rate) => { played.push({ text, rate }) })
  t.after(dispose)
  const toggle = () => commands['voice.toggle']()
  const mute = () => commands['voice.mute']()
  async function poll(next) {
    event = next
    t.mock.timers.tick(4000)
    await setImmediate()
  }

  await toggle()
  await setImmediate()
  assert.deepEqual(played, [])
  await poll({ key: 'new', spoken: phrase, replyKey: 'reply', hasUser: true })
  await poll(event)
  await poll({ key: 'truncated', spoken: phrase, replyKey: 'reply', hasUser: false })
  await mute()
  await poll({ key: 'muted', spoken: 'ミュート中です。' })
  await mute()
  await poll(event)
  await poll(null)
  await poll({ key: 'reconnect', spoken: '切断中です。' })
  await toggle()
  await poll({ key: 'stopped', spoken: '停止中です。' })
  assert.deepEqual(played, [{ text: phrase, rate: 350 }])
})

test('status-bar start uses the saved host and session together', async (t) => {
  const commands = {}
  const panels = {}
  const statuses = []
  const reads = []
  let saved = null
  const orca = {
    host: { call: async (name) => {
      if (name === 'settings.get') {
        return { settings: { rate: 500 } }
      }
      if (name === 'storage.get') return { value: saved }
      return {}
    } },
    commands: { register: (id, fn) => { commands[id] = fn } },
    panels: {
      handle: (id, fn) => { panels[id] = fn },
      post: (event, status) => { if (event === 'voice.status') statuses.push(status) }
    }
  }
  const dispose = registerVoiceCommands(orca, async (target) => {
    reads.push(target)
    return null
  })
  t.after(dispose)
  assert.equal(await commands['voice.toggle'](), 'Choose a session in the Voice Exchange sidebar.')
  assert.deepEqual(reads, [])
  saved = { id: 'selected', environment: 'paired' }
  await commands['voice.toggle']()
  await setImmediate()
  assert.deepEqual(reads, [{ id: 'selected', environment: 'paired', rate: 500 }])
  assert.deepEqual(statuses.at(-1), { text: 'Voice On', target: saved })
  await panels['voice.stop']()
  assert.deepEqual(statuses.at(-1), { text: 'Voice Off', target: null })
})

test('an audio failure stays visible until a new reply plays successfully', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const commands = {}
  const statuses = []
  let event = null
  let audioReady = false
  const dispose = registerVoiceCommands({
    host: { call: async (name) => name === 'settings.get'
      ? { settings: { rate: 350 } }
      : { value: { id: 'fixture', environment: 'local' } } },
    commands: { register: (id, fn) => { commands[id] = fn } },
    panels: { handle() {}, post: (_, status) => statuses.push(status.text) }
  }, async () => event, async () => {
    if (!audioReady) throw Error('speech engine unavailable')
  })
  t.after(dispose)
  await commands['voice.toggle']()
  await setImmediate()

  event = { key: 'failed', spoken: phrase }
  t.mock.timers.tick(4000)
  await setImmediate()
  assert.equal(statuses.at(-1), 'Voice Playback Error')

  t.mock.timers.tick(4000)
  await setImmediate()
  assert.equal(statuses.at(-1), 'Voice Playback Error')

  audioReady = true
  event = { key: 'recovered', spoken: phrase }
  t.mock.timers.tick(4000)
  await setImmediate()
  assert.equal(statuses.at(-1), 'Voice On')
})
