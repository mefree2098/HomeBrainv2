"""Confirm a wake-word candidate from the local microphone before sharing audio."""

import json
import re
from collections import deque
from difflib import SequenceMatcher
from itertools import pairwise
from pathlib import Path
from threading import Lock
from typing import NamedTuple

import numpy as np

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.wakeword import WakeWordRuntime

SAMPLE_RATE = 16000
SPEECH_FRAME_SAMPLES = SAMPLE_RATE // 50
SPEECH_WINDOW = np.hanning(SPEECH_FRAME_SAMPLES).astype(np.float32)
# With 20 ms frames, FFT bins are 50 Hz apart. Voice activity uses 200 to 4000 Hz.
SPEECH_BINS = slice(4, 81)
SPEECH_ENERGY_SCALE = 2.0 / (SPEECH_FRAME_SAMPLES * np.sum(SPEECH_WINDOW**2) * 32768.0**2)
PCM_BYTES_PER_SECOND = SAMPLE_RATE * 2
PRE_ROLL_BYTES = int(1.8 * PCM_BYTES_PER_SECOND)
TAIL_BYTES = int(0.50 * PCM_BYTES_PER_SECOND)
SILENCE_BYTES = int(0.28 * PCM_BYTES_PER_SECOND)
MIN_VOICE_BYTES = int(0.16 * PCM_BYTES_PER_SECOND)
MAX_SEGMENT_BYTES = int(1.75 * PCM_BYTES_PER_SECOND)
MAX_SILENCE_WAIT_BYTES = PCM_BYTES_PER_SECOND
MIN_RMS = 0.004
NOISE_HISTORY_FRAMES = 150
NOISE_MARGIN = 1.45
MIN_WORD_CONFIDENCE = 0.75
MIN_STOP_WORD_CONFIDENCE = 0.80
MAX_INTERRUPTION_THRESHOLD = 0.012
INTERRUPTION_HEAD_BYTES = int(1.05 * PCM_BYTES_PER_SECOND)
MAX_INTERRUPTION_BYTES = int(2.2 * PCM_BYTES_PER_SECOND)
MIN_INTERRUPTION_VOICE_BYTES = int(0.28 * PCM_BYTES_PER_SECOND)
COMMAND_PRE_ROLL_BYTES = int(0.12 * PCM_BYTES_PER_SECOND)
TRAINED_WAKE_LOOKBACK_SECONDS = 1.2
MAX_WAKE_WORD_GAP_SECONDS = 0.40
MODEL_NAME = "vosk-model-small-en-us-0.15"
SIMILAR_PHRASES = (
    "hey anna", "hey henry", "hey hannah", "hey ann", "hey andrew",
    "hey anthony", "hey emma", "hey on a", "hey harry", "hey heather",
    "hey terry", "hey harvey", "hey hank",
)
STOP_PHRASE = r"(?:stop(?: (?:listening|talking|speaking))?|shut up|be quiet)"
STOP_COMMAND = re.compile(
    rf"(?:(?:hey )?(?:anna|henry) )?(?:please )?(?:(?:can|could|would) you )?(?:please )?"
    rf"{STOP_PHRASE}(?:(?: and)? {STOP_PHRASE})?(?: (?:anna|henry))?(?: please)?"
)
STOP_BEGINNING = re.compile(
    r"^(?:(?:hey )?(?:anna|henry) |please |(?:can|could|would) you )*(?:stop|shut|be quiet)\b"
)
STOP_WORDS = frozenset({"stop", "talking", "speaking", "listening", "shut", "up", "quiet"})


def _speech_levels(pcm: bytes, *, include_partial: bool = False) -> np.ndarray:
    samples = np.frombuffer(pcm, dtype="<i2")
    remainder = len(samples) % SPEECH_FRAME_SAMPLES
    if remainder and include_partial:
        samples = np.pad(samples, (0, SPEECH_FRAME_SAMPLES - remainder))
    elif remainder:
        samples = samples[:-remainder]
    frames = samples.reshape(-1, SPEECH_FRAME_SAMPLES) * SPEECH_WINDOW
    spectrum = np.fft.rfft(frames, axis=1)[:, SPEECH_BINS]
    return np.sqrt(np.sum(np.abs(spectrum)**2, axis=1) * SPEECH_ENERGY_SCALE)


def spoken_stop_command(text: str) -> bool:
    phrase = " ".join(text.casefold().translate(str.maketrans(",.!?", "    ")).split())
    return STOP_COMMAND.fullmatch(phrase) is not None


def matches_playback(words: list[str], replies: tuple[str, ...]) -> bool:
    similarity = 0.72 if len(words) >= 4 else 0.80
    for reply in replies:
        spoken = re.findall(r"[a-z0-9]+", reply.casefold())
        for length in range(max(1, len(words) - 1), len(words) + 2):
            for start in range(len(spoken) - length + 1):
                heard = spoken[start : start + length]
                if SequenceMatcher(None, words, heard, autojunk=False).ratio() >= similarity:
                    return True
    return False


