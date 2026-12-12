# Presentation: talking points + 5-minute demo script

## Before you present (day before + 30 min before)

- [ ] Open the Supabase dashboard (wakes a paused free project).
- [ ] Run `start-local.bat`; wait until the header pills show Gateway, AI service · GPU and LLM green.
- [ ] Sign in on the Vercel URL **on the laptop** and accept the "local network access" prompt.
- [ ] Enroll yourself (and a teammate) on Workers & Attendance.
- [ ] Click **Load demo data** so the charts and report have a full day of data.
- [ ] Have a construction-site video / image on the desktop for the upload fallback.
- [ ] Fallback if Vercel is down: `http://localhost:5173` (local mode, same features; still needs internet for Supabase login and history).
- [ ] Fallback with no internet at all: sign-in is impossible, but the models can still be shown through the AI service's own API page at `http://127.0.0.1:8000/docs` (try `/detect` with an image).

## Talking points

1. **Problem.** Sites must enforce helmets and hi-vis vests and track who is on site. Manual checking does not scale.
2. **Four deep learning models, each with a job.**
   - Our **fine-tuned YOLOv8s** detects helmet, vest and *bare head*. Bare head = NO_HELMET directly.
   - The dataset has no "person without vest" class, so a second, **COCO-pretrained YOLOv8s** finds people; a person with no vest box inside = NO_VEST. That is model composition instead of retraining.
   - **ArcFace (InsightFace)** turns a face into a 512-d vector; cosine similarity against enrolled workers gives attendance and tells us *who* committed a violation.
   - An **offline LLM (Llama 3.2 3B via Ollama)** writes the daily report.
3. **Honest metrics.** best.pt on the held-out test split (2,455 images): mAP@0.5 **0.891**, mAP@0.5:0.95 **0.522**, precision **0.876**, recall **0.846**. Vest is the weakest class (0.862, only 935 test instances). The run was interrupted and the resume collapsed, so we deploy the best-fitness checkpoint, not last.pt (show the curve on About / Models).
4. **The LLM does not do maths.** The gateway counts everything; the LLM only phrases it. The raw table is shown beside the text and any number not in the data is flagged.
5. **Architecture / privacy.** Heavy AI stays on the laptop (no GPU in the cloud, no data leaves the site except results). Vercel serves the UI, Supabase stores results with Row Level Security. Face photos are never stored, only embeddings, which the browser cannot read.
6. **Limitations (say them before they are asked).** Face threshold not validated on a real enrolment set; NO_VEST depends on the person box (partially visible people can be false positives); attribution needs the face to be visible; one site / one admin.

## 5-minute demo script

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the login on the Vercel URL, sign in. Point at the status pills. | "Cloud dashboard on Vercel, data in Supabase, AI on this laptop. Green pills = local AI online." |
| 0:30 | **Live Monitor → Start monitoring.** Stand in front of the camera without a helmet/vest. | "Three models on every frame: our YOLO, the COCO person model and ArcFace. Red = bare head → no helmet. Orange dashed = person without a vest. Purple = my face, recognised with similarity X." |
| 1:30 | Point at *Logged events*: a violation + a check-in appear once, not 30 times. | "Debounce over 3 frames and a 30 s cooldown, so one person is not logged 30 times per second. I was also checked in for today: once per day." |
| 2:00 | Switch to **Upload video / image**, load a site image. | "Fallback if the webcam fails. Same pipeline on a real construction image: several workers, helmets in green, vests in blue." |
| 2:40 | **Violations** page: per-hour chart, by type, click a snapshot thumbnail. | "History straight from Supabase. Snapshots are in a private bucket, shown with signed URLs." |
| 3:20 | **AI Reports → Generate daily report.** | "The gateway computes the numbers, the local Llama model writes the summary, risks and recommendations. Note the raw table next to it and the check that every number exists in the data." Ask the chat: *"Who had the most violations today?"* |
| 4:20 | **About / Models.** | "Test-split metrics of our model, the weakest class, and why we use best.pt and not last.pt." |
| 4:45 | (Optional) Stop `start-local.bat`, reload. | "If the laptop is off, the cloud dashboard still works; only the live AI pages show offline." |
