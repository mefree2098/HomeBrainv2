"""Wake-activated voice runtime using the stock Reachy Mini SDK."""

import asyncio
import logging
import math
import time
import wave
from contextlib import ExitStack
from datetime import datetime
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import aiohttp
import numpy as np
from dotenv import load_dotenv
from reachy_mini_conversation_app import app_lifecycle
from reachy_mini_conversation_app.config import (
    USER_PERSONALITIES_DIRNAME,
    refresh_runtime_config_from_env,
    set_custom_profile,
    set_instance_path,
)
from reachy_mini_conversation_app.console import LocalStream
from reachy_mini_conversation_app.main import resolve_instance_path
from reachy_mini_conversation_app.moves import MovementManager
from reachy_mini_conversation_app.settings_store import load_settings_into_runtime
from reachy_mini_conversation_app.startup_settings import load_startup_settings_into_runtime
from reachy_mini_conversation_app.tools.core_tools import ToolDependencies

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.client import HomeBrainClient

from .biometrics import BiometricModels, pack_vector
from .call import LocalCall
from .gestures import HeadGesture
from .household import (
    CAPTURE_SECONDS,
    CODE_CAPTURE_SECONDS,
    ENROLLMENT_SAMPLE_SECONDS,
    FollowUpAudio,
    HouseholdCaptureError,
    IdentityCapture,
    household_request,
    local_phrase,
    run_household_turn,
)
from .requests import invoke_tool
from .speech import MAX_GREETING_SAMPLES, SAMPLE_RATE, SPEECH_TIMEOUT_SECONDS, WakeSpeechHandler, reply_frames
from .wake import (
    COMMAND_PRE_ROLL_BYTES,
    MODEL_NAME,
    PCM_BYTES_PER_SECOND,
    Interruption,
    SleepCommandListener,
    WakeCandidate,
    WakeCheck,
    WakeVerifier,
)

LOGGER = logging.getLogger(__name__)
ECHO_TAIL_SECONDS = 0.30
FOLLOW_UP_SECONDS = 6.0
HOUSEHOLD_FOLLOW_UP_SECONDS = 20.0
MAX_CHIME_WAIT_BYTES = int(0.25 * PCM_BYTES_PER_SECOND)
TRANSCRIPTION_FRAME_BYTES = int(0.08 * PCM_BYTES_PER_SECOND)
TRANSCRIPTION_END_SILENCE = bytes(int(0.65 * PCM_BYTES_PER_SECOND))
SPEECH_FRAME_BYTES = PCM_BYTES_PER_SECOND // 50
MIN_COMMAND_VOICE_FRAMES = 8
COMMAND_PAUSE_FRAMES = 32
STOCK_REPLY_START_TIMEOUT_SECONDS = 12
REPLY_TIMEOUT_SECONDS = 135
MOTION_INTERVAL = 0.05
ANTENNA_STEP = math.radians(3.0)
THINKING_CYCLE_SECONDS = 2.4


def ready_chime() -> np.ndarray:
    duration = 0.18
    seconds = np.arange(round(duration * SAMPLE_RATE)) / SAMPLE_RATE
    envelope = np.minimum(np.minimum(seconds / 0.008, (duration - seconds) / 0.034), 1.0)
    phase = 2 * np.pi * (820 * seconds + 1050 * seconds**2)
    return (0.64 * envelope * np.sin(phase)).astype(np.float32)


def sleep_snore() -> np.ndarray:
    """A single two-second breath with a fluttering inhale and a soft whistled exhale."""
    t = np.arange(2 * SAMPLE_RATE) / SAMPLE_RATE
    inhale = np.sin(np.pi * np.clip(t / 1.15, 0, 1)) ** 1.5
    exhale = np.sin(np.pi * np.clip((t - 1.15) / 0.85, 0, 1)) ** 2
    phase = 2 * np.pi * np.cumsum(125 + 34 * inhale + 4 * np.sin(31 * t)) / SAMPLE_RATE
    flutter = 0.65 + 0.35 * np.sin(2 * np.pi * (23 * t + 5 * t**2))
    rumble = flutter * (np.sin(phase) + 0.55 * np.sin(2 * phase) + 0.32 * np.sin(3 * phase))
    breath = np.convolve(np.random.default_rng(7).normal(size=t.size), np.ones(12) / 12, mode="same")
    whistle = np.sin(2 * np.pi * (880 * t - 76 * t**2))
    return (0.19 * inhale * (rumble + breath) + 0.09 * exhale * (whistle + breath)).astype(np.float32)


