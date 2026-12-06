# HomeBrain in Reachy Conversation

These files extend the stock Reachy Mini Conversation app. They use the existing HomeBrain pairing on the same robot, which must be active before the tool can connect.

1. Build the wheel with `uv build --wheel` from this directory. Copy the wheel to Reachy and install it with `/venvs/apps_venv/bin/python3 -m pip install --no-deps homebrain_reachy_conversation_tool-0.1.1-py3-none-any.whl`. It supplies one additional tool module in the stock app's tool namespace.
2. Copy `profile.md` into `user_personalities/homebrain/profile.md` inside the Conversation instance. On a Wireless robot this is typically under `~/.config/reachy_mini/conversation_app/`. Select **HomeBrain** in the official app.
3. In HomeBrain, open **Reachy Mini**, select the robot, and enable **HomeBrain tools** in **Reachy Conversation**.

HomeBrain lists and controls eligible lights and switches, activates eligible scenes, and runs eligible workflows. HomeBrain reports when a longer action starts and retains its status for follow-up.

For general questions, enter a local model server IP address and optional port, enter a PIN or API key if that server requires one, and discover its models. Select a model and save the personality prompt. HomeBrain sends general questions and that prompt to the selected server. With an empty model configuration, the HomeBrain personality uses the stock Conversation service for general answers.
