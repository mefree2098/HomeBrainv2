import pytest

from reachy_homebrain.conversation.gestures import HeadGesture


@pytest.mark.parametrize(("values", "axis", "expected"), [
    ([0, 0, .07, .15, .08, .01], 0, "nod"),
    ([0, 0, -.07, -.15, -.08, -.01], 0, "nod"),
    ([0, 0, .12, .2, .08, -.12], 1, "shake"),
    ([0, 0, -.12, -.2, -.08, .12], 1, "shake"),
    ([0, 0, -.12, -.2, -.08, 0], 1, None),
    ([0, 0, 0, .3, .01, 0], 0, None),
    ([0, 0, .01, .02, .03, .01], 0, None),
    ([0, 0, .15, .2, .21, .2], 0, None),
])
def test_single_axis_reversal(values, axis, expected):
    detector = HeadGesture()
    found = []
    for index, value in enumerate(values):
        pose = [0.5, 0, 100 + index, 100, 50]
        pose[axis] += value
        found.append(detector.observe(index * 0.15, tuple(pose)))
    assert [item for item in found if item] == ([expected] if expected else [])


@pytest.mark.parametrize("reset", ["gap", "lost", "jump", "diagonal"])
def test_discontinuous_pose(reset):
    detector = HeadGesture()
    for i, v in enumerate([0, 0, .07, .15, .08, .01]):
        x = 200 if reset == "jump" and i >= 3 else 100
        pose = (.5 + v, v if reset == "diagonal" else 0, x, 100, 50)
        if reset == "lost" and i == 3:
            pose = None
        assert not detector.observe(i * .15 + int(reset == "gap" and i >= 3), pose)
