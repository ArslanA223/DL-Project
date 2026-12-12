"""Best-effort: attribute each violation to a recognised face in the same frame."""

from .geometry import center_inside, containment


def attribute(violations: list[dict], faces: list[dict]) -> None:
    known = [f for f in faces if f.get("worker_id")]
    for v in violations:
        v["worker_id"] = None
        best, best_score = None, 0.0
        for f in known:
            if v["type"] == "NO_HELMET":
                # head box and face box overlap heavily for the same person
                score = containment(f["box"], v["box"])
            else:
                # NO_VEST: the face should sit inside the person box
                score = containment(f["box"], v["box"]) if center_inside(f["box"], v["box"]) else 0.0
            if score > best_score:
                best, best_score = f, score
        if best is not None and best_score >= 0.3:
            v["worker_id"] = best["worker_id"]
            v["similarity"] = best["similarity"]
