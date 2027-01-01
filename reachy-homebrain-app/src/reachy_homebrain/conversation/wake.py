"""Confirm a wake-word candidate from the local microphone before sharing audio."""

import json
import logging
import re
from collections import deque
from difflib import SequenceMatcher
from itertools import pairwise
from pathlib import Path
from threading import Lock
from typing import NamedTuple

import numpy as np

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.wakeword import WakeWordDetection, WakeWordRuntime

SAMPLE_RATE = 16000
PCM_BYTES_PER_SECOND = SAMPLE_RATE * 2
WAKE_HISTORY_BYTES = int(2.3 * PCM_BYTES_PER_SECOND)
TRAINED_TAIL_BYTES = int(0.16 * PCM_BYTES_PER_SECOND)
SILENCE_BYTES = int(0.28 * PCM_BYTES_PER_SECOND)
SLEEP_QUIET_BYTES = int(0.42 * PCM_BYTES_PER_SECOND)
WAKE_UP_PAUSE_SECONDS = 4.0
WAKE_UP_COMMANDS = ("wake up", "please wake up", "wake up please", "could you wake up", "can you wake up")
SLEEP_GRAMMAR = (
    "[unk]", "go to sleep", "please", "could you", "can you", "would you",
    # Give negations, questions, continuations and similar requests their own paths.
    "don't go to sleep", "do not go to sleep", "never", "when should i go to sleep",
    "i want to go to sleep", "go to sleep and", "at", "now", "do you", "did you", "how do i",
    "tell me", "say", "put the baby to sleep", "sing me to sleep", "wake up",
    "go to school", "go to the store", "go to the street", "turn off the lights",
)
MIN_VOICE_BYTES = int(0.16 * PCM_BYTES_PER_SECOND)
MIN_RMS = 0.004
MIN_WORD_CONFIDENCE = 0.75
MIN_UNASSISTED_CONFIDENCE = 0.90
MIN_STOP_WORD_CONFIDENCE = 0.80
MIN_FOCUSED_STOP_WORD_CONFIDENCE = 0.65
STOP_FINAL_WORD_MARGIN_SECONDS = 0.18
STOP_WINDOW_BYTES = int(1.6 * PCM_BYTES_PER_SECOND)
MAX_INTERRUPTION_THRESHOLD = 0.012
INTERRUPTION_HEAD_BYTES = int(0.75 * PCM_BYTES_PER_SECOND)
MAX_INTERRUPTION_BYTES = int(2.2 * PCM_BYTES_PER_SECOND)
MIN_INTERRUPTION_VOICE_BYTES = int(0.28 * PCM_BYTES_PER_SECOND)
INTERRUPTION_RECHECK_BYTES = int(0.45 * PCM_BYTES_PER_SECOND)
WAKE_PROBE_BYTES = int(0.70 * PCM_BYTES_PER_SECOND)
WAKE_RECHECK_BYTES = int(0.40 * PCM_BYTES_PER_SECOND)
WAKE_FINAL_WORD_MARGIN_SECONDS = 0.12
COMMAND_PRE_ROLL_BYTES = int(0.12 * PCM_BYTES_PER_SECOND)
TRAINED_WAKE_LOOKBACK_SECONDS = 1.2
MAX_WAKE_WORD_GAP_SECONDS = 0.40
MODEL_NAME = "vosk-model-small-en-us-0.15"
LOGGER = logging.getLogger(__name__)
SIMILAR_PHRASES = (
    "hey anna", "hey henry", "hey hannah", "hey ann", "hey andrew",
    "hey anthony", "hey emma", "hey on a", "hey harry", "hey heather",
    "hey terry", "hey harvey", "hey hank", "hey there", "hey andy", "hey ann marie",
)
STOP_DIRECTIVES = ("stop talking", "stop speaking", "stop listening", "shut up", "be quiet")
STOP_PHRASE = "(?:stop|" + "|".join(STOP_DIRECTIVES) + ")"
STOP_COMMAND = re.compile(
    rf"(?:(?:hey )?(?:anna|henry) )?(?:please )?(?:(?:can|could|would) you )?(?:please )?"
    rf"{STOP_PHRASE}(?:(?: and)? {STOP_PHRASE})?(?: (?:anna|henry))?(?: please)?"
)
STOP_WORDS = frozenset({"stop", "talking", "speaking", "listening", "shut", "up", "quiet"})
STOP_GRAMMAR = (
    "[unk]", "stop", *STOP_DIRECTIVES, "please", "can you", "could you", "would you",
    "hey anna", "hey henry", "anna", "henry", "and",
    # Alternatives let a request to keep speaking or change topics win the decode.
    "start talking", "keep talking", "do not stop", "don't stop", "never stop",
    "stop talking about", "stop listening to", "be quiet for", "shut up when",
    "who said", "say", "read", "tell", "if", "until",
)


