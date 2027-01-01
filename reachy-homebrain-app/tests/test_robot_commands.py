from __future__ import annotations

import math
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from conftest import FakeMotion, FakeRobot

from reachy_homebrain.robot import RobotController

NOW = 1_700_000_000_000


def command(command_id: str, action: str, parameters: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "type": "robot_command",
        "protocolVersion": 1,
        "command": {
            "id": command_id,
            "action": action,
            "parameters": parameters or {},
            "issuedAt": NOW,
            "ttlMs": 5_000,
        },
    }


@pytest.fixture
def controller(robot: FakeRobot) -> RobotController:
    value = RobotController(
        robot,
        now_ms=lambda: NOW,
        snapshot_hook=lambda command_id, quality: {"snapshot": {"id": command_id, "quality": quality}},
        release_hook=lambda command_id: robot._record("release", command_id),
        volume_hook=lambda kind, volume: {"kind": kind, "volume": volume},
        motion=FakeMotion(robot),
    )
    value.configure_privacy(
        camera_enabled=True,
        speech_direction_enabled=True,
        face_tracking_default=False,
    )
    return value


@pytest.mark.parametrize(
    ("mode", "parked", "asleep"),
    [("disabled", True, True), ("enabled", True, False), ("disabled", False, False)],
)
def test_restart_only_restores_sleep_with_both_pose_and_motor_evidence(
    controller, robot, monkeypatch, mode, parked, asleep,
):
    backend = SimpleNamespace(motor_control_mode=mode)
    robot.client.get_status = lambda *, wait: SimpleNamespace(backend_status=backend)
    monkeypatch.setattr("reachy_homebrain.robot._in_sleep_pose", lambda pose: parked)
    assert controller.restore_sleep_if_parked() is asleep
    assert not robot.calls
    controller.configure_privacy(camera_enabled=True, speech_direction_enabled=False,
                                 face_tracking_default=True)
    controller.apply_operational_settings({"idleMotionEnabled": True})
    assert controller.sleeping is asleep
    assert controller.tracking.active is not asleep
    assert controller.idle_motion_enabled is not asleep
    if asleep:
        assert not robot.calls
        assert controller.execute_message(command("rise", "wake"))["success"]
        assert not controller.sleeping and controller.tracking.active and controller.idle_motion_enabled


def test_restart_without_daemon_state_does_not_assume_sleep(controller):
    assert not controller.restore_sleep_if_parked()
    assert not controller.sleeping


def test_sleep_pauses_tracking_and_idle_until_native_wake(controller, robot):
    controller.tracking.request("explicit", 0.8)
    controller.tracking.request("presence", 0.01)
    controller.apply_operational_settings({"idleMotionEnabled": True})
    assert controller.execute_message(command("sleep", "sleep"))["success"]
    assert controller.state()["sleeping"]
    assert not controller.state()["faceTracking"]
    assert not controller.state()["idleMotionEnabled"]
    assert controller.execute_message(command("look", "look"))["status"] == "rejected"
    assert controller.execute_message(command("again", "sleep"))["details"]["alreadySleeping"]
    assert controller.execute_message(command("wake", "wake"))["success"]
    assert controller.state()["awake"]
    assert controller.state()["faceTracking"]
    assert controller.state()["idleMotionEnabled"]
    assert robot.calls[-7:] == [
        ("stop_head_tracking", None), ("disable_wobbling", None), ("goto_sleep", None),
        ("enable_motors", None), ("wake_up", None), ("start_head_tracking", 0.8),
        ("enable_wobbling", None),
    ]


