"""A short local history of relative landmark positions, without face identification."""

import math
from collections import deque


class HeadGesture:
    def __init__(self) -> None:
        self.samples: deque[tuple[float, float, float, float, float, float]] = deque(maxlen=24)

    def observe(self, now: float, pose: tuple | None) -> str | None:
        if pose is None or not all(math.isfinite(value) for value in pose):
            self.samples.clear()
            return None
        pitch, yaw, x, y, size = pose
        if self.samples:
            then, _, _, px, py, previous_size = self.samples[-1]
            if (
                now - then > 0.38 or math.hypot(x - px, y - py) > previous_size * 0.9
                or not previous_size * 0.65 <= size <= previous_size * 1.5
            ):
                self.samples.clear()
        self.samples.append((now, pitch, yaw, x, y, size))
        while now - self.samples[0][0] > 1.65:
            self.samples.popleft()
        if len(self.samples) < 5:
            return None

        for axis, threshold, name in ((1, 0.105, "nod"), (2, 0.16, "shake")):
            # Require a settled baseline, then an excursion and a reversal on one dominant axis.
            for start in range(len(self.samples) - 4):
                window = list(self.samples)[start:]
                if now - window[0][0] < 0.35:
                    continue
                baseline = (window[0][axis] + window[1][axis]) / 2
                if abs(window[0][axis] - window[1][axis]) > threshold * 0.5:
                    continue
                delta = [sample[axis] - baseline for sample in window]
                peak = max(range(2, len(delta) - 1), key=lambda i: abs(delta[i]))
                direction = 1 if delta[peak] > 0 else -1
                if abs(delta[peak]) < threshold or delta[-1] * direction > threshold * 0.32:
                    continue
                if max(delta[peak - 1] * direction, delta[peak + 1] * direction) < threshold * 0.48:
                    continue
                cross = [sample[3 - axis] for sample in window]
                if max(cross) - min(cross) > (0.135 if axis == 1 else 0.095):
                    continue
                # A shake crosses the center line. A nod can simply return to its starting pose.
                if axis == 2 and delta[-1] * direction > -0.08:
                    continue
                self.samples.clear()
                return name
        return None