def spoken_stop_command(text: str) -> bool:
    phrase = " ".join(text.casefold().translate(str.maketrans(",.!?", "    ")).split())
    return STOP_COMMAND.fullmatch(phrase) is not None


def spoken_sleep_command(text: str) -> bool:
    phrase = " ".join(text.casefold().translate(str.maketrans(",.!?", "    ")).split())
    command = r"(?:(?:can|could|would) you )?(?:please )?go to sleep(?: please)?"
    return re.fullmatch(command, phrase) is not None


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
    greeting: bytes = b""


class Interruption(NamedTuple):
    audio: bytes
    stop: bool
    wake: WakeCheck | None = None


class WakeCandidate(NamedTuple):
    phrases: tuple[str, ...]
    audio: bytes
    trained: bool
    complete: bool = True


def _wake_grammar(phrases: tuple[str, ...]) -> list[str]:
    # Similar names and greetings let the decoder reject a near miss.
    alternatives = dict.fromkeys(("hey", "[unk]", *SIMILAR_PHRASES))
    for phrase in phrases:
        expected = phrase.lower().split()
        name = " ".join(expected[1:])
        alternatives.update(dict.fromkeys((
            " ".join(expected), name, f"hi {name}", f"hello {name}", f"okay {name}",
        )))
    return list(alternatives)


def _request_grammar(phrases: tuple[str, ...], trained: bool) -> list[str]:
    # Include common transitions from a name straight into a request. Give
    # similar greetings the same transitions when there's no trained hit.
    # The full command still goes to the ordinary speech transcriber.
    alternatives = _wake_grammar(phrases)
    greetings = phrases if trained else (
        *phrases, "hey hannah", "hey emma", "hey harry", "hey there", "hey andy",
    )
    for greeting in greetings:
        for first in ("turn", "what", "can", "go", "wake", "please", "could"):
            alternatives.append(f"{greeting.casefold()} {first}")
    return alternatives


def _confident_phrase(words: list[dict], minimum: float = MIN_WORD_CONFIDENCE) -> bool:
    return all(word["conf"] >= minimum for word in words) and all(
        after["start"] - before["end"] <= MAX_WAKE_WORD_GAP_SECONDS
        for before, after in pairwise(words)
    )


