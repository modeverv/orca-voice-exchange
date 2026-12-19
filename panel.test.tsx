import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

const local = { id: 'shared', kind: 'chat', title: 'Local planning', detail: 'Local workspace' }
const paired = { id: 'shared', kind: 'chat', title: 'Paired planning', detail: 'Paired workspace' }
const terminal = { id: 'terminal', kind: 'terminal', title: 'Terminal QA', detail: 'Paired workspace' }

function hostFixture() {
  const starts: unknown[] = []
  return {
    starts,
    host: mockHost({
      requests: {
        'voice.connections': {
          playbackMac: 'Listening Mac',
          autoInstructions: true,
          connections: [{ id: 'local', name: 'This Mac' }, { id: 'paired', name: 'Work Mac' }],
          environment: 'local',
          status: { text: 'Voice Off', target: null }
        },
        'voice.sessions': ({ environment }: { environment: string }) => ({
          sessions: environment === 'local' ? [local] : [paired, terminal],
          truncated: false
        }),
        'voice.select': (target: unknown) => {
          starts.push(target)
          return { started: true }
        },
        'voice.stop': { stopped: true }
      }
    })
  }
}

test('selects a session by name and keeps the active source separate from browsing', async () => {
  const { host, starts } = hostFixture()
  const view = await mount(panel, { host })
  try {
    assert.ok(view.find({ text: 'Playback on Listening Mac' }))
    assert.equal(view.find({ text: 'Start reading' }), null)
    await view.press({ type: 'ListItem', label: 'Local planning' })
    assert.deepEqual(starts, [])
    assert.ok(view.find({ text: 'Sends the voice format to this chat if needed.' }))

    await view.select({ label: 'Browse sessions on' }, 'paired')
    assert.equal(view.find({ text: 'Start reading' }), null)
    await view.press({ type: 'ListItem', label: 'Terminal QA' })
    assert.equal(view.find({ text: 'Sends the voice format to this chat if needed.' }), null)
    await view.press({ type: 'ListItem', label: 'Paired planning' })
    await view.press({ text: 'Start reading' })
    assert.deepEqual(starts, [{ id: 'shared', environment: 'paired' }])

    await view.post('voice.status', { text: 'Voice On', target: { id: 'shared', environment: 'paired' } })
    assert.ok(view.find({ text: 'Replies from Work Mac' }))
    await view.select({ label: 'Browse sessions on' }, 'local')
    assert.ok(view.find({ text: 'Replies from Work Mac' }))
    assert.ok(view.find({ text: 'Paired planning' }))
    await view.press({ type: 'ListItem', label: 'Local planning' })
    await view.press({ text: 'Switch to selected session' })
    assert.deepEqual(starts, [{ id: 'shared', environment: 'paired' }, { id: 'shared', environment: 'local' }])

    await view.press({ text: 'Stop reading' })
    await view.post('voice.status', { text: 'Voice Off', target: null })
    assert.equal(view.find({ text: 'Stop reading' }), null)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
  } finally {
    await view.unmount()
  }
})

test('session search starts hidden and closing it clears the filter', async () => {
  const { host } = hostFixture()
  const view = await mount(panel, { host })
  try {
    await view.select({ label: 'Browse sessions on' }, 'paired')
    const searchField = { type: 'Input', label: 'Search sessions' }
    assert.equal(view.find(searchField), null)
    await view.press({ label: 'Search sessions' })
    await view.type(searchField, 'terminal')
    assert.ok(view.find({ type: 'ListItem', label: 'Terminal QA' }))
    assert.equal(view.find({ type: 'ListItem', label: 'Paired planning' }), null)
    await view.press({ label: 'Hide session search' })
    assert.equal(view.find(searchField), null)
    assert.ok(view.find({ type: 'ListItem', label: 'Paired planning' }))
    assert.deepEqual(view.errors, [])
  } finally {
    await view.unmount()
  }
})
