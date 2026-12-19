import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { speak, synthesizeLinux, synthesizeWindows } from './speech.mjs'

const phrase = '音声の試験です。'

async function waveFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'voice-exchange-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'speech.wav')
  return {
    dir, file,
    async check() {
      const wave = await readFile(file)
      assert.equal(wave.toString('ascii', 0, 4), 'RIFF')
      assert.equal(wave.toString('ascii', 8, 12), 'WAVE')
      assert.ok(wave.length > 1000, 'waveform contains audio samples')
      assert.ok(wave.subarray(300).some(byte => byte !== 0), 'waveform is not silent')
      return wave.length
    }
  }
}

test('Open JTalk synthesizes Japanese, responds to speech rate and plays via ALSA', {
  skip: process.platform !== 'linux' || process.env.VOICE_EXCHANGE_ENGINE_TESTS !== '1'
}, async t => {
  const { dir, file, check } = await waveFixture(t)
  const { signal } = new AbortController()
  await synthesizeLinux(phrase, 200, signal, file)
  const normal = await check()
  await synthesizeLinux(phrase, 350, signal, file)
  assert.ok(await check() < normal, 'higher rate shortens the waveform')

  const alsa = join(dir, 'alsa.conf')
  await writeFile(alsa, 'pcm.!default { type null }\n')
  const previous = process.env.ALSA_CONFIG_PATH
  process.env.ALSA_CONFIG_PATH = alsa
  t.after(() => {
    if (previous === undefined) delete process.env.ALSA_CONFIG_PATH
    else process.env.ALSA_CONFIG_PATH = previous
  })
  await speak(phrase, 350, signal)
})

test('Windows uses local System.Speech and refuses to fall back to the wrong language', {
  skip: process.platform !== 'win32' || process.env.VOICE_EXCHANGE_ENGINE_TESTS !== '1'
}, async t => {
  const { file, check } = await waveFixture(t)
  const { signal } = new AbortController()
  // The hosted Windows image comes with an English voice. A desktop with
  // a Japanese voice uses the same path with the default ja-JP selection.
  await synthesizeWindows('Speech engine test.', 200, signal, { output: file, culture: 'en-US' })
  await check()
  await assert.rejects(
    synthesizeWindows(phrase, 350, signal, { output: file, culture: 'no-such-voice' }),
    /Install an offline Windows voice/
  )
})
