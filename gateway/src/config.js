import 'dotenv/config';

const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);

const placeholder = (v) => !v || /your-|<|placeholder|xxxx/i.test(v);

export const config = {
  port: Number(process.env.PORT || 3001),
  host: process.env.HOST || '127.0.0.1',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || '',
  ollamaUrl: (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2:3b',
  aiServiceUrl: (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, ''),
  aiServiceToken: process.env.AI_SERVICE_TOKEN || '',
  allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173', ...list(process.env.ALLOWED_ORIGINS)],
  violationCooldownSeconds: Number(process.env.VIOLATION_COOLDOWN_SECONDS || 30),
  debounceFrames: Number(process.env.DEBOUNCE_FRAMES || 3),
  snapshotBucket: 'violation-snapshots',
};

export const supabaseConfigured = () =>
  !placeholder(config.supabaseUrl) && !placeholder(config.supabaseSecretKey);
