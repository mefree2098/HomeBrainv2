import asyncio

import numpy as np

from reachy_homebrain.conversation.biometrics import Face, align_face, normalized
from reachy_homebrain.conversation.household import IdentityCapture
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


async def test_multiple_faces_fail_closed_and_clear_the_buffer():
    called = asyncio.Event()

    class Models:
        def face(self, frame):
            return Face(np.ones(128), 0.5), True

        def evidence(self, *_):
            raise AssertionError("Multiple faces reached speaker matching")

    capture = IdentityCapture(Models(), lambda: np.zeros((1, 1, 3)), lambda: True)
    capture.feed(np.full(320, 1000, dtype="<i2").tobytes())
    capture.pending.add_done_callback(lambda _: called.set())
    await called.wait()
    assert await capture.finish() is None
    assert capture.pcm.snapshot() == b""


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
