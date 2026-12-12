# SafeSite AI

Deep Learning semester project: construction-site **PPE detection**, **face attendance** and an **offline LLM report agent**, using four deep learning models.

| # | Model | Job |
|---|---|---|
| 1 | YOLOv8s fine-tuned by us (`models/best.pt`; classes helmet, vest, head) | helmet / vest / bare head; bare head = **NO_HELMET** |
| 2 | YOLOv8s COCO pretrained (`models/yolov8s.pt`, person only) | person boxes; person without a vest inside = **NO_VEST** |
| 3 | ArcFace via InsightFace `buffalo_l` (ONNX) | face embeddings → attendance + who committed a violation |
| 4 | Llama 3.2 3B via Ollama (offline) | daily report + Q&A over the day's real numbers |

**best.pt on the held-out test split (2,455 images):** mAP@0.5 0.891 · mAP@0.5:0.95 0.522 · precision 0.876 · recall 0.846 · per class mAP@0.5: helmet 0.908, vest 0.862, head 0.905. Vest is the weakest class (935 test instances). Source: FYP `ai-service/TRAINING.md` and `runs/eval_best.log`. The training run was interrupted and resumed; the resumed epochs collapsed, so the best-fitness checkpoint `best.pt` is used, not `last.pt`.

## Where things run

- **Vercel**: React frontend only (static Vite build, root directory `frontend`).
- **Supabase**: Postgres + private Storage bucket for snapshots + Auth (one admin).
- **Laptop**: AI service (FastAPI, 127.0.0.1:8000), gateway (Node/Express, :3001), Ollama.

The deployed site keeps working (history, charts, tables, saved reports) when the laptop is off; the AI pages say "Local AI service offline".

## Repo layout

```
ai-service/   FastAPI: /health /detect /face/enroll /face/recognize /face/gallery (+ pytest)
gateway/      Express: Supabase JWT check, CORS + private-network preflight, writes, Ollama (+ node:test)
frontend/     React + Vite + supabase-js + Recharts dashboard
supabase/     schema.sql (tables, RLS, private bucket, demo functions) + seed.sql
models/       best.pt, yolov8s.pt
notebooks/    training notebook + real run results (unchanged)
docs/         DEPLOYMENT, ARCHITECTURE (mermaid), PRESENTATION (talking points + demo script), PLAN
start-local.bat
requirements.txt
```

## Quick start

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for the full step-by-step. Short version:

1. Supabase: run `supabase/schema.sql` in the SQL Editor, create the admin user.
2. Copy `gateway/.env.example`, `frontend/.env.example`, `ai-service/.env.example` to `.env` and fill them in.
3. `py -3.10 -m venv ai-service\venv`, install `requirements.txt`, `ollama pull llama3.2:3b`.
4. `start-local.bat`, open <http://localhost:5173>.

## Configuration (all optional, in `ai-service/.env` / `gateway/.env`)

| Setting | Default | Meaning |
|---|---|---|
| `PPE_CONF` / `PERSON_CONF` | 0.40 / 0.45 | YOLO confidence thresholds |
| `VEST_CONTAINMENT` | 0.50 | fraction of a vest box that must be inside a person box |
| `MIN_PERSON_AREA` | 0.01 | ignore person boxes smaller than this fraction of the frame |
| `FACE_MATCH_THRESHOLD` | 0.45 | cosine similarity for a face match (**not validated on real enrolment data**) |
| `DEBOUNCE_FRAMES` | 3 | consecutive frames before a violation is logged |
| `VIOLATION_COOLDOWN_SECONDS` | 30 | same type + worker not logged again within this time |
| `OLLAMA_MODEL` | llama3.2:3b | any model you have pulled |

## Honest status

See the "Verification" section at the bottom of [docs/PLAN.md](docs/PLAN.md) for exactly what was tested and what was not.