def write_cue(path: Path, samples: np.ndarray) -> None:
    pcm = np.rint(np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(SAMPLE_RATE)
        sound.writeframes(pcm.tobytes())


class WakeConversationClient(HomeBrainClient):
    def __init__(self, *args, instance_path: str, verifier_path: Path, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        if self.controller.restore_sleep_if_parked():
            LOGGER.info("Restored sleep mode from the robot's parked head and disabled motors")
        # A companion restart is not permission to energize motors or replay a wake pose.
        # The daemon can outlive a crashed companion and retain its tracking and audio offsets.
        for method in ("stop_head_tracking", "disable_wobbling"):
            reset = getattr(self.robot, method, None)
            if callable(reset):
                reset()
        self.verifier_path = verifier_path
        self.verifier: WakeVerifier | None = None
        self.handler = WakeSpeechHandler(
            ToolDependencies(
                self.robot, MovementManager(current_robot=self.robot), instance_path=instance_path
            ),
            instance_path=instance_path,
        )
        self.handler.deps.homebrain_config = self.config
        self.personality = {}
        self.call: LocalCall | None = None
        self.call_task = None
        self.calls_enabled = False
        self.mirror = None
        self.ambient_busy = False
        self.identity_models: BiometricModels | None = None
        self.identity_capture: IdentityCapture | None = None
        self.private_capture: IdentityCapture | None = None
        self.handler.household_enabled = self._household_allowed
        self.handler.household_turn = self._household_turn
        self.handler.identity_evidence = self._take_identity_evidence
        self.stream = LocalStream(self.handler, self.robot, instance_path=instance_path)
        self.capture_deadline = 0.0
        self.reply_deadline = 0.0
        self.reply_start_deadline = 0.0
        self.rearm_at = 0.0
        self.confirmation: asyncio.Task[WakeCheck] | None = None
        self.interruption: asyncio.Task[Interruption | None] | None = None
        self.stop_confirmation: asyncio.Task[bool] | None = None
        self.transcription_restart: asyncio.Task[None] | None = None
        self.wake_candidate: WakeCandidate | None = None
        self.sleep_command: SleepCommandListener | None = None
        self.follow_up: tuple[str, float] | None = None
        self.follow_up_audio = FollowUpAudio()
        self.follow_up_voice: str | None = None
        command_bytes = round(self.config.command_audio_max_s * SAMPLE_RATE) * 2
        self.following_audio = PcmRingBuffer(command_bytes)
        self.transcription_buffer = PcmRingBuffer(
            command_bytes + COMMAND_PRE_ROLL_BYTES + len(TRANSCRIPTION_END_SILENCE)
        )
        self.wake_command_audio = PcmRingBuffer(command_bytes)
        self.wake_command_preroll: bytes | None = None
        self.command_level_buffer = bytearray()
        self.command_threshold = 0.0
        self.command_voice_frames = 0
        self.command_quiet_frames = 0
        self.capture_flushed = False
        self.capture_reported = False
        self.wake_monitor_reported = False
        self.ready_chime_file: str | None = None
        self.snore_file: str | None = None
        self.sleep_transition = asyncio.Lock()

    async def _audio_loop(self, stop_event: Event) -> None:
        await self.authenticated.wait()
        if self.verifier is None:
            try:
                self.verifier = await asyncio.to_thread(WakeVerifier, self.verifier_path)
            except (ImportError, OSError, RuntimeError) as error:
                LOGGER.error("Wake verification unavailable: %s", error)
        self.robot.media.start_playing()
        with ExitStack() as cue_files:
            try:
                directory = cue_files.enter_context(TemporaryDirectory(prefix="reachy-ready-chime-"))
                path = Path(directory) / "ready.wav"
                write_cue(path, ready_chime())
                snore = Path(directory) / "snore.wav"
                write_cue(snore, sleep_snore())
            except OSError:
                LOGGER.warning("Reachy could not prepare the wake sound file. Using the audio stream.")
            else:
                self.ready_chime_file = str(path)
                self.snore_file = str(snore)
            warmup = asyncio.create_task(self._load_identity_models(), name="reachy-household-models")
            try:
                await self._run_voice_audio(stop_event)
            finally:
                self.ready_chime_file = None
                self.snore_file = None
                warmup.cancel()
                await asyncio.gather(warmup, return_exceptions=True)

    def capability_ids(self) -> list[str]:
        capabilities = super().capability_ids()
        if self.verifier is not None and "camera" in capabilities and "audio_output" in capabilities:
            capabilities.append("local_call")
        if self.verifier is not None and self.identity_models is not None:
            capabilities.append("household_identity")
        return capabilities

    async def _load_identity_models(self) -> None:
        if not callable(getattr(self.robot.media, "get_frame", None)) or self.verifier is None:
            return
        while self.authenticated.is_set() and self.identity_models is None:
            try:
                self.identity_models = await asyncio.to_thread(
                    BiometricModels, self.verifier_path.parent / "identity-models"
                )
            except Exception as error:
                LOGGER.warning("Reachy identity models unavailable: %s", type(error).__name__)
                await asyncio.sleep(90)
        if self.authenticated.is_set() and self.identity_models is not None:
            LOGGER.info("Reachy household face and speaker models are ready")
            await self.send_capabilities()

    def _household_allowed(self) -> bool:
        return (
            self._accept_wake()
            and not self.controller.sleeping
            and self._privacy["identityEnabled"]
            and self.identity_models is not None
        )

    def _identity_frame(self):
        if self._privacy["cameraEnabled"] and self._household_allowed():
            return self.robot.media.get_frame()
        return None

    def _identity_sample(
        self, *, digits: bool = False, duration: float = CAPTURE_SECONDS
    ) -> IdentityCapture | None:
        if self._household_allowed() and self.identity_models is not None:
            frame = self._identity_frame if self._privacy["cameraEnabled"] and not digits else None
            return IdentityCapture(self.identity_models, frame, self._household_allowed, duration=duration)
        return None

    async def _take_identity_evidence(self) -> dict | None:
        sample, self.identity_capture = self.identity_capture, None
        if sample is None:
            return None
        try:
            return await sample.finish()
        except (RuntimeError, ValueError, OSError):
            LOGGER.warning("Reachy could not calculate identity for this turn")
            return None

    async def _capture_household_reply(
        self, prompt: str, wake_word: str, kind: str | None
    ) -> tuple[str, dict | None]:
        self.handler.reply_started_at = None
        await self.handler._receive_reply(prompt, wake_word)
        if self.handler.reply_started_at is None:
            raise HouseholdCaptureError("I could not play the verification prompt. Start the request again.")
        async with asyncio.timeout(12):
            while (
                self.handler.playback_pending_frames
                or time.monotonic() < self.handler.playback_until + ECHO_TAIL_SECONDS
            ):
                await asyncio.sleep(0.05)
        digits = kind == "enrollment_code"
        duration = {
            "enrollment_code": CODE_CAPTURE_SECONDS, "enrollment_sample": ENROLLMENT_SAMPLE_SECONDS,
        }.get(kind, CAPTURE_SECONDS)
        sample = self._identity_sample(digits=digits, duration=duration)
        if sample is None or self.verifier is None:
            raise HouseholdCaptureError("Household recognition became unavailable.")
        await asyncio.to_thread(self._play_ready_chime)
        await asyncio.sleep(0.18)
        self.private_capture = sample
        try:
            await asyncio.sleep(duration)
            pcm = sample.pcm.snapshot()
            evidence = None if digits else await sample.finish()
            said = await asyncio.to_thread(local_phrase, self.verifier, pcm, digits=digits)
        finally:
            self.private_capture = None
            sample.clear()
        if not self._household_allowed():
            raise HouseholdCaptureError("Household recognition became unavailable.")
        return said, evidence

    async def _household_turn(self, text: str, wake_word: str) -> str:
        if not self._household_allowed():
            return "Household recognition is unavailable. Check Household profiles in HomeBrain."
        if not self.config.http_base_url.startswith("https://"):
            return "I need a secure HomeBrain connection for household recognition."
        timeout = aiohttp.ClientTimeout(total=10, connect=4)
        try:
            evidence = await self._take_identity_evidence()
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async def submit(payload: dict) -> dict:
                    return await household_request(session, self.config, {"wakeWord": wake_word, **payload})

                async def capture_reply(prompt: str, kind: str | None) -> tuple[str, dict | None]:
                    return await self._capture_household_reply(prompt, wake_word, kind)

                return await run_household_turn(submit, capture_reply, text, evidence)
        except HouseholdCaptureError as error:
            return str(error)
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError, RuntimeError) as error:
            LOGGER.warning("Reachy household request failed: %s", type(error).__name__)
            return "I could not complete the household request. Please start again."

    async def _run_voice_audio(self, stop_event: Event) -> None:
        tasks = [
            asyncio.create_task(self._transcription_loop()),
            asyncio.create_task(self.stream.play_loop()),
            asyncio.create_task(self._animate_conversation()),
            asyncio.create_task(self._motion_watchdog()),
            asyncio.create_task(self._ambient_loop()),
            asyncio.create_task(self._mirror_loop()),
            asyncio.create_task(super()._audio_loop(stop_event)),
        ]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            self.handler.end_turn()
            self._clear_wake_history()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if self.transcription_restart is not None:
                self.transcription_restart.cancel()
                await asyncio.gather(self.transcription_restart, return_exceptions=True)
            await self.handler.shutdown()
            self.robot.media.stop_playing()

    def _end_call(self):
        if self.call is not None:
            self.call = None
            self.call_task.cancel()
            self._invalidate_voice_turn()

    async def handle_message(self, message: dict) -> None:
        if message.get("type") == "call_invite":
            ticket = message.get("ticket")
            if (
                isinstance(ticket, str) and len(ticket) == 36 and self.calls_enabled
                and self.config.http_base_url.startswith("https://") and self._accept_wake()
                and self._privacy["cameraEnabled"] and self._privacy["snapshotEnabled"]
                and self.verifier and self.call is None and not self.controller.sleeping
                and not self.handler.reply_wake_word and not self.handler.playback_pending_frames
                and not self.ambient_busy and not self._tts_lock.locked()
                and time.monotonic() > max(self.rearm_at, self.handler.playback_until)
            ):
                self._invalidate_voice_turn()
                self.call = LocalCall(self, ticket, ready_chime())
                self.call_task = asyncio.create_task(self.call.run(), name="reachy-local-call")
                self._message_tasks.add(self.call_task)
                self.call_task.add_done_callback(self._message_task_done)
            return
        if self.call is not None and message.get("type") in {"tts_response", "command_processing"}:
            return
        await super().handle_message(message)

    async def _apply_robot_config(self, settings) -> None:
        self.calls_enabled = False
        self.personality = {}
        await super()._apply_robot_config(settings)
        self.calls_enabled = isinstance(settings, dict) and settings.get("callsEnabled") is True
        if isinstance(settings, dict) and isinstance(settings.get("personality"), dict):
            self.personality = settings["personality"]

    @staticmethod
    def _quiet(p: dict) -> bool:
        start, end = p["quietStart"], p["quietEnd"]
        try:
            hour = datetime.now(ZoneInfo(p["timezone"]) if p.get("timezone") else None).hour
        except (ZoneInfoNotFoundError, ValueError):
            return True
        return start <= hour < end if start <= end else hour >= start or hour < end

    def _quiet_voice(self) -> bool:
        return bool(self.personality.get("enabled")) and self._quiet(self.personality)

    def _between_interactions(self, p: dict) -> bool:
        if p is not self.personality or not p.get("enabled") or not self._accept_wake():
            return False
        return (
            self.call is None and not self._quiet(p) and self.mirror is None
            and not self.controller.sleeping and not self._tts_lock.locked()
            and self.handler.reply_wake_word is None and self.follow_up is None
            and not self.handler.playback_pending_frames
            and time.monotonic() > max(self.rearm_at, self.handler.playback_until + ECHO_TAIL_SECONDS)
        )

    def _available(self, p: dict) -> bool:
        return self._between_interactions(p) and self.wake_candidate is None and self.confirmation is None

    def _watching(self, p: dict) -> bool:
        return bool(
            self.call is None and p is self.personality and p.get("enabled") and p.get("mirror")
            and self.authenticated.is_set() and not self._privacy_transition and not self._privacy_fault
            and not self._update_quiescing and not self.sleep_transition.locked()
            and self._privacy["cameraEnabled"] and self._privacy["presenceDetectionEnabled"]
            and self.presence and self.presence.enabled and self.presence.state.present
            and self.controller.idle_motion_enabled and not self.controller.sleeping
            and self.identity_models and not self.ambient_busy and not self._tts_lock.locked()
            and not self.handler.household_active and not self.handler.command_ready
            and not self.handler.playback_pending_frames and time.monotonic() > self.handler.playback_until
        )

    def _watch_pose(self, p: dict):
        if self._watching(p):
            frame = self.robot.media.get_frame()
            if frame is not None and self._watching(p):
                return self.identity_models.head_pose(frame)
        return None

    async def _mirror_loop(self) -> None:
        detector = HeadGesture()
        while True:
            await asyncio.sleep(0.1)
            p = self.personality
            if not self._watching(p) or self._quiet(p):
                detector.samples.clear()
                continue
            state = self.presence.state
            try:
                pose = await asyncio.to_thread(self._watch_pose, p)
            except Exception as error:
                LOGGER.debug("Gesture observation unavailable: %s", type(error).__name__)
                detector.samples.clear()
                await asyncio.sleep(2)
                continue
            if not self._watching(p) or self.presence.state is not state:
                detector.samples.clear()
                continue
            motion = detector.observe(time.monotonic(), pose)
            if motion:
                self.mirror = (motion, time.monotonic(), p, state)
                try:
                    await asyncio.sleep(1.1)
                finally:
                    self.mirror = None
                await asyncio.sleep(3)

    async def _motion_watchdog(self) -> None:
        reported = False
        while True:
            fault = await asyncio.to_thread(self.controller.check_motion_health)
            if fault and not reported:
                LOGGER.error("Reachy motion inhibited: %s", fault)
                await self.emit_event("error", {"component": "motion", "message": fault})
                reported = True
            await asyncio.sleep(1)

    async def _ambient_loop(self) -> None:
        last_idle = time.monotonic()
        retry_at = 0.0
        arrival = None
        index = 0
        while True:
            await asyncio.sleep(1)
            now = time.monotonic()
            p = self.personality
            state = self.presence.state if self.presence and self.presence.enabled else None
            fresh = state and state.present and state.changed_at != arrival
            if fresh:
                arrival = state.changed_at
            if not self._between_interactions(p):
                last_idle = now
                continue
            if not self.controller.idle_motion_enabled or not p.get("idle"):
                last_idle = now
            # A speculative speech check can happen many times in one idle interval.
            # Defer starting motion but keep the deadline unless an interaction actually starts.
            if self.wake_candidate is not None or self.confirmation is not None:
                continue
            if fresh and p.get("greetings") and now - arrival < 4:
                try:
                    self.ambient_busy = True
                    async with asyncio.timeout(10):
                        if await self._greet_arrival(p, state):
                            last_idle = time.monotonic()
                except Exception as error:
                    LOGGER.warning("Arrival greeting skipped: %s", type(error).__name__)
                finally:
                    self.ambient_busy = False
            elif p.get("idle") and now >= retry_at and now - last_idle >= p["idleSeconds"]:
                self.ambient_busy = True
                try:
                    completed = await self._idle_gesture(p, index)
                finally:
                    self.ambient_busy = False
                if completed:
                    LOGGER.info("Idle gesture %d completed", index % 4)
                    last_idle = time.monotonic()
                    index += 1
                else:
                    if now >= retry_at + 30:
                        LOGGER.info("Idle gesture deferred or interrupted")
                    retry_at = time.monotonic() + 5

    async def _greet_arrival(self, p: dict, state) -> bool:
        epoch = self.handler.playback_epoch

        def current():
            return (
                self._available(p) and self._household_allowed() and self._privacy["cameraEnabled"]
                and self._privacy["presenceDetectionEnabled"] and self.presence.enabled
                and self.presence.state is state and self.handler.playback_epoch == epoch
            )

        if not self.config.http_base_url.startswith("https://") or not current():
            return False
        frame = await asyncio.to_thread(self._identity_frame)
        if frame is None or not current():
            return False
        face, multiple = await asyncio.to_thread(self.identity_models.face, frame)
        if multiple or face is None or not current():
            return False
        evidence = {"version": 1, "face": pack_vector(face.vector), "pitch": face.pitch}
        url = f"{self.config.http_base_url}/api/reachy-mini/{self.config.device_id}/household/greeting"
        async with aiohttp.ClientSession() as session:
            result = await invoke_tool(session, url, self.config.auth_headers(), {"evidence": evidence})
        greeting = result.get("greeting")
        if not greeting or not current():
            return False
        frames = []
        samples = 0
        async for frame in reply_frames(greeting["text"], greeting["wakeWord"], self.config):
            samples += frame.size
            if samples > MAX_GREETING_SAMPLES or not current():
                return False
            frames.append(frame)
        if samples and current():
            await self.handler.output_queue.put_reply(np.concatenate(frames))
            return True
        return False

    async def _idle_gesture(self, p: dict, index: int) -> bool:
        gesture = await asyncio.to_thread(self.controller.begin_conversation_motion)
        if gesture is None:
            return False
        token, rest = gesture
        scale = p["expressiveness"] / 100
        try:
            for step in range(41):
                if not self._between_interactions(p):
                    return False
                phase = math.pi * step / 40
                lift = scale * math.sin(phase) ** 2
                roll, pitch, right, left = (
                    (4, 1, 3, 14), (0, -4, -12, 12), (-3, 2, 12, -4),
                    (0, 1, 10 * math.sin(4 * phase), 10 * math.sin(4 * phase)),
                )[index % 4]
                antennas = np.clip(rest + np.deg2rad([right, left]) * lift, -math.pi / 2, math.pi / 2)
                if not await asyncio.to_thread(
                    self.controller.set_conversation_motion, token, antennas, (roll * lift, pitch * lift)
                ):
                    return False
                if step < 40:
                    await asyncio.sleep(MOTION_INTERVAL)
            return True
        finally:
            await asyncio.to_thread(self.controller.end_conversation_motion, token)

    async def _animate_conversation(self) -> None:
        gesture = None
        was_active = False
        try:
            while True:
                await asyncio.sleep(MOTION_INTERVAL)
                active = self.handler.reply_wake_word is not None and not self.handler.household_active
                mirror = self.mirror
                if mirror and (not self._watching(mirror[2]) or mirror[3] is not self.presence.state):
                    self.mirror = mirror = None
                active = active or mirror is not None
                if active and not was_active and gesture is None:
                    gesture = await asyncio.to_thread(self.controller.begin_conversation_motion)
                    if gesture is not None:
                        token, rest = gesture
                        position = rest
                        thinking_since = None
                was_active = active
                if gesture is None:
                    continue

                now = time.monotonic()
                speaking = self.handler.playback_pending_frames > 0 or now < self.handler.playback_until
                thinking = active and self.handler.command_ready and not speaking
                was_thinking = thinking_since is not None
                head_offset = None
                # The SDK expects antenna angles in right, left order.
                if not active:
                    target = rest
                elif speaking:
                    sway = 9.0 * math.sin(5.0 * now)
                    target = rest + np.deg2rad([-12 + sway, 12 + 0.7 * sway])
                elif thinking:
                    if thinking_since is None:
                        thinking_since = now
                    phase = math.tau * (now - thinking_since) / THINKING_CYCLE_SECONDS
                    sway = math.sin(phase)
                    target = rest + np.deg2rad([3 + 7 * sway, 17 + 6 * math.sin(phase - 0.8)])
                    head_offset = (0.9 * (1 - math.cos(phase)), 4.0 * sway)
                else:
                    target = rest + np.deg2rad([20, -20])
                p = self.personality
                if speaking and active and p.get("enabled"):
                    mood = getattr(self.handler, "expression", "neutral")
                    if not p["expressive"] or mood == "still":
                        target = rest
                    else:
                        scale = p["expressiveness"] / 100
                        beat = math.sin((3 + p["energy"] / 25) * now)
                        roll, pitch, spread = {
                            "happy": (2 * beat, 3 * beat, 19),
                            "sad": (1, 4 + beat, -9),
                            "curious": (5, -2 + beat, 10),
                        }.get(mood, (beat, 2 * beat, 8))
                        head_offset = (roll * scale, pitch * scale)
                        target = rest + scale * np.deg2rad([-spread + 6 * beat, spread + 6 * beat])
                if mirror:
                    phase = min(1.0, now - mirror[1])
                    wave = math.sin(math.tau * phase) * math.sin(math.pi * phase)
                    head_offset = (0, 12 * wave, 0) if mirror[0] == "nod" else (0, 0, 16 * wave)
                    target = rest
                if not thinking:
                    thinking_since = None

                change = np.clip(target, -math.pi / 2, math.pi / 2) - position
                antennas = None
                if np.max(np.abs(change)) >= math.radians(0.25):
                    position = position + np.clip(change, -ANTENNA_STEP, ANTENNA_STEP)
                    antennas = position
                if antennas is not None or thinking or was_thinking or head_offset is not None:
                    updated = await asyncio.to_thread(
                        self.controller.set_conversation_motion, token, antennas, head_offset,
                    )
                    if updated:
                        continue
                elif active:
                    continue
                await asyncio.to_thread(self.controller.end_conversation_motion, token)
                gesture = None
        finally:
            if gesture is not None:
                await asyncio.to_thread(self.controller.end_conversation_motion, gesture[0])

    async def _transcription_loop(self) -> None:
        while True:
            try:
                await self.handler.start_up()
            except Exception as error:
                LOGGER.warning("Reachy transcription disconnected: %s", type(error).__name__)
            finally:
                self.handler.end_turn()
                # Reconnecting the conversation provider must not erase a local
                # wake phrase in progress. Privacy transitions still reset it.
                if not self.controller.sleeping:
                    self._clear_wake_history()
            await asyncio.sleep(2)

    def _disable_software_privacy(self) -> None:
        self._end_call()
        self._invalidate_voice_turn()
        super()._disable_software_privacy()

    def _invalidate_voice_turn(self) -> None:
        # The stock player checks this epoch between chunks, even within a single greeting.
        self.handler.end_turn()
        self.handler.playback_epoch += 1
        self.handler.playback_pending_frames = 0
        self.handler.playback_until = 0.0
        self.rearm_at = time.monotonic() + ECHO_TAIL_SECONDS
        self._clear_wake_history()

    def _clear_wake_history(self) -> None:
        for sample in (self.identity_capture, self.private_capture):
            if sample is not None:
                sample.clear()
        self.identity_capture = None
        self.private_capture = None
        if self.confirmation is not None:
            self.confirmation.cancel()
            self.confirmation = None
        if self.interruption is not None:
            self.interruption.cancel()
            self.interruption = None
        if self.stop_confirmation is not None:
            self.stop_confirmation.cancel()
            self.stop_confirmation = None
        self.following_audio.clear()
        self.transcription_buffer.clear()
        self.wake_command_audio.clear()
        self.wake_command_preroll = None
        self.command_level_buffer.clear()
        self.sleep_command = None
        self.wake_candidate = None
        self.follow_up = None
        self.follow_up_voice = None
        self.follow_up_audio.clear()
        if self.verifier is not None:
            self.verifier.reset()

    def _reset_microphone_audio(self) -> None:
        super()._reset_microphone_audio()
        self._clear_wake_history()
        self.wake_monitor_reported = False
        if self.wake_word is not None and self._accept_wake():
            self.wake_word.resume()

    def _accept_wake(self) -> bool:
        return (
            self.authenticated.is_set()
            and not self._update_quiescing
            and not self.sleep_transition.locked()
            and not self._privacy_transition
            and self._privacy_fault is None
            and self._privacy["microphoneEnabled"]
            and self._privacy["wakeWordEnabled"]
            and self._wake_config_pending is None
        )

    def _report_local_wake(self, component: str, reason: str) -> None:
        # Only send the verification path, never audio or recognized text.
        task = asyncio.create_task(self.emit_event("voice_session_started", {
            "component": component, "message": reason,
        }), name="reachy-local-wake-event")
        self._message_tasks.add(task)
        task.add_done_callback(self._message_task_done)

    def _request_voice_motion(self, action: str, phrase: str) -> None:
        message = {"type": "robot_command", "commandId": str(uuid4()), "action": action}
        self._admit_robot_command(message)
        generation = self._audio_recording_generation

        def still_current() -> bool:
            return (
                self._accept_wake() and generation == self._audio_recording_generation
                and message["_homebrainArrivalEpoch"] == self.controller.admit_arrival(stop=False)
            )

        async def run() -> None:
            if not still_current():
                return
            awake = asyncio.Event()
            greeting = None
            if action == "wake":
                greeting = asyncio.create_task(
                    self.handler.queue_wake_greeting(phrase, awake, still_current),
                    name="reachy-wake-greeting",
                )
            try:
                result = await self._execute_robot_command(message, action)
                if (
                    greeting is not None and result.get("success")
                    and still_current() and not self.controller.sleeping
                ):
                    self.stats["wakeWordsDetected"] += 1
                    self.command_threshold = self.verifier.command_threshold()
                    self.capture_reported = True
                    self.reply_deadline = time.monotonic() + REPLY_TIMEOUT_SECONDS
                    self.handler.greet_after_wake(phrase, greeting)
                    awake.set()
            finally:
                # After a successful wake the normal turn owns cancellation (stop, privacy, sleep).
                if greeting is not None and not awake.is_set():
                    greeting.cancel()
                    await asyncio.gather(greeting, return_exceptions=True)
            LOGGER.info("Voice %s command %s", action, result.get("status"))
            await self._report_robot_command(result, local=True)

        task = asyncio.create_task(run(), name=f"reachy-voice-{action}")
        self._message_tasks.add(task)
        task.add_done_callback(self._message_task_done)

    async def _execute_robot_command(self, message: dict, action: str) -> dict:
        if action in {"stop", "sleep", "wake", "release_app"}:
            self._end_call()
        if action == "stop":
            self._invalidate_voice_turn()
        if action not in {"sleep", "wake"}:
            return await super()._execute_robot_command(message, action)
        if "_homebrainArrivalEpoch" not in message:
            self._admit_robot_command(message)
        async with self.sleep_transition:
            active = self.handler.reply_wake_word is not None
            if not active and (self.handler.playback_pending_frames or time.monotonic() < getattr(
                self.handler, "playback_until", 0
            )):
                self._invalidate_voice_turn()
            self.handler.end_turn()
            self._clear_wake_history()
            if active:
                await self.stream.clear_audio_queue()
                if action == "sleep":
                    # A local command can finish before the remote turn does.
                    self._restart_transcription()
            if action == "sleep":
                self.tts.invalidate()
            result = await super()._execute_robot_command(message, action)
            self._clear_wake_history()
            self.wake_monitor_reported = False
            self.rearm_at = time.monotonic() + ECHO_TAIL_SECONDS
            if (
                action == "sleep" and result.get("success") and not result.get("duplicate")
                and not result["details"].get("alreadySleeping")
                and message.get("_homebrainArrivalEpoch") == self.controller.admit_arrival(stop=False)
            ):
                try:
                    if self.snore_file:
                        self.robot.media.play_sound(self.snore_file)
                    else:
                        self.robot.media.push_audio_sample(sleep_snore())
                    self.rearm_at += 2.0
                    LOGGER.info("Queued two-second sleep snore")
                except (OSError, RuntimeError, ValueError):
                    LOGGER.warning("Reachy could not play the sleep sound")
            return result

    async def _on_pcm(self, pcm: bytes) -> None:
        if self.call is not None:
            self.call.ingest(pcm)
            return
        if self.verifier is None or self.wake_word is None or not self._accept_wake():
            return
        now = time.monotonic()
        if self._tts_lock.locked():
            self.rearm_at = now + ECHO_TAIL_SECONDS
            self._clear_wake_history()
            return
        if self.controller.sleeping:
            if now < self.rearm_at:
                return
            generation = self._audio_recording_generation
            epoch = self.controller.admit_arrival(stop=False)
            quiet = self._quiet_voice()
            phrase = await asyncio.to_thread(self.verifier.process_sleep, pcm, self.wake_word, quiet=quiet)
            if (
                not self.wake_monitor_reported and self.verifier.sleep_listener is not None
                and np.any(np.frombuffer(pcm, dtype="<i2"))
            ):
                LOGGER.info("Sleep listener is processing non-silent microphone audio locally")
                self.wake_monitor_reported = True
            if (
                phrase and self.controller.sleeping and self._accept_wake() and quiet == self._quiet_voice()
                and generation == self._audio_recording_generation
                and epoch == self.controller.admit_arrival(stop=False)
            ):
                listener = self.verifier.sleep_listener
                if listener is not None:
                    self._report_local_wake("sleep_listener", listener.reason)
                self._request_voice_motion("wake", phrase)
            return
        if not self.wake_monitor_reported and any(pcm):
            LOGGER.info("Local wake monitoring is receiving non-silent microphone audio")
            self.wake_monitor_reported = True
        if self.private_capture is not None:
            self.private_capture.feed(pcm)
            return
        if self.handler.reply_wake_word is not None:
            await self._continue_turn(pcm, now)
            return
        if (
            now < max(self.rearm_at, self.handler.playback_until + ECHO_TAIL_SECONDS)
            or self.handler.playback_pending_frames
        ):
            return
        if self.follow_up is not None and (now > self.follow_up[1] or self._quiet_voice()):
            self.follow_up = None
            self.follow_up_audio.clear()
        if self.follow_up is not None and self._household_allowed():
            phrase = self.follow_up[0]
            threshold = self.verifier.command_threshold()
            onset = self.follow_up_audio.voice_onset(
                pcm, lambda audio: np.count_nonzero(self.verifier.voiced_frames(audio, threshold)[-12:]) >= 8
            )
            if onset is not None:
                await self._start_turn(phrase, onset, acknowledged=False)
            return
        if self.wake_candidate is not None:
            self.following_audio.append_until_full(pcm)
            if self.confirmation is not None and self.confirmation.done():
                confirmed = self.confirmation.result()
                self.confirmation = None
                await self._finish_confirmation(confirmed, self.wake_candidate)
                if confirmed.phrase or self.handler.reply_wake_word is not None or not self._accept_wake():
                    return

        # Continue feeding the detector while confirmation runs. Its next
        # window needs the audio that followed an incomplete or rejected match.
        generation = self._audio_recording_generation
        candidate = await asyncio.to_thread(
            self.verifier.process, pcm, self.wake_word, allow_candidate=self.wake_candidate is None,
        )
        if generation != self._audio_recording_generation:
            self._clear_wake_history()
        elif candidate is not None and self.wake_candidate is None and self._accept_wake():
            if self.follow_up is not None and now <= self.follow_up[1]:
                self.follow_up_voice = self.follow_up[0]
            if candidate.trained or not self._quiet_voice():
                self._confirm_candidate(candidate)

    def _confirm_candidate(self, candidate: WakeCandidate) -> None:
        self.wake_candidate = candidate
        self.confirmation = asyncio.create_task(
            asyncio.to_thread(
                self.verifier.confirm, candidate.phrases, candidate.audio,
                trained=candidate.trained, complete=candidate.complete,
            )
        )

    async def _finish_confirmation(self, confirmed: WakeCheck, candidate: WakeCandidate) -> None:
        self.wake_candidate = None
        following_pcm = self.following_audio.snapshot()
        self.following_audio.clear()
        follow_up = self.follow_up_voice
        self.follow_up_voice = None
        if self._quiet_voice():
            if not candidate.trained:
                return
            follow_up = None
        if confirmed.phrase is not None:
            self._report_local_wake("awake_listener", "dual_name" if candidate.trained else "speech_name")
            await self._start_turn(
                confirmed.phrase, confirmed.trailing + following_pcm,
                acknowledged=True, greeting=confirmed.greeting,
            )
        elif follow_up is not None and candidate.complete and not confirmed.rejected_greeting:
            await self._start_turn(follow_up, candidate.audio + following_pcm, acknowledged=False)

    async def _start_turn(
        self, phrase: str, pcm: bytes, *, acknowledged: bool, greeting: bytes = b"",
    ) -> None:
        if not self._accept_wake() or self.controller.sleeping:
            return
        self.follow_up = None
        self.handler.begin_turn(phrase, follow_up=not acknowledged)
        self.identity_capture = self._identity_sample()
        self.command_threshold = self.verifier.command_threshold()
        self.verifier.reset()
        self.command_voice_frames = 0
        self.command_quiet_frames = 0
        self.capture_flushed = False
        self.capture_reported = False
        self.capture_deadline = time.monotonic() + self.config.command_audio_max_s
        self.reply_deadline = self.capture_deadline + REPLY_TIMEOUT_SECONDS
        if acknowledged:
            self.stats["wakeWordsDetected"] += 1
            LOGGER.info("Confirmed local wake phrase: %s", phrase)
            chime = asyncio.create_task(asyncio.to_thread(self._play_ready_chime), name="reachy-ready-chime")
            self._message_tasks.add(chime)
            chime.add_done_callback(self._message_task_done)
            # Decode the name and command together locally so the name cutoff
            # can't clip "go". Keep the provider's short pre-roll unchanged.
            self.wake_command_preroll = greeting[-COMMAND_PRE_ROLL_BYTES:]
            self.sleep_command = SleepCommandListener(self.verifier, phrase)
            if not await self._check_sleep_command(greeting + pcm):
                await self._start_wake_command(pcm)
        else:
            LOGGER.info("Continuing the conversation with %s", phrase)
            names = self.verifier.configured_phrases(self.wake_word) if self.wake_word is not None else ()
            self.handler.follow_up_names = names
            self.sleep_command = (
                SleepCommandListener(self.verifier, follow_up_phrases=names) if names else None
            )
            if not await self._check_sleep_command(pcm):
                await self._transcribe_pcm(pcm)

    def _play_ready_chime(self) -> None:
        sound_file = self.ready_chime_file
        if sound_file is not None:
            try:
                self.robot.media.play_sound(sound_file)
                LOGGER.info("Queued the ready chime through Reachy's sound player")
                return
            except (OSError, RuntimeError):
                LOGGER.warning("Reachy's sound player could not start the chime. Using the audio stream.")
        self.robot.media.push_audio_sample(ready_chime())
        LOGGER.info("Queued the ready chime through Reachy's audio stream")

    async def _start_wake_command(self, pcm: bytes) -> None:
        self.wake_command_audio.append_until_full(pcm)
        audio = self.wake_command_audio.snapshot()
        voiced = self.verifier.voiced_frames(audio, self.command_threshold)
        paused = len(voiced) >= 3 and not voiced[-3:].any()
        if paused and not voiced.any():
            self.wake_command_audio.clear()
            self.wake_command_audio.append(audio[-COMMAND_PRE_ROLL_BYTES:])
            self.wake_command_preroll = b""
            return
        command_started = np.count_nonzero(voiced[1:]) >= 10
        if not command_started and not paused and len(audio) < MAX_CHIME_WAIT_BYTES:
            return
        preroll = self.wake_command_preroll or b""
        self.wake_command_preroll = None
        self.wake_command_audio.clear()
        await self._transcribe_pcm((preroll if command_started or not paused else b"") + audio)

    async def _check_sleep_command(self, pcm: bytes) -> bool:
        listener = self.sleep_command
        if listener is None or listener.finished or not pcm:
            return False
        epoch = self.controller.admit_arrival(stop=False)
        matched = await asyncio.to_thread(listener.process, pcm)
        handler = self.handler
        if (
            listener is not self.sleep_command or not self._accept_wake() or self.controller.sleeping
            or handler.reply_wake_word is None or handler.command_ready or handler.stop_requested
            or epoch != self.controller.admit_arrival(stop=False)
        ):
            return True
        if matched and listener.phrase is not None:
            LOGGER.info("Confirmed go to sleep locally for %s", listener.phrase)
            handler.command_ready = handler.direct_request = True
            self._request_voice_motion("sleep", listener.phrase)
            return True
        return False

    async def _continue_turn(self, pcm: bytes, now: float) -> None:
        handler = self.handler
        if handler.stop_requested:
            await self._stop_reply()
            return
        if handler.sleep_requested:
            self._request_voice_motion("sleep", handler.reply_wake_word)
            return
        if handler.command_ready and not self.capture_reported:
            self.sleep_command = None
            self.verifier.reset()
            LOGGER.info("Transcription completed for %s", handler.reply_wake_word)
            self.capture_reported = True
            self.reply_start_deadline = now + STOCK_REPLY_START_TIMEOUT_SECONDS
        if handler.household_active:
            return
        if handler.command_ready and await self._listen_during_reply(pcm):
            return
        if not handler.command_ready and now < self.capture_deadline:
            # Keep listening locally while the provider finalizes a short command.
            if await self._check_sleep_command(pcm):
                return
            if self.capture_flushed:
                await self._transcribe_pcm(b"")
                return
            if self.wake_command_preroll is not None:
                await self._start_wake_command(pcm)
            else:
                await self._transcribe_pcm(pcm)
            if self.command_quiet_frames >= COMMAND_PAUSE_FRAMES:
                await self._finish_capture()
            return
        if not handler.command_ready and await self._finish_capture():
            return
        reply_started_at = handler.reply_started_at
        audio_deadline = (
            reply_started_at + SPEECH_TIMEOUT_SECONDS + 2
            if reply_started_at is not None else 0.0
        )
        reply_task = handler.reply_task
        finished_reply = reply_task is not None and reply_task.done()
        waiting_for_reply = (
            (handler.has_pending_tool_call or now < self.reply_start_deadline)
            if reply_task is None else not finished_reply
        )
        still_active = (
            waiting_for_reply or handler.playback_pending_frames or now < handler.playback_until
            or self.interruption is not None or self.stop_confirmation is not None
        )
        if handler.command_ready and still_active and now < max(self.reply_deadline, audio_deadline):
            return
        continuing_phrase = (
            handler.reply_wake_word if finished_reply and reply_started_at is not None else None
        )
        if self.capture_flushed and not handler.command_ready:
            LOGGER.info("Local speech capture produced no final transcript")
        handler.end_turn()
        self.rearm_at = max(now, handler.playback_until) + ECHO_TAIL_SECONDS
        self._clear_wake_history()
        if continuing_phrase is not None and not self._quiet_voice():
            window = HOUSEHOLD_FOLLOW_UP_SECONDS if self._household_allowed() else FOLLOW_UP_SECONDS
            self.follow_up = (continuing_phrase, self.rearm_at + window)
        if self.wake_word is not None:
            self.wake_word.resume()
        if not finished_reply:
            # Discard a partial utterance or late transcription before the next wake.
            await self.stream.clear_audio_queue()
            self._restart_transcription()

    async def _listen_during_reply(self, pcm: bytes) -> bool:
        if self.stop_confirmation is not None and self.stop_confirmation.done():
            stopped = self.stop_confirmation.result()
            self.stop_confirmation = None
            if stopped:
                return await self._apply_interruption(Interruption(b"", True), b"")
        if self.interruption is not None:
            self.following_audio.append_until_full(pcm)
            if self.interruption.done() and self.stop_confirmation is None:
                interruption = self.interruption.result()
                self.interruption = None
                following = self.following_audio.snapshot()
                self.following_audio.clear()
                if interruption is not None:
                    return await self._apply_interruption(interruption, following)
        candidate = self.verifier.interruption_candidate(
            pcm, self.command_threshold, allow_candidate=self.stop_confirmation is None,
        )
        if candidate is not None:
            # Keep checking for stop commands even while a general decode is busy.
            replies = tuple(self.handler.playback_texts)
            self.stop_confirmation = asyncio.create_task(
                asyncio.to_thread(
                    self.verifier.confirm_spoken_stop, candidate.audio, replies, candidate.complete,
                ),
                name="reachy-verify-spoken-stop",
            )
            if self.interruption is None:
                phrases = (
                    self.verifier.configured_phrases(self.wake_word) if self.wake_word is not None else ()
                )
                self.interruption = asyncio.create_task(
                    asyncio.to_thread(
                        self.verifier.confirm_interruption, candidate.audio, replies, candidate.complete,
                        phrases,
                    ),
                    name="reachy-verify-interruption",
                )
        return False

    async def _apply_interruption(self, interruption: Interruption, following: bytes) -> bool:
        phrase = self.handler.reply_wake_word
        await self._stop_reply(ending=interruption.stop)
        event = asyncio.create_task(
            self.emit_event("voice_session_completed", {
                "component": "local_interruption",
                "message": "stop" if interruption.stop else "new_command",
            }),
            name="reachy-interruption-event",
        )
        self._message_tasks.add(event)
        event.add_done_callback(self._message_task_done)
        wake = interruption.wake
        if interruption.stop:
            LOGGER.info("Stopped playback by voice command")
        elif wake is not None and wake.phrase is not None:
            await self._start_turn(
                wake.phrase, wake.trailing + following, acknowledged=True, greeting=wake.greeting,
            )
        elif phrase is not None:
            LOGGER.info("Accepted a spoken interruption for %s", phrase)
            await self._start_turn(phrase, interruption.audio + following, acknowledged=False)
        return True

    async def _stop_reply(self, *, ending: bool = True) -> None:
        self.handler.end_turn()
        self._clear_wake_history()
        await self.stream.clear_audio_queue()
        self.rearm_at = time.monotonic() + ECHO_TAIL_SECONDS
        if ending:
            LOGGER.info("Stopped listening by voice command")
        self._restart_transcription()

    def _restart_transcription(self) -> None:
        if self.transcription_restart is not None and not self.transcription_restart.done():
            return
        if self.handler.connection is not None:
            self.transcription_restart = asyncio.create_task(self.handler.restart_after_flush())

    def _transcription_ready(self) -> bool:
        if self.transcription_restart is not None:
            if not self.transcription_restart.done():
                return False
            self.transcription_restart.result()
            self.transcription_restart = None
        return self.handler.connection is not None

    async def _finish_capture(self) -> bool:
        if (
            self.handler.command_ready or self.capture_flushed or not self._transcription_ready()
            or self.command_voice_frames < MIN_COMMAND_VOICE_FRAMES
        ):
            return False
        self.capture_flushed = True
        LOGGER.info("Closing local capture after speech")
        await self._transcribe_pcm(TRANSCRIPTION_END_SILENCE)
        self.capture_deadline = time.monotonic() + 2.5
        return True

    def _measure_command_audio(self, pcm: bytes) -> None:
        self.command_level_buffer.extend(pcm)
        usable = len(self.command_level_buffer) // SPEECH_FRAME_BYTES * SPEECH_FRAME_BYTES
        if not usable:
            return
        audio = bytes(self.command_level_buffer[:usable])
        del self.command_level_buffer[:usable]
        voiced = self.verifier.voiced_frames(audio, self.command_threshold)
        voiced_indexes = np.flatnonzero(voiced)
        if len(voiced_indexes):
            self.command_voice_frames += len(voiced_indexes)
            self.command_quiet_frames = len(voiced) - int(voiced_indexes[-1]) - 1
        else:
            self.command_quiet_frames += len(voiced)
            if (
                self.command_voice_frames < MIN_COMMAND_VOICE_FRAMES
                and self.command_quiet_frames >= COMMAND_PAUSE_FRAMES
            ):
                self.command_voice_frames = 0

    async def _transcribe_pcm(self, pcm: bytes) -> None:
        handler = self.handler
        if not self._accept_wake() or handler.reply_wake_word is None or handler.command_ready:
            return
        if pcm and not self.capture_flushed:
            self._measure_command_audio(pcm)
            if self.identity_capture is not None:
                self.identity_capture.feed(pcm)
        self.transcription_buffer.append_until_full(pcm)
        if self._transcription_ready() and len(self.transcription_buffer):
            buffered = self.transcription_buffer.snapshot()
            self.transcription_buffer.clear()
            for start in range(0, len(buffered), TRANSCRIPTION_FRAME_BYTES):
                if not self._accept_wake() or handler.reply_wake_word is None or handler.command_ready:
                    break
                frame = buffered[start : start + TRANSCRIPTION_FRAME_BYTES]
                handler.receiving_command = True
                await handler.receive((SAMPLE_RATE, np.frombuffer(frame, dtype="<i2")))


def conversation_client(robot, config_path: Path, instance_root: Path) -> partial[WakeConversationClient]:
    if not LOGGER.hasHandlers():
        LOGGER.addHandler(logging.StreamHandler())
    LOGGER.setLevel(logging.INFO)
    instance_path = str(resolve_instance_path(instance_root))
    set_instance_path(instance_path)
    if load_dotenv(Path(instance_path) / ".env", override=True):
        refresh_runtime_config_from_env()
    load_startup_settings_into_runtime(instance_path)
    load_settings_into_runtime(instance_path)
    set_custom_profile(f"{USER_PERSONALITIES_DIRNAME}/homebrain")
    app_lifecycle.initialize_tools_with_default_fallback(instance_path, LOGGER)
    return partial(
        WakeConversationClient,
        instance_path=instance_path,
        verifier_path=config_path.parent / MODEL_NAME,
    )
