"""On-device face and speaker observations from the existing Reachy media streams."""

import base64
import hashlib
import os
import ssl
import tempfile
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

import certifi
import numpy as np

# Fixed public OpenCV models and the ECAPA export documented in Cheta (Apache-2.0).
# These run on the SDK's ONNX Runtime without a separate OpenCV or PyTorch installation.
MODELS = {
    "yunet": (
        "opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/face_detection_yunet_2023mar.onnx",
        232589,
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    ),
    "sface": (
        "opencv/face_recognition_sface/resolve/3d7082438a6e4551e840c9b2bb60b71e8da4b524/"
        "face_recognition_sface_2021dec.onnx",
        38696353,
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
    ),
    "ecapa": (
        "Ransom070/cheta-ecapa-onnx/resolve/ab26b1b9bce1f1585adaf07da4188941620b40c0/ecapa.onnx",
        84138976,
        "2ab37057cf363efad47f0120bb0206148bd8b08e46ae830a650dcf99e36c537e",
    ),
    "silero": (
        "onnx-community/silero-vad/resolve/e71cae966052b992a7eca6b17738916ce0eca4ec/onnx/model.onnx",
        2243022,
        "a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808",
    ),
}
CANVAS_SIZE = 640
SFACE_LANDMARKS = np.array(
    [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]]
)
ALIGN_Y, ALIGN_X = np.mgrid[:112, :112]


def model_file(directory: Path, name: str) -> Path:
    fragment, size, digest = MODELS[name]
    target = directory / f"{name}.onnx"
    if not target.is_symlink() and target.is_file() and target.stat().st_size == size:
        with target.open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() == digest:
                return target

    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    deadline = time.monotonic() + 120
    context = ssl.create_default_context(cafile=certifi.where())
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
        try:
            count = 0
            checksum = hashlib.sha256()
            with urllib.request.urlopen(
                "https://huggingface.co/" + fragment, context=context, timeout=15
            ) as stream:
                if not stream.geturl().startswith("https://"):
                    raise ValueError("Identity model redirect must use HTTPS")
                while chunk := stream.read(256 * 1024):
                    count += len(chunk)
                    if count > size or time.monotonic() > deadline:
                        raise ValueError("Identity model exceeded its download bounds")
                    checksum.update(chunk)
                    tmp.write(chunk)
            if count != size or checksum.hexdigest() != digest:
                raise ValueError("Identity model failed checksum verification")
            tmp.flush()
            os.replace(tmp.name, target)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    return target


def normalized(value: np.ndarray, size: int) -> np.ndarray | None:
    vector = np.asarray(value, dtype=np.float32).reshape(-1)
    norm = np.linalg.norm(vector)
    return vector / norm if len(vector) == size and np.isfinite(norm) and norm > 1e-6 else None


def pack_vector(vector: np.ndarray | None) -> str | None:
    if vector is None:
        return None
    return base64.b64encode(vector.astype("<f4", copy=False).tobytes()).decode("ascii")


def align_face(frame: np.ndarray, landmarks: np.ndarray) -> np.ndarray:
    """Resample a similarity transform to SFace's canonical five points."""
    target = SFACE_LANDMARKS - SFACE_LANDMARKS.mean(axis=0)
    source = landmarks - landmarks.mean(axis=0)
    x, y = target.T
    u, v = source.T
    denominator = float(np.sum(target * target))
    a = (x @ u + y @ v) / denominator
    b = (x @ v - y @ u) / denominator
    dx = ALIGN_X - SFACE_LANDMARKS[:, 0].mean()
    dy = ALIGN_Y - SFACE_LANDMARKS[:, 1].mean()
    rows, cols = frame.shape[:2]
    xs = np.clip(a * dx - b * dy + landmarks[:, 0].mean(), 0, cols - 1)
    ys = np.clip(b * dx + a * dy + landmarks[:, 1].mean(), 0, rows - 1)
    left, top = xs.astype(int), ys.astype(int)
    right, bottom = np.minimum(left + 1, cols - 1), np.minimum(top + 1, rows - 1)
    fx, fy = (xs - left)[..., None], (ys - top)[..., None]
    above = frame[top, left] * (1 - fx) + frame[top, right] * fx
    below = frame[bottom, left] * (1 - fx) + frame[bottom, right] * fx
    return np.float32(above * (1 - fy) + below * fy)


