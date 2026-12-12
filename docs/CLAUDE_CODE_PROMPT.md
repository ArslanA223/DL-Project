# Claude Code prompt: "SafeSite AI" (Deep Learning semester project)

Paste everything below the line into Claude Code (opened in C:\Projects\deep-learning-project).

---

# Deep Learning semester project: "SafeSite AI" (PPE detection, face attendance, offline LLM agent)

## Rules
- The git repo for this project is the subfolder `DL Project` (cloned from GitHub: ArslanA223/DL-Project, branch main). ALL project code goes inside that folder. The folder name contains a space: always quote paths in commands and scripts.
- C:\Projects\FYP is a read-only reference. NEVER modify, move, or delete anything in it.
- Windows machine, Python 3.10/3.11, Node 18+. Ollama is installed locally.
- Be honest in all docs and UI: never invent metrics. Use only numbers from real logs/evals.
- Git: commit locally in small, meaningful commits. Do NOT `git push` until I tell you to (a push to main triggers a Vercel deploy).
- Secrets: never write real keys into any file that gets committed, and never ask me to paste keys into this chat. Use `.env` files (gitignored) and commit only `.env.example` with placeholder names. I will fill in the real values myself.

## Already available next to the repo (copy into the repo, do not edit the originals)
- `../models/best.pt` (our trained YOLOv8s: 0 helmet, 1 vest, 2 head; "head" = bare head = NO_HELMET) and `../models/yolov8s.pt` (COCO weights, used for "person" only) -> copy to `models/`.
- `../notebooks/` (finished training notebook for the teacher plus real run results.csv/plots) -> copy to `notebooks/`. Do not regenerate, re-run or modify the notebook.
- `../CLAUDE_CODE_PROMPT.md` is this file; copy it to `docs/` too.

## Goal
A presentable demo that visibly uses MULTIPLE deep learning models:
1. Our fine-tuned YOLOv8s PPE model (models/best.pt). Reference (read only): FYP/ai-service/services/safety_detector.py.
2. Pretrained COCO YOLOv8 (models/yolov8s.pt), "person" class only, to derive NO_VEST: a person box with no overlapping "vest" box (containment/IoU threshold, configurable) = NO_VEST.
3. ArcFace face recognition via InsightFace (buffalo_l, ONNX; do NOT use deepface/TensorFlow). Cosine similarity vs enrolled embeddings, configurable threshold. Reference for the flow only: FYP/ai-service/services/attendance_detector.py.
4. Offline LLM via Ollama (llama3.2:3b by default, model name configurable) as a report agent.

## Where things run (IMPORTANT design constraint)
Vercel cannot run PyTorch/InsightFace or Ollama (size limits, no GPU, no long-running servers). So:
- **Vercel (free Hobby):** hosts only the React frontend (static Vite build).
- **Supabase (free tier):** Postgres database + Storage (violation snapshots) + Auth (one admin login). Replaces any local DB. No SQLite.
- **My laptop:** the Python AI service (YOLO + ArcFace), Ollama (offline LLM) and a small Node gateway. These are the "offline" AI parts and stay local.
- The deployed Vercel site must degrade gracefully when the laptop services are offline: dashboards, history, charts and attendance/violation tables still work from Supabase; Live Monitor, Enroll and Generate Report show a clear "Local AI service offline" state with a status indicator in the header.
- Also keep a fully local dev mode (`npm run dev`) as a presentation fallback in case Wi-Fi or Vercel fails.

