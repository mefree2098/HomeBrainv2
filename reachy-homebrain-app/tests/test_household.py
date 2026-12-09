import asyncio
import json

import numpy as np
import pytest

from reachy_homebrain.conversation.biometrics import Face, align_face, normalized
from reachy_homebrain.conversation.household import (
    FollowUpAudio,
    IdentityCapture,
    local_phrase,
    run_household_turn,
)
from reachy_homebrain.conversation.requests import ask_local


async def test_no_camera_or_embedding_after_privacy_is_disabled():
    allowed = True
    camera_reads = 0

    def camera():
        nonlocal camera_reads
        camera_reads += 1

    class Models:
        def evidence(self, *_):
            raise AssertionError("Capture after privacy changed")

    capture = IdentityCapture(Models(), camera, lambda: allowed)
    capture.feed(np.full(320, 1000, dtype="<i2").tobytes())
    allowed = False
    assert await capture.finish() is None
    assert camera_reads == 0
    assert capture.pcm.snapshot() == b""


async def test_multiple_faces_preserve_the_full_audio_and_suppress_face_evidence():
    called = asyncio.Event()

    class Models:
        def face(self, frame):
            return Face(np.ones(128), 0.5), True

        def evidence(self, pcm, faces):
            assert not faces
            assert len(pcm) == 2 * 320 * 2
            return {"voice": "voice-stub", "face": None}

    capture = IdentityCapture(Models(), lambda: np.zeros((1, 1, 3)), lambda: True)
    capture.feed(np.full(320, 1000, dtype="<i2").tobytes())
    capture.pending.add_done_callback(lambda _: called.set())
    await called.wait()
    capture.feed(np.full(320, 1000, dtype="<i2").tobytes())
    assert await capture.finish() == {"voice": "voice-stub", "face": None}
    assert capture.pcm.snapshot() == b""


def test_follow_up_audio_starts_a_new_sample_without_reusing_the_previous_turn():
    follow_up = FollowUpAudio()
    assert follow_up.voice_onset(b"silence", lambda audio: False) is None
    assert follow_up.voice_onset(b"first speaker", lambda audio: True) == b"silencefirst speaker"
    assert follow_up.voice_onset(b"second speaker", lambda audio: True) == b"second speaker"
    assert follow_up.voice_onset(b"pending audio", lambda audio: False) is None
    follow_up.clear()
    assert follow_up.voice_onset(b"third speaker", lambda audio: True) == b"third speaker"


async def test_second_code_and_all_three_pose_prompts_stay_in_the_private_turn():
    steps = iter([
        {"answer": "Read your code.", "capture": {"id": "code1", "kind": "enrollment_code"}},
        {"answer": "Repeat the code.", "capture": {"id": "code2", "kind": "enrollment_code"}},
        {"answer": "Face me.", "capture": {"id": "face"}},
        {"answer": "Look up.", "capture": {"id": "up"}},
        {"answer": "Look down.", "capture": {"id": "down"}},
        {"answer": "I saved your profile."},
    ])
    submissions = []
    prompts = []

    async def submit(payload):
        submissions.append(payload)
        return next(steps)

    async def capture_reply(prompt, kind):
        digits = kind == "enrollment_code"
        prompts.append((prompt, digits))
        if digits:
            return "one two three four five six" if len(prompts) == 2 else "", None
        return "red boat green train", {"face": "face-vector", "voice": "voice-vector"}

    result = await run_household_turn(submit, capture_reply, "Let me introduce you to Riley", None)
    assert result == "I saved your profile."
    assert prompts == [
        ("Read your code.", True), ("Repeat the code.", True), ("Face me.", False),
        ("Look up.", False), ("Look down.", False),
    ]
    assert submissions[0]["enrollmentVersion"] == 3
    assert [payload["id"] for payload in submissions[1:]] == ["code1", "code2", "face", "up", "down"]
    assert all(payload["evidence"] is None for payload in submissions[1:3])


@pytest.mark.parametrize(
    ("spoken", "expected"), [("I like to read and go for walks", ""), ("cancel", "cancel")]
)
async def test_natural_enrollment_sends_evidence_and_explicit_cancellation_only(spoken, expected):
    sample = {"face": "face-vector", "voice": "voice-vector"}
    replies = iter([
        {"answer": "Read your code.", "capture": {"id": "code", "kind": "enrollment_code"}},
        {"answer": "Tell me something you like.", "capture": {"id": "speech", "kind": "enrollment_sample"}},
        {"answer": "Finished."},
    ])
    submissions = []

    async def submit(payload):
        submissions.append(payload)
        return next(replies)

    async def capture_reply(_prompt, kind):
        if kind == "enrollment_code":
            return "one two three four five six", None
        assert kind == "enrollment_sample"
        return spoken, sample

    result = await run_household_turn(submit, capture_reply, "Let me introduce you to Riley", None)
    assert result == "Finished."
    assert submissions[1]["said"] == "one two three four five six"
    assert submissions[2] == {"id": "speech", "said": expected, "evidence": sample}


def test_digit_decoder_uses_the_whole_alphabet_without_knowing_the_code():
    audio = bytearray()

    class Decoder:
        def SetWords(self, enabled):
            assert enabled

        def AcceptWaveform(self, chunk):
            audio.extend(chunk)
            return False

        def FinalResult(self):
            return json.dumps({"result": [{"word": word, "conf": 0.90} for word in ["two", "oh", "three"]]})

    class Verifier:
        model = object()

        @staticmethod
        def recognizer_factory(model, rate, grammar):
            assert model is Verifier.model
            assert rate == 16_000
            words = ["zero", "oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
            assert set(json.loads(grammar)) == {
                "[unk]", "cancel", "stop", "stop listening",
                *(f"{first} {second}" for first in words for second in words),
            }
            return Decoder()

    pcm = b"\x01\x00" * 32
    assert local_phrase(Verifier(), pcm, digits=True) == "two oh three"
    assert audio == bytes(9_600) + pcm


async def test_ask_keeps_evidence_in_json_instead_of_headers_or_url():
    captured = {}

    class Response:
        status = 200
        content_type = "text/event-stream"

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        @property
        async def content(self):
            yield b"event: result\n"
            yield b'data: {"modelConfigured":true,"answer":"Hello"}\n'

    class Session:
        def post(self, url, **options):
            captured.update(url=url, **options)
            return Response()

    result = await ask_local(
        Session(), "https://example.invalid/conversation", {"authorization": "device-token"},
        "What do you remember?", "hey anna", evidence={"face": "face-stub", "voice": "voice-stub"},
    )
    assert result["answer"] == "Hello"
    assert captured["json"]["evidence"] == {"face": "face-stub", "voice": "voice-stub"}
    assert captured["headers"] == {"authorization": "device-token", "Accept": "text/event-stream"}
    assert captured["allow_redirects"] is False


def test_alignment_and_embedding_validation():
    points = np.array([[30, 35], [55, 35], [43, 50], [33, 65], [53, 65]])
    frame = np.full((100, 112, 3), 114, dtype=np.uint8)
    assert np.allclose(align_face(frame, points), 114)
    assert normalized(np.zeros(128), 128) is None
    assert normalized(np.array([1, np.nan]), 2) is None
    assert np.isclose(np.linalg.norm(normalized(np.ones(128), 128)), 1)