class InterruptionCandidate(NamedTuple):
    audio: bytes
    complete: bool


class WakeCheck(NamedTuple):
    phrase: str | None
    trailing: bytes = b""
    rejected_greeting: bool = False
    preroll: bytes = b""


class Interruption(NamedTuple):
    audio: bytes
    stop: bool
    wake: WakeCheck | None = None


class WakeCandidate(NamedTuple):
    phrases: tuple[str, ...]
    audio: bytes
    trained: bool


class WakeVerifier:
    def __init__(self, model_path: Path) -> None:
        from vosk import KaldiRecognizer, Model, SetLogLevel

        if not (model_path / "am" / "final.mdl").is_file():
            raise FileNotFoundError("Install the local wake phrase verifier model first.")
        SetLogLevel(-1)
        self.model = Model(str(model_path))
        self.recognizer_factory = KaldiRecognizer
        self.interruption_decoder = KaldiRecognizer(self.model, SAMPLE_RATE)
        self.interruption_decoder.SetWords(True)
        self.interruption_lock = Lock()
        self.interruption_bytes = 0
        self._recognize(bytes(PCM_BYTES_PER_SECOND // 4))
        self.history = PcmRingBuffer(PRE_ROLL_BYTES + TAIL_BYTES)
        self.recent_levels: deque[float] = deque(maxlen=NOISE_HISTORY_FRAMES)
        self.reset()

    def reset(self) -> None:
        self.history.clear()
        self.tail_bytes_left = 0
        self.voiced_bytes = 0
        self.silence_bytes = 0
        self.segment_bytes = 0
        self.wait_for_silence = False
        self.pause_bytes = 0
        self.interruption_probed = False

    def _voice_window_ready(
        self, pcm: bytes, threshold: float | None = None, *, max_segment: int = MAX_SEGMENT_BYTES
    ) -> bool:
        levels = _speech_levels(pcm, include_partial=True)
        if not levels.size:
            return False
        rms = float(np.sqrt(np.mean(levels * levels)))
        if threshold is None:
            threshold = self.command_threshold()
            self.recent_levels.extend(levels)
        voiced = rms >= threshold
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
            self.silence_bytes >= SILENCE_BYTES or self.segment_bytes >= max_segment
        )

    def command_threshold(self) -> float:
        floor = float(np.quantile(tuple(self.recent_levels), 0.25)) if self.recent_levels else 0.0
        return max(MIN_RMS, floor * NOISE_MARGIN)

    def voiced_frames(self, pcm: bytes, threshold: float) -> np.ndarray:
        return _speech_levels(pcm) >= threshold

    def process(self, pcm: bytes, detector: WakeWordRuntime) -> WakeCandidate | None:
        if not pcm:
            return None
        self.history.append(pcm)
        voice_window_ready = self._voice_window_ready(pcm)
        detections = detector.process_pcm(pcm)
        trained = bool(self.tail_bytes_left)
        if trained:
            self.tail_bytes_left = max(0, self.tail_bytes_left - len(pcm))
            ready = self.tail_bytes_left == 0
        elif detections:
            self.tail_bytes_left = TAIL_BYTES
            ready = False
        else:
            ready = voice_window_ready
        if not ready:
            return None
        phrases = self.configured_phrases(detector)
        audio = self.history.snapshot()
        continuing_speech = self.silence_bytes < SILENCE_BYTES
        self.reset()
        self.wait_for_silence = continuing_speech
        return WakeCandidate(phrases, audio, trained) if phrases else None

    @staticmethod
    def configured_phrases(detector: WakeWordRuntime) -> tuple[str, ...]:
        return tuple(
            phrase for phrase in detector.health().get("models", ())
            if phrase.lower().startswith("hey ") and phrase[4:].strip()
        )

    def interruption_candidate(self, pcm: bytes, threshold: float) -> InterruptionCandidate | None:
        self.history.append(pcm)
        threshold = min(threshold, MAX_INTERRUPTION_THRESHOLD)
        if self._voice_window_ready(pcm, threshold, max_segment=MAX_INTERRUPTION_BYTES):
            paused = self.silence_bytes >= SILENCE_BYTES
            audio = self.history.snapshot()
            self.reset()
            self.wait_for_silence = not paused
            return InterruptionCandidate(audio, paused)
        if (
            not self.interruption_probed
            and self.voiced_bytes >= MIN_INTERRUPTION_VOICE_BYTES
            and self.segment_bytes >= INTERRUPTION_HEAD_BYTES
        ):
            self.interruption_probed = True
            return InterruptionCandidate(self.history.snapshot(), False)
        return None

    def confirm_interruption(
        self, pcm: bytes, replies: tuple[str, ...], complete: bool = True, phrases: tuple[str, ...] = ()
    ) -> Interruption | None:
        words = self._recognize(pcm)
        if not words or sum(word["conf"] >= MIN_WORD_CONFIDENCE for word in words) * 3 < len(words) * 2:
            return None
        transcript = " ".join(word["word"] for word in words)
        if matches_playback(re.findall(r"[a-z0-9]+", transcript), replies):
            return None
        if not complete and STOP_BEGINNING.match(transcript):
            # "Stop talking" can be the beginning of a longer request. Wait
            # for a pause before treating it as a command to close the turn.
            return None
        stop = spoken_stop_command(transcript) and all(
            word["conf"] >= MIN_STOP_WORD_CONFIDENCE for word in words if word["word"] in STOP_WORDS
        )
        if not stop and len(words) == 1 and transcript not in {"why", "when", "where", "how", "what", "who"}:
            return None
        start = round(words[0]["start"] * SAMPLE_RATE) * 2
        audio = pcm[max(0, start - COMMAND_PRE_ROLL_BYTES):]
        wake = self.confirm(phrases, audio) if not stop and phrases else None
        return Interruption(audio, stop, wake if wake and wake.phrase else None)

    def _recognize(self, pcm: bytes, grammar: list[str] | None = None) -> list[dict]:
        if grammar is not None:
            recognizer = self.recognizer_factory(self.model, SAMPLE_RATE, json.dumps(grammar))
            recognizer.SetWords(True)
            return self._decode(recognizer, pcm)

        with self.interruption_lock:
            # Keep the decoding graph warm. Vosk starts a fresh utterance
            # after FinalResult but reports timestamps across all the input.
            offset = self.interruption_bytes / PCM_BYTES_PER_SECOND
            recognized = self._decode(self.interruption_decoder, pcm)
            self.interruption_bytes += len(pcm)
        for word in recognized:
            word["start"] = max(0.0, word["start"] - offset)
            word["end"] = max(0.0, word["end"] - offset)
        return recognized

    @staticmethod
    def _decode(recognizer, pcm: bytes) -> list[dict]:
        recognized = []
        block_bytes = PCM_BYTES_PER_SECOND // 5
        for start in range(0, len(pcm), block_bytes):
            end = start + block_bytes
            if recognizer.AcceptWaveform(pcm[start:end]) and end < len(pcm):
                recognized.extend(json.loads(recognizer.Result()).get("result", []))
        recognized.extend(json.loads(recognizer.FinalResult()).get("result", []))
        return recognized

    def confirm(self, phrases: tuple[str, ...], pcm: bytes, *, trained: bool = False) -> WakeCheck:
        # Let other greetings, similar names, and unknown speech win the
        # decode. A grammar with just the wake words forces false matches.
        candidates = {tuple(phrase.lower().split()): phrase for phrase in phrases}
        alternatives = dict.fromkeys(("hey", "[unk]", *SIMILAR_PHRASES))
        for expected in candidates:
            name = " ".join(expected[1:])
            alternatives.update(dict.fromkeys((
                " ".join(expected), name, f"hi {name}", f"hello {name}", f"okay {name}",
            )))
        recognized = self._recognize(pcm, list(alternatives))
        earliest_end = len(pcm) / PCM_BYTES_PER_SECOND - TRAINED_WAKE_LOOKBACK_SECONDS
        spoken = tuple(word["word"] for word in recognized)
        # Trained detections can follow unrelated speech already in the local pre-roll.
        # Keep the speech-only backup limited to the start of its captured utterance.
        starts = range(len(recognized) - 1, -1, -1) if trained else (0,)
        for start in starts:
            for expected, phrase in candidates.items():
                end_word = start + len(expected)
                if spoken[start:end_word] != expected:
                    continue
                words = recognized[start:end_word]
                if trained and words[-1]["end"] < earliest_end:
                    continue
                if any(word["conf"] < MIN_WORD_CONFIDENCE for word in words) or any(
                    after["start"] - before["end"] > MAX_WAKE_WORD_GAP_SECONDS
                    for before, after in pairwise(words)
                ):
                    continue
                end = min(len(pcm), round(words[-1]["end"] * SAMPLE_RATE) * 2)
                return WakeCheck(phrase, pcm[end:], preroll=pcm[max(0, end - COMMAND_PRE_ROLL_BYTES):end])
        rejected_greeting = any(
            candidate.startswith(("hey ", "hi ", "hello ", "okay "))
            and spoken[: len(candidate.split())] == tuple(candidate.split())
            for candidate in alternatives
        )
        return WakeCheck(None, rejected_greeting=rejected_greeting)
