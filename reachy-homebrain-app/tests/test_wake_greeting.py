import asyncio
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import numpy as np
import pytest
from conftest import FakeMotion

from reachy_homebrain.robot import RobotController


class FakeRealtimeHandler:
    def __init__(self, deps, **kwargs):
        self.deps = deps
        self._in_flight_tool_calls = set()
        self.playback_pending_frames = self.playback_epoch = 0
        self.playback_frame_epochs = {}


# The robot supplies these imports. Exercise the real HomeBrain turn and playback queue.
stock = "reachy_mini_conversation_app"
modules = {stock: Mock(), "dotenv": Mock()}
for name in (
    "config", "console", "main", "moves", "settings_store", "startup_settings",
    "tools.core_tools", "tools.homebrain",
):
    modules[f"{stock}.{name}"] = Mock()
modules[f"{stock}.huggingface_realtime"] = SimpleNamespace(HuggingFaceRealtimeHandler=FakeRealtimeHandler)
with patch.dict(sys.modules, modules):
    from reachy_homebrain.conversation import speech
    from reachy_homebrain.conversation.app import WakeConversationClient


@pytest.fixture
def client(config, robot, tmp_path):
    controller = RobotController(robot, motion=FakeMotion(robot))
    voice = WakeConversationClient(
        config, robot, controller, Mock(), instance_path=str(tmp_path), verifier_path=tmp_path,
    )
    voice.authenticated.set()
    voice._privacy.update(microphoneEnabled=True, wakeWordEnabled=True)
    voice.controller.sleeping = True
    voice.verifier = Mock()
    voice._report_robot_command = AsyncMock()
    return voice


@pytest.mark.parametrize("word", ["Hey Anna", "Hey Henry"])
@pytest.mark.parametrize("audio_first", [True, False])
async def test_greeting_waits_for_both_motion_and_complete_audio(client, monkeypatch, word, audio_first):
    finish_motion = asyncio.Event()
    finish_audio = asyncio.Event()
    started = asyncio.Event()
    frames = [np.arange(size, dtype="<i2") for size in (320, 320, 17)]

    async def response(text, wake_word, config):
        assert wake_word == word
        assert text == ("At your service." if word == "Hey Henry" else "I'm awake! What's up?")
        started.set()
        yield frames[0]
        await finish_audio.wait()
        for frame in frames[1:]:
            yield frame

    execute = client._execute_robot_command

    async def wake(message, action):
        await finish_motion.wait()
        return await execute(message, action)

    monkeypatch.setattr(speech, "reply_frames", response)
    monkeypatch.setattr(client, "_execute_robot_command", wake)
    client._request_voice_motion("wake", word)
    (motion,) = client._message_tasks
    await asyncio.wait_for(started.wait(), 1)
    handler = client.handler
    if audio_first:
        finish_audio.set()
        await asyncio.sleep(0)
        assert handler.output_queue.empty()
    finish_motion.set()
    await asyncio.wait_for(motion, 1)
    if not audio_first:
        assert handler.output_queue.empty()
        finish_audio.set()
    await asyncio.wait_for(handler.reply_task, 1)
    rate, audio = handler.output_queue.get_nowait()
    assert rate == 16000
    np.testing.assert_array_equal(audio, np.concatenate(frames))
    assert handler.output_queue.empty() and handler.playback_pending_frames == 1
    assert handler.reply_started_at is not None and handler.reply_wake_word == word


@pytest.mark.parametrize("reason", ["failed_motion", "stop", "privacy", "interrupted", "broken", "oversized"])
async def test_discard_incomplete_or_revoked_greeting(client, monkeypatch, reason):
    finish_audio = asyncio.Event()

    async def response(*_):
        yield np.zeros(320, dtype="<i2")
        await finish_audio.wait()
        if reason == "broken":
            raise OSError("stream closed")
        if reason == "oversized":
            yield np.zeros(speech.MAX_GREETING_SAMPLES, dtype="<i2")

    monkeypatch.setattr(speech, "reply_frames", response)
    if reason == "failed_motion":
        client._execute_robot_command = AsyncMock(return_value={"success": False})
    client._request_voice_motion("wake", "Hey Anna")
    await asyncio.gather(*client._message_tasks)
    if reason == "stop":
        client.controller.admit_arrival(stop=True)
    if reason == "privacy":
        client._disable_software_privacy()
    if reason == "interrupted":
        client.handler.end_turn()
    finish_audio.set()
    if reason == "failed_motion":
        assert client.handler.reply_task is None
    elif reason in {"privacy", "interrupted"}:
        with pytest.raises(asyncio.CancelledError):
            await client.handler.reply_task
    else:
        await asyncio.wait_for(client.handler.reply_task, 1)
    assert client.handler.output_queue.empty()
    assert client.handler.reply_started_at is None


