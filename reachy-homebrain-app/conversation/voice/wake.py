"""Confirm a wake-word candidate from the local microphone before sharing audio."""

import json
from collections import deque
from pathlib import Path
from typing import NamedTuple

import numpy as np

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.wakeword import WakeWordRuntime

SAMPLE_RATE = 16000
PCM_BYTES_PER_SECOND = SAMPLE_RATE * 2
PRE_ROLL_BYTES = int(1.8 * PCM_BYTES_PER_SECOND)
TAIL_BYTES = int(0.50 * PCM_BYTES_PER_SECOND)
QUICK_TAIL_BYTES = int(0.32 * PCM_BYTES_PER_SECOND)
SILENCE_BYTES = int(0.20 * PCM_BYTES_PER_SECOND)
MIN_VOICE_BYTES = int(0.16 * PCM_BYTES_PER_SECOND)
MAX_SEGMENT_BYTES = int(1.75 * PCM_BYTES_PER_SECOND)
MAX_SILENCE_WAIT_BYTES = PCM_BYTES_PER_SECOND
MIN_RMS = 0.004
MIN_WORD_CONFIDENCE = 0.75
COMMAND_PRE_ROLL_BYTES = int(0.12 * PCM_BYTES_PER_SECOND)
MODEL_NAME = "vosk-model-small-en-us-0.15"
SIMILAR_PHRASES = (
    "hey anna", "hey henry", "hey hannah", "hey ann", "hey andrew",
    "hey anthony", "hey emma", "hey on a", "hey harry", "hey heather",
    "hey terry", "hey harvey", "hey hank",
)


class WakeCheck(NamedTuple):
    phrase: str | None
    trailing: bytes = b""
    rejected_greeting: bool = False
    preroll: bytes = b""


class WakeCandidate(NamedTuple):
    phrases: tuple[str, ...]
    audio: bytes
    retry_bytes: int


class WakeVerifier:
    def __init__(self, model_path: Path) -> None:
        from vosk import KaldiRecognizer, Model, SetLogLevel

        if not (model_path / "am" / "final.mdl").is_file():
            raise FileNotFoundError("Install the local wake phrase verifier model first.")
        SetLogLevel(-1)
        self.model = Model(str(model_path))
        self.recognizer_factory = KaldiRecognizer
        self.history = PcmRingBuffer(PRE_ROLL_BYTES + TAIL_BYTES)
        self.recent_levels: deque[float] = deque(maxlen=32)
        self.reset()

    def reset(self) -> None:
        self.history.clear()
        self.tail_bytes_left = 0
        self.voiced_bytes = 0
        self.silence_bytes = 0
        self.segment_bytes = 0
        self.wait_for_silence = False
        self.pause_bytes = 0

    def _voice_window_ready(self, pcm: bytes) -> bool:
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        rms = float(np.sqrt(np.mean(samples * samples)))
        noise_floor = min(self.recent_levels, default=0.0)
        self.recent_levels.append(rms)
        voiced = rms >= max(MIN_RMS, noise_floor * 1.7)
        self.silence_bytes = 0 if voiced else self.silence_bytes + len(pcm)
        if self.wait_for_silence:
            self.pause_bytes += len(pcm)
            if self.silence_bytes >= SILENCE_BYTES or self.pause_bytes >= MAX_SILENCE_WAIT_BYTES:
                self.wait_for_silence = False
                self.pause_bytes = 0
            return False
        if voiced:
            self.voiced_bytes += len(pcm)
        if not self.voiced_bytes:
            return False
        self.segment_bytes += len(pcm)
        if self.voiced_bytes < MIN_VOICE_BYTES and self.silence_bytes >= SILENCE_BYTES:
            self.voiced_bytes = self.segment_bytes = 0
            return False
        return self.voiced_bytes >= MIN_VOICE_BYTES and (
            self.silence_bytes >= SILENCE_BYTES or self.segment_bytes >= MAX_SEGMENT_BYTES
        )

    def voiced_frames(self, pcm: bytes) -> np.ndarray:
        frame_samples = SAMPLE_RATE // 50
        samples = np.frombuffer(pcm, dtype="<i2")
        frame_count = len(samples) // frame_samples
        frames = samples[: frame_count * frame_samples].reshape(-1, frame_samples).astype(np.float32) / 32768
        rms = np.sqrt(np.mean(frames * frames, axis=1))
        floor = min(self.recent_levels, default=0.0)
        return rms >= max(MIN_RMS, floor * 1.7)

    def command_started(self, pcm: bytes, *, minimum_frames: int = 2) -> bool:
        return bool(np.count_nonzero(self.voiced_frames(pcm)[1:]) >= minimum_frames)

    def process(self, pcm: bytes, detector: WakeWordRuntime) -> WakeCandidate | None:
        if not pcm:
            return None
        self.history.append(pcm)
        voice_window_ready = self._voice_window_ready(pcm)
        detections = detector.process_pcm(pcm)
        if self.tail_bytes_left:
            self.tail_bytes_left = max(0, self.tail_bytes_left - len(pcm))
            ready = (
                self.tail_bytes_left <= TAIL_BYTES - QUICK_TAIL_BYTES or self.silence_bytes >= SILENCE_BYTES
            )
        elif detections and not voice_window_ready:
            self.tail_bytes_left = TAIL_BYTES
            ready = False
        else:
            ready = voice_window_ready
        if not ready:
            return None
        phrases = tuple(
            phrase for phrase in detector.health().get("models", ())
            if phrase.lower().startswith("hey ") and phrase[4:].strip()
        )
        audio = self.history.snapshot()
        retry_bytes = self.tail_bytes_left or TAIL_BYTES - QUICK_TAIL_BYTES
        continuing_speech = self.silence_bytes < SILENCE_BYTES
        self.reset()
        self.wait_for_silence = continuing_speech
        return WakeCandidate(phrases, audio, retry_bytes) if phrases else None

    def confirm(self, phrases: tuple[str, ...], pcm: bytes) -> WakeCheck:
        # Let other greetings, similar names, and unknown speech win the
        # decode. A grammar with just the wake words forces false matches.
        candidates = {tuple(phrase.lower().split()): phrase for phrase in phrases}
        alternatives = dict.fromkeys(("hey", "[unk]", *SIMILAR_PHRASES))
        for expected in candidates:
            name = " ".join(expected[1:])
            alternatives.update(dict.fromkeys((
                " ".join(expected), name, f"hi {name}", f"hello {name}", f"okay {name}",
            )))
        recognizer = self.recognizer_factory(self.model, SAMPLE_RATE, json.dumps(list(alternatives)))
        recognizer.SetWords(True)
        completed = recognizer.AcceptWaveform(pcm)
        result = json.loads(recognizer.Result() if completed else recognizer.FinalResult())
        recognized = result.get("result", [])
        for expected, phrase in candidates.items():
            words = recognized[: len(expected)]
            if tuple(word["word"] for word in words) == expected and all(
                word["conf"] >= MIN_WORD_CONFIDENCE for word in words
            ):
                end = min(len(pcm), round(words[-1]["end"] * SAMPLE_RATE) * 2)
                # Keep any command spoken in the same breath, after the wake phrase.
                return WakeCheck(phrase, pcm[end:], preroll=pcm[max(0, end - COMMAND_PRE_ROLL_BYTES):end])
        spoken = tuple(word["word"] for word in recognized)
        rejected_greeting = any(
            candidate.startswith(("hey ", "hi ", "hello ", "okay "))
            and spoken[: len(candidate.split())] == tuple(candidate.split())
            for candidate in alternatives
        )
        return WakeCheck(None, rejected_greeting=rejected_greeting)
