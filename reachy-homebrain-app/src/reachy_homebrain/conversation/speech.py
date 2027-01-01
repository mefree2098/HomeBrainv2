"""Stream the paired hub's ElevenLabs audio through stock Reachy playback."""

import asyncio
import logging
import re
import time
from collections.abc import AsyncIterator, Callable
from contextlib import suppress
from contextvars import ContextVar
from pathlib import Path

import aiohttp
import numpy as np
from reachy_mini_conversation_app.huggingface_realtime import HuggingFaceRealtimeHandler
from reachy_mini_conversation_app.tools.homebrain import HomeBrain

from reachy_homebrain.config import HomeBrainConfig, SecureConfigStore

from .household import HOUSEHOLD_REQUEST
from .requests import ask_local
from .wake import spoken_sleep_command, spoken_stop_command

LOGGER = logging.getLogger(__name__)
CONFIG_PATH = Path.home() / ".config" / "homebrain-reachy" / "config.json"
SAMPLE_RATE = 16000
FRAME_BYTES = 640
MAX_GREETING_SAMPLES = 6 * SAMPLE_RATE
SPEECH_TIMEOUT_SECONDS = 180
RESEARCH_ACK = "Let me research that."
LOCAL_REPLY = ContextVar("homebrain_local_reply", default=False)
SOURCE_FOOTER = re.compile(
    r"(?:^|\n)[ \t]*(?:#{1,6}[ \t]+)?\*{0,2}(?:sources|references)[*:.]*(?=\s|$)"
    r"(?:[\s,;.*-]|\[\d+\])*\Z",
    re.IGNORECASE,
)
LIGHT_COMMAND = re.compile(
    r"(?:please )?(?:(?:can|could|would) you )?(?:please )?(?:turn|switch) "
    r"(?:(?P<first>on|off) (?P<after>.+)|(?P<before>.+) (?P<last>on|off))"
)
LIGHT_TARGET = re.compile(r"\b(?:lights?|lamps?|bulbs?|lightbulbs?|lighting)\b")
EXTRA_REQUEST = re.compile(r"[,;:]|\b(?:and|or|then|except|unless|instead|without|because|if)\b")
RESEARCH_REQUEST = re.compile(
    r"\b(?:latest|newest|most recent|look up|search (?:for|(?:the )?(?:web|internet)))\b"
)
WEATHER_QUESTION = re.compile(
    r"^(?:what(?:'s| is)|how(?:'s| is)|tell me|give me|show me)\b.*\b(?:weather|forecast)\b"
)
CAMERA_QUESTION = re.compile(
    r"\byou see\b|\byour camera\b|\b(?:your view|in front of you|"
    r"fingers am i holding up|colou?r is my shirt)\b"
)
FOLLOW_UP_QUESTION = re.compile(r"^(?:and )?(?:who|what|when|where|why|which|how)\b")


def spoken_reply(text: str) -> str:
    return re.sub(r"[ \t]*\[\d+\]", "", SOURCE_FOOTER.sub("", text)).rstrip()


def spoken_light_command(transcript: str) -> dict[str, str] | None:
    phrase = " ".join(transcript.casefold().split()).rstrip(" .?!").removesuffix(" please")
    match = LIGHT_COMMAND.fullmatch(phrase)
    if not match:
        return None
    name = match["after"] or match["before"]
    if len(name) > 120 or not LIGHT_TARGET.search(name) or EXTRA_REQUEST.search(name):
        return None
    return {"operation": "turn_" + (match["first"] or match["last"]), "kind": "device", "name": name}


