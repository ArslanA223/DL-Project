# SafeSite AI: build plan

## What is reused from the FYP (read only, nothing copied verbatim)
- `ai-service/services/safety_detector.py`: the class semantics. `head` = bare head, read directly as **NO_HELMET**. The FYP never had a way to detect NO_VEST (no person class in the dataset); here we add it with the COCO `person` model plus containment logic.
- `ai-service/services/attendance_detector.py`: the flow only. L2-normalise each embedding, average them, re-normalise, then match by dot product (= cosine similarity) against a threshold, with a local re-send cooldown and once-per-day check-in. The FYP used DeepFace/TensorFlow; this project uses InsightFace `buffalo_l` (ONNX) instead.
- `ai-service/TRAINING.md` + `runs/eval_best.log`: the only source for the metrics on the About page (test split, 2,455 images). The FYP pinned ultralytics 8.0.0 and needed workarounds; this project uses a current ultralytics (Results API), and `best.pt` loads unchanged.
- FYP note worth keeping: the face threshold is **not validated** on real data, so it is a configurable value and the docs say so.

## Architecture
- `supabase/`: schema.sql (tables, RLS, private bucket) + seed.sql
- `ai-service/`: FastAPI on 127.0.0.1:8000: `/health`, `/detect`, `/face/enroll`, `/face/recognize`
- `gateway/`: Express on :3001: JWT check, CORS + private-network preflight, writes to Supabase with the secret key, Ollama report + chat
- `frontend/`: React + Vite + supabase-js + Recharts, deployed to Vercel (root `frontend`)

## Task list
1. [ ] Repo skeleton, .gitignore, models/notebooks/docs copied
2. [ ] supabase/schema.sql + seed.sql
3. [ ] ai-service: model loading, PPE + person + NO_VEST, ArcFace enroll/recognize, pytest on real test images
4. [ ] gateway: auth, CORS/PNA, detect proxy + violation logging with cooldown, enroll, attendance, report + chat via Ollama, demo data
5. [ ] frontend: login, layout + status indicator, Live Monitor (webcam + upload), Workers & Attendance, Violations, AI Reports, About/Models
6. [ ] docs: README, DEPLOYMENT, architecture (mermaid), talking points + demo script
7. [ ] start-local.bat, requirements.txt with tested versions
8. [ ] End-to-end run, report verified vs not verified
