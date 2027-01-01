import json
from collections import deque
from threading import Lock
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from reachy_homebrain.audio import PcmRingBuffer
from reachy_homebrain.conversation.wake import (
    MAX_INTERRUPTION_BYTES,
    PCM_BYTES_PER_SECOND,
    SLEEP_QUIET_BYTES,
    TRAINED_TAIL_BYTES,
    SleepCommandListener,
    WakeCheck,
    WakeVerifier,
    spoken_sleep_command,
    spoken_stop_command,
)
from reachy_homebrain.wakeword import WakeWordDetection


def test_only_explicit_sleep_requests_are_commands():
    assert spoken_sleep_command("Go to sleep!")
    assert spoken_sleep_command("Could you please go to sleep?")
    assert not spoken_sleep_command("Don't go to sleep.")
    assert not spoken_sleep_command("When should I go to sleep?")
    assert not spoken_sleep_command("Go to sleep and turn off the lights.")


@pytest.fixture
def sleep_verifier():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.history = PcmRingBuffer(PCM_BYTES_PER_SECOND)
    verifier.model = object()
    verifier.recognizer_factory = Mock()
    verifier.reset()
    detector = SimpleNamespace(
        process_pcm=Mock(return_value=[]), health=Mock(return_value={"models": ["Hey Anna", "Hey Henry"]}),
    )
    return verifier, detector


def sleep_result(transcript, start=0.0, confidence=0.96):
    words = [
        {"word": word, "conf": confidence, "start": start + i / 4, "end": start + (i + 1) / 4}
        for i, word in enumerate(transcript.split())
    ]
    return json.dumps({"result": words})


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("hey anna go to sleep", True),
        ("go to sleep", True),
        ("please go to sleep", True),
        ("can you go to sleep please", True),
        ("don't go to sleep", False),
        ("when should i go to sleep", False),
        ("go to sleep and turn off the lights", False),
        ("[unk] go to sleep", False),
        ("go to sleep [unk]", False),
        ("go to the store", False),
        ("wake up", False),
    ],
)
def test_local_sleep_waits_for_a_complete_command_without_a_provider_transcript(
    sleep_verifier, heard, expected,
):
    verifier, _ = sleep_verifier
    listener = SleepCommandListener(verifier, "Hey Anna")
    decoder = verifier.recognizer_factory.return_value
    decoder.AcceptWaveform.side_effect = [True, False, True]
    decoder.Result.side_effect = [sleep_result(""), sleep_result(heard)]
    assert not listener.process(b"pause after name")
    assert not listener.process(b"partial command")
    assert listener.process(b"speech boundary") is expected
    assert listener.finished
    assert not listener.process(b"another utterance")
    assert decoder.AcceptWaveform.call_count == 3


def test_local_sleep_accepts_a_pause_after_the_verified_name(sleep_verifier):
    verifier, _ = sleep_verifier
    listener = SleepCommandListener(verifier, "Hey Henry")
    decoder = verifier.recognizer_factory.return_value
    decoder.Result.side_effect = [sleep_result("hey henry"), sleep_result("go to sleep", start=2)]
    assert not listener.process(b"name")
    assert listener.process(b"command")


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("hey anna go to sleep", "Hey Anna"),
        ("hey henry please go to sleep", "Hey Henry"),
        ("go to sleep", None),
        ("hey hannah go to sleep", None),
        ("hi anna go to sleep", None),
        ("hey anna don't go to sleep", None),
        ("hey henry go to sleep and turn off the lights", None),
    ],
)
def test_local_follow_up_needs_a_fresh_configured_name(sleep_verifier, heard, expected):
    verifier, detector = sleep_verifier
    listener = SleepCommandListener(verifier, follow_up_phrases=verifier.configured_phrases(detector))
    decoder = verifier.recognizer_factory.return_value
    decoder.Result.return_value = sleep_result(heard)
    assert listener.process(b"follow up") is (expected is not None)
    if expected:
        assert listener.phrase == expected


