import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir, hostname } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { speak } from './speech.mjs'

const exec = promisify(execFile)
const interval = 4000
const defaultCli = {
  darwin: '/Applications/Orca.app/Contents/Resources/bin/orca',
  linux: 'orca-ide',
  win32: 'orca.exe'
}[process.platform]
export const voiceInstructions = 'For future replies in this conversation, start with 🔊 followed by a space and one short Japanese line safe to read aloud. Put details on the following lines. Keep private information, commands, paths, and URLs out of the spoken line. For this setup message, reply only with “Voice format ready.” without the marker. No tools are needed.'
const bareId = (id) => (typeof id === 'string' ? id.replace(/^orca_session_id:/, '') : '')
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9._-]{1,160}$/.test(id)
const validEnvironment = (name) => typeof name === 'string' && name.length > 0 &&
  !name.startsWith('-') && !name.includes('://')

async function callCli(args, signal, maxBuffer = 2 * 1024 * 1024) {
  const env = { ...process.env }
  delete env.ORCA_PAIRING_CODE
  delete env.ORCA_ENVIRONMENT
  if (process.platform === 'linux') env.PATH = [env.PATH ?? '/usr/bin:/bin', join(homedir(), '.local', 'bin')].join(delimiter)
  const { stdout } = await exec(env.ORCA_CLI_COMMAND || defaultCli, [...args, '--json'], {
    env, signal, timeout: 6500, maxBuffer
  })
  const { ok, result } = JSON.parse(stdout)
  if (!ok || !result) throw Error()
  return result
}

const label = (value) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
const localName = process.platform === 'darwin' ? 'This Mac' : 'This computer'
const playbackMac = label(hostname().replace(/\.local$/i, '')) || localName

export async function listConnections(signal) {
  const { environments } = await callCli(['environment', 'list'], signal)
  return [{ id: 'local', name: localName }, ...environments
    .filter(env => validEnvironment(env.id) && validId(env.id) && env.id !== 'local')
    .map(env => ({ id: env.id, name: label(env.name) || 'Paired Orca server' }))]
}

export async function listSessions(environment, signal) {
  const { agents, truncated } = await callCli(['agent', 'list', '--environment', environment], signal, 16 * 1024 * 1024)
  const sessions = new Map()
  for (const agent of agents) {
    const id = bareId(agent.orcaSessionId)
    if (!validId(id) || !['chat', 'terminal'].includes(agent.kind)) continue
    if (sessions.has(id)) {
      sessions.set(id, null)
      continue
    }
    const kind = agent.kind === 'chat' ? 'Chat' : 'Terminal'
    sessions.set(id, {
      id,
      kind: agent.kind,
      title: label(agent.title) || label(agent.agent) || kind,
      detail: [label(agent.repo), label(agent.workspace), kind].filter(Boolean).join(' · '),
      updatedAt: Number.isFinite(agent.updatedAt) ? agent.updatedAt : 0
    })
  }
  return {
    sessions: [...sessions.values()].filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt),
    truncated: truncated === true
  }
}

function spokenLine(text) {
  const line = text?.split(/\r?\n/, 1)[0]
  if (!line?.startsWith('🔊 ')) return null
  const short = line.slice('🔊 '.length).trim()
  // The marker is an explicit opt-in from the author. This filter also excludes
  // URLs, paths, identifiers and most command syntax. It cannot recognize private prose.
  return /^(?=.{1,120}$)[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana} 、。！？・ー]+$/u.test(short)
    ? short : null
}

export function observation(place, page) {
  const idle = place.state === 'done' && page.state === 'done'
  const waiting = page.kind === 'chat' && ['working', 'waiting', 'blocked'].includes(place.state)
  const user = page.entries.findLastIndex(entry => entry.kind === 'message' && entry.role === 'user')
  const turn = page.entries.slice(user + 1)
  const approval = waiting && turn.findLast(entry => entry.kind === 'approval' && entry.pending === true)
  const question = waiting && turn.findLast(entry => entry.kind === 'question' && entry.pending === true)
  const reply = idle && turn.findLast(entry => entry.kind === 'message' && entry.role === 'assistant')
  // A busy chat can push its user message out of the bounded history. The
  // ordered tail still contains the final reply if both views say it is done.
  if (user < 0 && !(reply && page.kind === 'chat' && page.limited === true)) return null
  const entry = approval || question || reply
  if (!entry) return null
  // The summary flattens and can shorten replies. Only the conversation read
  // preserves the first-line boundary used by the marker.
  const spoken = approval ? '承認待ちです。' : spokenLine(entry.text)
  const key = createHash('sha256').update(JSON.stringify([
    page.entries[user]?.text, entry.kind, approval ? null : entry.text
  ])).digest('hex')
  const replyKey = reply ? createHash('sha256').update(reply.text).digest('hex') : null
  return { key, spoken, replyKey, hasUser: user >= 0 }
}

