# Voice Exchange

![Voice Exchange cover with two chat cards joined by a waveform](assets/cover.jpg)

Voice Exchange reads short Japanese replies from a selected Orca session on the Mac where you turn it on. The session can run on that Mac or on an Orca server you have already paired. Pick the session by name in the sidebar.

## Install

Use Orca **1.4.314 or later** on macOS with the app installed in Applications. Playback uses the macOS `say` command with the Japanese Kyoko voice.

In Orca, search **Settings → Plugins** for **Voice Exchange**, or install the version tag directly:

```sh
orca plugin install modeverv/orca-voice-exchange --ref v0.2.6
```

Orca shows the worker permissions before it installs the plugin. Review them and follow Orca's approval prompt.

## Choose what to hear

1. Open **Voice Exchange** (the bell) in Orca's right sidebar on the Mac you want to hear.
2. In **Browse sessions on**, choose **This Mac** or a saved Orca connection.
3. Choose the conversation by name and press **Start reading**. **Playback on** shows which Mac speaks. **Replies from** shows where the monitored conversation runs.
4. For an Orca chat, starting playback automatically sends a short request for voice-ready replies. It sends once for the selected chat on this Mac and skips chats where it can already see the format in use. A busy chat receives the setup message after its current turn.

To opt out, disable **Send voice instructions on start** in Voice Exchange settings. For a terminal session or manual setup, ask the agent:

> Start the reply with 🔊 followed by a space and one short Japanese line safe to read aloud. Put details on the following lines.

For example: `🔊 テストが完了しました。` The plugin reads the first marked line of a completed reply. In a chat it can also read a marked pending question or a fixed notice for a pending approval. Approve actions in Orca.

Use **Stop reading** on the old Mac before turning playback on elsewhere. The status bar also stops or resumes the saved session. Set the rate under **Settings → Plugins → Voice Exchange → Speech rate**, then restart playback to apply it.

## Access and delivery

Voice Exchange runs as an Orca **trusted worker** with your OS user's access. It uses the plugin's own settings and stores the selected session and setup status locally. While running, it calls the Orca CLI to inspect the selected session's recent history in memory and passes the marked line to local `say`. If automatic setup is on, it uses Orca's chat-send command for the selected chat. Paired sessions use the connections you already manage in Orca.

Session lists come from the selected Orca host. Recent reply snapshots are polled, so an event that disappears between polls can be missed. Replies already visible at start or after a connection failure are skipped. Use the marker only for text you want to be heard on that Mac.

## Verify locally

```sh
orca plugin validate .
orca plugin check .
orca plugin test .
```

`orca plugin test .` runs the sidebar interaction tests and the worker tests
with fictional sessions. GitHub Actions runs the worker tests on macOS using
a fixture CLI and mocked playback. For a speaker check, start reading a paired
chat from the listening Mac and verify that a new marked reply plays once there.

## Screenshot

![Voice Exchange showing playback on a listener Mac and replies from a paired work Mac](assets/paired-session.png)

The screenshot shows the Orca panel rendered with fictional session and machine names.

## License

[MIT](LICENSE)