## Features
F1 Live PPE monitoring: browser webcam (getUserMedia) frames sent to the local AI service (WebSocket or fast POST, URL from env `VITE_LOCAL_API_URL`, default http://localhost:3001), boxes drawn live, NO_HELMET / NO_VEST flagged, with cooldown/debounce so a worker is not logged 30 times a second. Each violation: snapshot uploaded to a PRIVATE Supabase Storage bucket (signed URLs for display) + a row in the violations table. Also support upload of a video/image as fallback demo mode (webcam may fail during the presentation).
F2 Face attendance: enroll a worker (name, ID, 3-5 webcam captures -> averaged ArcFace embedding), live recognition, attendance marked once per day per worker (check-in time), attendance table with date filter. Unknown faces shown as "Unknown". If a violation and a recognised face are in the same frame, attribute the violation to that worker (best effort). Store embeddings only, not enrollment photos.
F3 AI report agent: a "Generate daily report" button. The gateway queries the day's violations and attendance from Supabase, builds a compact structured summary (counts per type, per worker, per hour, who was absent), sends it to Ollama, saves the report in Supabase and shows it (summary, key risks, recommendations). Plus a small chat box ("Ask about today's violations") using the same summary as context. Handle Ollama being down with a clear UI message. The LLM must never invent numbers: pass real numbers in and show the raw stats table beside the generated text.

## Architecture
- `frontend/`  React + Vite + supabase-js, polished dashboard (sidebar: Live Monitor, Workers & Attendance, Violations, AI Reports, About/Models). Recharts for violations per hour/type. Login page (Supabase Auth, email+password, one admin user I create in the dashboard). Reads history directly from Supabase with the publishable (anon) key under RLS; all writes and AI calls go through the local gateway, sending the user's Supabase access token.
  Env (frontend, public by design): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (works with the legacy anon key too), `VITE_LOCAL_API_URL`.
  The About/Models page lists the 4 models and what each does, and shows the real metrics of best.pt on the TEST split (2,455 images): mAP@0.5 0.891, mAP@0.5:0.95 0.522, precision 0.876, recall 0.846; helmet 0.908, vest 0.862, head 0.905 (mAP@0.5). Source: FYP/ai-service/TRAINING.md and runs/eval_best.log. State that vest is the weakest class (935 test instances) and that the training run was interrupted/resumed so the best-fitness checkpoint (best.pt) is used, not last.pt.
- `gateway/`  Node + Express (local). Verifies the Supabase JWT on every request (reject if invalid). Uses the Supabase SECRET (service_role) key from `gateway/.env` only (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OLLAMA_URL`, `OLLAMA_MODEL`, `AI_SERVICE_URL`, `ALLOWED_ORIGINS`). CORS allows http://localhost:5173 and the Vercel URL from `ALLOWED_ORIGINS`. Also answer the browser's private-network preflight (`Access-Control-Allow-Private-Network: true`) so an https Vercel page can call http://localhost.
- `ai-service/`  Python FastAPI (local, port 8000): /detect (PPE + person + NO_VEST logic), /face/enroll, /face/recognize, /health. Models loaded once at startup, GPU if available else CPU, frames resized for speed. Bind to 127.0.0.1.
- `supabase/schema.sql`  Everything needed to create the database, runnable by pasting into the Supabase SQL Editor (no CLI required): tables `workers`, `worker_embeddings` (embedding stored as jsonb or pgvector; NOT readable by the publishable key), `attendance` (unique per worker per day), `violations`, `reports`; the private storage bucket `violation-snapshots`; Row Level Security ENABLED on every table. Policies: authenticated users may SELECT workers/attendance/violations/reports; `worker_embeddings` has no client policies at all; all inserts/updates happen via the secret key in the gateway. Include a small `supabase/seed.sql` for demo data, and a "Load demo data" button in the UI that triggers it through the gateway.
- `docs/`  README.md, DEPLOYMENT.md (see below), architecture diagram (mermaid), presentation talking points + 5-minute demo script.
- Root: `.gitignore` (node_modules, .env*, but keep .env.example, __pycache__, venv, dist, uploads, *.log), a script `start-local.bat` that starts ai-service + gateway + frontend, `vercel.json` only if needed, and `requirements.txt` with versions you have actually installed and tested. Commit models/best.pt and models/yolov8s.pt (about 22 MB each, under GitHub's limit); do NOT commit InsightFace model downloads.

## Vercel
- The frontend must build with `npm run build` and deploy from the repo with Root Directory = `frontend`, framework preset Vite. Add `frontend/vercel.json` with an SPA rewrite so client-side routes work on refresh.
- docs/DEPLOYMENT.md: a beginner step-by-step for (1) creating the Supabase project and running schema.sql, creating the admin user, (2) filling the three .env files, (3) running locally, (4) importing the GitHub repo in Vercel, the exact env vars to set, and (5) adding the Vercel URL to the gateway's ALLOWED_ORIGINS. Include troubleshooting: Supabase free projects pause after about a week of inactivity, the browser's "access other devices on your local network" permission prompt, CORS errors, camera permission.

## Process
1. Inspect the FYP files named above (read only), summarise what you reuse, write a short plan and a task list, then start building. Don't stop to ask unless blocked. When you need Supabase values, build against the .env.example placeholders and tell me exactly which file to fill in and where in the Supabase dashboard to find each value.
2. Build in this order: supabase/schema.sql -> ai-service -> gateway -> frontend -> docs. Test each piece (curl/pytest for the API, a real test image from FYP/Dataset/images/test for detection, an enroll/recognize round trip, a real Ollama call). Test the Supabase parts once I have filled in the .env files; until then, say clearly what was not tested.
3. At the end run everything end to end, report what was verified and what was not, then wait for me to say "push".