function agentArgs(target, verb, extra = []) {
  return ['agent', verb, 'orca_session_id:' + target.id, '--environment', target.environment, ...extra]
}

async function getPlace(target, signal, cli) {
  const summary = await cli(agentArgs(target, 'show'), signal)
  const place = summary.places?.[0]
  if (bareId(summary.orcaSessionId) !== target.id || summary.places?.length !== 1 ||
      bareId(place?.orcaSessionId) !== target.id ||
      place.kind !== summary.kind || !['chat', 'terminal'].includes(place.kind)) throw Error()
  return place
}

async function getPage(target, kind, signal, cli, limit = '40') {
  const page = await cli(agentArgs(target, 'read', ['--limit', limit]), signal)
  if (bareId(page.orcaSessionId) !== target.id || page.kind !== kind ||
      page.source !== (kind === 'chat' ? 'chat' : 'transcript')) throw Error()
  return page
}

export async function readTarget(target, signal) {
  const place = await getPlace(target, signal, callCli)
  if (place.state !== 'done' && place.kind === 'terminal') return null
  const page = await getPage(target, place.kind, signal, callCli)
  return observation(place, page)
}

export async function sendVoiceInstructions(orca, target, signal, cli = callCli) {
  const key = 'voice-instructions-' + createHash('sha256')
    .update(JSON.stringify([target.environment, target.id])).digest('hex')
  const { value } = await orca.host.call('storage.get', { key })
  if (value === 'sent') return

  const place = await getPlace(target, signal, cli)
  if (place.kind !== 'chat') return 'Paste the voice format manually in terminal sessions.'
  const page = await getPage(target, place.kind, signal, cli, '100')
  if (page.entries.some(entry => entry.kind === 'message' &&
      (entry.role === 'user' && entry.text === voiceInstructions ||
       entry.role === 'assistant' && spokenLine(entry.text)))) return
  if (value === 'pending') return 'A previous send could not be confirmed. Check the chat before sending again.'

  // An interrupted request may have been accepted. Record the attempt before
  // sending so restarting the worker cannot submit a second setup message.
  signal.throwIfAborted()
  await orca.host.call('storage.set', { key, value: 'pending' })
  if (signal.aborted) {
    await orca.host.call('storage.delete', { key })
    return
  }
  await cli(agentArgs(target, 'send', ['--text', voiceInstructions]), signal)
  await orca.host.call('storage.set', { key, value: 'sent' })
}

let stopWorker

export default function activate(orca) {
  stopWorker = registerVoiceCommands(orca)
}

export function deactivate() {
  stopWorker?.()
  stopWorker = undefined
}

