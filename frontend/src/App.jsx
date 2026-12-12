import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { HealthProvider, useHealth } from './health';
import { LOCAL_API, supabase, supabaseReady } from './lib';
import Login from './pages/Login';
import LiveMonitor from './pages/LiveMonitor';
import Workers from './pages/Workers';
import Violations from './pages/Violations';
import Reports from './pages/Reports';
import About from './pages/About';

const NAV = [
  ['/live', 'Live Monitor', '◉'],
  ['/workers', 'Workers & Attendance', '☺'],
  ['/violations', 'Violations', '⚠'],
  ['/reports', 'AI Reports', '✦'],
  ['/about', 'About / Models', 'ℹ'],
];

function Pill({ ok, label, title }) {
  return (
    <span className={`pill ${ok ? 'pill-ok' : 'pill-off'}`} title={title}>
      <span className="dot" /> {label}
    </span>
  );
}

function StatusBar() {
  const h = useHealth();
  if (!h.checked) return <div className="status"><span className="muted">Checking local services…</span></div>;
  const ai = h.gateway && h.ai_service?.online;
  const llm = h.gateway && h.ollama?.online && h.ollama?.model_available !== false;
  return (
    <div className="status">
      <Pill ok={h.db} label="Cloud DB" title="Supabase (history, charts, tables)" />
      <Pill ok={h.gateway} label="Gateway" title={`Local gateway at ${LOCAL_API}`} />
      <Pill ok={ai} label={ai ? `AI service · ${h.ai_service.device?.startsWith('cuda') ? 'GPU' : 'CPU'}` : 'AI service'} title="YOLOv8 + ArcFace on the laptop" />
      <Pill ok={llm} label={`LLM · ${h.ollama?.model || 'Ollama'}`} title={h.ollama?.online && h.ollama.model_available === false ? 'Ollama is running but the model is not pulled' : 'Offline LLM via Ollama'} />
      {!h.gateway && <span className="status-note">Local AI service offline: history still works</span>}
    </div>
  );
}

function Shell({ session }) {
  return (
    <HealthProvider>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <img src="/favicon.svg" alt="" width="28" height="28" />
            <div>
              <div className="brand-name">SafeSite AI</div>
              <div className="brand-sub">PPE · Attendance · Reports</div>
            </div>
          </div>
          <nav>
            {NAV.map(([to, label, icon]) => (
              <NavLink key={to} to={to} className={({ isActive }) => `nav ${isActive ? 'active' : ''}`}>
                <span className="nav-icon">{icon}</span>{label}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="muted small">{session.user.email}</div>
            <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </aside>
        <main className="main">
          <header className="topbar"><StatusBar /></header>
          <div className="content">
            <Routes>
              <Route path="/live" element={<LiveMonitor />} />
              <Route path="/workers" element={<Workers />} />
              <Route path="/violations" element={<Violations />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/about" element={<About />} />
              <Route path="*" element={<Navigate to="/live" replace />} />
            </Routes>
          </div>
        </main>
      </div>
    </HealthProvider>
  );
}

function SetupNeeded() {
  return (
    <div className="center-page">
      <div className="card narrow">
        <h1>Supabase is not configured</h1>
        <p>Create <code>frontend/.env</code> from <code>frontend/.env.example</code> and set
          <code> VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> (on Vercel: Project Settings → Environment Variables), then restart / redeploy.</p>
        <p className="muted">See docs/DEPLOYMENT.md, step 2.</p>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabaseReady) return <SetupNeeded />;
  if (session === undefined) return <div className="center-page muted">Loading…</div>;
  if (!session) return <Login />;
  return <Shell session={session} />;
}
