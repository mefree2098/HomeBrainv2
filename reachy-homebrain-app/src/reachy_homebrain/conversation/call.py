"""Short calls. Local acceptance is mandatory, including after every reconnect."""

import asyncio
import base64
import json
import logging
import secrets
import time
from contextlib import suppress

import aiohttp
import numpy as np

from .requests import invoke_tool
from .speech import reply_frames

LOGGER = logging.getLogger(__name__)
DIGITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
END = {"hang up", "end call", "stop call", "decline", "cancel"}


def decoder(verifier):
    grammar = ["[unk]", "no", "don't answer", "do not answer", "not", *sorted(END)]
    grammar.extend(f"{first} {second}" for first in ["answer", *DIGITS] for second in DIGITS)
    recognizer = verifier.recognizer_factory(verifier.model, 16000, json.dumps(grammar))
    recognizer.SetWords(True)
    return recognizer


def decision(listener, pcm, challenge):
    if not listener.AcceptWaveform(pcm):
        return None
    result = json.loads(listener.Result())
    text = result.get("text", "").strip()
    if any(word in text for word in END):
        return "end"
    if challenge and text:
        words = result.get("result", [])
        if text == "answer " + challenge and len(words) == 5 and all(w.get("conf", 0) >= 0.8 for w in words):
            return "accept"
        return "end"
    return None


class LocalCall:
    def __init__(self, client, ticket, chime):
        self.client = client
        self.ticket = ticket
        self.chime = (chime * 24000).astype("<i2")
        self.microphone = bytearray()
        self.listen = False
        self.live = False
        self.epoch = client.handler.playback_epoch

    def current(self):
        c = self.client
        return (
            c.call is self and c.calls_enabled and c._accept_wake() and not c.controller.sleeping
            and c._privacy["cameraEnabled"] and c._privacy["snapshotEnabled"]
            and c.handler.playback_epoch == self.epoch and not c._tts_lock.locked()
        )

    def ingest(self, pcm):
        if self.listen and self.current():
            self.microphone.extend(pcm)
            del self.microphone[:-32000]

    async def prompt(self, challenge):
        c = self.client
        message = (
            "Incoming HomeBrain call. Share this camera and microphone for two minutes? "
            "To agree, after the tone say answer followed by these digits. "
            + ", ".join(challenge.split()) + ". Say hang up to end the call."
        )
        frames = []
        samples = 0
        async for frame in reply_frames(message, None, c.config):
            samples += frame.size
            if not self.current() or samples > 320000:
                return False
            frames.append(frame)
        if not frames or not self.current():
            return False
        await c.handler.output_queue.put_reply(np.concatenate(frames))
        # Wait for actual playback and echo decay. Never decode the announcement as consent.
        await asyncio.sleep(samples / 16000 + 0.2)
        while self.current() and (
            c.handler.playback_pending_frames or time.monotonic() < c.handler.playback_until
        ):
            await asyncio.sleep(0.05)
        await asyncio.sleep(0.4)
        if not self.current():
            return False
        await c.handler.output_queue.put_reply(self.chime)
        return self.current()

    async def exchange(self, session, **payload):
        c = self.client
        if (payload.get("audio") or payload.get("jpeg")) and not (self.live and self.current()):
            raise ValueError("Call media unavailable")
        result = await invoke_tool(
            session, f"{c.config.http_base_url}/api/reachy-mini/{c.config.device_id}/calls/robot",
            c.config.auth_headers(), {"ticket": self.ticket, **payload},
        )
        if result.get("state") not in {"ringing", "live", "ended"}:
            raise ValueError("Call ended")
        return result

    async def wait_for_acceptance(self, session, listener):
        if (await self.exchange(session))["state"] != "ringing":
            return False
        challenge = " ".join(secrets.choice(DIGITS) for _ in range(4))
        task = asyncio.create_task(self.prompt(challenge))
        try:
            while self.current():
                if (await self.exchange(session))["state"] != "ringing":
                    return False
                if task.done() and not self.listen:
                    if not await task or not self.current():
                        return False
                    self.listen = True
                if self.microphone:
                    pcm = bytes(self.microphone)
                    self.microphone.clear()
                    answer = await asyncio.to_thread(decision, listener, pcm, challenge)
                    if answer:
                        return answer == "accept" and self.current()
                await asyncio.sleep(0.12 if not self.listen else 0.25)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        return False

    async def relay(self, session, listener):
        c = self.client
        if not self.current() or (await self.exchange(session, accept=True))["state"] != "live":
            return
        self.microphone.clear()
        self.live = True
        next_frame = next_tone = 0
        last_audio = time.monotonic()
        while self.current():
            now = time.monotonic()
            pcm = bytes(self.microphone)
            self.microphone.clear()
            if pcm:
                last_audio = now
                if await asyncio.to_thread(decision, listener, pcm, None) == "end":
                    break
            if now - last_audio > 2 or not self.current():
                break
            if now >= next_tone:
                await c.handler.output_queue.put_reply(self.chime)
                next_tone = now + 15
            payload = {"audio": base64.b64encode(pcm).decode()}
            if now >= next_frame:
                frame = await asyncio.to_thread(c.robot.media.get_frame_jpeg)
                if not frame or len(frame) > 2 * 1024 * 1024:
                    break
                payload["jpeg"] = base64.b64encode(frame).decode()
                next_frame = now + 0.38
            result = await self.exchange(session, **payload)
            if result["state"] != "live" or not self.current():
                break
            if result.get("audio") and c.handler.playback_pending_frames < 3:
                audio = np.frombuffer(base64.b64decode(result["audio"], validate=True), dtype="<i2")
                if len(audio) <= 16000:
                    await c.handler.output_queue.put_reply(audio)
            await asyncio.sleep(max(0.01, 0.2 - (time.monotonic() - now)))

    async def run(self):
        c = self.client
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=3)) as session:
                try:
                    async with asyncio.timeout(44):
                        listener = await asyncio.to_thread(decoder, c.verifier)
                        if not await self.wait_for_acceptance(session, listener):
                            return
                    async with asyncio.timeout(120):
                        await self.relay(session, listener)
                finally:
                    self.live = self.listen = False
                    self.microphone.clear()
                    if c.call is self:
                        c._invalidate_voice_turn()
                    with suppress(Exception):
                        async with asyncio.timeout(1):
                            await self.exchange(session, end=True)
        except Exception as error:
            LOGGER.info("Call closed: %s", type(error).__name__)
        finally:
            if c.call is self:
                c.call = None
                c.rearm_at = time.monotonic() + 0.5
