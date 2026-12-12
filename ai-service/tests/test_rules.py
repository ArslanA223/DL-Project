"""Unit tests for the NO_VEST / NO_HELMET rule logic and attribution (no models needed)."""

from app.attribution import attribute
from app.ppe import Det, evaluate


def test_head_is_no_helmet():
    out = evaluate([Det("head", 0.9, [10, 10, 50, 50]), Det("helmet", 0.9, [100, 10, 140, 50])], [], 640, 480)
    assert [v["type"] for v in out["violations"]] == ["NO_HELMET"]


def test_person_with_vest_inside_is_ok():
    person = Det("person", 0.9, [100, 50, 300, 450])
    vest = Det("vest", 0.8, [130, 150, 270, 300])
    out = evaluate([vest], [person], 640, 480)
    assert out["violations"] == []
    assert out["persons"][0]["has_vest"] is True


def test_person_without_vest_is_no_vest():
    person = Det("person", 0.9, [100, 50, 300, 450])
    other_vest = Det("vest", 0.8, [400, 150, 520, 300])  # belongs to someone else
    out = evaluate([other_vest], [person], 640, 480)
    assert [v["type"] for v in out["violations"]] == ["NO_VEST"]


def test_tiny_person_is_ignored():
    person = Det("person", 0.9, [0, 0, 10, 10])
    out = evaluate([], [person], 640, 480)
    assert out["violations"] == []
    assert out["persons"][0]["considered"] is False


def test_attribution_by_face_location():
    violations = [{"type": "NO_HELMET", "box": [100, 100, 200, 220]},
                  {"type": "NO_VEST", "box": [380, 50, 600, 470]}]
    faces = [{"box": [120, 130, 180, 200], "worker_id": "w1", "similarity": 0.7},
             {"box": [450, 80, 520, 160], "worker_id": "w2", "similarity": 0.6},
             {"box": [0, 0, 20, 20], "worker_id": None, "similarity": 0.1}]
    attribute(violations, faces)
    assert violations[0]["worker_id"] == "w1"
    assert violations[1]["worker_id"] == "w2"