async def test_remote_stop_invalidates_greeting_already_in_the_player(client, monkeypatch):
    async def response(*_):
        yield np.zeros(640, dtype="<i2")

    monkeypatch.setattr(speech, "reply_frames", response)
    client._request_voice_motion("wake", "Hey Henry")
    await asyncio.gather(*client._message_tasks)
    handler = client.handler
    await handler.reply_task
    _, clip = handler.output_queue.get_nowait()
    epoch = handler.playback_frame_epochs.pop(id(clip))
    assert epoch == handler.playback_epoch
    message = {"type": "robot_command", "commandId": "stop-1", "action": "stop"}
    client._admit_robot_command(message, stop=True)
    result = await client._execute_robot_command(message, "stop")
    assert result["success"], result
    assert handler.playback_epoch != epoch and not handler.playback_pending_frames
    assert handler.reply_wake_word is None


@pytest.mark.parametrize("scenario", ["play", "left", "wake", "stop", "privacy", "multiple"])
async def test_arrival_only_plays_while_current(client, monkeypatch, scenario):
    client.controller.sleeping = False
    client.handler.playback_until = 0
    client._privacy.update(cameraEnabled=True, identityEnabled=True, presenceDetectionEnabled=True)
    client.personality = {"enabled": True, "quietStart": 0, "quietEnd": 0, "greetings": True}
    state = SimpleNamespace(present=True)
    client.presence = SimpleNamespace(enabled=True, state=state)
    client.identity_models = Mock()
    client.identity_models.face.return_value = (
        SimpleNamespace(vector=np.ones(128), pitch=0.5), scenario == "multiple"
    )
    client._identity_frame = Mock(return_value=np.ones((4, 4)))
    invoke = AsyncMock(return_value={"greeting": {"wakeWord": "Hey Henry", "text": "Hi!"}})

    async def audio(text, word, config):
        assert word == "Hey Henry"
        yield np.zeros(640, dtype="<i2")
        if scenario == "left":
            client.presence.state = SimpleNamespace(present=False)
        if scenario == "wake":
            client.handler.begin_turn("Hey Anna")
        if scenario == "stop":
            client._invalidate_voice_turn()
        if scenario == "privacy":
            client._privacy["cameraEnabled"] = False

    monkeypatch.setitem(client._greet_arrival.__globals__, "invoke_tool", invoke)
    monkeypatch.setitem(client._greet_arrival.__globals__, "reply_frames", audio)
    await client._greet_arrival(client.personality, state)
    assert invoke.await_count == int(scenario != "multiple")
    assert client.handler.output_queue.empty() == (scenario != "play")


async def test_idle_uses_motion_lease_and_yields_immediately(client):
    client.controller.sleeping = False
    client.handler.playback_until = 0
    client.personality = {"enabled": True, "quietStart": 0, "quietEnd": 0, "expressiveness": 100}
    client.controller.begin_conversation_motion = Mock(return_value=("token", np.zeros(2)))
    client.controller.set_conversation_motion = Mock(side_effect=[True, False])
    client.controller.end_conversation_motion = Mock()
    await client._idle_gesture(client.personality, 1)
    assert client.controller.set_conversation_motion.call_count == 2
    client.controller.end_conversation_motion.assert_called_once_with("token")


async def test_mirror_without_wake_yields_to_camera_privacy(client):
    client.controller.sleeping = False
    client.controller.idle_motion_enabled = True
    client.handler.playback_until = 0
    client._privacy.update(cameraEnabled=True, presenceDetectionEnabled=True, identityEnabled=False)
    state = SimpleNamespace(present=True)
    client.presence = SimpleNamespace(enabled=True, state=state)
    client.identity_models = Mock()
    client.personality = {"enabled": True, "mirror": True, "quietStart": 0, "quietEnd": 0}
    client.controller.begin_conversation_motion = Mock(return_value=("lease", np.zeros(2)))
    client.controller.set_conversation_motion = Mock(return_value=True)
    client.controller.end_conversation_motion = Mock()
    assert client._watching(client.personality)
    client.mirror = ("shake", asyncio.get_running_loop().time(), client.personality, state)
    task = asyncio.create_task(client._animate_conversation())
    try:
        await asyncio.sleep(0.18)
        client._privacy["cameraEnabled"] = False
        await asyncio.sleep(0.12)
        assert client.mirror is None
        assert not client._watching(client.personality)
        assert client.handler.reply_wake_word is None
        calls = client.controller.set_conversation_motion.call_args_list
        assert any(abs(call.args[2][2]) > 0 for call in calls)
        client.controller.end_conversation_motion.assert_called_once_with("lease")
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@pytest.mark.parametrize(("text", "expected"), [
    ("Hey Henry, stop", "Hey Henry"),
    ("Hey, Henry, stop", "Hey Henry"),
    ("Hey Max, stop", "Hey Anna"),
    ("stop", "Hey Anna"),
])
def test_explicit_follow_up_name_overrides_only_for_enabled_phrases(client, text, expected, monkeypatch):
    handler = client.handler
    handler.begin_turn("Hey Anna", follow_up=True)
    handler.follow_up_names = ("Hey Anna", "Hey Henry")
    handler.receiving_command = True
    monkeypatch.setitem(handler._emit_transcript.__globals__, "spoken_stop_command", lambda _: True)
    handler._emit_transcript("user", text, True)
    assert handler.reply_wake_word == expected
    assert handler.deps.homebrain_wake_word == expected