def test_follow_up_validates_a_separate_greeting_before_the_command(sleep_verifier):
    verifier, _ = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    for name, confidence, expected in (("hey anna", 0.95, True), ("hey anna", 0.4, False),
                                       ("hey henry", 0.95, False)):
        listener = SleepCommandListener(verifier, follow_up_phrases=("Hey Anna",))
        decoder.Result.side_effect = [
            sleep_result(name, confidence=confidence), sleep_result("go to sleep", start=1.5),
        ]
        assert not listener.process(b"greeting")
        assert listener.process(b"command") is expected


def test_local_sleep_rejects_uncertain_or_disconnected_words(sleep_verifier):
    verifier, _ = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.Result.return_value = sleep_result("go to sleep", confidence=0.4)
    assert not SleepCommandListener(verifier, "Hey Anna").process(b"uncertain")
    result = json.loads(sleep_result("go to sleep"))
    result["result"][-1].update(start=2, end=2.25)
    decoder.Result.return_value = json.dumps(result)
    assert not SleepCommandListener(verifier, "Hey Anna").process(b"unrelated speech")


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("hey anna wake up", "Hey Anna"),
        ("hey henry please wake up", "Hey Henry"),
        ("hey anna could you wake up", "Hey Anna"),
        ("hey anna", None),
        ("wake up", None),
        ("hey anna wait up", None),
        ("hey hannah wake up", None),
        ("hey anna don't wake up", None),
        ("hey henry wake up the kids", None),
        ("hey henry what's up", None),
        ("hey henry turn on the lights", None),
    ],
)
def test_sleep_uses_local_speech_boundaries_even_in_continuous_noise(sleep_verifier, heard, expected):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.AcceptWaveform.side_effect = [False] * 6 + [True]
    decoder.Result.return_value = sleep_result(heard)
    loud = b"\x00\x20" * 16_000
    for _ in range(6):
        assert verifier.process_sleep(loud, detector) is None
    assert verifier.process_sleep(loud, detector) == expected
    verifier.recognizer_factory.assert_called_once()
    assert detector.process_pcm.call_count == decoder.AcceptWaveform.call_count == 7


@pytest.mark.parametrize("phrase", ("Hey Anna", "Hey Henry"))
def test_sleep_confirms_short_greeting_after_quiet_tail_once(sleep_verifier, phrase):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.AcceptWaveform.return_value = False
    decoder.FinalResult.return_value = sleep_result(phrase.lower())
    detector.process_pcm.side_effect = [[WakeWordDetection(phrase, 0.89)], [], [], []]
    assert verifier.process_sleep(b"\x00\x04" * 8000, detector) is None
    assert verifier.process_sleep(bytes(SLEEP_QUIET_BYTES - 2), detector) is None
    decoder.FinalResult.assert_not_called()
    assert verifier.process_sleep(bytes(2), detector) == phrase
    assert verifier.process_sleep(bytes(SLEEP_QUIET_BYTES), detector) is None
    decoder.FinalResult.assert_called_once()


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("hey anna", "Hey Anna"),
        ("hey henry", None),
        ("hi anna", None),
        ("hey hannah", None),
        ("hey anna don't wake up", None),
        ("hey anna wake up the kids", None),
        ("hey anna turn on the lights", None),
        ("she said hey anna", None),
        ("[unk]", None),
    ],
)
def test_sleep_requires_the_same_complete_greeting_in_noise(sleep_verifier, heard, expected):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.AcceptWaveform.side_effect = [False, True, True]
    decoder.Result.return_value = sleep_result(heard)
    detector.process_pcm.side_effect = [[WakeWordDetection("Hey Anna", 0.98)], [], []]
    loud = b"\x00\x20" * 8000
    assert verifier.process_sleep(loud, detector) is None
    assert verifier.process_sleep(loud, detector) == expected
    decoder.Result.return_value = sleep_result("hey anna", start=1)
    assert verifier.process_sleep(loud, detector) is None
    decoder.FinalResult.assert_not_called()