class SleepCommandListener:
    """Check the first complete command, requiring a configured wake name."""

    def __init__(
        self, verifier: "WakeVerifier", confirmed: str | None = None, *,
        follow_up_phrases: tuple[str, ...] = (),
    ) -> None:
        self.phrase = confirmed
        names = (confirmed,) if confirmed else follow_up_phrases
        self.greetings = {tuple(name.casefold().split()): name for name in names}
        alternatives = [confirmed.casefold()] if confirmed else _wake_grammar(names)
        grammar = list(dict.fromkeys((*alternatives, *SLEEP_GRAMMAR)))
        self.decoder = verifier.recognizer_factory(verifier.model, SAMPLE_RATE, json.dumps(grammar))
        self.decoder.SetWords(True)
        self.finished = False

    def process(self, pcm: bytes) -> bool:
        if self.finished or not self.decoder.AcceptWaveform(pcm):
            return False
        words = json.loads(self.decoder.Result()).get("result", [])
        # A follow-up opens on speech alone. It must include a fresh name to
        # authorize local sleep, even when the last reply used the same voice.
        for greeting, phrase in self.greetings.items():
            prefix = words[:len(greeting)]
            if tuple(word["word"] for word in prefix) != greeting:
                continue
            if self.phrase is None and not _confident_phrase(prefix):
                self.finished = True
                return False
            self.phrase = phrase
            words = words[len(greeting):]
            self.greetings = {}
            break
        if not words:
            return False
        # Never reinterpret the end of a longer request as a standalone directive.
        self.finished = True
        return (
            self.phrase is not None and _confident_phrase(words)
            and spoken_sleep_command(" ".join(word["word"] for word in words))
        )


