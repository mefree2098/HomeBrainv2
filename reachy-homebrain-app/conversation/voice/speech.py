"""Stream the paired hub's ElevenLabs audio through stock Reachy playback."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import suppress
from contextvars import ContextVar
from pathlib import Path

import aiohttp
import numpy as np
from reachy_mini_conversation_app.huggingface_realtime import HuggingFaceRealtimeHandler

from reachy_homebrain.config import SecureConfigStore

LOGGER = logging.getLogger(__name__)
CONFIG_PATH = Path.home() / ".config" / "homebrain-reachy" / "config.json"
SAMPLE_RATE = 16000
FRAME_BYTES = 640
LOCAL_REPLY = ContextVar("homebrain_local_reply", default=False)


async def reply_frames(text: str) -> AsyncIterator[np.ndarray]:
    config = SecureConfigStore(CONFIG_PATH).load()
    if not config.device_token or not config.http_base_url.startswith("https://"):
        raise ValueError("Pair Reachy with an HTTPS HomeBrain server first.")
    endpoint = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/conversation/speech"
    timeout = aiohttp.ClientTimeout(total=43, connect=5, sock_read=35)
    async with (
        aiohttp.ClientSession(timeout=timeout) as session,
        session.post(
            endpoint, headers=config.auth_headers(), json={"text": text}, allow_redirects=False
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

    def _cancel_reply(self) -> None:
        if self.reply_task is not None and not self.reply_task.done():
            self.reply_task.cancel()

    def _speak_reply(self, text: str) -> None:
        self._cancel_reply()
        self.reply_task = asyncio.create_task(self._receive_reply(text), name="homebrain-speech")

    async def _receive_reply(self, text: str) -> None:
        try:
            async for audio in reply_frames(text):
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
