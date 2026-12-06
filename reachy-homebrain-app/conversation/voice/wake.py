"""Confirm a wake-word candidate from the local microphone before sharing audio."""

import json
from pathlib import Path

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.wakeword import WakeWordRuntime

SAMPLE_RATE = 16000
PCM_BYTES_PER_SECOND = SAMPLE_RATE * 2
PRE_ROLL_BYTES = int(1.8 * PCM_BYTES_PER_SECOND)
TAIL_BYTES = int(0.50 * PCM_BYTES_PER_SECOND)
MIN_WORD_CONFIDENCE = 0.75
MODEL_NAME = "vosk-model-small-en-us-0.15"
SIMILAR_PHRASES = (
    "hey anna", "hey henry", "hey hannah", "hey ann", "hey andrew",
    "hey anthony", "hey emma", "hey on a", "hey harry", "hey heather",
    "hey terry", "hey harvey", "hey hank",
)


class WakeVerifier:
    def __init__(self, model_path: Path) -> None:
        from vosk import KaldiRecognizer, Model, SetLogLevel

        if not (model_path / "am" / "final.mdl").is_file():
            raise FileNotFoundError("Install the local wake phrase verifier model first.")
        SetLogLevel(-1)
        self.model = Model(str(model_path))
        self.recognizer_factory = KaldiRecognizer
        self.history = PcmRingBuffer(PRE_ROLL_BYTES + TAIL_BYTES)
        self.candidates: set[str] = set()
        self.tail_bytes_left = 0

    def reset(self) -> None:
        self.history.clear()
        self.candidates.clear()
        self.tail_bytes_left = 0

    def process(self, pcm: bytes, detector: WakeWordRuntime) -> tuple[tuple[str, ...], bytes] | None:
        self.history.append(pcm)
        pending = bool(self.candidates)
        for detection in detector.process_pcm(pcm):
            first_word, _, name = detection.label.lower().partition(" ")
            if first_word == "hey" and name.strip():
                self.candidates.add(detection.label)
        if not pending:
            if self.candidates:
                self.tail_bytes_left = TAIL_BYTES
            return None

        self.tail_bytes_left -= len(pcm)
        if self.tail_bytes_left > 0:
            return None
        phrases = tuple(sorted(self.candidates))
        audio = self.history.snapshot()
        self.reset()
        return phrases, audio

    def confirm(self, phrases: tuple[str, ...], pcm: bytes) -> tuple[str, bytes] | None:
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
        for expected, phrase in candidates.items():
            words = result.get("result", [])[: len(expected)]
            if tuple(word["word"] for word in words) == expected and all(
                word["conf"] >= MIN_WORD_CONFIDENCE for word in words
            ):
                end = min(len(pcm), round(words[-1]["end"] * SAMPLE_RATE) * 2)
                # Keep any command spoken in the same breath, after the wake phrase.
                return phrase, pcm[end:]
        return None
