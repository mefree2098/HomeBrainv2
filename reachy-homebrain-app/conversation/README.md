# HomeBrain in Reachy Conversation

These files extend the stock Reachy Mini Conversation app. They use the existing HomeBrain pairing on the same robot, which must be active before the tool can connect.

1. Build the wheel with `uv build --wheel` from this directory. Copy the wheel to Reachy and install it with `/venvs/apps_venv/bin/python3 -m pip install --no-deps homebrain_reachy_conversation_tool-0.2.0-py3-none-any.whl`.
2. Copy `profile.md` into `user_personalities/homebrain/profile.md` inside the Conversation instance. On a Wireless robot this is typically under `~/.config/reachy_mini/conversation_app/`. Select **HomeBrain** in the official app.
3. In HomeBrain, open **Reachy Mini**, select the robot, and enable **HomeBrain tools** in **Reachy Conversation**.

HomeBrain lists and controls eligible lights and switches, activates eligible scenes, and runs eligible workflows. HomeBrain reports when a longer action starts and retains its status for follow-up.

For real-time ElevenLabs replies, associate an active HomeBrain profile with a saved ElevenLabs voice with the robot. Set `realtimeVoiceProfileId` through the robot's admin Conversation settings endpoint, then launch `homebrain_realtime_conversation` on Reachy. It uses the stock Conversation app's microphone and transcription service, HomeBrain's selected model for general questions, and the Eleven v4 Turbo Text to Dialogue WebSocket for reply audio. The ElevenLabs API key stays on the HomeBrain hub.

For general questions, enter a local model server IP address and optional port, enter a PIN or API key if that server requires one, and discover its models. Select a model and save the personality prompt. HomeBrain sends general questions and that prompt to the selected server. With an empty model configuration, the HomeBrain personality uses the stock Conversation service for general answers.
