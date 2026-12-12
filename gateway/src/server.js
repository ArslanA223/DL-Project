import { createClient } from '@supabase/supabase-js';

import { createApp } from './app.js';
import { config, supabaseConfigured } from './config.js';

let supabase = null;
if (supabaseConfigured()) {
  supabase = createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
} else {
  console.warn('[gateway] SUPABASE_URL / SUPABASE_SECRET_KEY not set in gateway/.env: protected routes will return 503/401.');
}

// The JWT is verified by Supabase Auth itself (works with both legacy HS256
// and the newer asymmetric signing keys). Results are cached for 60 s in app.js.
async function verifyToken(token) {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}

const app = createApp({ supabase, verifyToken });

app.listen(config.port, config.host, () => {
  console.log(`[gateway] listening on http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  console.log(`[gateway] AI service: ${config.aiServiceUrl} | Ollama: ${config.ollamaUrl} (${config.ollamaModel})`);
  console.log(`[gateway] allowed origins: ${config.allowedOrigins.join(', ')}`);
  app.locals.syncGallery().then(
    (r) => console.log(`[gateway] face gallery synced: ${r.gallery_size} worker(s)`),
    (e) => console.warn(`[gateway] gallery sync skipped: ${e.message}`),
  );
});
