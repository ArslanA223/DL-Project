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
setup.bat     one-time setup (fresh clone or ZIP)
start-local.bat
requirements.txt
```

## Quick start (Windows 10/11, from a clone or the GitHub ZIP)

1. Download the ZIP from GitHub (Code > Download ZIP) and extract it anywhere.
2. Double-click **`setup.bat`**. It:
   - installs Python 3.10, Node.js LTS and Ollama with winget if they are missing (it asks first);
   - creates `ai-service\venv` with CUDA PyTorch when an NVIDIA GPU is present, CPU PyTorch otherwise;
   - installs the gateway and frontend npm packages;
   - creates the three `.env` files and asks for the Supabase **publishable** and **secret** keys
     (Supabase > Project Settings > API Keys). Keys stay in the gitignored `.env` files;
   - pulls `llama3.2:3b` and downloads the InsightFace `buffalo_l` face model.

   The first run downloads several GB (PyTorch, the LLM, the face model). Running it again skips finished steps.
3. Double-click **`start-local.bat`** and open <http://localhost:5173>. Sign in with the Supabase admin user.

A brand-new Supabase project also needs `supabase/schema.sql` run once in its SQL Editor and an admin user;
see **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for that and for Vercel.
The scripts are for Windows; on macOS/Linux follow the manual steps in DEPLOYMENT.md.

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
