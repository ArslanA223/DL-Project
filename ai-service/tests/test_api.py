"""API tests with the real models and real test-split images.

Images are read (never written) from the FYP dataset; override with DATASET_DIR.
"""

import os
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app

DATASET = Path(os.getenv("DATASET_DIR", r"C:\Projects\FYP\Dataset"))
TEST_IMAGES = DATASET / "images" / "test"
HEADS_IMAGE = TEST_IMAGES / "000056.jpg"   # ground truth: 7 bare heads, no helmets
VEST_IMAGE = TEST_IMAGES / "000010.jpg"    # ground truth: 4 helmets, 4 vests

needs_dataset = pytest.mark.skipif(not TEST_IMAGES.exists(), reason="FYP dataset not found")


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def jpg(img) -> bytes:
    return cv2.imencode(".jpg", img)[1].tobytes()


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["models"]["ppe"]["loaded"] and body["models"]["face"]["loaded"]
    assert body["models"]["ppe"]["classes"] == {"0": "helmet", "1": "vest", "2": "head"}


@needs_dataset
def test_detect_bare_heads_flags_no_helmet(client):
    r = client.post("/detect", files={"image": ("a.jpg", HEADS_IMAGE.read_bytes(), "image/jpeg")})
    assert r.status_code == 200
    body = r.json()
    heads = [d for d in body["detections"] if d["label"] == "head"]
    assert len(heads) >= 3
    assert any(v["type"] == "NO_HELMET" for v in body["violations"])


@needs_dataset
def test_detect_vest_image_finds_helmets_and_vests(client):
    r = client.post("/detect", files={"image": ("b.jpg", VEST_IMAGE.read_bytes(), "image/jpeg")})
    body = r.json()
    labels = [d["label"] for d in body["detections"]]
    assert labels.count("helmet") >= 2 and labels.count("vest") >= 2
    assert not any(v["type"] == "NO_HELMET" for v in body["violations"])


def test_detect_rejects_garbage(client):
    r = client.post("/detect", files={"image": ("x.jpg", b"not an image", "image/jpeg")})
    assert r.status_code == 400


def test_enroll_recognize_round_trip(client):
    """Enrol one face from InsightFace's bundled sample photo, then recognise it.

    t1.jpg (shipped inside the insightface package) is a group photo. We crop
    one person, enrol from 3 augmented captures of that crop, and check that
    recognition on the full photo finds exactly that person and leaves the
    others as Unknown.
    """
    from insightface.data import get_image

    group = get_image("t1")
    # the service downscales to INFER_MAX_SIDE and reports boxes in that frame
    scale = 640 / max(group.shape[:2])
    group = cv2.resize(group, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    faces = client.post("/face/recognize", files={"image": ("g.jpg", jpg(group), "image/jpeg")}).json()["faces"]
    assert len(faces) >= 3
    x1, y1, x2, y2 = map(int, faces[0]["box"])
    pad = int((x2 - x1) * 0.6)
    h, w = group.shape[:2]
    crop = group[max(0, y1 - pad):min(h, y2 + pad), max(0, x1 - pad):min(w, x2 + pad)]
    captures = [crop, cv2.convertScaleAbs(crop, alpha=1.15, beta=10), cv2.GaussianBlur(crop, (3, 3), 0)]

    r = client.post("/face/enroll", files=[("images", (f"c{i}.jpg", jpg(c), "image/jpeg")) for i, c in enumerate(captures)])
    assert r.status_code == 200, r.text
    enrolled = r.json()
    assert enrolled["num_samples"] == 3 and len(enrolled["embedding"]) == 512
    assert abs(np.linalg.norm(enrolled["embedding"]) - 1) < 1e-3

    g = client.put("/face/gallery", json={"items": [{"worker_id": "worker-1", "embedding": enrolled["embedding"]}]})
    assert g.json()["gallery_size"] == 1

    rec = client.post("/face/recognize", files={"image": ("g.jpg", jpg(group), "image/jpeg")}).json()["faces"]
    matched = [f for f in rec if f["worker_id"] == "worker-1"]
    assert len(matched) == 1, rec
    assert len([f for f in rec if f["worker_id"] is None]) == len(rec) - 1
    print("genuine similarity", matched[0]["similarity"],
          "best impostor", max(f["similarity"] for f in rec if f["worker_id"] is None))

    client.put("/face/gallery", json={"items": []})


def test_enroll_needs_faces(client):
    blank = np.full((300, 300, 3), 127, np.uint8)
    r = client.post("/face/enroll", files=[("images", (f"b{i}.jpg", jpg(blank), "image/jpeg")) for i in range(3)])
    assert r.status_code == 422