def test_wake_respects_new_settings_and_stop(controller, robot):
    controller.tracking.request("explicit", 1)
    controller.apply_operational_settings({"idleMotionEnabled": True})
    controller.execute_message(command("sleep", "sleep"))
    controller.configure_privacy(camera_enabled=False, speech_direction_enabled=False,
                                 face_tracking_default=False)
    controller.apply_operational_settings({"idleMotionEnabled": False})
    assert controller.execute_message(command("wake", "wake"))["success"]
    assert not controller.tracking.active and not controller.idle_motion_enabled
    controller.execute_message(command("sleep2", "sleep"))
    controller.apply_operational_settings({"idleMotionEnabled": True})
    assert not controller.idle_motion_enabled
    controller.apply_safe_policy("neutral")
    assert controller.sleeping
    assert controller.execute_message(command("wake2", "wake"))["success"]
    assert not controller.idle_motion_enabled
    assert robot.calls.count(("enable_wobbling", None)) == 1


def test_failed_sleep_restores_autonomy_and_failed_wake_stays_asleep(controller):
    def fail(**kwargs):
        raise RuntimeError("motion failed")

    controller.tracking.request("presence", 0.01)
    controller.apply_operational_settings({"idleMotionEnabled": True})
    sleep = controller.motion.sleep
    controller.motion.sleep = fail
    assert not controller.execute_message(command("sleep", "sleep"))["success"]
    assert not controller.sleeping and controller.tracking.active and controller.idle_motion_enabled
    controller.motion.sleep = sleep
    assert controller.execute_message(command("retry", "sleep"))["success"]
    controller.motion.wake = fail
    assert not controller.execute_message(command("wake", "wake"))["success"]
    assert controller.sleeping and not controller.tracking.active and not controller.idle_motion_enabled


@pytest.mark.parametrize(
    ("action", "parameters"),
    [
        ("wake", {}),
        ("sleep", {}),
        ("neutral", {}),
        ("stop", {}),
        ("look", {"direction": "left", "durationMs": 300}),
        ("look", {"direction": "speaker"}),
        ("set_antennas", {"position": "curious", "durationMs": 300}),
        ("set_body_yaw", {"angleDeg": 90}),
        ("set_motor_mode", {"mode": "gravity_compensation"}),
        ("play_emotion", {"emotion": "happy"}),
        ("play_move", {"move": "nod", "durationMs": 600}),
        ("start_face_tracking", {}),
        ("stop_face_tracking", {}),
        ("set_volume", {"volume": 200}),
        ("set_microphone_volume", {"volume": -5}),
        ("snapshot", {"quality": 90}),
        ("release_app", {}),
    ],
)
def test_every_canonical_action_completes(
    controller: RobotController, action: str, parameters: dict[str, Any]
) -> None:
    identity = "-".join(f"{key}-{value}" for key, value in sorted(parameters.items())) or "none"
    result = controller.execute_message(command(f"id-{action}-{identity}", action, parameters))
    assert result["status"] == "completed", result
    assert result["success"] is True


def test_asymmetric_antenna_preset_uses_sdk_right_left_order(
    controller: RobotController, robot: FakeRobot
) -> None:
    result = controller.execute_message(command("antenna-order", "set_antennas", {"position": "curious"}))
    assert result["status"] == "completed"
    kwargs = [value for name, value in robot.calls if name == "goto_target"][-1]
    # API labels curious=(left 40°, right 5°); SDK array must be [right, left].
    assert np.rad2deg(kwargs["antennas"]).tolist() == pytest.approx([5.0, 40.0])


