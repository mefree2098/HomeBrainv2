import asyncio
import json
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
    from reachy_homebrain.conversation import call as calls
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


@pytest.mark.parametrize(("text", "confidence", "expected"), [
    ("answer one two three four", 0.95, "accept"),
    ("answer one two three four", 0.5, "end"),
    ("answer one two three five", 1, "end"),
    ("do not answer one two three four", 1, "end"),
    ("one two three four", 1, "end"),
    ("hang up", 1, "end"),
])
def test_call_challenge(text, confidence, expected):
    listener = Mock()
    listener.Result.return_value = json.dumps({"text": text, "result": [{"conf": confidence}] * 5})
    assert calls.decision(listener, b"pcm", "one two three four") == expected


@pytest.mark.parametrize("accept", [True, False])
async def test_call_requires_local_consent_before_media(client, monkeypatch, accept):
    client.controller.sleeping = False
    client.handler.playback_until = 0
    client._privacy.update(cameraEnabled=True, snapshotEnabled=True)
    invite = {"type": "call_invite", "ticket": "a" * 36}
    await client.handle_message(invite)
    assert client.call is None
    client.calls_enabled = True
    requests = []
    listener = client.verifier.recognizer_factory.return_value

    async def prompt(call, challenge):
        await client._on_pcm(b"prompt echo")
        assert not call.microphone
        listener.Result.return_value = json.dumps({
            "text": "answer " + challenge if accept else "decline", "result": [{"conf": 1}] * 5,
        })
        return True

    async def exchange(session, url, headers, payload):
        requests.append(payload)
        if payload.get("jpeg") or payload.get("end"):
            return {"state": "ended"}
        await client._on_pcm(b"local answer")
        return {"state": "live" if payload.get("accept") else "ringing"}

    monkeypatch.setattr(calls.LocalCall, "prompt", prompt)
    monkeypatch.setattr(calls, "invoke_tool", exchange)
    await client.handle_message(invite)
    await asyncio.wait_for(client.call_task, 3)
    assert client.call is None
    assert requests[-1].get("end")
    assert all(not packet.get("audio") for packet in requests)
    assert listener.AcceptWaveform.called
    assert [key for packet in requests for key in ("accept", "jpeg") if packet.get(key)] == (
        ["accept", "jpeg"] if accept else []
    )
    assert (("get_frame_jpeg", None) in client.robot.media.calls) == accept


def test_startup_clears_old_motion_without_waking(client):
    assert client.robot.calls == [("stop_head_tracking", None), ("disable_wobbling", None)]
    modules[stock].app_lifecycle.wake_up_if_sleeping.assert_not_called()


@pytest.mark.parametrize("reason", ["probe", "arrival", "busy", "speech", "quiet", "sleep", "disabled"])
async def test_idle_deadline_and_recovery(client, monkeypatch, reason):
    client.controller.sleeping = False
    client.controller.idle_motion_enabled = True
    client.handler.playback_until = 0
    client.personality = {
        "enabled": True, "idle": True, "greetings": True, "idleSeconds": 120,
        "quietStart": 0, "quietEnd": 0, "expressiveness": 65,
    }
    client.presence = SimpleNamespace(enabled=True, state=SimpleNamespace(present=False))
    clock = 0
    attempts = []

    async def tick(_delay):
        nonlocal clock
        clock += 1
        if clock > 250:
            raise asyncio.CancelledError
        block = clock in {60, 120}
        client.wake_candidate = object() if block and reason == "probe" else None
        client.presence.state = SimpleNamespace(present=block and reason == "arrival", changed_at=clock)
        client.handler.reply_wake_word = "Hey Anna" if block and reason == "speech" else None
        client.controller.sleeping = block and reason == "sleep"
        client.controller.idle_motion_enabled = not (block and reason == "disabled")

    async def gesture(p, index):
        attempts.append((clock, index))
        return reason != "busy" or clock != 120

    env = client._ambient_loop.__globals__
    monkeypatch.setitem(env, "time", SimpleNamespace(monotonic=lambda: clock))
    monkeypatch.setitem(env, "asyncio", SimpleNamespace(sleep=tick, timeout=asyncio.timeout))
    monkeypatch.setattr(client, "_quiet", lambda p: reason == "quiet" and clock in {60, 120})
    monkeypatch.setattr(client, "_idle_gesture", gesture)
    monkeypatch.setattr(client, "_greet_arrival", AsyncMock(return_value=False))
    with pytest.raises(asyncio.CancelledError):
        await client._ambient_loop()
    if reason in {"speech", "quiet", "sleep", "disabled"}:
        assert attempts == [(240, 0)]
    elif reason == "busy":
        assert attempts == [(120, 0), (125, 0), (245, 1)]
    else:
        assert attempts == [(121, 0), (241, 1)]


