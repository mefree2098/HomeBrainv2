"""Private capture and the household conversation requests."""

import asyncio
import json
import re
import time
from collections.abc import Awaitable, Callable
from itertools import product

import aiohttp
import numpy as np

from reachy_homebrain.audio import PcmRingBuffer

from .biometrics import BiometricModels, Face

SAMPLE_RATE = 16_000
CAPTURE_SECONDS = 6.0
CODE_CAPTURE_SECONDS = 8.0
ENROLLMENT_SAMPLE_SECONDS = 10.0
HOUSEHOLD_CANCELLATIONS = {"cancel", "stop", "stop listening"}
CODE_DECODER_LEAD_IN = bytes(round(SAMPLE_RATE * 0.3) * 2)
# A code and three samples, each with up to three attempts.
MAX_HOUSEHOLD_CAPTURES = 12
ENROLLMENT_DIGITS = (
    "zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
)
# Vosk uses pairs of words to score transitions. Include every possible digit pair
# so back-to-back digits can be heard without favoring any particular code.
ENROLLMENT_CODE_GRAMMAR = json.dumps([
    *(f"{first} {second}" for first, second in product(ENROLLMENT_DIGITS, repeat=2)),
    "[unk]", "cancel", "stop", "stop listening",
])
HOUSEHOLD_REQUEST = re.compile(
    r"^(?:(?:can|could|would|will) you )?(?:please )?(?:"
    r"let me introduce you to\b|who am i\b|do you (?:know|recognize) me\b"
    r"|(?:purge|erase|clear|delete|forget) (?:all )?(?:of )?"
    r"(?:my\b|(?:everything you know|what you remember) about me\b)"
    r"|(?:lock|unlock)\b)", re.I,
)


class FollowUpAudio:
    def __init__(self) -> None:
        self._buffer = PcmRingBuffer(round(SAMPLE_RATE * 0.42) * 2)

    def voice_onset(self, pcm: bytes, has_voice: Callable[[bytes], bool]) -> bytes | None:
        self._buffer.append(pcm)
        audio = self._buffer.snapshot()
        if not has_voice(audio):
            return None
        self._buffer.clear()
        return audio

    def clear(self) -> None:
        self._buffer.clear()


class IdentityCapture:
    def __init__(
        self, models: BiometricModels, get_frame: Callable | None, allowed: Callable[[], bool],
        *, duration: float = CAPTURE_SECONDS,
    ) -> None:
        self.models = models
        self.get_frame = get_frame
        self.allowed = allowed
        self.pcm = PcmRingBuffer(round(SAMPLE_RATE * duration) * 2)
        self.faces: list[Face] = []
        self.multiple = False
        self.pending: asyncio.Task | None = None
        self.last_frame_at = 0.0

    def feed(self, pcm: bytes) -> None:
        if not self.allowed() or not pcm:
            return
        self.pcm.append_until_full(pcm)
        if self.get_frame is None or self.multiple:
            return
        if self.pending is not None and self.pending.done():
            self.collect()
        now = time.monotonic()
        if self.pending is None and len(self.faces) < 8 and now - self.last_frame_at >= 0.22:
            frames = np.frombuffer(pcm, dtype="<i2").astype(np.float32)
            if float(np.mean(frames * frames)) < 95**2:
                return
            self.last_frame_at = now
            self.pending = asyncio.create_task(
                asyncio.to_thread(self.observe), name="reachy-household-camera"
            )

    def observe(self) -> tuple[Face | None, bool]:
        if not self.allowed() or self.get_frame is None:
            return None, False
        frame = self.get_frame()
        return self.models.face(frame) if frame is not None and self.allowed() else (None, False)

    def collect(self) -> None:
        task, self.pending = self.pending, None
        if task is None or task.cancelled():
            return
        try:
            face, multiple = task.result()
        except Exception:
            return
        self.multiple |= multiple
        if face is not None and self.allowed():
            self.faces.append(face)

    async def finish(self) -> dict | None:
        try:
            if self.pending is not None:
                await asyncio.wait({self.pending}, timeout=0.7)
                if self.pending is not None and self.pending.done():
                    self.collect()
            if not self.allowed():
                return None
            # A crowd suppresses facial evidence and leaves the current speaker's audio available.
            faces = [] if self.multiple else self.faces.copy()
            value = await asyncio.to_thread(self.models.evidence, self.pcm.snapshot(), faces)
            return value if self.allowed() else None
        finally:
            self.clear()

    def clear(self) -> None:
        if self.pending is not None:
            self.pending.cancel()
            self.pending = None
        self.pcm.clear()
        self.faces.clear()


async def household_request(session: aiohttp.ClientSession, config, payload: dict) -> dict:
    url = f"{config.http_base_url}/api/reachy-mini/{config.device_id}/household/turn"
    async with session.post(
        url, headers=config.auth_headers(), json=payload, allow_redirects=False
    ) as response:
        body = await response.json()
        if response.status >= 400 or not isinstance(body, dict) or body.get("success") is not True:
            raise ValueError("Household request was unavailable")
        return body


class HouseholdCaptureError(RuntimeError):
    """A private prompt or sample was interrupted."""


async def run_household_turn(
    submit: Callable[[dict], Awaitable[dict]],
    capture_reply: Callable[[str, str | None], Awaitable[tuple[str, dict | None]]],
    text: str,
    evidence: dict | None,
) -> str:
    result = await submit({"text": text, "evidence": evidence, "enrollmentVersion": 3})
    for _ in range(MAX_HOUSEHOLD_CAPTURES):
        capture = result.get("capture")
        if capture is None:
            break
        kind = capture.get("kind")
        said, sample = await capture_reply(str(result["answer"]), kind)
        if kind == "enrollment_sample" and said not in HOUSEHOLD_CANCELLATIONS:
            said = ""  # Only the biometric evidence and an explicit cancellation can leave this capture.
        result = await submit({"id": capture["id"], "said": said, "evidence": sample})
    if result.get("capture"):
        return "That verification had too many attempts. Please start the request again."
    return str(result.get("answer") or "I could not complete the household request.")


def local_phrase(verifier, pcm: bytes, *, digits: bool = False) -> str:
    # Restrict numeric prompts to the full digit alphabet, including unknown speech and cancellation.
    # The issued code is never passed to the decoder. Other phrases use the normal vocabulary.
    grammar = (ENROLLMENT_CODE_GRAMMAR,) if digits else ()
    if digits:
        # Give the decoder a quiet lead-in even if the speaker starts immediately after the chime.
        pcm = CODE_DECODER_LEAD_IN + pcm
    decoder = verifier.recognizer_factory(verifier.model, SAMPLE_RATE, *grammar)
    decoder.SetWords(True)
    results = []
    for offset in range(0, len(pcm), 8000):
        if decoder.AcceptWaveform(pcm[offset : offset + 8000]):
            results.extend(json.loads(decoder.Result()).get("result", []))
    results.extend(json.loads(decoder.FinalResult()).get("result", []))
    if not results or min(item.get("conf", 0) for item in results) < 0.55:
        return ""
    return " ".join(item["word"] for item in results)
