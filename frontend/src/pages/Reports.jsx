import { useCallback, useEffect, useState } from 'react';
import { OfflineBox } from '../components/common';
import { llmOnline, useHealth } from '../health';
import { api, fmtDateTime, supabase, today } from '../lib';

function StatsTable({ stats }) {
  if (!stats) return <p className="muted">No stats loaded.</p>;
  const t = stats.totals;
  const a = stats.attendance;
  return (
    <div className="stats-table">
      <table className="table compact">
        <tbody>
          <tr><th>Date</th><td>{stats.date} ({stats.timezone})</td></tr>
          <tr><th>Total violations</th><td>{t.violations}</td></tr>
          <tr><th>No helmet</th><td>{t.NO_HELMET}</td></tr>
          <tr><th>No vest</th><td>{t.NO_VEST}</td></tr>
          <tr><th>Attributed / unattributed</th><td>{t.attributed} / {t.unattributed}</td></tr>
          <tr><th>Peak hour</th><td>{stats.peak_hour ? `${stats.peak_hour.hour} (${stats.peak_hour.violations})` : 'n/a'}</td></tr>
          <tr><th>Enrolled workers</th><td>{a.enrolled_workers}</td></tr>
          <tr><th>Present / absent</th><td>{a.present_count} / {a.absent_count}</td></tr>
        </tbody>
      </table>
      <h4>Per worker</h4>
      <table className="table compact">
        <thead><tr><th>Worker</th><th>No helmet</th><th>No vest</th></tr></thead>
        <tbody>
          {stats.by_worker.map((w) => <tr key={w.employee_id}><td>{w.name}</td><td>{w.NO_HELMET}</td><td>{w.NO_VEST}</td></tr>)}
          {stats.by_worker.length === 0 && <tr><td colSpan={3} className="muted">none</td></tr>}
        </tbody>
      </table>
      <h4>Per hour</h4>
      <table className="table compact">
        <thead><tr><th>Hour</th><th>No helmet</th><th>No vest</th></tr></thead>
        <tbody>
          {stats.by_hour.map((h) => <tr key={h.hour}><td>{h.hour}</td><td>{h.NO_HELMET}</td><td>{h.NO_VEST}</td></tr>)}
          {stats.by_hour.length === 0 && <tr><td colSpan={3} className="muted">none</td></tr>}
        </tbody>
      </table>
      <p className="muted small">Absent: {a.absent.map((w) => w.name).join(', ') || 'nobody'}</p>
    </div>
  );
}

function NumberCheck({ list }) {
  if (!list) return null;
  return list.length === 0
    ? <div className="check ok">✓ Every number in this text appears in the source data.</div>
    : <div className="check warn">⚠ Numbers not found in the source data: {list.join(', ')}. Treat them with caution.</div>;
}

function Chat({ date, enabled }) {
  const [history, setHistory] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setHistory([]), [date]);

  async function ask(e) {
    e.preventDefault();
    if (!q.trim()) return;
    const question = q.trim();
    setQ('');
    setBusy(true);
    setError('');
    const next = [...history, { role: 'user', content: question }];
    setHistory(next);
    try {
      const r = await api('/api/reports/chat', { method: 'POST', json: { date, question, history } });
      setHistory([...next, { role: 'assistant', content: r.answer, unsupported: r.unsupported_numbers }]);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h3>Ask about {date === today() ? "today's" : `${date}'s`} violations</h3>
      <div className="chat">
        {history.length === 0 && <p className="muted small">e.g. "Who had the most violations?", "When was the peak hour?", "Who was absent?"</p>}
        {history.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            <div>{m.content}</div>
            {m.role === 'assistant' && <NumberCheck list={m.unsupported} />}
          </div>
        ))}
        {busy && <div className="msg assistant muted">Thinking (local LLM)…</div>}
      </div>
      {error && <div className="alert error">{error}</div>}
      <form className="toolbar" onSubmit={ask}>
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={enabled ? 'Ask a question…' : 'Ollama offline'} disabled={!enabled || busy} />
        <button className="btn primary" disabled={!enabled || busy || !q.trim()}>Ask</button>
      </form>
    </div>
  );
}

export default function Reports() {
  const health = useHealth();
  const online = llmOnline(health);
  const modelMissing = health.ollama?.online && health.ollama.model_available === false;
  const [date, setDate] = useState(today());
  const [reports, setReports] = useState([]);
  const [current, setCurrent] = useState(null);
  const [liveStats, setLiveStats] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(30);
    if (err) setError(err.message);
    setReports(data || []);
    const forDate = (data || []).find((r) => r.report_date === date);
    setCurrent(forDate || null);
    api(`/api/reports/stats?date=${date}`).then(setLiveStats, () => setLiveStats(null));
  }, [date]);

  useEffect(() => { load(); }, [load]);

  async function generate() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/api/reports/generate', { method: 'POST', json: { date } });
      setCurrent(r);
      load();
    } catch (err) {
      setError(err.message);
      if (err.body?.stats) setLiveStats(err.body.stats);
    }
    setBusy(false);
  }

  const c = current?.content;
  const stats = current?.stats || liveStats;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>AI Reports</h1>
          <p className="muted">The gateway counts the day's violations and attendance itself, then asks an offline LLM ({health.ollama?.model || 'Ollama'}) to write the summary. The raw numbers are shown beside the text.</p>
        </div>
        <div className="toolbar">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn primary" onClick={generate} disabled={!online || busy || modelMissing}>{busy ? 'Generating… (can take ~30 s)' : 'Generate daily report'}</button>
        </div>
      </div>

      {!health.gateway && <OfflineBox>Generating reports needs the laptop's gateway and Ollama. Saved reports below still load from the cloud.</OfflineBox>}
      {health.gateway && !health.ollama?.online && <OfflineBox what="Ollama (offline LLM) is not running">Start Ollama on the laptop (<code>ollama serve</code>), then <code>ollama pull {health.ollama?.model}</code>.</OfflineBox>}
      {modelMissing && <OfflineBox what={`Model ${health.ollama.model} is not pulled`}>Run <code>ollama pull {health.ollama.model}</code> on the laptop.</OfflineBox>}
      {error && <div className="alert error">{error}</div>}

      <div className="grid-2-1">
        <div className="card">
          {c ? (
            <>
              <div className="card-head">
                <h3>Report for {current.report_date}</h3>
                <span className="muted small">{current.model} · {fmtDateTime(current.created_at)}</span>
              </div>
              <h4>Summary</h4>
              <p>{c.summary}</p>
              <h4>Key risks</h4>
              <ul>{c.key_risks.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h4>Recommendations</h4>
              <ul>{c.recommendations.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <NumberCheck list={c.unsupported_numbers} />
            </>
          ) : <p className="muted">No report for {date} yet. Click "Generate daily report".</p>}
        </div>
        <div className="card">
          <h3>Source data {current ? '(sent to the LLM)' : '(live)'}</h3>
          <StatsTable stats={stats} />
        </div>
      </div>

      <Chat date={date} enabled={online && !modelMissing} />

      <div className="card">
        <h3>Saved reports</h3>
        <table className="table">
          <thead><tr><th>Date</th><th>Created</th><th>Model</th><th>Violations</th><th /></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{r.report_date}</td><td>{fmtDateTime(r.created_at)}</td><td className="mono">{r.model}</td><td>{r.stats?.totals?.violations}</td>
                <td><button className="btn ghost small" onClick={() => { setDate(r.report_date); setCurrent(r); }}>Open</button></td>
              </tr>
            ))}
            {reports.length === 0 && <tr><td colSpan={5} className="muted">No saved reports.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
