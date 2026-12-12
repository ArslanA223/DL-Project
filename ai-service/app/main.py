"""SafeSite AI service: FastAPI on 127.0.0.1:8000.

Endpoints: GET /health, POST /detect, POST /face/enroll, POST /face/recognize,
PUT /face/gallery (the gateway pushes enrolled embeddings here).
"""

from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

import cv2
import numpy as np
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel

from . import config
from .attribution import attribute

log = logging.getLogger("ai-service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

STATE: dict = {"ppe": None, "faces": None, "device": "cpu", "errors": {}}


def _device() -> str:
    try:
        import torch

        return "cuda:0" if torch.cuda.is_available() else "cpu"
    except Exception:  # pragma: no cover
        return "cpu"


def load_models():
    STATE["device"] = _device()
    log.info("Device: %s", STATE["device"])
    try:
        from .ppe import PPEDetector

        STATE["ppe"] = PPEDetector(STATE["device"])
        log.info("YOLO models loaded (%s, %s)", config.PPE_MODEL_PATH.name, config.PERSON_MODEL_PATH.name)
    except Exception as exc:
        STATE["errors"]["ppe"] = str(exc)
        log.exception("Failed to load YOLO models")
    try:
        from .faces import FaceEngine

        STATE["faces"] = FaceEngine(use_gpu=STATE["device"] != "cpu")
        log.info("InsightFace %s loaded", config.INSIGHTFACE_MODEL)
    except Exception as exc:
        STATE["errors"]["faces"] = str(exc)
        log.exception("Failed to load InsightFace")


@asynccontextmanager
async def lifespan(_app):
    load_models()
    yield


app = FastAPI(title="SafeSite AI service", lifespan=lifespan)


def check_token(x_internal_token: str | None = Header(default=None)):
    if config.INTERNAL_TOKEN and x_internal_token != config.INTERNAL_TOKEN:
        raise HTTPException(401, "invalid internal token")


async def read_image(upload: UploadFile) -> np.ndarray:
    data = await upload.read()
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(400, f"could not decode image '{upload.filename}'")
    h, w = img.shape[:2]
    scale = config.INFER_MAX_SIDE / max(h, w)
    if scale < 1:  # downscale for speed; boxes are reported in the resized frame
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img


def need(name: str):
    if STATE[name] is None:
        raise HTTPException(503, f"{name} model not loaded: {STATE['errors'].get(name, 'unknown error')}")
    return STATE[name]


@app.get("/health")
def health():
    faces = STATE["faces"]
    return {
        "status": "ok" if STATE["ppe"] and faces else "degraded",
        "device": STATE["device"],
        "models": {
            "ppe": {"loaded": STATE["ppe"] is not None, "file": config.PPE_MODEL_PATH.name,
                    "classes": STATE["ppe"].ppe_names if STATE["ppe"] else None},
            "person": {"loaded": STATE["ppe"] is not None, "file": config.PERSON_MODEL_PATH.name},
            "face": {"loaded": faces is not None, "name": config.INSIGHTFACE_MODEL,
                     "providers": faces.providers if faces else None},
        },
        "errors": STATE["errors"],
        "gallery_size": faces.gallery_size if faces else 0,
        "gallery_hash": faces.gallery_hash if faces else "",
        "thresholds": {
            "ppe_conf": config.PPE_CONF, "person_conf": config.PERSON_CONF,
            "vest_containment": config.VEST_CONTAINMENT, "face_match": config.FACE_MATCH_THRESHOLD,
        },
    }


@app.post("/detect", dependencies=[Depends(check_token)])
async def detect(image: UploadFile = File(...), recognize_faces: bool = Form(True)):
    ppe = need("ppe")
    img = await read_image(image)
    t0 = time.perf_counter()
    result = ppe.detect(img)
    t1 = time.perf_counter()
    faces = []
    if recognize_faces and STATE["faces"] is not None:
        faces = STATE["faces"].recognize(img)
    t2 = time.perf_counter()
    attribute(result["violations"], faces)
    h, w = img.shape[:2]
    return {"width": w, "height": h, **result, "faces": faces,
            "timing_ms": {"yolo": round((t1 - t0) * 1000, 1), "face": round((t2 - t1) * 1000, 1)}}


@app.post("/face/recognize", dependencies=[Depends(check_token)])
async def recognize(image: UploadFile = File(...)):
    engine = need("faces")
    img = await read_image(image)
    h, w = img.shape[:2]
    return {"width": w, "height": h, "faces": engine.recognize(img), "threshold": config.FACE_MATCH_THRESHOLD}


@app.post("/face/enroll", dependencies=[Depends(check_token)])
async def enroll(images: list[UploadFile] = File(...)):
    engine = need("faces")
    if not 3 <= len(images) <= 5:
        raise HTTPException(400, "send 3 to 5 captures")
    imgs = [await read_image(u) for u in images]
    result = engine.enroll(imgs)
    if not result["ok"] or result["num_samples"] < 3:
        raise HTTPException(422, {"message": "need a clearly visible face in at least 3 captures",
                                  "per_image": result["per_image"]})
    return result


class GalleryItem(BaseModel):
    worker_id: str
    embedding: list[float]


class Gallery(BaseModel):
    items: list[GalleryItem]


@app.put("/face/gallery", dependencies=[Depends(check_token)])
def set_gallery(body: Gallery):
    engine = need("faces")
    n = engine.set_gallery([i.model_dump() for i in body.items])
    return {"gallery_size": n, "gallery_hash": engine.gallery_hash}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=config.HOST, port=config.PORT)