def test_conversation_motion_pauses_tracking_and_yields_to_speech_and_manual_motion(
    controller, robot,
):
    backend = SimpleNamespace(motor_control_mode="enabled")
    robot.client.get_status = lambda *, wait: SimpleNamespace(backend_status=backend)
    robot.set_target_antenna_joint_positions = lambda angles: robot._record("conversation_antennas", angles)
    robot.set_target = lambda **target: robot._record("conversation_pose", target)
    robot.set_target_head_pose = lambda pose: robot._record("restore_head", pose)
    base = np.eye(4)
    base[:3, 3] = [0, 0, 0.025]
    robot.get_current_head_pose = lambda: base
    controller.idle_motion_enabled = True
    controller.tracking.request("explicit", 1.0)
    token, rest = controller.begin_conversation_motion()
    assert controller.state()["motorMode"] == "enabled"
    angles = rest + np.array([0.2, -0.2])
    offset = (1.0, -3.2)
    assert controller.set_conversation_motion(token, angles, offset)
    assert robot.calls[-2] == ("start_head_tracking", 0.0)
    kind, target = robot.calls[-1]
    assert kind == "conversation_pose"
    assert not np.allclose(target["head"], base)
    assert np.array_equal(target["head"][:3, 3], base[:3, 3])
    assert target["antennas"] == pytest.approx([0.3, -0.3])

    call_count = len(robot.calls)
    assert controller.set_conversation_motion(token, None, offset)
    assert len(robot.calls) == call_count + 1
    assert controller.set_conversation_motion(token, None)
    assert robot.calls[-2][0] == "restore_head"
    assert np.array_equal(robot.calls[-2][1], base)
    assert robot.calls[-1] == ("start_head_tracking", 1.0)
    call_count = len(robot.calls)
    assert controller.set_conversation_motion(token, None)
    assert len(robot.calls) == call_count

    assert controller.set_conversation_motion(token, None, offset)
    assert controller.execute_message(command("manual-antennas", "set_antennas"))["success"]
    assert robot.calls[-3][0] == "restore_head"
    assert robot.calls[-2] == ("start_head_tracking", 1.0)
    assert not controller.set_conversation_motion(token, rest, offset)

    token, rest = controller.begin_conversation_motion()
    assert controller.set_conversation_motion(token, None, offset)
    controller.end_conversation_motion(token)
    assert robot.calls[-2][0] == "restore_head"
    assert robot.calls[-1] == ("start_head_tracking", 1.0)
    assert not controller.set_conversation_motion(token, rest, offset)

    token, rest = controller.begin_conversation_motion()
    controller.admit_arrival(stop=True)
    assert not controller.set_conversation_motion(token, rest, offset)
    backend.motor_control_mode = "disabled"
    assert controller.begin_conversation_motion() is None


def test_body_yaw_is_clamped_to_homebrain_contract(controller: RobotController, robot: FakeRobot) -> None:
    controller.execute_message(command("body-limit", "set_body_yaw", {"angleDeg": 999}))
    value = [value for name, value in robot.calls if name == "goto_target"][-1]
    assert math.degrees(value["body_yaw"]) == pytest.approx(45.0)


def test_idempotent_duplicate_does_not_repeat_motion(controller: RobotController, robot: FakeRobot) -> None:
    payload = command("same", "look", {"direction": "right"})
    first = controller.execute_message(payload)
    call_count = len(robot.calls)
    second = controller.execute_message(payload)
    assert first["status"] == "completed"
    assert second["duplicate"] is True
    assert len(robot.calls) == call_count


def test_reused_id_with_different_payload_is_rejected(controller: RobotController) -> None:
    controller.execute_message(command("collision", "stop"))
    result = controller.execute_message(command("collision", "wake"))
    assert result["status"] == "rejected"
    assert result["error"]["code"] == "idempotency_conflict"


def test_expired_command_never_touches_robot(robot: FakeRobot) -> None:
    controller = RobotController(robot, now_ms=lambda: NOW + 10_000)
    result = controller.execute_message(command("expired", "wake"))
    assert result["status"] == "rejected"
    assert robot.calls == []


def test_unknown_action_is_rejected(controller: RobotController) -> None:
    result = controller.execute_message(command("unsafe", "invoke_python", {"code": "bad"}))
    assert result["status"] == "rejected"


def test_state_exposes_canonical_doa_and_awake_fields(controller: RobotController, robot: FakeRobot) -> None:
    robot.media.doa = (math.pi / 2, True)
    state = controller.state()
    assert state["awake"] is True
    assert state["activeApp"] == "reachy-homebrain-app"
    assert state["speechDirection"] == pytest.approx(90.0)
    assert state["speechDetected"] is True


