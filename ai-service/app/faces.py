"""ArcFace face recognition via InsightFace buffalo_l (ONNX Runtime).

Flow (same idea as the FYP's attendance_detector, different library):
- enrol: one embedding per capture (largest face), L2-normalise each, average,
  re-normalise the centroid. Only the embedding is kept, never the photo.
- match: cosine similarity = dot product of unit vectors, best match above
  FACE_MATCH_THRESHOLD wins, otherwise "Unknown".
"""

from __future__ import annotations

import hashlib
import json
import threading

import numpy as np

from . import config


def _unit(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


class FaceEngine:
    def __init__(self, use_gpu: bool):
        from insightface.app import FaceAnalysis

        providers = ["CUDAExecutionProvider", "CPUExecutionProvider"] if use_gpu else ["CPUExecutionProvider"]
        self.app = FaceAnalysis(name=config.INSIGHTFACE_MODEL, root=str(config.INSIGHTFACE_ROOT),
                                providers=providers, allowed_modules=["detection", "recognition"])
        self.app.prepare(ctx_id=0 if use_gpu else -1, det_size=(config.FACE_DET_SIZE, config.FACE_DET_SIZE))
        self.providers = providers
        self._lock = threading.Lock()
        self._ids: list[str] = []
        self._matrix: np.ndarray | None = None
        self.gallery_hash = ""

    # --- gallery -----------------------------------------------------------
    def set_gallery(self, items: list[dict]):
        ids, vecs = [], []
        for it in items:
            v = np.asarray(it["embedding"], dtype=np.float32)
            if v.shape != (512,) or not np.isfinite(v).all() or np.linalg.norm(v) == 0:
                continue
            ids.append(str(it["worker_id"]))
            vecs.append(_unit(v))
        digest = hashlib.sha1(json.dumps(sorted(ids)).encode()).hexdigest()[:12] if ids else ""
        with self._lock:
            self._ids = ids
            self._matrix = np.vstack(vecs) if vecs else None
            self.gallery_hash = digest
        return len(ids)

    @property
    def gallery_size(self) -> int:
        return len(self._ids)

    # --- inference ---------------------------------------------------------
    def faces(self, img: np.ndarray):
        found = self.app.get(img)
        return [f for f in found if float(f.det_score) >= config.FACE_MIN_DET_SCORE]

    def match(self, emb: np.ndarray):
        with self._lock:
            if self._matrix is None:
                return None, None
            sims = self._matrix @ _unit(emb.astype(np.float32))
            i = int(np.argmax(sims))
            return self._ids[i], float(sims[i])

    def recognize(self, img: np.ndarray) -> list[dict]:
        out = []
        for f in self.faces(img):
            worker_id, sim = self.match(f.normed_embedding)
            matched = sim is not None and sim >= config.FACE_MATCH_THRESHOLD
            out.append({
                "box": [round(float(v), 1) for v in f.bbox],
                "det_score": round(float(f.det_score), 4),
                "worker_id": worker_id if matched else None,
                "similarity": round(sim, 4) if sim is not None else None,
            })
        return out

    def enroll(self, images: list[np.ndarray]) -> dict:
        per_image, vecs = [], []
        for img in images:
            fs = self.faces(img)
            if not fs:
                per_image.append({"faces": 0, "used": False})
                continue
            largest = max(fs, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]))
            vecs.append(_unit(largest.normed_embedding.astype(np.float32)))
            per_image.append({"faces": len(fs), "used": True, "det_score": round(float(largest.det_score), 4)})
        if not vecs:
            return {"ok": False, "per_image": per_image}
        stack = np.vstack(vecs)
        centroid = _unit(stack.mean(axis=0))
        self_sims = stack @ centroid
        return {
            "ok": True,
            "embedding": [round(float(x), 6) for x in centroid],
            "num_samples": len(vecs),
            "self_sim_min": round(float(self_sims.min()), 4),
            "self_sim_mean": round(float(self_sims.mean()), 4),
            "per_image": per_image,
        }
