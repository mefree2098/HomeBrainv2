"""Always-ready HomeBrain app for the stock Reachy Mini SDK."""

import asyncio
import logging
import time
from functools import partial
from pathlib import Path
from threading import Event

import numpy as np
from dotenv import load_dotenv
from reachy_mini import ReachyMini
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

from reachy_homebrain.app import HomeBrainReachyApp, _default_config_path, run_companion
from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.client import HomeBrainClient

from .speech import SAMPLE_RATE, WakeSpeechHandler
from .wake import MODEL_NAME, WakeVerifier

LOGGER = logging.getLogger(__name__)
ECHO_TAIL_SECONDS = 0.6
REPLY_TIMEOUT_SECONDS = 135


def ready_chime() -> np.ndarray:
    duration = 0.16
    seconds = np.arange(round(duration * SAMPLE_RATE)) / SAMPLE_RATE
    envelope = np.minimum(np.minimum(seconds / 0.012, (duration - seconds) / 0.035), 1.0)
    phase = 2 * np.pi * (780 * seconds + 750 * seconds**2)
    return (0.48 * envelope * np.sin(phase)).astype(np.float32)


class WakeConversationClient(HomeBrainClient):
    def __init__(self, *args, instance_path: str, verifier_path: Path, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.verifier_path = verifier_path
        self.verifier: WakeVerifier | None = None
        self.handler = WakeSpeechHandler(
            ToolDependencies(
                self.robot, MovementManager(current_robot=self.robot), instance_path=instance_path
            ),
            instance_path=instance_path,
        )
        self.handler.deps.homebrain_config = self.config
        self.stream = LocalStream(self.handler, self.robot, instance_path=instance_path)
        self.capture_deadline = 0.0
        self.reply_deadline = 0.0
        self.rearm_at = 0.0
        self.confirmation: asyncio.Task[tuple[str, bytes] | None] | None = None
        self.following_audio = PcmRingBuffer(3 * SAMPLE_RATE * 2)
        self.transcription_buffer = PcmRingBuffer(round(self.config.command_audio_max_s * SAMPLE_RATE * 2))

    async def _audio_loop(self, stop_event: Event) -> None:
        await self.authenticated.wait()
        if self.verifier is None:
            try:
                self.verifier = await asyncio.to_thread(WakeVerifier, self.verifier_path)
            except (ImportError, OSError, RuntimeError) as error:
                LOGGER.error("Wake verification unavailable: %s", error)
        self.robot.media.start_playing()
        tasks = [
            asyncio.create_task(self._transcription_loop()),
            asyncio.create_task(self.stream.play_loop()),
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
            await self.handler.shutdown()
            self.robot.media.stop_playing()

    async def _transcription_loop(self) -> None:
        while True:
            try:
                await self.handler.start_up()
            except Exception as error:
                LOGGER.warning("Reachy transcription disconnected: %s", type(error).__name__)
            finally:
                self.handler.end_turn()
                self._clear_wake_history()
            await asyncio.sleep(2)

    def _disable_software_privacy(self) -> None:
        self.handler.end_turn()
        self.handler.playback_epoch += 1
        self.handler.playback_pending_frames = 0
        self.rearm_at = time.monotonic() + ECHO_TAIL_SECONDS
        self._clear_wake_history()
        super()._disable_software_privacy()

    def _clear_wake_history(self) -> None:
        if self.confirmation is not None:
            self.confirmation.cancel()
            self.confirmation = None
        self.following_audio.clear()
        self.transcription_buffer.clear()
        if self.verifier is not None:
            self.verifier.reset()

    def _accept_wake(self) -> bool:
        return (
            self.authenticated.is_set()
            and not self._privacy_transition
            and self._privacy_fault is None
            and self._privacy["microphoneEnabled"]
            and self._privacy["wakeWordEnabled"]
            and self._wake_config_pending is None
        )

    async def _on_pcm(self, pcm: bytes) -> None:
        if self.verifier is None or self.wake_word is None or not self._accept_wake():
            return
        now = time.monotonic()
        if self._tts_lock.locked():
            self.rearm_at = now + ECHO_TAIL_SECONDS
            self._clear_wake_history()
            return
        if self.handler.reply_wake_word is not None:
            await self._continue_turn(pcm, now)
            return
        if (
            now < max(self.rearm_at, self.handler.playback_until + ECHO_TAIL_SECONDS)
            or self.handler.playback_pending_frames
        ):
            return
        if self.confirmation is None:
            generation = self._audio_recording_generation
            candidate = await asyncio.to_thread(self.verifier.process, pcm, self.wake_word)
            if generation != self._audio_recording_generation:
                self._clear_wake_history()
            elif candidate is not None and self._accept_wake():
                self.confirmation = asyncio.create_task(asyncio.to_thread(self.verifier.confirm, *candidate))
            return

        self.following_audio.append(pcm)
        if not self.confirmation.done():
            return
        confirmation = self.confirmation
        self.confirmation = None
        following_pcm = self.following_audio.snapshot()
        self.following_audio.clear()
        confirmed = confirmation.result()
        if confirmed is None:
            return
        phrase, trailing_pcm = confirmed
        self.handler.begin_turn(phrase)
        self.capture_deadline = time.monotonic() + self.config.command_audio_max_s
        self.reply_deadline = self.capture_deadline + REPLY_TIMEOUT_SECONDS
        self.stats["wakeWordsDetected"] += 1
        LOGGER.info("Confirmed local wake phrase: %s", phrase)
        self.robot.media.push_audio_sample(ready_chime())
        await self._transcribe_pcm(trailing_pcm + following_pcm)

    async def _continue_turn(self, pcm: bytes, now: float) -> None:
        handler = self.handler
        if not handler.command_ready and now < self.capture_deadline:
            await self._transcribe_pcm(pcm)
            return
        if handler.command_ready and now < self.reply_deadline and (
            handler.reply_task is None or not handler.reply_task.done() or handler.playback_pending_frames
        ):
            return
        finished_reply = handler.reply_task is not None and handler.reply_task.done()
        handler.end_turn()
        self.rearm_at = max(now, handler.playback_until) + ECHO_TAIL_SECONDS
        self._clear_wake_history()
        if self.wake_word is not None:
            self.wake_word.resume()
        if not finished_reply and handler.connection is not None:
            # Discard a partial utterance or late transcription before the next wake.
            await handler._restart_session()

    async def _transcribe_pcm(self, pcm: bytes) -> None:
        self.transcription_buffer.append(pcm)
        if self.handler.connection is not None and len(self.transcription_buffer):
            buffered = self.transcription_buffer.snapshot()
            self.transcription_buffer.clear()
            await self.handler.receive((SAMPLE_RATE, np.frombuffer(buffered, dtype="<i2")))


class HomeBrainConversationApp(HomeBrainReachyApp):
    """Take the normal managed app slot and release it for iOS control."""

    def run(self, reachy_mini: ReachyMini, stop_event: Event) -> None:
        if not LOGGER.hasHandlers():
            LOGGER.addHandler(logging.StreamHandler())
        LOGGER.setLevel(logging.INFO)
        config_path = _default_config_path(self)
        instance_path = str(resolve_instance_path(self._get_instance_path().parent))
        set_instance_path(instance_path)
        if load_dotenv(Path(instance_path) / ".env", override=True):
            refresh_runtime_config_from_env()
        load_startup_settings_into_runtime(instance_path)
        load_settings_into_runtime(instance_path)
        set_custom_profile(f"{USER_PERSONALITIES_DIRNAME}/homebrain")
        app_lifecycle.initialize_tools_with_default_fallback(instance_path, LOGGER)
        app_lifecycle.wake_up_if_sleeping(reachy_mini, LOGGER)
        run_companion(
            reachy_mini,
            stop_event,
            config_path,
            client_factory=partial(
                WakeConversationClient,
                instance_path=instance_path,
                verifier_path=config_path.parent / MODEL_NAME,
            ),
            keep_awake=True,
        )


if __name__ == "__main__":
    app = HomeBrainConversationApp()
    try:
        app.wrapped_run()
    except KeyboardInterrupt:
        app.stop()
