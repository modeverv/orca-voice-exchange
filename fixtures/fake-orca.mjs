import assert from 'node:assert/strict'
import { appendFileSync, writeSync } from 'node:fs'
import { basename } from 'node:path'

const args = [basename(process.argv[1]), ...process.argv.slice(2)]
appendFileSync(process.env.VOICE_TEST_LOG, JSON.stringify(args) + '\n')
assert.equal(process.env.ORCA_PAIRING_CODE, undefined)
assert.equal(process.env.ORCA_ENVIRONMENT, undefined)
assert.equal(args.pop(), '--json')

const [group, verb, ...params] = args
const chat = { kind: 'chat', orcaSessionId: 'orca_session_id:shared' }
const terminal = { kind: 'terminal', orcaSessionId: 'orca_session_id:terminal' }
const duplicate = { kind: 'chat', orcaSessionId: 'orca_session_id:duplicate' }
let result

if (group === 'environment' && verb === 'list') {
  assert.deepEqual(params, [])
  result = { environments: [{ id: 'paired', name: 'Work Mac' }] }
} else if (group === 'agent' && verb === 'list') {
  const environment = params[1]
  assert.deepEqual(params, ['--environment', environment])
  assert.ok(['local', 'paired'].includes(environment))
  result = {
    agents: environment === 'local' ? [{ ...chat, title: 'Local planning' }] : [
      { ...chat, title: 'Paired planning' }, terminal, duplicate, duplicate
    ]
  }
} else {
  const [id, flag, environment, ...extra] = params
  assert.equal(group, 'agent')
  assert.equal(flag, '--environment')
  assert.ok(['local', 'paired'].includes(environment))
  const session = [chat, terminal, duplicate].find(candidate => candidate.orcaSessionId === id)
  assert.ok(session)
  if (verb === 'show') {
    assert.deepEqual(extra, [])
    result = { ...session, places: id === duplicate.orcaSessionId ? [session, session] : [{ ...session, state: 'done' }] }
  } else if (verb === 'read') {
    assert.ok(['40', '100'].includes(extra[1]))
    assert.deepEqual(extra, ['--limit', extra[1]])
    const marked = environment === 'local' ? '🔊 手元の返事です。' : '🔊 接続先の返事です。'
    result = {
      ...session,
      state: 'done',
      source: session.kind === 'chat' ? 'chat' : 'transcript',
      entries: [
        { kind: 'message', role: 'user', text: '試験用です。' },
        { kind: 'message', role: 'assistant', text: extra[1] === '40' ? marked : '了解しました。' }
      ]
    }
  } else {
    assert.equal(verb, 'send')
    assert.equal(id, chat.orcaSessionId)
    assert.deepEqual(extra, ['--text', extra[1]])
    assert.ok(extra[1])
    result = { accepted: true }
  }
}

writeSync(1, JSON.stringify({ ok: true, result }))
process.exit(0)
