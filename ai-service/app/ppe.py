"""PPE detection: fine-tuned YOLOv8s (helmet/vest/head) + COCO YOLOv8s (person only).

Violation rules
- NO_HELMET: any `head` detection. In this dataset `head` is a bare head (no
  helmet), verified visually during the FYP (see FYP TRAINING.md).
- NO_VEST: a `person` box (COCO model) with no `vest` box mostly inside it
  (containment >= VEST_CONTAINMENT). The PPE dataset has no person/no-vest
  class, which is why the second model is needed.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import config
from .geometry import area, containment

COCO_PERSON = 0


@dataclass
class Det:
    label: str
    conf: float
    box: list[float]

    def as_dict(self):
        return {"label": self.label, "conf": round(self.conf, 4), "box": [round(v, 1) for v in self.box]}


class PPEDetector:
    def __init__(self, device: str):
        from ultralytics import YOLO

        self.device = device
        self.ppe = YOLO(str(config.PPE_MODEL_PATH))
        self.person = YOLO(str(config.PERSON_MODEL_PATH))
        self.ppe_names = {int(k): str(v).lower() for k, v in self.ppe.names.items()}
        # warm-up so the first real frame is not slow
        blank = np.zeros((config.INFER_MAX_SIDE, config.INFER_MAX_SIDE, 3), dtype=np.uint8)
        self._run(self.ppe, blank, config.PPE_CONF)
        self._run(self.person, blank, config.PERSON_CONF, classes=[COCO_PERSON])

    def _run(self, model, img, conf, classes=None):
        res = model.predict(img, conf=conf, imgsz=config.INFER_MAX_SIDE, device=self.device,
                            classes=classes, verbose=False,
                            quantize=16 if self.device != "cpu" else None)[0]
        boxes = res.boxes
        if boxes is None or len(boxes) == 0:
            return []
        xyxy = boxes.xyxy.cpu().numpy().tolist()
        confs = boxes.conf.cpu().numpy().tolist()
        clss = boxes.cls.cpu().numpy().astype(int).tolist()
        return list(zip(xyxy, confs, clss))

    def detect(self, img: np.ndarray) -> dict:
        h, w = img.shape[:2]
        ppe_dets = [Det(self.ppe_names.get(c, str(c)), cf, b) for b, cf, c in self._run(self.ppe, img, config.PPE_CONF)]
        persons = [Det("person", cf, b) for b, cf, _ in
                   self._run(self.person, img, config.PERSON_CONF, classes=[COCO_PERSON])]
        return evaluate(ppe_dets, persons, w, h)


def evaluate(ppe_dets: list[Det], persons: list[Det], width: int, height: int) -> dict:
    """Pure rule logic (unit-tested separately from the models)."""
    vests = [d for d in ppe_dets if d.label == "vest"]
    min_area = config.MIN_PERSON_AREA * width * height

    violations = []
    for d in ppe_dets:
        if d.label == "head":
            violations.append({"type": "NO_HELMET", "conf": round(d.conf, 4), "box": [round(v, 1) for v in d.box]})

    person_out = []
    for p in persons:
        best = max((containment(v.box, p.box) for v in vests), default=0.0)
        has_vest = best >= config.VEST_CONTAINMENT
        considered = area(p.box) >= min_area
        person_out.append({**p.as_dict(), "has_vest": has_vest, "vest_containment": round(best, 3),
                           "considered": considered})
        if considered and not has_vest:
            violations.append({"type": "NO_VEST", "conf": round(p.conf, 4), "box": [round(v, 1) for v in p.box]})

    return {
        "detections": [d.as_dict() for d in ppe_dets],
        "persons": person_out,
        "violations": violations,
    }
