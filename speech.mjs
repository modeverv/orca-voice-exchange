import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const openJTalkDictionary = '/var/lib/mecab/dic/open-jtalk/naist-jdic'
const openJTalkVoice = '/usr/share/hts-voice/nitech-jp-atr503-m001/nitech_jp_atr503_m001.htsvoice'

const windowsSpeechScript = Buffer.from(`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Speech
$speech = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice = $speech.GetInstalledVoices() |
    Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq $request.culture } |
    Select-Object -First 1
  if ($null -eq $voice) { throw "Install an offline Windows voice for $($request.culture)." }
  $speech.SelectVoice($voice.VoiceInfo.Name)
  $speech.Rate = [int]$request.rate
  if ($request.output) { $speech.SetOutputToWaveFile($request.output) }
  else { $speech.SetOutputToDefaultAudioDevice() }
  $speech.Speak([string]$request.line)
} finally {
  $speech.Dispose()
}
`, 'utf16le').toString('base64')

function runSpeech(command, args, signal, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      signal, timeout: 20000, windowsHide: true,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'ignore', 'pipe']
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4096) })
    child.once('error', reject)
    child.once('close', code => {
      if (code === 0) resolve()
      else reject(Error(stderr.trim() || `${command} failed (${code ?? 'terminated'}).`))
    })
    // Wait for exit before reporting a closed pipe so the engine's error wins.
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

export function synthesizeLinux(line, rate, signal, output) {
  return runSpeech('open_jtalk', [
    '-x', openJTalkDictionary, '-m', openJTalkVoice,
    '-r', String(rate / 200), '-ow', output
  ], signal, line + '\n')
}

export function synthesizeWindows(line, rate, signal, { output, culture = 'ja-JP' } = {}) {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows',
    'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const speechRate = Math.max(-10, Math.min(10, Math.round((rate - 200) / 35)))
  return runSpeech(powershell, [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', windowsSpeechScript
  ], signal, JSON.stringify({ line, rate: speechRate, culture, output }))
}

async function speakLinux(line, rate, signal) {
  const dir = await mkdtemp(join(tmpdir(), 'orca-voice-exchange-'))
  try {
    const output = join(dir, 'speech.wav')
    await synthesizeLinux(line, rate, signal, output)
    signal.throwIfAborted()
    await runSpeech('aplay', ['-q', output], signal)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const playback = new Map([
  ['darwin', (line, rate, signal) =>
    runSpeech('/usr/bin/say', ['-v', 'Kyoko', '-r', String(rate)], signal, line + '\n')],
  ['linux', speakLinux],
  ['win32', synthesizeWindows]
])

export const speak = playback.get(process.platform)
