import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { listConnections, listSessions, readTarget, registerVoiceCommands, voiceInstructions } from './worker.mjs'

async function useFakeCli(t) {
  const dir = await mkdtemp(join(tmpdir(), 'voice-exchange-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const log = join(dir, 'calls.jsonl')
  // Preload the fixture in the executable Node process, including on Windows
  // where execFile cannot launch a shebang script directly.
  for (const [key, value] of Object.entries({
    ORCA_CLI_COMMAND: process.execPath,
    NODE_OPTIONS: '--import=' + new URL('./fixtures/fake-orca.mjs', import.meta.url).href,
    ORCA_ENVIRONMENT: 'unrelated',
    ORCA_PAIRING_CODE: 'test-only',
    VOICE_TEST_LOG: log
  })) {
    const previous = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  return async () => (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
}

const paired = { id: 'shared', environment: 'paired' }
const local = { id: 'shared', environment: 'local' }

test('Orca CLI reads the explicit host and drops ambiguous session IDs', async t => {
  const calls = await useFakeCli(t)
  const { signal } = new AbortController()
  assert.deepEqual(await listConnections(signal), [
    { id: 'local', name: process.platform === 'darwin' ? 'This Mac' : 'This computer' },
    { id: 'paired', name: 'Work Mac' }
  ])
  assert.deepEqual((await listSessions('paired', signal)).sessions.map(session => session.id), ['shared', 'terminal'])
  assert.equal((await readTarget(local, signal)).spoken, '手元の返事です。')
  assert.equal((await readTarget(paired, signal)).spoken, '接続先の返事です。')
  await assert.rejects(readTarget({ id: 'duplicate', environment: 'paired' }, signal))
  assert.deepEqual((await calls()).slice(2), [
    ['agent', 'show', 'orca_session_id:shared', '--environment', 'local', '--json'],
    ['agent', 'read', 'orca_session_id:shared', '--environment', 'local', '--limit', '40', '--json'],
    ['agent', 'show', 'orca_session_id:shared', '--environment', 'paired', '--json'],
    ['agent', 'read', 'orca_session_id:shared', '--environment', 'paired', '--limit', '40', '--json'],
    ['agent', 'show', 'orca_session_id:duplicate', '--environment', 'paired', '--json']
  ])
})

test('starting through the worker sends setup once per selected chat and honors opt-out', async t => {
  const calls = await useFakeCli(t)
  const settings = { rate: 400, autoInstructions: false }
  const data = new Map()
  const handlers = {}
  const polls = []
  const statuses = []
  const played = []
  const { signal } = new AbortController()
  const orca = {
    host: {
      call: async (method, { key, value } = {}) => {
        if (method === 'settings.get') return { settings }
        if (method === 'storage.set') data.set(key, value)
        return { value: data.get(key) }
      }
    },
    commands: { register() {} },
    panels: {
      handle: (id, fn) => { handlers[id] = fn },
      post: (_, status) => { statuses.push(status) }
    }
  }

  const dispose = registerVoiceCommands(orca, (target, signal) => new Promise(resolve => {
    polls.push({ target, signal, resolve })
  }), async line => { played.push(line) })
  t.after(dispose)
  const select = target => handlers['voice.select'](target, { signal })
  const stop = () => handlers['voice.stop']()
  const sends = async () => (await calls()).filter(([, verb]) => verb === 'send')

  assert.equal((await select({ id: 'shared', environment: 'unpaired' })).started, undefined)
  assert.equal((await select({ id: 'duplicate', environment: 'paired' })).started, undefined)
  assert.equal(data.has('target'), false)

  assert.deepEqual(await select(paired), { started: true })
  assert.deepEqual(await sends(), [])
  await stop()
  assert.equal(polls[0].signal.aborted, true)
  settings.autoInstructions = true
  assert.deepEqual(await select(paired), { started: true })
  assert.deepEqual(data.get('target'), paired)
  await stop()
  assert.deepEqual(await select(paired), { started: true })
  await stop()
  assert.deepEqual(await select(local), { started: true })
  assert.deepEqual(data.get('target'), local)
  const stale = polls.at(-1)
  assert.deepEqual(stale.target, { ...local, rate: 400 })

  const terminal = await select({ id: 'terminal', environment: 'paired' })
  assert.equal(terminal.started, true)
  assert.match(terminal.message, /manually/)
  assert.equal(stale.signal.aborted, true)
  const statusBeforeStaleResult = statuses.at(-1)
  stale.resolve({ key: 'stale', spoken: '切り替え前の返事です。' })
  await setImmediate()
  assert.deepEqual(statuses.at(-1), statusBeforeStaleResult)
  assert.deepEqual(played, [])
  assert.deepEqual(await sends(), ['paired', 'local'].map(environment => [
    'agent', 'send', 'orca_session_id:shared', '--environment', environment, '--text', voiceInstructions, '--json'
  ]))
})
