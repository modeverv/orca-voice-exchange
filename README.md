# Voice Exchange

![Voice Exchange cover with two chat cards joined by a waveform](assets/cover.jpg)

**Hear replies from a remote Orca session on the computer in front of you.** Pick one local session or a session on a reachable, paired Orca server. Voice Exchange reads its marked Japanese summaries aloud on the computer where you enable playback.

## Where it works

- **Session source:** The local Orca desktop or a paired Remote Orca Server, regardless of the source operating system. For example, listen on Linux to a session running on Linux or macOS.
- **Playback:** Orca desktop on macOS, Linux, or Windows. Playback in the Orca mobile app on iPhone and Android is currently unsupported.
- **Mobile chat:** The [Orca mobile app](https://orca.dev/docs/mobile#chat-ui) can open a paired chat and send dictated messages. With Voice Exchange watching that chat, playback stays on the listening computer.

## Install

Use Orca **1.4.314 or later**. Install the speech engine on the computer that plays the audio.

- **macOS:** Install Orca in Applications and use the Japanese Kyoko voice with macOS `say`.
- **Ubuntu 24.04:** Install Open JTalk, its Japanese dictionary and voice, and ALSA playback tools. Orca uses the `orca-ide` CLI on Linux. Register the CLI from Orca's settings if using AppImage.

  ```sh
  sudo apt install open-jtalk open-jtalk-mecab-naist-jdic hts-voice-nitech-jp-atr503-m001 alsa-utils
  ```

- **Windows:** Register the native Orca CLI. Under **Settings → Time & language → Speech**, add a Japanese offline desktop voice. Voice Exchange uses Windows PowerShell and System.Speech. A Japanese voice must be visible to System.Speech.

Install Voice Exchange from the Orca community catalog or use the release tag:

```sh
orca plugin install modeverv/orca-voice-exchange --ref v0.2.9
```

Use `orca-ide` in the command on Linux. See the device verification results below.

Orca shows the worker permissions before it installs the plugin. Review them and follow Orca's approval prompt.

## Choose what to hear

1. Open **Voice Exchange** (the bell) in Orca's right sidebar on the computer you want to hear.
2. In **Browse sessions on**, choose **This Mac** on macOS, **This computer** on Linux or Windows, or a saved Orca connection.
3. Choose the conversation by name and press **Start reading**. **Playback on** shows where audio plays. **Replies from** shows where the monitored conversation runs.
4. For an Orca chat, starting playback automatically sends a short request for voice-ready replies. It sends once for the selected chat on this Mac and skips chats where it can already see the format in use. A busy chat receives the setup message after its current turn.

To opt out, disable **Send voice instructions on start** in Voice Exchange settings. For a terminal session or manual setup, ask the agent:

> Start the reply with 🔊 followed by a space and one short Japanese line safe to read aloud. Put details on the following lines.

For example: `🔊 テストが完了しました。` In Orca Chat, playback can start as soon as the newline after the marked line arrives, while the rest of the reply is still streaming. Single-line replies and terminal sessions play after completion. The plugin can also read a marked pending chat question or a fixed notice for a pending approval. Approve actions in Orca.

Use **Stop reading** on the old computer before turning playback on elsewhere. The status bar also stops or resumes the saved session. Set the rate under **Settings → Plugins → Voice Exchange → Speech rate**, then restart playback to apply it.

## Voice input

[Push to Talk](https://github.com/modeverv/orca-push-to-talk) is a separate Orca plugin for recording,
transcribing, and sending voice messages.

## Access and delivery

Voice Exchange runs as an Orca **trusted worker** with your OS user's access. It uses the plugin's own settings and stores the selected session and setup status locally. While running, it calls the Orca CLI to inspect the selected session's recent history in memory and passes the marked line to the local speech engine. If automatic setup is on, it uses Orca's chat-send command for the selected chat. Paired sessions use the connections you already manage in Orca.

Session lists come from the selected Orca host. Recent reply snapshots are polled, so an event that disappears between polls can be missed. Replies already visible at start or after a connection failure are skipped. Use the marker only for text you want to hear on the listening computer.

## Verify locally

```sh
orca plugin validate .
orca plugin check .
orca plugin test .
```

`orca plugin test .` runs the sidebar and worker tests with fictional sessions.
GitHub Actions runs the worker tests on all three desktop platforms, plus speech
engine tests for Open JTalk with a virtual ALSA output and Windows System.Speech
with the runner's installed English voice.

### Verified on real devices

- **macOS:** A 2021 MacBook Pro read a Japanese summary from a paired 2024 MacBook Pro. The listener heard it once while the chat reply was still generating.
- **Windows:** A Lenovo ThinkBook running a development build read a Japanese reply from a paired MacBook Pro using Microsoft Haruka Desktop. The listener confirmed hearing the reply, and the Windows worker log recorded playback start and completion for that same reply. This build includes Windows CLI discovery and reply-completion fixes beyond v0.2.7.
- **Linux:** A Linux Orca runtime listed local sessions and sessions on paired Linux and macOS hosts. Japanese speech output was captured through a virtual audio device in Docker. Physical Linux speaker playback remains unverified.

For a desktop check, pair the source server, start reading one chat on the
listening computer, and send a message asking for a new marked Japanese reply.
Verify that the reply is heard once on the listening computer. Repeat after
switching to a local chat and then stop reading.

## Screenshot

![Voice Exchange showing playback on a listener Mac and replies from a paired work Mac](assets/paired-session.png)

The screenshot shows the Orca panel rendered with fictional session and machine names.

## License

[MIT](LICENSE)
