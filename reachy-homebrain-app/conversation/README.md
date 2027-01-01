# HomeBrain in Reachy Conversation

These files extend the stock Reachy Mini Conversation app. They use the existing HomeBrain pairing on the same robot, which must be active before the tool can connect.

1. Set up HomeBrain's managed companion 0.1.7 or later and install the official Reachy Mini Conversation app. Build this directory with `uv build --wheel`, copy the wheel to Reachy, and install it with `/venvs/apps_venv/bin/python3 -m pip install homebrain_reachy_conversation_tool-0.3.15-py3-none-any.whl`. Existing voice installs need this launcher once. Later voice-runtime releases arrive through the HomeBrain companion updater.
2. Copy `profile.md` into `user_personalities/homebrain/profile.md` inside the Conversation instance. On a Wireless robot this is typically under `~/.config/reachy_mini/conversation_app/`. Select **HomeBrain** in the official app.
3. In HomeBrain, open **Reachy Mini**, select the robot, and enable **HomeBrain tools** in **Reachy Conversation**.

HomeBrain lists and controls eligible lights and switches, activates eligible scenes, and runs eligible workflows. HomeBrain reports when a longer action starts and retains its status for follow-up.

For wake-activated replies, extract the [small English Vosk model](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip) next to the robot's HomeBrain pairing configuration. The default is `~/.config/homebrain-reachy/vosk-model-small-en-us-0.15`. The archive SHA-256 is `30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498`.

Configure the robot's `supportedWakeWords` with the full phrases through its admin settings endpoint. Each phrase needs a trained HomeBrain wake model and an active HomeBrain profile with a saved ElevenLabs voice. Set `realtimeVoiceProfileId` through the admin Conversation settings endpoint to enable ElevenLabs.

Launch `homebrain_realtime_conversation` on Reachy. The app checks trained wake detections and short speech windows locally for an exact enabled phrase. It plays a ready chime on confirmation and sends the request to Reachy Conversation's transcription service. Clear light commands and web research requests go directly to HomeBrain after transcription. The matching profile supplies the voice for the Eleven v4 Turbo Text to Dialogue reply. The ElevenLabs API key stays on the hub. The managed app keeps the robot awake while it runs and releases normal control when stopped.

While Reachy is awake, say a wake phrase and pause for the ready chime, or continue directly into a request. The robot preserves the start of the request when you say both together. After a spoken reply, it accepts a follow-up for six seconds, or twenty seconds when household recognition is active. When web research takes time, the robot says “Let me research that” in the current voice.

To wake Reachy from voice sleep, wait for the snore to finish, say “Hey Anna” or “Hey Henry” and pause for the greeting. Both local detectors must agree. If the greeting is missed, use “Hey Anna, wake up” or “Hey Henry, wake up.” See [Sleep and wake](../README.md#sleep-and-wake).

Ask another question while the robot is speaking to cut off the current reply and keep the active voice. Say “stop listening” or “shut up” to end the conversation, including during a reply. A fresh wake phrase starts the next turn.

Use **Find on LAN** on the HomeBrain Reachy Mini page to enable managed updates. On a Linux HomeBrain host, Avahi discovers the stock Reachy service. HomeBrain matches the advertised hardware ID to the pairing and verifies the daemon’s identity before restarting the active HomeBrain app.

For general questions, enter a local model server IP address and optional port, enter a PIN or API key if that server requires one, and discover its models. Select a model and save the personality prompt. HomeBrain sends general questions and that prompt to the selected server. With an empty model configuration, the HomeBrain personality uses the stock Conversation service for general answers.

For questions such as “What’s the weather today?”, HomeBrain uses the location saved in its general settings. The chosen local model turns the saved forecast into a spoken answer.

### Start the listener on power-up

Wireless Reachy can boot asleep and defer launching its startup app until the first wake.
Select `homebrain_realtime_conversation` as the Reachy startup app. In HomeBrain,
enable **Start HomeBrain on power-up** for this robot and save settings. Requires
companion 0.1.32 or newer and a reachable paired LAN address.

The hub checks at startup and every 30 seconds. When the companion is offline,
the daemon is healthy and the app slot is empty, it requests the configured voice
app without evicting another session or waking the motors. It skips active updates,
faults and any nonempty app status. Disable the setting before maintenance that
requires leaving the app slot empty. If the hub is unavailable, the robot retains
its native first-wake behavior.
