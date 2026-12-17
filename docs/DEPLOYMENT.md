# Deployment guide (beginner friendly)

Total cost: free (Supabase free tier, Vercel Hobby). The AI runs on your laptop.

There are three `.env` files. Only the `.env.example` versions are in git; the real ones are gitignored.

| File | Contains | Secret? |
|---|---|---|
| `gateway/.env` | Supabase URL + **secret** key, Ollama, AI service URL, allowed origins | **YES, never share** |
| `frontend/.env` | Supabase URL + publishable key, gateway URL | no (public by design) |
| `ai-service/.env` | thresholds, model paths (optional, defaults work) | no |

---

## 1. Create the Supabase project

1. Go to <https://supabase.com> → sign in → **New project**. Pick a name, a database password (save it in your password manager) and the region closest to you. Wait ~2 minutes.
2. Left sidebar → **SQL Editor** → **New query**. Open `supabase/schema.sql` from this repo, copy everything, paste, click **Run**. You should see "Success. No rows returned".
3. (Optional) New query → paste `supabase/seed.sql` → change `'UTC'` to your timezone, e.g. `'Asia/Karachi'` → **Run**. Or use the **Load demo data** button in the app later.
4. Check: **Table Editor** shows `workers`, `worker_embeddings`, `attendance`, `violations`, `reports`, each with "RLS enabled". **Storage** shows a bucket `violation-snapshots` marked *Private*.
5. Create the admin user: **Authentication → Users → Add user → Create new user**. Enter your email + a strong password, tick **Auto Confirm User**.
6. Turn off public sign-ups (anyone signed in is treated as admin): **Authentication → Sign In / Providers** (called "Providers" or "Settings" in some versions) → turn **Allow new users to sign up** OFF.

### Where to find the values

**Project Settings (gear icon) → API Keys** and **Project Settings → Data API** (older dashboards: **Project Settings → API**; you can also click the **Connect** button at the top):

| Value | Looks like | Goes into |
|---|---|---|
| Project URL | `https://abcdxyz.supabase.co` | `gateway/.env` `SUPABASE_URL` and `frontend/.env` `VITE_SUPABASE_URL` |
| Publishable key (or legacy **anon** key) | `sb_publishable_...` or `eyJ...` | `frontend/.env` `VITE_SUPABASE_PUBLISHABLE_KEY` |
| Secret key (or legacy **service_role** key) | `sb_secret_...` or `eyJ...` | `gateway/.env` `SUPABASE_SECRET_KEY` only |

> Never put the secret / service_role key in `frontend/.env` or in Vercel. It bypasses all security.

## 2. Fill in the .env files

> **Shortcut (Windows):** double-click `setup.bat` in the repo root. It does steps 2 and 3 for you
> (creates the `.env` files, asks for the two keys, installs everything, pulls the LLM and the face model).
> The manual steps below are for other systems or for troubleshooting.

In PowerShell, from the `DL Project` folder:

```powershell
Copy-Item gateway\.env.example gateway\.env
```

```powershell
Copy-Item frontend\.env.example frontend\.env
```

```powershell
Copy-Item ai-service\.env.example ai-service\.env
```

Open each file in a text editor and replace the `your-...` placeholders with the values from step 1. In `gateway/.env`, leave `ALLOWED_ORIGINS` as is for now (step 5).

## 3. Run locally (also the presentation fallback)

One-time setup (Python 3.10, NVIDIA GPU with CUDA 12):

```powershell
py -3.10 -m venv ai-service\venv
```

```powershell
ai-service\venv\Scripts\python -m pip install torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu121
```

```powershell
ai-service\venv\Scripts\python -m pip install -r requirements.txt
```

(No NVIDIA GPU: run the torch command without `--index-url ...` (CPU build), and replace `onnxruntime-gpu` with `onnxruntime==1.23.2` in requirements.txt. It works on CPU, just slower.)

Ollama (offline LLM): install from <https://ollama.com/download>, then:

```powershell
ollama pull llama3.2:3b
```

Start everything:

```powershell
.\start-local.bat
```

Three windows open (AI service, gateway, frontend). Open <http://localhost:5173> and sign in with the admin user. The first start of the AI service downloads the InsightFace `buffalo_l` models (~280 MB) into `ai-service/.insightface/` (gitignored).