def test_sleep_expires_old_predictions_and_resets_on_model_change(sleep_verifier):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.AcceptWaveform.side_effect = [False, True, False, True]
    decoder.Result.side_effect = [sleep_result("hey anna", start=1.5), sleep_result("hey anna")]
    detection = [WakeWordDetection("Hey Anna", 0.98)]
    detector.process_pcm.side_effect = [detection, [], detection, []]
    loud = b"\x00\x20" * 8000
    assert verifier.process_sleep(loud, detector) is None
    assert verifier.process_sleep(loud * 3, detector) is None
    assert verifier.process_sleep(loud, detector) is None
    detector.health.return_value = {"models": ["Hey Anna"]}
    assert verifier.process_sleep(loud, detector) is None


@pytest.mark.parametrize("gap_index", (1, 2, 3))
def test_sleep_rejects_disconnected_words_even_in_one_result(sleep_verifier, gap_index):
    verifier, detector = sleep_verifier
    result = json.loads(sleep_result("hey anna wake up"))
    for word in result["result"][gap_index:]:
        word["start"] += 5.0
        word["end"] += 5.0
    verifier.recognizer_factory.return_value.Result.return_value = json.dumps(result)
    assert verifier.process_sleep(bytes(640), detector) is None


@pytest.mark.parametrize(
    ("gap", "interruption", "expected"),
    [
        (2.0, None, "Hey Henry"),
        (4.0, None, "Hey Henry"),
        (4.1, None, None),
        (2.0, "other speech", None),
        (2.0, "don't", None),
    ],
)
def test_paused_wake_needs_a_recent_name_and_no_intervening_speech(
    sleep_verifier, gap, interruption, expected,
):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.Result.return_value = sleep_result("hey henry")
    assert verifier.process_sleep(b"first", detector) is None
    decoder.Result.return_value = sleep_result(interruption or "", start=1)
    assert verifier.process_sleep(b"pause", detector) is None
    decoder.Result.return_value = sleep_result("wake up", start=0.5 + gap)
    assert verifier.process_sleep(b"second", detector) == expected
    assert verifier.process_sleep(b"repeat", detector) is None


def test_sleep_drops_pending_name_on_reset_or_configuration_change(sleep_verifier):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    decoder.Result.return_value = sleep_result("hey anna")
    assert verifier.process_sleep(b"first", detector) is None
    verifier.reset()
    decoder.Result.return_value = sleep_result("wake up", start=2)
    assert verifier.process_sleep(b"second", detector) is None
    decoder.Result.return_value = sleep_result("hey anna")
    assert verifier.process_sleep(b"first", detector) is None
    detector.health.return_value = {"models": ["Hey Henry"]}
    decoder.Result.return_value = sleep_result("wake up", start=2)
    assert verifier.process_sleep(b"second", detector) is None
    decoder.Result.return_value = sleep_result("hey anna wake up")
    assert verifier.process_sleep(b"disabled", detector) is None
    decoder.Result.return_value = sleep_result("hey henry wake up", confidence=0.3)
    assert verifier.process_sleep(b"uncertain", detector) is None
    detector.health.return_value = {"models": []}
    assert verifier.process_sleep(b"empty", detector) is None
    assert verifier.sleep_listener is None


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
    verifier._recognize = lambda _pcm, _grammar: [
        {"word": "stop", "conf": 0.99, "start": 0.15, "end": 0.30},
        {"word": "talking", "conf": 0.99, "start": 0.32, "end": 0.68},
    ]
    pcm = bytes(24_000)

    assert not verifier.confirm_spoken_stop(pcm, (), complete=False)
    assert verifier.confirm_spoken_stop(pcm, (), complete=True)
    assert spoken_stop_command("Anna, please stop talking.")
    assert not spoken_stop_command("Who said shut up?")


