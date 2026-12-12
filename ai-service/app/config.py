"""All tunables come from the environment (ai-service/.env), with safe defaults."""

import os
from pathlib import Path

from dotenv import load_dotenv

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = SERVICE_DIR.parent

load_dotenv(SERVICE_DIR / ".env")


def _f(name: str, default: float) -> float:
    return float(os.getenv(name, default))


def _path(name: str, default: Path) -> Path:
    value = os.getenv(name)
    if not value:
        return default
    p = Path(value)
    return p if p.is_absolute() else (SERVICE_DIR / p).resolve()


# Models
PPE_MODEL_PATH = _path("PPE_MODEL_PATH", REPO_DIR / "models" / "best.pt")
PERSON_MODEL_PATH = _path("PERSON_MODEL_PATH", REPO_DIR / "models" / "yolov8s.pt")
INSIGHTFACE_ROOT = _path("INSIGHTFACE_ROOT", SERVICE_DIR / ".insightface")
INSIGHTFACE_MODEL = os.getenv("INSIGHTFACE_MODEL", "buffalo_l")

# Inference
INFER_MAX_SIDE = int(os.getenv("INFER_MAX_SIDE", "640"))   # frames are downscaled to this
PPE_CONF = _f("PPE_CONF", 0.40)
PERSON_CONF = _f("PERSON_CONF", 0.45)

# NO_VEST rule: a person box is "wearing a vest" if some vest box lies mostly inside it.
# containment = area(vest ∩ person) / area(vest). Threshold is configurable.
VEST_CONTAINMENT = _f("VEST_CONTAINMENT", 0.50)
# Ignore tiny / far-away person boxes (fraction of frame area) to cut false NO_VEST.
MIN_PERSON_AREA = _f("MIN_PERSON_AREA", 0.01)

# Face recognition (cosine similarity, higher = more alike). NOT validated on a
# real enrolment set yet: tune it with your own captures (see docs/README.md).
FACE_MATCH_THRESHOLD = _f("FACE_MATCH_THRESHOLD", 0.45)
FACE_DET_SIZE = int(os.getenv("FACE_DET_SIZE", "640"))
FACE_MIN_DET_SCORE = _f("FACE_MIN_DET_SCORE", 0.50)

# Optional shared secret between gateway and this service.
INTERNAL_TOKEN = os.getenv("AI_SERVICE_TOKEN", "")

HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8000"))
