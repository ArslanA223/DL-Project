# Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (Vercel site or localhost:5173)"]
    UI["React dashboard<br/>webcam via getUserMedia"]
  end

  subgraph Cloud["Cloud (free tiers)"]
    V["Vercel<br/>static Vite build"]
    subgraph SB["Supabase"]
      AUTH["Auth<br/>(one admin user)"]
      DB[("Postgres + RLS<br/>workers, attendance,<br/>violations, reports")]
      EMB[("worker_embeddings<br/>no client policies")]
      ST[("Storage: violation-snapshots<br/>PRIVATE, signed URLs")]
    end
  end

  subgraph Laptop["Laptop (offline AI)"]
    GW["Gateway<br/>Node + Express :3001<br/>JWT check, CORS + PNA,<br/>debounce/cooldown"]
    AI["AI service<br/>FastAPI 127.0.0.1:8000"]
    Y1["YOLOv8s fine-tuned<br/>helmet / vest / head"]
    Y2["YOLOv8s COCO<br/>person only"]
    AF["ArcFace<br/>InsightFace buffalo_l"]
    OL["Ollama<br/>llama3.2:3b"]
  end

  V -- serves --> UI
  UI -- "sign in" --> AUTH
  UI -- "SELECT (publishable key + user JWT)" --> DB
  UI -- "signed URL" --> ST
  UI -- "frames, enrol, report<br/>(Bearer user JWT)" --> GW
  GW -- "verify JWT" --> AUTH
  GW -- "INSERT/UPDATE (secret key)" --> DB
  GW -- "embeddings (secret key)" --> EMB
  GW -- upload --> ST
  GW -- "/detect /face/*" --> AI
  AI --> Y1 & Y2 & AF
  GW -- "stats JSON → text" --> OL
```

## Request flow: one webcam frame

1. The browser grabs a frame (≤ 640 px JPEG) and POSTs it to the gateway with the user's Supabase access token.
2. The gateway verifies the token with Supabase Auth (cached 60 s) and forwards the image to the AI service.
3. The AI service runs both YOLO models and InsightFace on the same frame:
   - `head` box → **NO_HELMET**
   - `person` box with no `vest` box mostly inside it (containment ≥ `VEST_CONTAINMENT`) → **NO_VEST**
   - each face → nearest enrolled embedding by cosine similarity, or "Unknown"
   - each violation is attributed to a recognised face that overlaps it (best effort)
4. The gateway applies **debounce** (same violation in `DEBOUNCE_FRAMES` consecutive frames) and **cooldown** (same type + worker muted for `VIOLATION_COOLDOWN_SECONDS`), then uploads the snapshot to the private bucket and inserts the violation row. Recognised workers are checked in once per day (`unique (worker_id, date)`).
5. The browser draws the boxes and shows the logged events.

## Report flow

The gateway reads the day's rows from Supabase and computes every number itself (counts per type, per worker, per hour, present/absent). Only that JSON goes to Ollama, with instructions to use only those facts. The answer is saved in `reports` together with the exact stats, and the UI shows the stats table beside the text. Any number in the LLM's text that does not appear in the stats is flagged.

## Graceful degradation

| Laptop state | What still works on the Vercel site |
|---|---|
| everything off | login, Violations (charts + table + snapshots), Workers list, Attendance table, saved AI reports, About |
| gateway on, AI service off | the above + demo data buttons + report generation |
| gateway on, Ollama off | everything except Generate report / chat (clear "Ollama is not running" message) |

The header shows a status pill for Cloud DB, Gateway, AI service (GPU/CPU) and LLM, refreshed every 10 s.

## Security notes

- The Supabase **secret key** exists only in `gateway/.env` on the laptop. The browser only has the publishable key.
- RLS is enabled on every table. Signed-in users can SELECT workers/attendance/violations/reports; nobody can write with the publishable key. `worker_embeddings` has no policies at all and its table privileges are revoked from `anon`/`authenticated`.
- Snapshots are in a private bucket and shown through 1-hour signed URLs.
- The AI service binds to 127.0.0.1 only. The gateway binds to 127.0.0.1 and only allows the configured origins.
- Enrolment photos are never stored; only the averaged embedding.
- Any signed-in Supabase user is treated as admin. Disable public sign-ups in Supabase (DEPLOYMENT.md step 1).