class SleepListener:
    """Stream local audio to Vosk and match a named command across speech boundaries."""

    def __init__(self, recognizer_factory, model, phrases: tuple[str, ...], *, quiet: bool = False) -> None:
        self.quiet = quiet
        self.reason = ""
        self.phrases = phrases
        self.names = {phrase.casefold(): phrase for phrase in phrases}
        self.commands = {
            f"{name} {command}": phrase
            for name, phrase in self.names.items()
            for command in WAKE_UP_COMMANDS
        }
        # Similar names and competing requests keep the grammar from forcing a match.
        grammar = [
            *_wake_grammar(phrases), *WAKE_UP_COMMANDS, "don't wake up", "do not wake up",
            "wake up the kids", "wake up at five", "what's up", "get up", "wait up",
            "go to sleep", "turn on the lights", "are you awake",
            *self.commands,
            # Include the transition from a name to a negation. Otherwise the
            # decoder can drop a quiet "don't" between the name and "wake up".
            *(f"{name} {suffix}" for name in self.names for suffix in ("don't wake up", "do not wake up")),
            "hey hannah wake up", "hey harry wake up", "hey emma wake up",
        ]
        self.decoder = recognizer_factory(model, SAMPLE_RATE, json.dumps(grammar))
        self.decoder.SetWords(True)
        self.pending: tuple[str, float] | None = None
        self.audio_bytes = 0
        self.detected_at: dict[str, float] = {}
        self.quiet_bytes = 0

    def process(self, pcm: bytes, detections: list[WakeWordDetection]) -> str | None:
        self.audio_bytes += len(pcm)
        now = self.audio_bytes / PCM_BYTES_PER_SECOND
        for detection in detections:
            if detection.label in self.phrases:
                self.detected_at[detection.label] = now

        # A brief quiet tail after a trained hit can finish a short greeting
        # sooner. In noise, let the streaming decoder find its own endpoint.
        if self.detected_at and now - max(self.detected_at.values()) <= TRAINED_WAKE_LOOKBACK_SECONDS:
            samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32)
            quiet = np.mean(samples * samples) < (MIN_RMS * 32768) ** 2
            self.quiet_bytes = self.quiet_bytes + len(pcm) if quiet else 0
        else:
            self.quiet_bytes = 0
        if self.decoder.AcceptWaveform(pcm):
            result = self.decoder.Result()
        elif self.quiet_bytes >= SLEEP_QUIET_BYTES:
            result = self.decoder.FinalResult()
        else:
            return None
        self.quiet_bytes = 0
        words = json.loads(result).get("result", [])
        if not words:
            return None
        pending, self.pending = self.pending, None
        hits, self.detected_at = self.detected_at, {}
        spoken = " ".join(word["word"] for word in words)

        def matched(phrase: str, end: float) -> bool:
            hit = hits.get(phrase)
            return hit is not None and -0.4 <= hit - end <= 0.55

        if spoken in self.names and _confident_phrase(words):
            phrase = self.names[spoken]
            end = words[-1]["end"]
            # Compare audio times, not wall time. Backlogged or stale predictions
            # must never validate a later utterance, even for the same name.
            verified = matched(phrase, end) and 0 <= now - end <= 1.5
            if self.quiet and not verified:
                return None
            if verified and not self.quiet:
                self.reason = "dual_name"
                LOGGER.info("Sleep listener confirmed a standalone wake phrase with both local models")
                return phrase
            self.pending = phrase, end
            LOGGER.info("Sleep listener heard a configured name and is waiting for the wake command")
            return None
        if spoken in WAKE_UP_COMMANDS and pending is not None and _confident_phrase(words):
            phrase, end = pending
            if 0 <= words[0]["start"] - end <= WAKE_UP_PAUSE_SECONDS:
                self.reason = "dual_paused_command" if self.quiet else "paused_command"
                return phrase
        phrase = self.commands.get(spoken)
        if phrase:
            split = len(phrase.split())
            gap = words[split]["start"] - words[split - 1]["end"]
            if (
                (not self.quiet or matched(phrase, words[split - 1]["end"]))
                and 0 <= gap <= WAKE_UP_PAUSE_SECONDS
                and _confident_phrase(words[:split])
                and _confident_phrase(words[split:])
            ):
                self.reason = "dual_command" if matched(phrase, words[split - 1]["end"]) else "speech_command"
                return phrase
        return None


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
        self.history = PcmRingBuffer(WAKE_HISTORY_BYTES)
        self.recent_levels: deque[float] = deque(maxlen=32)
        self.reset()

    def reset(self) -> None:
        self.history.clear()
        self.sleep_listener: SleepListener | None = None
        self.trained_age_bytes = 0
        self.voiced_bytes = 0
        self.silence_bytes = 0
        self.segment_bytes = 0
        self.interruption_probe_bytes = 0
        self.wake_probe_bytes = 0
        self.wake_window_complete = False
        self.trained_phrases: tuple[str, ...] = ()

    def _voice_window_complete(self, pcm: bytes, threshold: float | None = None) -> bool:
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        rms = float(np.sqrt(np.mean(samples * samples)))
        if threshold is None:
            threshold = max(MIN_RMS, min(self.recent_levels, default=0.0) * 1.7)
            self.recent_levels.append(rms)
        voiced = rms >= threshold
        self.silence_bytes = 0 if voiced else self.silence_bytes + len(pcm)
        if voiced:
            self.voiced_bytes += len(pcm)
        if not self.voiced_bytes:
            return False
        self.segment_bytes += len(pcm)
        if self.voiced_bytes < MIN_VOICE_BYTES and self.silence_bytes >= SILENCE_BYTES:
            self.voiced_bytes = self.segment_bytes = 0
            return False
        return self.voiced_bytes >= MIN_VOICE_BYTES and self.silence_bytes >= SILENCE_BYTES

    def command_threshold(self) -> float:
        floor = float(np.quantile(tuple(self.recent_levels), 0.4)) if self.recent_levels else 0.0
        return max(MIN_RMS, min(0.045, floor * 1.9))

    def voiced_frames(self, pcm: bytes, threshold: float) -> np.ndarray:
        frame_samples = SAMPLE_RATE // 50
        samples = np.frombuffer(pcm, dtype="<i2")
        frame_count = len(samples) // frame_samples
        frames = samples[: frame_count * frame_samples].reshape(-1, frame_samples).astype(np.float32) / 32768
        rms = np.sqrt(np.mean(frames * frames, axis=1))
        return rms >= threshold

    def process(
        self, pcm: bytes, detector: WakeWordRuntime, *, allow_candidate: bool = True
    ) -> WakeCandidate | None:
        if not pcm:
            return None
        self.history.append(pcm)
        self.wake_probe_bytes += len(pcm)
        complete = self._voice_window_complete(pcm) or self.wake_window_complete
        detections = detector.process_pcm(pcm)
        if self.trained_phrases:
            self.trained_age_bytes += len(pcm)
            if self.trained_age_bytes > TRAINED_WAKE_LOOKBACK_SECONDS * PCM_BYTES_PER_SECOND:
                self.trained_phrases = ()
        if detections:
            configured = self.configured_phrases(detector)
            matches = tuple(hit.label for hit in detections if hit.label in configured)
            if matches:
                self.trained_phrases = matches
                self.trained_age_bytes = 0
        if not allow_candidate:
            self.wake_window_complete = complete
            return None

        trained = bool(self.trained_phrases)
        if trained and self.trained_age_bytes < TRAINED_TAIL_BYTES and not complete:
            return None
        first_trained_probe = trained and self.trained_age_bytes < self.wake_probe_bytes
        early = (
            self.voiced_bytes >= MIN_VOICE_BYTES and self.segment_bytes >= WAKE_PROBE_BYTES
            and self.wake_probe_bytes >= WAKE_RECHECK_BYTES
        )
        if not (first_trained_probe or complete or early):
            return None

        audio = self.history.snapshot()
        beginning_available = self.segment_bytes <= len(audio)
        self.wake_probe_bytes = 0
        self.wake_window_complete = False
        # A trained hit may only confirm its own label, including on a later
        # probe of the same utterance. Speech alone must start at its beginning.
        phrases = self.trained_phrases
        if not trained and beginning_available:
            phrases = self.configured_phrases(detector)
        if complete:
            self.reset()
        return WakeCandidate(phrases, audio, trained, complete) if phrases else None

    @staticmethod
    def configured_phrases(detector: WakeWordRuntime) -> tuple[str, ...]:
        return tuple(
            phrase for phrase in detector.health().get("models", ())
            if phrase.lower().startswith("hey ") and phrase[4:].strip()
        )

    def process_sleep(
        self, pcm: bytes, detector: WakeWordRuntime, *, quiet: bool = False,
    ) -> str | None:
        """Keep only the local wake recognizers active during sleep."""
        if not pcm:
            return None
        detections = detector.process_pcm(pcm)
        phrases = self.configured_phrases(detector)
        if not phrases:
            self.sleep_listener = None
            return None
        listener = self.sleep_listener
        if listener is None or listener.phrases != phrases or listener.quiet != quiet:
            listener = SleepListener(self.recognizer_factory, self.model, phrases, quiet=quiet)
            self.sleep_listener = listener
        return listener.process(pcm, detections)

    def interruption_candidate(
        self, pcm: bytes, threshold: float, *, allow_candidate: bool = True,
    ) -> InterruptionCandidate | None:
        if not pcm:
            return None
        self.history.append(pcm)
        self.interruption_probe_bytes += len(pcm)
        threshold = min(threshold, MAX_INTERRUPTION_THRESHOLD)
        complete = self._voice_window_complete(pcm, threshold)
        if not allow_candidate:
            return None
        if complete:
            audio = self.history.snapshot()[-MAX_INTERRUPTION_BYTES:]
            self.reset()
            return InterruptionCandidate(audio, True)
        if (
            self.voiced_bytes >= MIN_INTERRUPTION_VOICE_BYTES
            and self.segment_bytes >= INTERRUPTION_HEAD_BYTES
            and self.interruption_probe_bytes >= INTERRUPTION_RECHECK_BYTES
        ):
            # Keep overlap across probes so a command survives sustained playback or fan noise.
            self.interruption_probe_bytes = 0
            return InterruptionCandidate(self.history.snapshot()[-MAX_INTERRUPTION_BYTES:], False)
        return None

    def confirm_spoken_stop(self, pcm: bytes, replies: tuple[str, ...], complete: bool) -> bool:
        pcm = pcm[-STOP_WINDOW_BYTES:]
        words = self._recognize(pcm, list(STOP_GRAMMAR))
        known = [index for index, word in enumerate(words) if word["word"] != "[unk]"]
        if not known:
            return False
        # Allow residual speaker audio at the edges. Unknown speech inside the
        # command or a recognized continuation must not form a stop.
        command = words[known[0] : known[-1] + 1]
        transcript = " ".join(word["word"] for word in command)
        if not spoken_stop_command(transcript):
            return False
        directives = [phrase for phrase in STOP_DIRECTIVES if phrase in transcript]
        if not directives:
            if not complete or len(command) != len(words):
                return False
            directives = ["stop"]
        if any(matches_playback(phrase.split(), replies) for phrase in directives):
            return False
        confidence = [word["conf"] for word in command if word["word"] in STOP_WORDS]
        if (
            min(confidence) < MIN_FOCUSED_STOP_WORD_CONFIDENCE
            or sum(confidence) / len(confidence) < MIN_WORD_CONFIDENCE
        ):
            return False
        if any(
            after["start"] - before["end"] > MAX_WAKE_WORD_GAP_SECONDS
            for before, after in pairwise(command)
        ):
            return False
        final_word_age = len(pcm) / PCM_BYTES_PER_SECOND - command[-1]["end"]
        return complete or final_word_age >= STOP_FINAL_WORD_MARGIN_SECONDS

    def confirm_interruption(
        self, pcm: bytes, replies: tuple[str, ...], complete: bool = True, phrases: tuple[str, ...] = ()
    ) -> Interruption | None:
        if not complete:
            # A fragment during continuous playback is only enough to start a
            # new turn once a full wake phrase has been confirmed.
            wake = self.confirm(phrases, pcm, complete=False) if phrases else None
            if wake and wake.phrase and not matches_playback(wake.phrase.lower().split(), replies):
                return Interruption(pcm, False, wake)
            return None
        words = self._recognize(pcm)
        if not words or sum(word["conf"] >= MIN_WORD_CONFIDENCE for word in words) * 3 < len(words) * 2:
            return None
        transcript = " ".join(word["word"] for word in words)
        if matches_playback(re.findall(r"[a-z0-9]+", transcript), replies):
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

    def confirm(
        self, phrases: tuple[str, ...], pcm: bytes, *, trained: bool = False, complete: bool = True
    ) -> WakeCheck:
        candidates = {tuple(phrase.lower().split()): phrase for phrase in phrases}
        alternatives = _request_grammar(phrases, trained)
        recognized = self._recognize(pcm, alternatives)
        duration = len(pcm) / PCM_BYTES_PER_SECOND
        earliest_end = duration - TRAINED_WAKE_LOOKBACK_SECONDS
        minimum = MIN_WORD_CONFIDENCE if trained else MIN_UNASSISTED_CONFIDENCE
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
                if start and words[0]["start"] - recognized[start - 1]["end"] < 0.25:
                    continue
                if trained and words[-1]["end"] < earliest_end:
                    continue
                if not complete and duration - words[-1]["end"] < WAKE_FINAL_WORD_MARGIN_SECONDS:
                    continue
                if not _confident_phrase(words, minimum):
                    continue
                end = min(len(pcm), round(words[-1]["end"] * SAMPLE_RATE) * 2)
                begin = max(0, round(words[0]["start"] * SAMPLE_RATE) * 2 - COMMAND_PRE_ROLL_BYTES)
                return WakeCheck(phrase, pcm[end:], greeting=pcm[begin:end])
        rejected_greeting = any(
            candidate.startswith(("hey ", "hi ", "hello ", "okay "))
            and spoken[: len(candidate.split())] == tuple(candidate.split())
            for candidate in alternatives
        )
        return WakeCheck(None, rejected_greeting=rejected_greeting)
