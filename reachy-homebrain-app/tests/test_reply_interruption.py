import pytest

from reachy_homebrain.conversation.wake import WakeVerifier, spoken_stop_command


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