@pytest.mark.parametrize("failure", ["stale", "backend", "daemon"])
def test_motor_fault_inhibits_autonomy_and_cancels_without_replaying_pose(controller, robot, failure):
    backend = SimpleNamespace(motor_control_mode="enabled", ready=True, last_alive=10, error=None)
    status = SimpleNamespace(backend_status=backend, error=None)
    robot.client.get_status = lambda *, wait: status
    robot.set_target = lambda **target: robot._record("pose", target)
    robot.set_target_head_pose = lambda pose: robot._record("restore_head", pose)
    robot.get_current_head_pose = lambda: np.eye(4)
    controller.tracking.request("explicit", 1)
    controller.apply_operational_settings({"idleMotionEnabled": True})
    assert controller.check_motion_health() is None
    controller._backend_progress -= 6
    backend.last_alive += 1
    assert controller.check_motion_health() is None
    idle, _ = controller.begin_conversation_motion()
    speech, _ = controller.begin_conversation_motion()
    assert not controller.set_conversation_motion(idle, None, (1, 1))
    assert controller.set_conversation_motion(speech, None, (1, 1))
    robot.calls.clear()
    if failure == "backend":
        backend.error = "fault"
    elif failure == "daemon":
        status.error = "fault"
    else:
        controller._backend_progress -= 6
    assert controller.check_motion_health()
    controller.end_conversation_motion(speech)
    assert not controller.tracking.active and not controller.idle_motion_enabled
    assert ("disable_wobbling", None) in robot.calls
    assert ("cancel_move", None) in robot.calls
    assert ("stop_head_tracking", None) in robot.calls
    assert ("stop_playing", None) not in robot.media.calls
    backend.last_alive += 1
    status.error = backend.error = None
    assert controller.check_motion_health()
    controller.configure_privacy(
        camera_enabled=True, speech_direction_enabled=True, face_tracking_default=True
    )
    controller.apply_operational_settings({"idleMotionEnabled": True})
    assert not controller.tracking.active and not controller.idle_motion_enabled
    assert not controller.begin_conversation_motion()
    for action in ("wake", "look", "start_face_tracking"):
        assert controller.execute_message(command(action, action))["status"] == "rejected"
    controller.apply_safe_policy("sleep")
    unexpected = {"restore_head", "goto_sleep", "enable_motors", "goto_target"}
    assert not any(name in unexpected for name, _ in robot.calls)
    assert controller.execute_message(command("stop", "stop"))["success"]


@pytest.mark.parametrize(("action", "parameters"), [
    ("neutral", {}),
    ("set_antennas", {"position": "neutral"}),
    ("play_emotion", {"emotion": "neutral"}),
    *(("play_move", {"move": name}) for name in sorted(RobotController.MOVES)),
])
def test_neutral_and_move_endpoints_use_sdk_offset(controller, robot, action, parameters):
    assert controller.execute_message(command("antenna-offset", action, parameters))["success"]
    targets = [value["antennas"] for name, value in robot.calls if name == "goto_target"]
    assert np.rad2deg(targets[-1]).tolist() == pytest.approx([-10.0, 10.0], abs=0.01)
    assert all(np.all(np.abs(angles) > 0) for angles in targets)


def test_idle_ignores_near_vertical_jitter_but_preserves_other_joint(controller, robot):
    backend = SimpleNamespace(motor_control_mode="enabled", ready=True)
    robot.client.get_status = lambda *, wait: SimpleNamespace(backend_status=backend)
    controller.idle_motion_enabled = True
    for right in (-0.4, 0, 0.3):
        robot.get_present_antenna_joint_positions = lambda value=right: np.deg2rad([value, 17.0])
        token, rest = controller.begin_conversation_motion()
        assert np.rad2deg(rest).tolist() == pytest.approx([-10, 17])
        controller.end_conversation_motion(token)
