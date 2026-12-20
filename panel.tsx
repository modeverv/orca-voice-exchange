import {
  atom, read, set, update, plugin, Stack, Row, Select, Input, List, ListItem,
  Button, IconButton, Text, Heading, Badge, Separator, Callout, Spinner, EmptyState, Collapsible, Code
} from 'orca'

type Connection = { id: string; name: string }
type Session = { id: string; kind: 'chat' | 'terminal'; title: string; detail: string }
type Status = { text: string; target: { environment: string; id: string } | null }
type Setup = {
  connections: Connection[]; playbackMac: string; autoInstructions: boolean
  environment: string; id?: string; status: Status
}
type SessionList = { sessions: Session[]; truncated: boolean }
type StartResult = { started?: boolean; message?: string }

const connections = atom<Connection[]>([])
const playbackMac = atom('This computer')
const autoInstructions = atom(false)
const sessionLists = atom<Record<string, Session[]>>({})
const environment = atom('local')
const selected = atom('')
const search = atom('')
const searchOpen = atom(false)
const busy = atom(false)
const truncated = atom(false)
const notice = atom('')
const status = atom<Status>({ text: 'Voice Off', target: null })
let signal: AbortSignal
let statusReceived = false

async function loadSessions(host: string) {
  const result = await plugin.request('voice.sessions', { environment: host }, { signal }) as SessionList
  update(sessionLists, lists => ({ ...lists, [host]: result.sessions }))
  set(truncated, result.truncated)
  if (!result.sessions.some(session => session.id === read(selected))) set(selected, '')
}

async function showSessions(host: string) {
  set(environment, host)
  set(search, '')
  set(searchOpen, false)
  set(truncated, false)
  await loadSessions(host)
}

async function act(action: () => Promise<void>) {
  if (read(busy)) return
  set(busy, true)
  set(notice, '')
  try {
    await action()
  } catch {
    if (!signal.aborted) set(notice, 'Could not reach Orca. Check the connection and refresh.')
  } finally {
    if (!signal.aborted) set(busy, false)
  }
}

async function loadPanel() {
  const result = await plugin.request('voice.connections', {}, { signal }) as Setup
  set(connections, result.connections)
  set(playbackMac, result.playbackMac)
  set(autoInstructions, result.autoInstructions)
  set(selected, result.id ?? '')
  if (!statusReceived) set(status, result.status)
  await showSessions(result.environment)
}

export function setup(ctx: { signal: AbortSignal; subscriptions: Array<{ dispose(): void }> }) {
  signal = ctx.signal
  ctx.subscriptions.push(plugin.on('voice.status', value => {
    statusReceived = true
    set(status, value as Status)
  }))
  void act(loadPanel)
}

function start() {
  return act(async () => {
    const id = read(selected)
    const result = await plugin.request('voice.select', { id, environment: read(environment) }, { signal }) as StartResult
    if (result.message || !result.started) set(notice, result.message ?? 'Could not start Voice Exchange.')
  })
}

function stop() {
  return act(async () => {
    const result = await plugin.request('voice.stop', {}, { signal }) as { stopped?: boolean; message?: string }
    if (!result.stopped) set(notice, result.message ?? 'Could not stop Voice Exchange.')
  })
}

export default function Panel() {
  const pending = read(busy)
  const host = read(environment)
  const lists = read(sessionLists)
  const items = lists[host] ?? []
  const selectedId = read(selected)
  const selectedSession = items.find(session => session.id === selectedId)
  const active = read(status)
  const activeHere = active.target?.environment === host
  const activeSession = active.target && lists[active.target.environment]?.find(session => session.id === active.target?.id)
  const activeConnection = read(connections).find(item => item.id === active.target?.environment)
  const activeSelected = activeHere && active.target?.id === selectedId
  const query = read(search).trim().toLocaleLowerCase()
  const visible = items.filter(session => (session.title + ' ' + session.detail).toLocaleLowerCase().includes(query))
  const feedback = read(notice)
  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" justify="between" wrap>
        <Heading level={3}>Playback on {read(playbackMac)}</Heading>
        <Badge tone={active.text === 'Voice On' ? 'success' : 'neutral'}>{active.text.replace(/^Voice /, '')}</Badge>
      </Row>
      {active.target && (
        <Stack gap="xs">
          <Text size="sm" muted>Replies from {activeConnection?.name ?? 'a saved connection'}</Text>
          {activeSession && <Text weight="medium" truncate>{activeSession.title}</Text>}
          <Button icon="stop" variant="outline" disabled={pending} onPress={stop}>Stop reading</Button>
        </Stack>
      )}
      {active.text === 'Voice Playback Error' && (
        <Callout tone="warning">Check the Japanese speech setup and default audio output on this computer. Voice Exchange will try again on the next new reply.</Callout>
      )}
      <Collapsible title="What gets read aloud?">
        <Text>Voice Exchange can read the marked first line while a chat reply is streaming. Single-line replies and terminal sessions play after completion. Pending chat approvals use a standard notice.</Text>
        <Text>Ask your agent to use this format.</Text>
        <Code block>Start the reply with 🔊 followed by a space and one short Japanese line safe to read aloud. Put details on the following lines.</Code>
      </Collapsible>
      <Separator />
      <Row gap="sm" align="end">
        <Select label="Browse sessions on" value={host} disabled={pending}
          options={read(connections).map(item => ({ value: item.id, label: item.name }))}
          onChange={host => act(async () => {
            set(selected, '')
            await showSessions(host)
          })} />
        <IconButton icon="refresh" label="Refresh sessions" disabled={pending}
          onPress={() => act(read(connections).length ? () => loadSessions(read(environment)) : loadPanel)} />
      </Row>
      {feedback && <Callout tone="warning">{feedback}</Callout>}
      <Row justify="between" align="center">
        <Heading level={3}>Sessions</Heading>
        <IconButton icon={read(searchOpen) ? 'close' : 'search'}
          label={read(searchOpen) ? 'Hide session search' : 'Search sessions'}
          disabled={pending || !items.length}
          onPress={() => {
            update(searchOpen, previous => !previous)
            set(search, '')
          }} />
      </Row>
      {selectedSession && !activeSelected ? (
        <Stack gap="xs">
          <Text size="sm" muted truncate>Selected: {selectedSession.title}</Text>
          <Button icon="play" variant="solid" disabled={pending} onPress={start}>
            {active.target ? 'Switch to selected session' : 'Start reading'}
          </Button>
          {read(autoInstructions) && selectedSession.kind === 'chat' &&
            <Text size="sm" muted>Sends the voice format to this chat if needed.</Text>}
        </Stack>
      ) : (
        <Text size="sm" muted>{active.target ? 'Choose another session to switch.' : 'Choose a session below, then start reading.'}</Text>
      )}
      {read(searchOpen) && (
        <Input label="Search sessions" placeholder="Session or workspace" type="search" value={read(search)}
          onChange={value => set(search, value)} />
      )}
      {visible.length ? (
        <List label="Sessions">
          {visible.map(session => (
            <ListItem key={session.id} title={session.title} description={session.detail}
              current={selectedId === session.id} disabled={pending}
              onPress={() => {
                set(selected, session.id)
                set(notice, '')
              }} />
          ))}
        </List>
      ) : pending ? <Spinner label="Working…" /> : (
        <EmptyState title={query ? 'No matching sessions' : 'No sessions to show'} />
      )}
      {read(truncated) && <Text muted>Orca returned a partial list of sessions.</Text>}
    </Stack>
  )
}