@pytest.mark.parametrize("interrupt", [False, True])
async def test_idle_trajectory_and_confirmed_wake_preemption(client, monkeypatch, interrupt):
    client.controller.sleeping = False
    client.controller.idle_motion_enabled = True
    client.handler.playback_until = 0
    client.personality = {"enabled": True, "quietStart": 0, "quietEnd": 0, "expressiveness": 65}
    robot = client.robot
    robot.client.get_status = lambda *, wait: SimpleNamespace(
        backend_status=SimpleNamespace(ready=True, motor_control_mode="enabled")
    )
    robot.get_current_head_pose = lambda: np.eye(4)
    robot.set_target_head_pose = Mock()
    frames = []

    def target(*, head, antennas):
        frames.append(antennas)
        if len(frames) == 10:
            client.wake_candidate = object()
        if len(frames) == 15 and interrupt:
            client.handler.reply_wake_word = "Hey Henry"

    robot.set_target = target
    monkeypatch.setitem(client._idle_gesture.__globals__, "MOTION_INTERVAL", 0)
    completed = await client._idle_gesture(client.personality, 0)
    assert completed is not interrupt
    assert len(frames) == (15 if interrupt else 41)
    robot.set_target_head_pose.assert_called_once()
    if completed:
        np.testing.assert_allclose(frames[-1], frames[0])
        np.testing.assert_allclose(np.rad2deg(frames[20] - frames[0]), [1.95, 9.1])


@pytest.mark.parametrize("trained", [False, True])
async def test_quiet_hours_require_trained_wake_even_for_pending_confirmation(client, trained):
    from reachy_homebrain.conversation.wake import WakeCandidate, WakeCheck

    client.personality = {"enabled": True}
    client._quiet = Mock(return_value=True)
    client._start_turn = AsyncMock()
    client.emit_event = AsyncMock()
    candidate = WakeCandidate(("Hey Henry",), b"audio", trained)
    await client._finish_confirmation(WakeCheck("Hey Henry"), candidate)
    assert client._start_turn.await_count == int(trained)
    await asyncio.gather(*client._message_tasks)
    if trained:
        client.emit_event.assert_awaited_once_with(
            "voice_session_started", {"component": "awake_listener", "message": "dual_name"},
        )
    else:
        client.emit_event.assert_not_called()


async def test_quiet_hours_close_unnamed_follow_up_and_protect_sleep(client):
    client.personality = {"enabled": True}
    client._quiet = Mock(return_value=True)
    client.wake_word = Mock()
    client.verifier.process_sleep.return_value = None
    pcm = bytes(640)
    await client._on_pcm(pcm)
    client.verifier.process_sleep.assert_called_once_with(pcm, client.wake_word, quiet=True)
    client.controller.sleeping = False
    client.handler.playback_until = 0
    client.follow_up = ("Hey Anna", float("inf"))
    client.verifier.process.return_value = None
    await client._on_pcm(pcm)
    assert client.follow_up is None