async def reply_frames(
    text: str, wake_word: str | None = None, config: HomeBrainConfig | None = None
) -> AsyncIterator[np.ndarray]:
    config = config or SecureConfigStore(CONFIG_PATH).load()
    if not config.device_token or not config.http_base_url.startswith("https://"):
        raise ValueError("Pair Reachy with an HTTPS HomeBrain server first.")
    endpoint = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/conversation/speech"
    payload = {"text": text}
    if wake_word is not None:
        payload["wakeWord"] = wake_word
    timeout = aiohttp.ClientTimeout(total=SPEECH_TIMEOUT_SECONDS, connect=5, sock_read=35)
    async with (
        aiohttp.ClientSession(timeout=timeout) as session,
        session.post(
            endpoint, headers=config.auth_headers(), json=payload, allow_redirects=False
        ) as response,
    ):
        if response.status != 200 or response.headers.get("X-HomeBrain-Audio-Rate") != str(SAMPLE_RATE):
            raise ValueError(f"HomeBrain did not open a 16 kHz reply stream (HTTP {response.status}).")
        pending = b""
        async for chunk in response.content.iter_chunked(FRAME_BYTES):
            pending += chunk
            if len(pending) >= FRAME_BYTES:
                yield np.frombuffer(pending[:FRAME_BYTES], dtype="<i2")
                pending = pending[FRAME_BYTES:]
        if len(pending) % 2:
            raise ValueError("HomeBrain ended the reply with an incomplete sample.")
        if pending:
            yield np.frombuffer(pending, dtype="<i2")


class ReplyQueue(asyncio.Queue):
    """Keep the stock transcript events and replace its speech frames."""

    def __init__(self, handler: "HomeBrainSpeechHandler") -> None:
        super().__init__(maxsize=64)
        self.handler = handler

    async def put(self, item: object) -> None:
        if isinstance(item, tuple):
            handler = self.handler
            epoch = handler.playback_frame_epochs.pop(id(item[1]), None)
            if epoch == handler.playback_epoch:
                handler.playback_pending_frames = max(0, handler.playback_pending_frames - 1)
            return
        await super().put(item)

    async def put_reply(self, audio: np.ndarray) -> None:
        await super().put((SAMPLE_RATE, audio))
        handler = self.handler
        handler.playback_frame_epochs[id(audio)] = handler.playback_epoch
        handler.playback_pending_frames += 1


class HomeBrainSpeechHandler(HuggingFaceRealtimeHandler):
    """Keep Reachy's transcription and tools while speaking Hub replies verbatim."""

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.output_queue = ReplyQueue(self)
        self.reply_task: asyncio.Task | None = None
        self.reply_started_at: float | None = None
        self.replied_locally = False
        self.reply_wake_word: str | None = None
        self.playback_texts: list[str] = []

    def _cancel_reply(self) -> None:
        if self.reply_task is not None and not self.reply_task.done():
            self.reply_task.cancel()

    def _speak_reply(self, text: str) -> None:
        self._cancel_reply()
        self.reply_task = asyncio.create_task(
            self._receive_reply(text, self.reply_wake_word), name="homebrain-speech"
        )

    async def _receive_reply(self, text: str, wake_word: str | None) -> None:
        text = spoken_reply(text)
        if not text:
            return
        self.playback_texts.append(text.casefold())
        try:
            async for audio in reply_frames(text, wake_word, getattr(self.deps, "homebrain_config", None)):
                await self.output_queue.put_reply(audio)
                if self.reply_started_at is None:
                    self.reply_started_at = time.monotonic()
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as error:
            LOGGER.warning("HomeBrain speech failed (%s): %s", type(error).__name__, error)
            super()._emit_transcript("assistant", "The ElevenLabs voice could not play this reply.", True)

    def _emit_transcript(self, role: str, text: str, final: bool = True) -> None:
        if role == "user" and final:
            self.deps.homebrain_transcript = text
            self.replied_locally = False
        if role == "assistant" and final:
            if self.replied_locally:
                return
            if text.strip():
                self._speak_reply(text)
        super()._emit_transcript(role, text, final)

    async def _handle_tool_result(self, completed_tool) -> None:
        result = completed_tool.result
        if (
            completed_tool.tool_name == "homebrain"
            and self._in_flight_tool_calls == {completed_tool.id}
            and not self._tool_batch_needs_response
            and not self._playback_interrupted
            and isinstance(result, dict)
            and result.get("modelConfigured") is True
            and isinstance(answer := result.get("answer"), str)
            and answer.strip()
        ):
            self.replied_locally = True
            super()._emit_transcript("assistant", answer, True)
            self._speak_reply(answer)
            notification = completed_tool.model_copy(update={"result": {"spokenByHomeBrain": True}})
            token = LOCAL_REPLY.set(True)
            try:
                await super()._handle_tool_result(notification)
            finally:
                LOCAL_REPLY.reset(token)
            return
        await super()._handle_tool_result(completed_tool)

    async def _safe_response_create(self, **kwargs) -> None:
        if not LOCAL_REPLY.get():
            await super()._safe_response_create(**kwargs)

    async def _interrupt_playback(
        self, *, audio_response_id: str | None = None, cancel_response_id: str | None = None
    ) -> None:
        if not self._finishing_speech and (
            audio_response_id is None or audio_response_id == self._audio_response_id
        ):
            self._cancel_reply()
        await super()._interrupt_playback(
            audio_response_id=audio_response_id, cancel_response_id=cancel_response_id
        )

    async def shutdown(self) -> None:
        self._cancel_reply()
        if self.reply_task is not None:
            with suppress(asyncio.CancelledError):
                await self.reply_task
        await super().shutdown()


