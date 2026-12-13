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
1. [x] Repo skeleton, .gitignore, models/notebooks/docs copied
2. [x] supabase/schema.sql + seed.sql
3. [x] ai-service: model loading, PPE + person + NO_VEST, ArcFace enroll/recognize, pytest on real test images
4. [x] gateway: auth, CORS/PNA, detect proxy + violation logging with cooldown, enroll, attendance, report + chat via Ollama, demo data
5. [x] frontend: login, layout + status indicator, Live Monitor (webcam + upload), Workers & Attendance, Violations, AI Reports, About/Models
6. [x] docs: README, DEPLOYMENT, architecture (mermaid), talking points + demo script
7. [x] start-local.bat, requirements.txt with tested versions
8. [x] End-to-end run, report verified vs not verified

## Verification (2026-12-13)

### Verified
- ai-service: 11/11 pytest pass on GPU (RTX 3070, CUDA): health, rule logic (NO_HELMET / NO_VEST / tiny-person filter / attribution), detection on real test-split images, garbage input -> 400, enrol -> gallery -> recognise round trip, enrol with no face -> 422.
- Detection through the gateway on real test images (ground truth from the label files):
  - 000056.jpg (7 bare heads): 7 head, 7 NO_HELMET, 6 NO_VEST
  - 000164.jpg (4 bare heads): 4 head, 4 NO_HELMET, 4 NO_VEST
  - 000010.jpg (4 helmets, 4 vests labelled): 5 helmets, 5 vests found, 0 violations
  - about 60 ms per frame round trip (YOLO ~23 ms + face ~30 ms), first call ~1.1 s warm-up
- Face round trip: InsightFace sample photo, 3 augmented captures of one face -> that face matched (similarity 0.979), all other faces Unknown (best impostor 0.068). This only shows the pipeline works; it is NOT a threshold validation (same source photo).
- gateway: 10/10 node tests (debounce/cooldown, stats, invented-number check, JWT required, CORS, private-network preflight, Supabase-missing message). Live server: no token -> 401, bad token -> 401, unknown origin -> 403, PNA preflight -> 204 + Access-Control-Allow-Private-Network: true.
- Report agent code path against a stand-in Ollama server: JSON parsed, report saved shape correct, and a planted invented number (99) was flagged.
- Frontend: `npm run build` succeeds; dev server renders the "Supabase is not configured" screen.

### Verified with the real Supabase project + Ollama (2026-12-13, signed in as the admin)
- schema.sql: tables, private bucket, RLS. Signed-out publishable key: reads and inserts denied (42501). Needed explicit GRANTs: newer Supabase projects do not grant table access to the API roles automatically (fixed in schema.sql).
- Header pills: Cloud DB, Gateway, AI service (GPU), LLM all green.
- "Load demo data" button -> 8 violations today (5 no-helmet, 3 no-vest, 6 attributed), per-hour chart and table correct.
- Upload-mode detection through the signed-in gateway: 000056.jpg -> 7 bare heads, debounce/dedupe logged 1 NO_HELMET + 1 NO_VEST with a snapshot in the private bucket; snapshot opens via signed URL with the box on the right head. 000010.jpg -> 5 helmets, 5 vests, nothing logged.
- Real llama3.2:3b report (~20 s) saved to `reports`, every number found in the source data; chat answers correctly.
- Found and fixed: the 3B model called violation counts "workers" and missed ties ("B had the most" when B and C were tied, then "B had 5"). The gateway now passes precomputed plain-sentence facts (totals, top workers with ties, busiest hours with ties); after the fix the answer was "Demo Worker B and Demo Worker C each had 2 violations today."

- Webcam test in Brave by the user: enrolment from 5 webcam captures (self-similarity min 0.81), live recognition (similarity ~0.74 on the Live Monitor, 0.87 at check-in), one check-in for the day, 10 violations attributed to the enrolled worker, webcam snapshots stored. Live loop ran at ~15 fps (56 ms round trip, YOLO 23 ms, face 25 ms). Frames where the face was not recognised were logged as Unattributed, as designed.
- Fixed: stale boxes stayed on the overlay after pressing Stop.

- Vercel: deployed at https://dl-project-puce.vercel.app (root `frontend`, Vite). Sign-in page loads, SPA refresh on /violations returns 200, gateway answers the private-network preflight for that origin. On a phone the site works with Cloud DB green and Gateway/AI/LLM red, as designed: `localhost` on the phone is the phone, not the laptop.

### NOT verified yet
- The Vercel site opened on the laptop itself talking to the local gateway (signed-in check of the status pills).
- Reaching the laptop AI from another device (phone): would need a tunnel (e.g. Cloudflare Tunnel) and a public https gateway URL; not built.
- FACE_MATCH_THRESHOLD (0.45) on real people: only one enrolled person so far, so no impostor test (no false-accept measurement).
