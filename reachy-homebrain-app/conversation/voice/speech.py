"""Stream the paired hub's ElevenLabs audio through stock Reachy playback."""

import asyncio
import logging
import re
from collections.abc import AsyncIterator
from contextlib import suppress
from contextvars import ContextVar
from pathlib import Path

import aiohttp
import numpy as np
from reachy_mini_conversation_app.huggingface_realtime import HuggingFaceRealtimeHandler
from reachy_mini_conversation_app.tools.homebrain import HomeBrain, ask_local

from reachy_homebrain.config import HomeBrainConfig, SecureConfigStore

LOGGER = logging.getLogger(__name__)
CONFIG_PATH = Path.home() / ".config" / "homebrain-reachy" / "config.json"
SAMPLE_RATE = 16000
FRAME_BYTES = 640
LOCAL_REPLY = ContextVar("homebrain_local_reply", default=False)
LIGHT_COMMAND = re.compile(
    r"(?:please )?(?:(?:can|could|would) you )?(?:please )?(?:turn|switch) "
    r"(?:(?P<first>on|off) (?P<after>.+)|(?P<before>.+) (?P<last>on|off))"
)
LIGHT_TARGET = re.compile(r"\b(?:lights?|lamps?|bulbs?|lightbulbs?|lighting)\b")
EXTRA_REQUEST = re.compile(r"[,;:]|\b(?:and|or|then|except|unless|instead|without|because|if)\b")
RESEARCH_REQUEST = re.compile(r"\b(?:latest|newest|most recent|look up|search (?:the )?(?:web|internet))\b")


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
    timeout = aiohttp.ClientTimeout(total=43, connect=5, sock_read=35)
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
        self.replied_locally = False
        self.reply_wake_word: str | None = None

    def _cancel_reply(self) -> None:
        if self.reply_task is not None and not self.reply_task.done():
            self.reply_task.cancel()

    def _speak_reply(self, text: str) -> None:
        self._cancel_reply()
        self.reply_task = asyncio.create_task(
            self._receive_reply(text, self.reply_wake_word), name="homebrain-speech"
        )

    async def _receive_reply(self, text: str, wake_word: str | None) -> None:
        try:
            async for audio in reply_frames(text, wake_word, getattr(self.deps, "homebrain_config", None)):
                await self.output_queue.put_reply(audio)
        except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as error:
            LOGGER.warning("HomeBrain speech failed: %s", error)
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
            self._speak_reply(re.sub(r"\s*\[\d+\]", "", answer))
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
        self.deps.homebrain_command_allowed = lambda: self.command_ready and not self.direct_request

    def begin_turn(self, wake_word: str) -> None:
        self.reply_wake_word = wake_word
        self.deps.homebrain_wake_word = wake_word
        self.reply_task = None
        self.command_ready = False
        self.homebrain_resolved = False
        self.direct_request = False
        self.replied_locally = False
        self.deps.homebrain_transcript = None

    def end_turn(self) -> None:
        self.reply_wake_word = None
        self.deps.homebrain_wake_word = None
        self.command_ready = False
        self.direct_request = False
        self.deps.homebrain_transcript = None
        self._cancel_reply()

    def _get_session_config(self, tool_specs):
        # The managed HomeBrain app stays awake. The stock app retains its
        # ordinary tools and sleep behavior when launched on its own.
        return super()._get_session_config([tool for tool in tool_specs if tool["name"] == "homebrain"])

    async def _send_startup_greeting_prompt(self) -> None:
        return

    def _idle_behavior_ready(self) -> bool:
        return False

    def _emit_transcript(self, role: str, text: str, final: bool = True) -> None:
        if self.reply_wake_word is None:
            return
        if role == "user" and final:
            if self.command_ready:
                return
            normalized = " ".join(text.casefold().split()).strip(".,!? ")
            phrase = self.reply_wake_word.casefold()
            if not normalized or normalized in {phrase, phrase.removeprefix("hey ")}:
                return
            self.command_ready = True
            light = spoken_light_command(text)
            if light is not None or RESEARCH_REQUEST.search(normalized):
                super()._emit_transcript(role, text, final)
                self.direct_request = True
                wake_word = self.reply_wake_word
                request = (
                    self._control_at_homebrain(light, wake_word) if light is not None
                    else self._answer_at_homebrain(text, wake_word)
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

    async def _control_at_homebrain(self, command: dict[str, str], wake_word: str) -> None:
        result = await HomeBrain.request(self.deps, **command)
        answer = (
            result.get("message") or result.get("error") or "HomeBrain could not confirm the light command."
        )
        if self.command_ready and self.reply_wake_word == wake_word:
            HuggingFaceRealtimeHandler._emit_transcript(self, "assistant", answer, True)
            await self._receive_reply(answer, wake_word)

    async def _answer_at_homebrain(self, question: str, wake_word: str) -> None:
        config = self.deps.homebrain_config
        answer = "I couldn't reach the selected local model for that question."
        if config.device_token and config.http_base_url.startswith("https://"):
            url = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/conversation"
            try:
                async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=128)) as session:
                    result = await ask_local(session, url, config.auth_headers(), question, wake_word)
                if result.get("modelConfigured") and isinstance(result.get("answer"), str):
                    answer = result["answer"]
                elif result.get("modelConfigured") is False:
                    answer = "Choose a local model in HomeBrain before asking me a general question."
            except (aiohttp.ClientError, TimeoutError, OSError, ValueError):
                LOGGER.warning("HomeBrain could not answer the routed question")
        if self.command_ready and self.reply_wake_word == wake_word:
            HuggingFaceRealtimeHandler._emit_transcript(self, "assistant", answer, True)
            await self._receive_reply(re.sub(r"\s*\[\d+\]", "", answer), wake_word)

    def _speak_reply(self, text: str) -> None:
        if self.command_ready and not self.direct_request:
            super()._speak_reply(text)