def test_interruption_probes_overlap_during_sustained_playback():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.history = PcmRingBuffer(3 * PCM_BYTES_PER_SECOND)
    verifier.reset()
    pcm = b"\x00\x04" * (PCM_BYTES_PER_SECOND // 100)
    probes = []
    for _ in range(200):
        candidate = verifier.interruption_candidate(pcm, threshold=0.01)
        if candidate is not None:
            probes.append(candidate)
    assert len(probes) >= 5
    assert all(not probe.complete for probe in probes)
    assert all(len(probe.audio) <= MAX_INTERRUPTION_BYTES for probe in probes)
    assert len(probes[-1].audio) > 2 * PCM_BYTES_PER_SECOND


def test_completed_stop_is_recognized_whilst_background_audio_keeps_vad_open():
    verifier = WakeVerifier.__new__(WakeVerifier)
    words = [
        {"word": "[unk]", "conf": 0.91, "start": 0.0, "end": 0.18},
        {"word": "stop", "conf": 0.77, "start": 0.2, "end": 0.38},
        {"word": "talking", "conf": 0.77, "start": 0.4, "end": 0.68},
        {"word": "[unk]", "conf": 0.71, "start": 0.71, "end": 0.91},
    ]
    verifier._recognize = lambda _pcm, _grammar: words
    pcm = bytes(PCM_BYTES_PER_SECOND)

    assert verifier.confirm_spoken_stop(pcm, ("It is cloudy today.",), complete=False)
    assert not verifier.confirm_spoken_stop(pcm, ('The phrase was "stop talking".',), complete=False)
    words[2]["end"] = 0.89
    assert not verifier.confirm_spoken_stop(pcm, (), complete=False)


@pytest.mark.parametrize("transcript", (
    "stop talking about", "keep talking", "don't stop talking", "who said shut up",
    "stop [unk] talking", "[unk] [unk]",
))
def test_focused_stop_ignores_continuations_and_unrelated_speech(transcript):
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier._recognize = lambda _pcm, _grammar: [
        {"word": word, "conf": 0.99, "start": index * 0.2, "end": index * 0.2 + 0.15}
        for index, word in enumerate(transcript.split())
    ]
    assert not verifier.confirm_spoken_stop(
        bytes(PCM_BYTES_PER_SECOND), ("It is cloudy today.",), complete=True,
    )


def test_unfinished_playback_probe_only_opens_a_turn_on_an_enrolled_wake():
    verifier = WakeVerifier.__new__(WakeVerifier)
    wake = WakeCheck("Hey Henry", b"next question")
    verifier.confirm = lambda _phrases, _pcm, *, complete: wake
    pcm = bytes(24_000)

    assert verifier.confirm_interruption(pcm, (), complete=False) is None
    phrases = ("Hey Anna", "Hey Henry")
    assert verifier.confirm_interruption(pcm, (), complete=False, phrases=phrases).wake is wake
    assert verifier.confirm_interruption(pcm, ("Say Hey Henry.",), complete=False, phrases=phrases) is None


def test_a_busy_stop_decoder_keeps_receiving_audio():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.history = PcmRingBuffer(3 * PCM_BYTES_PER_SECOND)
    verifier.reset()
    frame = b"\x00\x04" * 320
    for _ in range(50):
        assert verifier.interruption_candidate(frame, 0.01, allow_candidate=False) is None
    candidate = verifier.interruption_candidate(frame, 0.01)
    assert candidate is not None
    assert candidate.audio == frame * 51


def test_wake_probes_preserve_audio_when_a_confirmation_is_still_running():
    verifier = WakeVerifier.__new__(WakeVerifier)
    verifier.history = PcmRingBuffer(3 * PCM_BYTES_PER_SECOND)
    verifier.recent_levels = deque(maxlen=32)
    verifier.reset()
    detector = SimpleNamespace(
        health=lambda: {"models": ["Hey Anna", "Hey Henry"]},
        process_pcm=lambda _pcm: [],
    )
    voice = b"\x00\x04" * 320
    silence = bytes(len(voice))
    probes = []
    for frame in range(85):
        candidate = verifier.process(
            silence if frame % 8 == 0 else voice, detector, allow_candidate=frame < 55 or frame >= 78
        )
        if candidate is not None:
            probes.append(candidate)
            if len(probes) == 2:
                assert frame == 78
    assert len(probes) == 2
    assert all(not probe.complete and not probe.trained for probe in probes)
    assert probes[1].audio.startswith(probes[0].audio)


def test_fast_trained_probe_cannot_confirm_the_wrong_voice(sleep_verifier):
    verifier, detector = sleep_verifier
    verifier.recent_levels = deque(maxlen=32)
    detector.process_pcm.side_effect = [[WakeWordDetection("Hey Anna", 0.87)], [], [], []]
    assert verifier.process(b"\x00\x04" * 8000, detector) is None
    assert verifier.process(bytes(TRAINED_TAIL_BYTES - 2), detector) is None
    candidate = verifier.process(bytes(2), detector)
    assert candidate.trained and candidate.phrases == ("Hey Anna",)
    assert len(candidate.audio) == PCM_BYTES_PER_SECOND // 2 + TRAINED_TAIL_BYTES
    verifier._recognize = lambda *_: json.loads(sleep_result("hey henry"))["result"]
    assert not verifier.confirm(candidate.phrases, candidate.audio, trained=True).phrase
    final = verifier.process(bytes(4800), detector)
    assert final.complete and final.phrases == candidate.phrases


def test_unassisted_wake_needs_stronger_speech_and_trained_wake_rejects_quotes(sleep_verifier):
    verifier, _ = sleep_verifier
    phrases = ("Hey Anna",)
    audio = bytes(PCM_BYTES_PER_SECOND)
    verifier._recognize = lambda *_: json.loads(sleep_result("hey anna", confidence=0.83))["result"]
    assert verifier.confirm(phrases, audio).phrase is None
    assert verifier.confirm(phrases, audio, trained=True).phrase == "Hey Anna"
    verifier._recognize = lambda *_: json.loads(sleep_result("i said hey anna"))["result"]
    assert verifier.confirm(phrases, audio, trained=True).phrase is None


@pytest.mark.parametrize("name", ("anna", "henry"))
def test_early_wake_requires_enough_audio_to_finish_the_name(name):
    verifier = WakeVerifier.__new__(WakeVerifier)
    words = [
        {"word": "hey", "conf": 0.99, "start": 0.1, "end": 0.3},
        {"word": name, "conf": 0.99, "start": 0.4, "end": 0.75},
    ]
    verifier._recognize = lambda *_args: words
    phrases = ("Hey Anna", "Hey Henry")
    assert verifier.confirm(phrases, bytes(26_000), complete=False).phrase is None
    assert verifier.confirm(phrases, bytes(30_000), complete=False).phrase == f"Hey {name.title()}"
    words[-1]["word"] = "hannah" if name == "anna" else "harry"
    assert verifier.confirm(phrases, bytes(32_000)).phrase is None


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


@pytest.mark.parametrize("word", ["Hey Anna", "Hey Henry"])
@pytest.mark.parametrize("mode", ["name", "missing", "wrong", "both", "pause", "day_pending"])
def test_quiet_sleep_requires_matching_model_and_explicit_command(sleep_verifier, word, mode):
    verifier, detector = sleep_verifier
    decoder = verifier.recognizer_factory.return_value
    label = ("Hey Henry" if word == "Hey Anna" else "Hey Anna") if mode == "wrong" else word
    if mode not in {"missing", "day_pending"}:
        detector.process_pcm.return_value = [WakeWordDetection(label, 0.98)]
    pcm = bytes(PCM_BYTES_PER_SECOND // 2)
    decoder.Result.return_value = sleep_result(word.lower())
    if mode in {"pause", "day_pending"}:
        assert verifier.process_sleep(pcm, detector, quiet=mode == "pause") is None
        detector.process_pcm.return_value = []
        decoder.Result.return_value = sleep_result("wake up", start=0.75)
    elif mode != "name":
        decoder.Result.return_value = sleep_result(word.lower() + " wake up")
    expected = word if mode in {"both", "pause"} else None
    assert verifier.process_sleep(pcm, detector, quiet=True) == expected
