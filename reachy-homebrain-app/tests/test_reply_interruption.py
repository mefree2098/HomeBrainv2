from collections import deque
from threading import Lock

import numpy as np
import pytest

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.conversation.wake import (
    NOISE_HISTORY_FRAMES,
    PCM_BYTES_PER_SECOND,
    SAMPLE_RATE,
    WakeCheck,
    WakeVerifier,
    spoken_stop_command,
)


def test_steady_fan_noise_does_not_mask_quiet_speech():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.history = PcmRingBuffer(PCM_BYTES_PER_SECOND)
    verifier.recent_levels = deque(maxlen=NOISE_HISTORY_FRAMES)
    verifier.reset()

    seconds = np.arange(SAMPLE_RATE // 50) / SAMPLE_RATE
    fan = 0.025 * np.sin(2 * np.pi * 120 * seconds)
    speech = 0.009 * np.sin(2 * np.pi * 900 * seconds)
    room_audio = (32768 * fan).astype("<i2").tobytes()
    speaking = (32768 * (fan + speech)).astype("<i2").tobytes()

    for _ in range(NOISE_HISTORY_FRAMES):
        assert not verifier._voice_window_ready(room_audio)
    threshold = verifier.command_threshold()
    assert not verifier.voiced_frames(room_audio, threshold).any()
    assert verifier.voiced_frames(speaking, threshold).all()


@pytest.mark.parametrize(
    ("transcript", "speaker", "is_stop", "accepted"),
    [
        ("the high will be cloudy", "Today the high will be cloudy and cool.", False, False),
        ("today the high is cloudy", "Today the high will be cloudy and cool.", False, False),
        ("what about tomorrow", "Today the high will be cloudy and cool.", False, True),
        ("stop listening", "Today the high will be cloudy and cool.", True, True),
        ("stop talking", "Today the high will be cloudy and cool.", True, True),
        ("stop talking and shut up", "Today the high will be cloudy and cool.", True, True),
        ("stop", "Today the high will be cloudy and cool.", True, True),
        ("stop talking about the weather", "Today the high will be cloudy and cool.", False, True),
        ("shut up", 'The customer said "shut up" and walked away.', False, False),
        ("why", "Today the high will be cloudy and cool.", False, True),
    ],
)
def test_only_new_speech_interrupts_playback(transcript, speaker, is_stop, accepted):
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier._recognize = lambda _pcm: [
        {"word": word, "conf": 0.99, "start": 0.15 + index / 8}
        for index, word in enumerate(transcript.split())
    ]
    pcm = bytes(24_000)

    interruption = verifier.confirm_interruption(pcm, (speaker,))

    if accepted:
        assert interruption.stop is is_stop
        assert interruption.audio and len(interruption.audio) < len(pcm)
    else:
        assert interruption is None


def test_incomplete_stop_waits_for_a_pause():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier._recognize = lambda _pcm: [
        {"word": "stop", "conf": 0.99, "start": 0.15},
        {"word": "talking", "conf": 0.99, "start": 0.32},
    ]
    pcm = bytes(24_000)

    assert verifier.confirm_interruption(pcm, (), complete=False) is None
    assert verifier.confirm_interruption(pcm, (), complete=True).stop
    assert spoken_stop_command("Anna, please stop talking.")
    assert not spoken_stop_command("Who said shut up?")


def test_verified_wake_phrase_starts_a_fresh_turn_during_a_reply():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier._recognize = lambda _pcm: [
        {"word": "hey", "conf": 0.99, "start": 0.0},
        {"word": "henry", "conf": 0.99, "start": 0.2},
    ]
    pcm = bytes(24_000)
    phrases = ("Hey Anna", "Hey Henry")
    wake = WakeCheck("Hey Henry", b"command audio")
    verifier.confirm = lambda _phrases, _audio: wake

    interruption = verifier.confirm_interruption(pcm, (), phrases=phrases)
    assert interruption.wake == wake
    assert not interruption.stop
    assert verifier.confirm_interruption(pcm, ("Say Hey Henry to begin.",), phrases=phrases) is None
    verifier.confirm = lambda _phrases, _audio: WakeCheck(None)
    assert verifier.confirm_interruption(pcm, (), phrases=phrases).wake is None


def test_reused_decoder_returns_timestamps_relative_to_each_capture():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.interruption_decoder = object()
    verifier.interruption_lock = Lock()
    verifier.interruption_bytes = 0
    results = iter([
        [{"word": "stop", "start": 0.2, "end": 0.7}],
        [{"word": "why", "start": 1.2, "end": 1.6}],
    ])
    verifier._decode = lambda _recognizer, _pcm: next(results)
    pcm = bytes(PCM_BYTES_PER_SECOND)

    assert verifier._recognize(pcm)[0]["start"] == pytest.approx(0.2)
    following = verifier._recognize(pcm)[0]
    assert following["start"] == pytest.approx(0.2)
    assert following["end"] == pytest.approx(0.6)