def face_boxes(predictions: dict[str, np.ndarray], width: int, height: int) -> list:
    """Decode YuNet proposals and suppress overlapping detections."""
    candidates = []
    for stride in (8, 16, 32):
        scores = np.sqrt(
            np.clip(predictions[f"cls_{stride}"].ravel(), 0, 1)
            * np.clip(predictions[f"obj_{stride}"].ravel(), 0, 1)
        )
        for idx in np.flatnonzero(scores >= 0.75):
            row, col = divmod(idx, CANVAS_SIZE // stride)
            dx, dy, dw, dh = predictions[f"bbox_{stride}"][0, idx]
            size = np.exp(np.clip([dw, dh], -6, 6)) * stride
            center = np.array([col + dx, row + dy]) * stride
            if not (0 <= center[0] < width and 0 <= center[1] < height):
                continue
            offsets = predictions[f"kps_{stride}"][0, idx].reshape(5, 2)
            points = (offsets + np.array([col, row])) * stride
            candidates.append((scores[idx], center - size / 2, center + size / 2, points))
    distinct = []
    for candidate in sorted(candidates, key=lambda item: item[0], reverse=True):
        _, a, b, _ = candidate
        for _, c, d, _ in distinct:
            intersection = np.maximum(0, np.minimum(b, d) - np.maximum(a, c)).prod()
            union = (b - a).prod() + (d - c).prod() - intersection
            if intersection > union * 0.30:
                break
        else:
            distinct.append(candidate)
            if len(distinct) == 2:
                break
    return distinct


@dataclass(frozen=True)
class Face:
    vector: np.ndarray
    pitch: float


class BiometricModels:
    def __init__(self, directory: Path):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        self.sessions = {
            name: ort.InferenceSession(
                str(model_file(directory, name)), options, providers=["CPUExecutionProvider"]
            )
            for name in MODELS
        }
        self.lock = Lock()

    def _landmarks(self, frame: np.ndarray) -> tuple[tuple | None, bool]:
        if frame.ndim != 3 or frame.shape[2] != 3 or frame.dtype != np.uint8:
            return None, False
        rows, cols = frame.shape[:2]
        if not rows or not cols:
            return None, False
        scale = CANVAS_SIZE / max(rows, cols)
        height, width = max(1, round(rows * scale)), max(1, round(cols * scale))
        iy = np.minimum((np.arange(height) / scale).astype(int), rows - 1)
        ix = np.minimum((np.arange(width) / scale).astype(int), cols - 1)
        image = np.zeros((CANVAS_SIZE, CANVAS_SIZE, 3), dtype=np.float32)
        image[:height, :width] = frame[iy[:, None], ix]
        with self.lock:
            detector = self.sessions["yunet"]
            values = detector.run(None, {"input": image.transpose(2, 0, 1)[None]})
        names = [item.name for item in detector.get_outputs()]
        boxes = face_boxes(dict(zip(names, values, strict=True)), width, height)
        if len(boxes) != 1:
            return None, len(boxes) > 1

        score, start, end, points = boxes[0]
        if score < 0.85 or min(end - start) < 65:
            return None, False
        right_eye, left_eye, nose, right_mouth, left_mouth = points
        eyes = (right_eye + left_eye) / 2
        mouth = (right_mouth + left_mouth) / 2
        axis = mouth - eyes
        distance = np.linalg.norm(axis)
        if not np.isfinite(distance) or distance < 12:
            return None, False
        # Projection removes much of the effect of distance, roll, and vertical translation.
        pitch = float(np.dot(nose - eyes, axis) / distance**2)
        return (points / scale, pitch, axis, nose - eyes, distance, eyes), False

    def head_pose(self, frame: np.ndarray) -> tuple | None:
        result, _ = self._landmarks(frame)
        if result is None:
            return None
        _, pitch, axis, offset, distance, eyes = result
        yaw = float((offset[0] * axis[1] - offset[1] * axis[0]) / distance**2)
        return pitch, yaw, float(eyes[0]), float(eyes[1]), float(distance)

    def face(self, frame: np.ndarray) -> tuple[Face | None, bool]:
        result, multiple = self._landmarks(frame)
        if result is None:
            return None, multiple
        points, pitch, *_ = result
        aligned = align_face(frame, points)
        with self.lock:
            raw, = self.sessions["sface"].run(None, {"data": aligned[:, :, ::-1].transpose(2, 0, 1)[None]})
        embedding = normalized(raw, 128)
        return (Face(embedding, pitch) if embedding is not None else None), False

    def speaker(self, pcm: bytes) -> np.ndarray | None:
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        speech = []
        state = np.zeros((2, 1, 128), dtype=np.float32)
        rate = np.array(16_000, dtype=np.int64)
        context = np.zeros(64, dtype=np.float32)
        vad = self.sessions["silero"]
        with self.lock:
            for offset in range(0, len(audio) - 511, 512):
                chunk = audio[offset : offset + 512]
                signal = np.concatenate((context, chunk))[None]
                probability, state = vad.run(None, {"input": signal, "state": state, "sr": rate})
                context = chunk[-64:]
                if probability.item() >= 0.52:
                    speech.append(chunk)
            if len(speech) < 17:
                return None
            phrases = np.concatenate(speech)[:64_000]
            raw, = self.sessions["ecapa"].run(None, {"wav": phrases[None]})
        return normalized(raw, 192)

    def evidence(self, pcm: bytes, faces: list[Face]) -> dict | None:
        voice = self.speaker(pcm)
        face = None
        pitch = None
        consistent = all(float(left.vector @ right.vector) >= 0.45 for left in faces for right in faces)
        if len(faces) >= 2 and consistent:
            recent = faces[-5:]
            face = normalized(np.mean([sample.vector for sample in recent], axis=0), 128)
            pitch = float(np.median([sample.pitch for sample in recent]))
        if face is None and voice is None:
            return None
        return {"version": 1, "face": pack_vector(face), "voice": pack_vector(voice), "pitch": pitch}