export function registerVoiceCommands(orca, read = readTarget, play = speak, sendSetup = sendVoiceInstructions) {
  let current = null
  let starting = false
  let disposed = false
  let status = { text: 'Voice Off', target: null }
  const display = async (text) => {
    const target = current && { environment: current.target.environment, id: current.target.id }
    if (text === status.text && target?.environment === status.target?.environment &&
        target?.id === status.target?.id) return
    status = { text, target }
    orca.panels?.post('voice.status', status)
    await orca.host.call('statusBar.update', { id: 'voice', text }).catch(() => {})
  }

  function stop() {
    const run = current
    current = null
    run?.stop.abort()
    run?.playback?.abort()
    clearTimeout(run?.timer)
  }

  async function stopReading() {
    stop()
    await display('Voice Off')
  }

  async function poll(run) {
    if (current !== run) return
    try {
      const event = await read(run.target, run.stop.signal)
      if (current !== run) return
      // A reply already seen with its user message remains the same reply when
      // that message drops out of a later snapshot, and vice versa.
      const duplicateWithoutUser = event?.replyKey && event.replyKey === run.lastReply?.replyKey &&
        (!event.hasUser || !run.lastReply.hasUser)
      const fresh = run.connected && event && !run.seen.has(event.key) && !duplicateWithoutUser
      if (event) {
        if (event.replyKey) run.lastReply = event
        run.seen.add(event.key)
        if (run.seen.size > 128) run.seen.delete(run.seen.values().next().value)
      }
      run.connected = true
      await display(readingStatus(run))
      if (current === run && fresh && event.spoken && !run.muted) {
        run.playback = new AbortController()
        try {
          await play(event.spoken, run.target.rate, run.playback.signal)
          if (current === run && !run.playback.signal.aborted) {
            run.playbackFailed = false
            await display(readingStatus(run))
          }
        } catch {
          if (current === run && !run.playback.signal.aborted) {
            run.playbackFailed = true
            await display(readingStatus(run))
          }
        } finally {
          run.playback = null
        }
      }
    } catch {
      if (current !== run) return
      run.connected = false
      await display('Voice Reconnecting')
    } finally {
      if (current === run) run.timer = setTimeout(() => void poll(run), interval)
    }
  }

  function readingStatus(run) {
    if (run.muted) return 'Voice Muted'
    if (!run.connected) return 'Voice Reconnecting'
    return run.playbackFailed ? 'Voice Playback Error' : 'Voice On'
  }

  async function start(resolveTarget) {
    if (starting || disposed) return { message: 'Voice Exchange is busy. Try again.' }
    starting = true
    try {
      if (!play) return { message: 'Voice Exchange requires macOS, Linux, or Windows.' }
      const { settings } = await orca.host.call('settings.get')
      const rate = settings.rate
      if (!Number.isInteger(rate) || rate < 100 || rate > 550) {
        return { message: 'Set the speech rate between 100 and 550.' }
      }
      const target = await resolveTarget()
      if (disposed) return
      if (!validId(target?.id ?? '') || !validEnvironment(target?.environment)) {
        return { message: 'Choose a session in the Voice Exchange sidebar.' }
      }
      stop()
      current = {
        target: { ...target, rate }, stop: new AbortController(),
        seen: new Set(), lastReply: null, connected: false, muted: false, playbackFailed: false
      }
      const run = current
      void display('Voice Connecting')
      void poll(run)
      if (settings.autoInstructions !== true) return { started: true }
      try {
        const message = await sendSetup(orca, run.target, run.stop.signal)
        return message ? { started: true, message } : { started: true }
      } catch {
        return { started: true, message: 'Could not confirm that the voice instructions were sent. Check the chat.' }
      }
    } catch {
      return { message: 'Could not start Voice Exchange. Check the connection and try again.' }
    } finally {
      starting = false
    }
  }

  async function savedTarget() {
    const { value } = await orca.host.call('storage.get', { key: 'target' })
    return value
  }

  orca.commands.register('voice.toggle', async () => {
    if (starting) return 'Voice Exchange is busy. Try again.'
    if (current) {
      await stopReading()
      return
    }
    return (await start(savedTarget))?.message
  })

  orca.commands.register('voice.mute', async () => {
    if (!current) return 'Voice Exchange is off.'
    current.muted = !current.muted
    if (current.muted) current.playback?.abort()
    await display(readingStatus(current))
  })

  orca.panels?.handle('voice.connections', async (_, { signal }) => {
    const connections = await listConnections(signal)
    const { settings } = await orca.host.call('settings.get')
    const target = current?.target ?? await savedTarget()
    const connection = connections.find(item => item.id === target?.environment)
    return {
      connections, playbackMac, autoInstructions: settings.autoInstructions === true,
      environment: connection?.id ?? 'local', id: connection ? target.id : '', status
    }
  })
  orca.panels?.handle('voice.stop', async () => {
    if (starting) return { message: 'Voice Exchange is busy. Try again.' }
    await stopReading()
    return { stopped: true }
  })
  orca.panels?.handle('voice.sessions', async ({ environment }, { signal }) => {
    const connections = await listConnections(signal)
    if (!connections.some(item => item.id === environment)) return { sessions: [], truncated: false }
    return listSessions(environment, signal)
  })
  orca.panels?.handle('voice.select', async ({ id, environment }, { signal }) => {
    return start(async () => {
      const connections = await listConnections(signal)
      if (!connections.some(item => item.id === environment)) return null
      const { sessions } = await listSessions(environment, signal)
      if (signal.aborted || disposed || !sessions.some(item => item.id === id)) return null
      const target = { id, environment }
      // The host and session belong together, so save them in a single write.
      await orca.host.call('storage.set', { key: 'target', value: target })
      return target
    })
  })
  return () => {
    disposed = true
    stop()
  }
}