Run the tests:

```powershell
cd ai-service; venv\Scripts\python -m pytest -q; cd ..
```

```powershell
cd gateway; npm test; cd ..
```

## 4. Deploy the frontend to Vercel

1. Push the repo to GitHub (already: `ArslanA223/DL-Project`).
2. <https://vercel.com> → sign in with GitHub → **Add New… → Project** → import `DL-Project`.
3. **Root Directory**: click *Edit* → choose `frontend`. **Framework Preset**: Vite (auto-detected). Build command `npm run build`, output `dist` (defaults).
4. **Environment Variables** (add all three, for Production and Preview):

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | your publishable / anon key |
   | `VITE_LOCAL_API_URL` | `http://localhost:3001` |

5. **Deploy**. You get a URL like `https://dl-project-xyz.vercel.app`. Every push to `main` redeploys automatically.
6. If you change env vars later: Vercel → Project → Settings → Environment Variables, then **Deployments → … → Redeploy** (Vite bakes them in at build time).

`frontend/vercel.json` rewrites every path to `index.html`, so refreshing `/violations` works.

## 5. Allow the Vercel URL in the gateway

Edit `gateway/.env`:

```
ALLOWED_ORIGINS=https://dl-project-xyz.vercel.app
```

(exact URL, `https://`, no trailing slash; comma-separate several). Restart the gateway window. Now the Vercel site, opened **on the laptop**, can reach the local AI through `http://localhost:3001`.

> The Vercel site talks to `localhost`, i.e. the machine the browser runs on. Open it on the laptop that runs `start-local.bat`. On any other device the history pages work, and the AI pages show "Local AI service offline".

---

## Troubleshooting

**"Supabase is not configured" page** → `frontend/.env` (local) or the Vercel env vars are missing or still placeholders. Restart `npm run dev` / redeploy after changing them.

**Login fails / everything empty after a week** → Supabase free projects **pause after ~7 days without activity**. Dashboard → your project → **Restore project**, wait a minute. Open the app a day or two before the presentation to be safe.

**Chrome asks "… wants to access other apps and services on this device / on your local network"** → click **Allow**. This is Chrome's Private Network Access check for an https site calling `http://localhost`; the gateway answers it (`Access-Control-Allow-Private-Network: true`). If you clicked Block: click the icon left of the address bar → Site settings → *Local network access* → Allow, then reload.

**Header shows Gateway offline on the Vercel site but localhost:5173 works** → usually CORS:
- `ALLOWED_ORIGINS` in `gateway/.env` must match the address bar exactly (`https://`, no `/` at the end, the production URL, not a preview URL), then restart the gateway.
- Open DevTools → Console: "blocked by CORS policy" confirms it. The gateway window also logs nothing for blocked origins; `curl http://localhost:3001/api/health` should return JSON.
- Brave / some browsers block localhost from public sites entirely: use Chrome or Edge, or use local mode (`http://localhost:5173`).

**Camera does not start** → the browser needs camera permission: click the camera icon in the address bar → Allow. Cameras only work on `https://` or `http://localhost`, not on a LAN IP. Close other apps using the webcam (Teams, Zoom, OBS). If it still fails, switch Live Monitor to **Upload video / image**.

**"Local AI service offline"** → check the "SafeSite AI service" window for errors. It needs ~10-20 s to load the models. `curl http://127.0.0.1:8000/health` should show `"status":"ok"`.

**"Ollama is not running" / "model not pulled"** → start Ollama from the Start menu (or `ollama serve`), then `ollama pull llama3.2:3b`. A different model can be set with `OLLAMA_MODEL` in `gateway/.env`.

**Face never recognised / wrong person** → `FACE_MATCH_THRESHOLD` (ai-service/.env, default 0.45, cosine similarity) is not validated on real data. The Live Monitor shows the similarity next to each face: enrol 3-5 captures in the same lighting, then lower or raise the threshold based on what you see for genuine vs other people.

**Too many / too few NO_VEST** → `VEST_CONTAINMENT` (fraction of the vest box inside the person box, default 0.5) and `MIN_PERSON_AREA` in `ai-service/.env`. A person filling the whole frame from the chest up with no vest visible will correctly be NO_VEST.