class WakeSpeechHandler(HomeBrainSpeechHandler):
    """Use stock transcription only during a locally confirmed conversation."""

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.command_ready = False
        self.homebrain_resolved = False
        self.direct_request = False
        self.is_follow_up = False
        self.receiving_command = False
        self.stop_requested = False
        self.sleep_requested = False
        self.household_active = False
        self.household_enabled = lambda: False
        self.household_turn = None
        self.identity_evidence = None
        self.research_ack: asyncio.Task[None] | None = None
        self.deps.homebrain_command_allowed = lambda: self.command_ready and not self.direct_request
        self.deps.homebrain_on_research = self._start_research_ack

    @property
    def has_pending_tool_call(self) -> bool:
        return bool(self._in_flight_tool_calls)

    async def restart_after_flush(self) -> None:
        # The app already cleared its speaker. Reconnecting must preserve the next wake chime.
        self._playback_interrupted = True
        await self._restart_session()

    def begin_turn(self, wake_word: str, *, follow_up: bool = False) -> None:
        self.expression = "neutral"
        self.reply_wake_word = wake_word
        self.deps.homebrain_wake_word = wake_word
        self.reply_task = None
        self.reply_started_at = None
        self.research_ack = None
        self.household_active = False
        self.command_ready = False
        self.homebrain_resolved = False
        self.direct_request = False
        self.is_follow_up = follow_up
        self.follow_up_names = ()
        self.receiving_command = False
        self.stop_requested = False
        self.sleep_requested = False
        self.replied_locally = False
        self.deps.homebrain_transcript = None
        self.playback_texts.clear()

    def end_turn(self) -> None:
        self.reply_wake_word = None
        self.household_active = False
        self.deps.homebrain_wake_word = None
        self.command_ready = False
        self.direct_request = False
        self.receiving_command = False
        self.stop_requested = False
        self.sleep_requested = False
        self.deps.homebrain_transcript = None
        self._in_flight_tool_calls.clear()
        self._tool_batch_needs_response = False
        self._cancel_reply()
        if self.research_ack is not None:
            self.research_ack.cancel()

    async def queue_wake_greeting(
        self, wake_word: str, awake: asyncio.Event, can_play: Callable[[], bool]
    ) -> None:
        """Fetch during the wake animation, then submit the complete short clip to the stock player."""
        greeting = "At your service." if wake_word.casefold() == "hey henry" else "I'm awake! What's up?"
        frames = []
        samples = 0
        try:
            async with asyncio.timeout(8):
                async for frame in reply_frames(greeting, wake_word, self.deps.homebrain_config):
                    samples += frame.size
                    if samples > MAX_GREETING_SAMPLES:
                        raise ValueError("Wake greeting exceeded its duration limit")
                    frames.append(frame)
            if not samples:
                raise ValueError("Empty wake greeting")
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as error:
            LOGGER.warning("Wake greeting unavailable: %s", type(error).__name__)
            return

        await awake.wait()
        if not can_play() or self.reply_task is not asyncio.current_task():
            return
        self.playback_texts.append(greeting.casefold())
        await self.output_queue.put_reply(np.concatenate(frames))
        self.reply_started_at = time.monotonic()
        LOGGER.info("Queued complete wake greeting (%d ms)", samples * 1000 // SAMPLE_RATE)

    def greet_after_wake(self, wake_word: str, greeting: asyncio.Task[None]) -> None:
        self.begin_turn(wake_word)
        self.command_ready = self.direct_request = True
        self.reply_task = greeting

    def _start_research_ack(self) -> None:
        if self.command_ready and self.reply_wake_word is not None and self.research_ack is None:
            self.research_ack = asyncio.create_task(
                self._play_research_ack(self.reply_wake_word), name="homebrain-research-ack"
            )

    async def _play_research_ack(self, wake_word: str) -> None:
        try:
            self.playback_texts.append(RESEARCH_ACK.casefold())
            async with asyncio.timeout(5):
                started = False
                async for audio in reply_frames(RESEARCH_ACK, wake_word, self.deps.homebrain_config):
                    await self.output_queue.put_reply(audio)
                    if not started:
                        LOGGER.info("Queued the research acknowledgment for %s", wake_word)
                        started = True
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as error:
            LOGGER.warning("Research acknowledgment unavailable for %s: %s", wake_word, type(error).__name__)

    async def _receive_reply(self, text: str, wake_word: str | None) -> None:
        if self.research_ack is not None and not self.research_ack.done():
            await asyncio.gather(self.research_ack, return_exceptions=True)
        await super()._receive_reply(text, wake_word)

    async def shutdown(self) -> None:
        if self.research_ack is not None:
            self.research_ack.cancel()
            await asyncio.gather(self.research_ack, return_exceptions=True)
        await super().shutdown()

    def _get_session_config(self, tool_specs):
        # Only the companion's explicit commands may put the robot to sleep or wake it.
        return super()._get_session_config([tool for tool in tool_specs if tool["name"] == "homebrain"])

    async def _send_startup_greeting_prompt(self) -> None:
        return

    def _idle_behavior_ready(self) -> bool:
        return False

    def _emit_transcript(self, role: str, text: str, final: bool = True) -> None:
        if self.reply_wake_word is None or self.stop_requested or not self.receiving_command:
            return
        if role == "user" and final:
            if self.command_ready:
                return
            if self.is_follow_up:
                for candidate in sorted(self.follow_up_names, key=len, reverse=True):
                    requested = re.match(
                        rf"^hey[, ]+{re.escape(candidate[4:])}\b[\s,.!?:-]*", text.strip(), re.I
                    )
                    if requested:
                        self.reply_wake_word = self.deps.homebrain_wake_word = candidate
                        text = text.strip()[requested.end():]
                        break
            phrase = re.escape(self.reply_wake_word)
            name = re.escape(self.reply_wake_word.split(" ", 1)[-1])
            text = re.sub(rf"^(?:{phrase}\b[\s,.!?:-]*|{name}[,.!?:-]+\s*)", "", text.strip(), flags=re.I)
            normalized = " ".join(text.casefold().split()).strip(".,!? ")
            if not normalized or normalized == self.reply_wake_word.casefold().removeprefix("hey "):
                return
            if spoken_stop_command(normalized):
                self.stop_requested = True
                return
            self.command_ready = True
            if spoken_sleep_command(normalized):
                self.sleep_requested = self.direct_request = True
                return
            if HOUSEHOLD_REQUEST.match(normalized) and self.household_turn is not None:
                self.direct_request = True
                self.household_active = True
                self.reply_task = asyncio.create_task(
                    self._household_reply(text, self.reply_wake_word), name="reachy-household-turn"
                )
                return
            light = spoken_light_command(text)
            household = self.household_enabled()
            if (
                light is not None
                or household
                or RESEARCH_REQUEST.search(normalized)
                or WEATHER_QUESTION.search(normalized)
                or CAMERA_QUESTION.search(normalized)
                or (self.is_follow_up and FOLLOW_UP_QUESTION.search(normalized))
            ):
                super()._emit_transcript(role, text, final)
                self.direct_request = True
                wake_word = self.reply_wake_word
                request = (
                    self._control_at_homebrain(light, wake_word) if light is not None and not household
                    else self._answer_at_homebrain(text, wake_word, quick_control=light)
                )
                self.reply_task = asyncio.create_task(request, name="homebrain-direct-reply")
                return
        if role == "assistant" and (not self.command_ready or self.direct_request):
            return
        if role == "assistant" and final and not self.homebrain_resolved:
            if self._in_flight_tool_calls or self.reply_task is not None:
                return
            self.replied_locally = True
            self.reply_task = asyncio.create_task(
                self._answer_at_homebrain(self.deps.homebrain_transcript, self.reply_wake_word),
                name="homebrain-local-answer",
            )
            return
        super()._emit_transcript(role, text, final)

    async def _handle_tool_result(self, completed_tool) -> None:
        if completed_tool.id not in self._in_flight_tool_calls:
            return
        if self.direct_request:
            token = LOCAL_REPLY.set(True)
            try:
                await HuggingFaceRealtimeHandler._handle_tool_result(self, completed_tool)
            finally:
                LOCAL_REPLY.reset(token)
            return
        if completed_tool.tool_name == "homebrain" and self.command_ready:
            self.homebrain_resolved = True
        await super()._handle_tool_result(completed_tool)

    async def _wait_for_response_done_before_tool_result(self) -> bool:
        connection = self.connection
        return (
            await super()._wait_for_response_done_before_tool_result()
            and self.connection is connection
            and self.command_ready
        )

    async def _household_reply(self, text: str, wake_word: str) -> None:
        try:
            answer = await self.household_turn(text, wake_word)
            if self.reply_wake_word == wake_word and self.command_ready:
                await self._receive_reply(answer, wake_word)
        finally:
            self.household_active = False

    async def _control_at_homebrain(self, command: dict[str, str], wake_word: str) -> None:
        result = await HomeBrain.request(self.deps, **command)
        answer = (
            result.get("message") or result.get("error") or "HomeBrain could not confirm the light command."
        )
        if self.command_ready and self.reply_wake_word == wake_word:
            HuggingFaceRealtimeHandler._emit_transcript(self, "assistant", answer, True)
            await self._receive_reply(answer, wake_word)

    async def _answer_at_homebrain(
        self, question: str, wake_word: str, *, quick_control: dict | None = None
    ) -> None:
        config = self.deps.homebrain_config
        answer = "I couldn't reach the selected local model for that question."
        if config.device_token and config.http_base_url.startswith("https://"):
            url = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/conversation"
            try:
                async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=128)) as session:
                    result = await ask_local(
                        session, url, config.auth_headers(), question, wake_word,
                        on_research=self._start_research_ack,
                        evidence=await self.identity_evidence() if self.identity_evidence else None,
                        quick_control=quick_control,
                    )
                if result.get("modelConfigured") and isinstance(result.get("answer"), str):
                    answer = result["answer"]
                    if self.command_ready and self.reply_wake_word == wake_word:
                        self.expression = result.get("expression", "neutral")
                elif result.get("modelConfigured") is False:
                    answer = "Choose a local model in HomeBrain before asking me a general question."
            except (aiohttp.ClientError, TimeoutError, OSError, ValueError):
                LOGGER.warning("HomeBrain could not answer the routed question")
        if self.command_ready and self.reply_wake_word == wake_word:
            HuggingFaceRealtimeHandler._emit_transcript(self, "assistant", answer, True)
            await self._receive_reply(answer, wake_word)

    def _speak_reply(self, text: str) -> None:
        if self.command_ready and not self.direct_request:
            super()._speak_reply(text)
