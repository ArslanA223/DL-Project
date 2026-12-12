import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';

import { config, supabaseConfigured } from './config.js';
import { OllamaError, answerQuestion, generateReport, ollamaStatus } from './llm.js';
import { buildStats, fetchDay } from './stats.js';
import { isDate, localDate, timezone } from './time.js';
import { ViolationGate } from './violationGate.js';

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * deps: { supabase, verifyToken(token) -> user|null, aiServiceUrl?, gate? }
 * Injected so tests can run without a real Supabase project.
 */
export function createApp(deps) {
  const { supabase } = deps;
  const aiUrl = deps.aiServiceUrl || config.aiServiceUrl;
  const gate = deps.gate || new ViolationGate({ debounceFrames: config.debounceFrames, cooldownSeconds: config.violationCooldownSeconds });
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 5 } });

  const workers = new Map(); // id -> { id, name, employee_id }
  const attendanceSeen = new Set(); // `${worker}:${date}`
  const tokenCache = new Map(); // token -> { user, exp }

  const app = express();
  app.disable('x-powered-by');

  // ---------------------------------------------------------------- CORS + PNA
  const allowed = new Set(config.allowedOrigins);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const ok = origin && allowed.has(origin);
    if (ok) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
      // Lets an https:// page (Vercel) call http://localhost (Private Network Access).
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.set('Access-Control-Allow-Private-Network', 'true');
      }
    }
    if (req.method === 'OPTIONS') return res.sendStatus(ok ? 204 : 403);
    if (origin && !ok) return res.status(403).json({ error: `Origin ${origin} is not in ALLOWED_ORIGINS` });
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // ---------------------------------------------------------------- helpers
  const needSupabase = () => {
    if (!supabase) throw new HttpError(503, 'Supabase is not configured: fill in gateway/.env');
  };

  async function ai(path, init = {}, timeoutMs = 20000) {
    let res;
    try {
      res = await fetch(`${aiUrl}${path}`, {
        ...init,
        headers: { ...(init.headers || {}), ...(config.aiServiceToken ? { 'X-Internal-Token': config.aiServiceToken } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new HttpError(503, 'Local AI service offline', { code: 'AI_OFFLINE' });
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = body.detail;
      throw new HttpError(res.status, typeof detail === 'string' ? detail : detail?.message || 'AI service error', { detail });
    }
    return body;
  }

  const imageForm = (file, extra = {}) => {
    const fd = new FormData();
    fd.append('image', new Blob([file.buffer], { type: file.mimetype || 'image/jpeg' }), file.originalname || 'frame.jpg');
    for (const [k, v] of Object.entries(extra)) fd.append(k, String(v));
    return fd;
  };

  async function refreshWorkers() {
    if (!supabase) return;
    const { data, error } = await supabase.from('workers').select('id, name, employee_id');
    if (error) throw error;
    workers.clear();
    for (const w of data) workers.set(w.id, w);
  }

  let lastSyncHash = null;
  async function syncGallery() {
    if (!supabase) return { gallery_size: 0 };
    await refreshWorkers();
    const { data, error } = await supabase.from('worker_embeddings').select('worker_id, embedding');
    if (error) throw error;
    const out = await ai('/face/gallery', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: data.map((r) => ({ worker_id: r.worker_id, embedding: r.embedding })) }),
    });
    lastSyncHash = out.gallery_hash;
    return out;
  }

  // Re-push the gallery whenever the AI service restarted (its hash no longer matches).
  async function ensureGallery(health) {
    if (!supabase || !health) return;
    if (health.gallery_hash !== lastSyncHash) await syncGallery().catch(() => {});
  }

  const named = (o) => {
    const w = o.worker_id ? workers.get(o.worker_id) : null;
    return { ...o, worker_name: w ? w.name : null, employee_id: w ? w.employee_id : null };
  };

  async function markAttendance(faces) {
    const marked = [];
    if (!supabase) return marked;
    const date = localDate();
    for (const f of faces) {
      if (!f.worker_id) continue;
      const key = `${f.worker_id}:${date}`;
      if (attendanceSeen.has(key)) continue;
      const { data, error } = await supabase
        .from('attendance')
        .upsert({ worker_id: f.worker_id, date, check_in_at: new Date().toISOString(), similarity: f.similarity },
          { onConflict: 'worker_id,date', ignoreDuplicates: true })
        .select('id');
      if (error) throw error;
      attendanceSeen.add(key);
      if (data && data.length) marked.push({ worker_id: f.worker_id, worker_name: workers.get(f.worker_id)?.name || null });
    }
    return marked;
  }

  async function logViolations(rows, file, frame, source) {
    if (!rows.length || !supabase) return [];
    const path = `${localDate()}/${crypto.randomUUID()}.jpg`;
    const up = await supabase.storage.from(config.snapshotBucket).upload(path, file.buffer, { contentType: 'image/jpeg', upsert: false });
    const snapshot = up.error ? null : path;
    const insert = rows.map((v) => ({
      type: v.type,
      confidence: v.conf,
      worker_id: v.worker_id || null,
      snapshot_path: snapshot,
      source,
      box: v.box,
      frame_w: frame.width,
      frame_h: frame.height,
    }));
    const { data, error } = await supabase.from('violations').insert(insert).select('id, type, worker_id, detected_at');
    if (error) throw error;
    return data.map(named);
  }

  // ---------------------------------------------------------------- auth
  async function requireAuth(req, _res, next) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) throw new HttpError(401, 'Missing access token');
    const token = m[1];
    const cached = tokenCache.get(token);
    if (cached && cached.exp > Date.now()) {
      req.user = cached.user;
      return next();
    }
    const user = await deps.verifyToken(token);
    if (!user) throw new HttpError(401, 'Invalid or expired access token');
    tokenCache.set(token, { user, exp: Date.now() + 60_000 });
    if (tokenCache.size > 100) tokenCache.delete(tokenCache.keys().next().value);
    req.user = user;
    next();
  }

  // ---------------------------------------------------------------- routes
  app.get('/api/health', async (_req, res) => {
    const [aiHealth, ollama] = await Promise.all([
      ai('/health', {}, 1500).catch(() => null),
      ollamaStatus(),
    ]);
    await ensureGallery(aiHealth);
    res.json({
      gateway: 'ok',
      supabase_configured: !!supabase,
      timezone: timezone(),
      ai_service: aiHealth
        ? { online: true, status: aiHealth.status, device: aiHealth.device, models: aiHealth.models, gallery_size: aiHealth.gallery_size, thresholds: aiHealth.thresholds }
        : { online: false },
      ollama,
    });
  });

  const api = express.Router();
  api.use(requireAuth);

  api.post('/detect', upload.single('image'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'image is required');
    const source = req.body.source === 'upload' ? 'upload' : 'webcam';
    const session = String(req.body.session || 'default').slice(0, 64);
    const result = await ai('/detect', { method: 'POST', body: imageForm(req.file, { recognize_faces: true }) });
    result.faces = result.faces.map(named);
    result.violations = result.violations.map(named);

    let logged = [];
    let attendance = [];
    if (req.body.log !== 'false' && supabase) {
      const toLog = gate.filter(session, result.violations, { skipDebounce: req.body.single === 'true' });
      [logged, attendance] = await Promise.all([
        logViolations(toLog, req.file, result, source),
        markAttendance(result.faces),
      ]);
    }
    res.json({ ...result, logged, attendance });
  });

  api.post('/recognize', upload.single('image'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'image is required');
    const result = await ai('/face/recognize', { method: 'POST', body: imageForm(req.file) });
    result.faces = result.faces.map(named);
    const attendance = await markAttendance(result.faces);
    res.json({ ...result, attendance });
  });

  api.post('/workers/enroll', upload.array('images', 5), async (req, res) => {
    needSupabase();
    const name = String(req.body.name || '').trim();
    const employeeId = String(req.body.employee_id || '').trim();
    if (!name || !employeeId) throw new HttpError(400, 'name and employee_id are required');
    if (!req.files || req.files.length < 3) throw new HttpError(400, 'send 3 to 5 captures');

    const fd = new FormData();
    req.files.forEach((f, i) => fd.append('images', new Blob([f.buffer], { type: 'image/jpeg' }), `capture${i}.jpg`));
    const emb = await ai('/face/enroll', { method: 'POST', body: fd }, 60000);

    const { data: worker, error } = await supabase
      .from('workers')
      .upsert({ employee_id: employeeId, name }, { onConflict: 'employee_id' })
      .select('id, name, employee_id')
      .single();
    if (error) throw error;
    const e2 = await supabase.from('worker_embeddings').upsert({
      worker_id: worker.id,
      embedding: emb.embedding,
      num_samples: emb.num_samples,
      self_sim_min: emb.self_sim_min,
      updated_at: new Date().toISOString(),
    });
    if (e2.error) throw e2.error;
    await syncGallery();
    // Photos are never stored: only the averaged embedding above.
    res.json({ worker, num_samples: emb.num_samples, self_sim_min: emb.self_sim_min, self_sim_mean: emb.self_sim_mean, per_image: emb.per_image });
  });

  api.delete('/workers/:id', async (req, res) => {
    needSupabase();
    const { error } = await supabase.from('workers').delete().eq('id', req.params.id);
    if (error) throw error;
    attendanceSeen.clear();
    await syncGallery().catch(() => {});
    res.json({ ok: true });
  });

  api.get('/workers/enrolled', async (_req, res) => {
    // ids only (never embeddings), so the UI can show who has a face enrolled
    needSupabase();
    const { data, error } = await supabase.from('worker_embeddings').select('worker_id, num_samples, updated_at');
    if (error) throw error;
    res.json(data);
  });

  const dateParam = (d) => {
    const date = d || localDate();
    if (!isDate(date)) throw new HttpError(400, 'date must be YYYY-MM-DD');
    return date;
  };

  api.get('/reports/stats', async (req, res) => {
    needSupabase();
    const date = dateParam(req.query.date);
    res.json(buildStats(date, await fetchDay(supabase, date)));
  });

  api.post('/reports/generate', async (req, res) => {
    needSupabase();
    const date = dateParam(req.body?.date);
    const stats = buildStats(date, await fetchDay(supabase, date));
    let out;
    try {
      out = await generateReport(stats);
    } catch (err) {
      if (err instanceof OllamaError) throw new HttpError(503, err.message, { code: 'OLLAMA_OFFLINE', stats });
      throw err;
    }
    const { data, error } = await supabase
      .from('reports')
      .insert({ report_date: date, model: config.ollamaModel, stats, content: out.content, raw_text: out.raw })
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  });

  api.post('/reports/chat', async (req, res) => {
    needSupabase();
    const date = dateParam(req.body?.date);
    const question = String(req.body?.question || '').trim().slice(0, 500);
    if (!question) throw new HttpError(400, 'question is required');
    const stats = buildStats(date, await fetchDay(supabase, date));
    try {
      res.json({ ...(await answerQuestion(stats, question, req.body?.history || [])), model: config.ollamaModel });
    } catch (err) {
      if (err instanceof OllamaError) throw new HttpError(503, err.message, { code: 'OLLAMA_OFFLINE' });
      throw err;
    }
  });

  api.post('/demo/load', async (_req, res) => {
    needSupabase();
    const { data, error } = await supabase.rpc('load_demo_data', { p_tz: timezone() });
    if (error) throw error;
    await refreshWorkers();
    res.json(data);
  });

  api.post('/demo/clear', async (_req, res) => {
    needSupabase();
    const { error } = await supabase.rpc('clear_demo_data');
    if (error) throw error;
    attendanceSeen.clear();
    await refreshWorkers();
    res.json({ ok: true });
  });

  app.use('/api', api);

  app.use((req, res) => res.status(404).json({ error: `No route ${req.method} ${req.path}` }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    if (status >= 500 && status !== 503) console.error(err);
    res.status(status).json({ error: err.message || 'Server error', ...(err.extra || {}) });
  });

  app.locals.syncGallery = syncGallery;
  return app;
}

export { supabaseConfigured };
