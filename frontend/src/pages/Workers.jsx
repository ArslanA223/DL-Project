import { useCallback, useEffect, useState } from 'react';
import { OfflineBox, grabFrame, useWebcam } from '../components/common';
import { aiOnline, useHealth } from '../health';
import { api, fmtTime, supabase, today } from '../lib';

function Enroll({ online, onDone }) {
  const cam = useWebcam();
  const [name, setName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [shots, setShots] = useState([]); // { blob, url }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function capture() {
    const blob = await grabFrame(cam.videoRef.current, 960, 0.9);
    if (blob) setShots((s) => [...s, { blob, url: URL.createObjectURL(blob) }].slice(0, 5));
  }

  function reset() {
    shots.forEach((s) => URL.revokeObjectURL(s.url));
    setShots([]);
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const form = new FormData();
      form.append('name', name.trim());
      form.append('employee_id', employeeId.trim());
      shots.forEach((s, i) => form.append('images', s.blob, `capture${i}.jpg`));
      const r = await api('/api/workers/enroll', { method: 'POST', form });
      setMsg({ ok: true, text: `Enrolled ${r.worker.name}: ${r.num_samples} captures averaged, consistency (min similarity to own centroid) ${r.self_sim_min.toFixed(2)}.` });
      reset();
      setName('');
      setEmployeeId('');
      cam.stop();
      onDone();
    } catch (err) {
      const per = err.body?.detail?.per_image;
      setMsg({ ok: false, text: per ? `${err.message} (faces found per capture: ${per.map((p) => p.faces).join(', ')})` : err.message });
    }
    setBusy(false);
  }

  if (!online) return <OfflineBox>Enrolment needs the laptop's ArcFace model. Start start-local.bat.</OfflineBox>;

  return (
    <form onSubmit={submit} className="enroll">
      <div className="row">
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Employee ID<input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required /></label>
      </div>
      <div className="viewer small-viewer">
        <video ref={cam.videoRef} muted playsInline className="media" />
        {cam.state !== 'on' && <div className="viewer-empty">{cam.error || 'Camera is off'}</div>}
      </div>
      <div className="toolbar">
        {cam.state !== 'on'
          ? <button type="button" className="btn ghost" onClick={cam.start}>Start camera</button>
          : <button type="button" className="btn ghost" onClick={capture} disabled={shots.length >= 5}>Capture ({shots.length}/5)</button>}
        {shots.length > 0 && <button type="button" className="btn ghost" onClick={reset}>Clear captures</button>}
        <button className="btn primary" disabled={busy || shots.length < 3 || !name || !employeeId}>{busy ? 'Enrolling…' : 'Enroll worker'}</button>
      </div>
      <div className="shots">{shots.map((s) => <img key={s.url} src={s.url} alt="capture" />)}</div>
      <p className="muted small">Take 3–5 captures, turning the head slightly between them. Only the averaged 512-d ArcFace embedding is stored; the photos are discarded.</p>
      {msg && <div className={`alert ${msg.ok ? 'success' : 'error'}`}>{msg.text}</div>}
    </form>
  );
}

export default function Workers() {
  const health = useHealth();
  const online = aiOnline(health);
  const [workers, setWorkers] = useState([]);
  const [enrolled, setEnrolled] = useState(null); // Set of worker ids, null = unknown (gateway offline)
  const [date, setDate] = useState(today());
  const [attendance, setAttendance] = useState([]);
  const [error, setError] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);

  const load = useCallback(async () => {
    const [w, a] = await Promise.all([
      supabase.from('workers').select('id, name, employee_id, is_demo, created_at').order('name'),
      supabase.from('attendance').select('id, worker_id, date, check_in_at, similarity, workers(name, employee_id)').eq('date', date).order('check_in_at'),
    ]);
    if (w.error || a.error) setError((w.error || a.error).message);
    else setError('');
    setWorkers(w.data || []);
    setAttendance(a.data || []);
    api('/api/workers/enrolled').then((rows) => setEnrolled(new Set(rows.map((r) => r.worker_id))), () => setEnrolled(null));
  }, [date]);

  useEffect(() => { load(); }, [load]);

  async function remove(w) {
    if (!confirm(`Delete ${w.name}? This removes their face embedding and attendance. Violations stay, unattributed.`)) return;
    try {
      await api(`/api/workers/${w.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function demo(action) {
    setDemoBusy(true);
    try {
      await api(`/api/demo/${action}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err.message);
    }
    setDemoBusy(false);
  }

  const present = new Set(attendance.map((a) => a.worker_id));
  const absent = workers.filter((w) => !present.has(w.id));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Workers & Attendance</h1>
          <p className="muted">Face attendance with ArcFace (InsightFace buffalo_l). A worker is checked in once per day, the first time the Live Monitor recognises them.</p>
        </div>
        <div className="toolbar">
          <button className="btn ghost" disabled={!health.gateway || demoBusy} onClick={() => demo('load')} title="Adds clearly-marked demo workers, attendance and violations">Load demo data</button>
          <button className="btn ghost" disabled={!health.gateway || demoBusy} onClick={() => demo('clear')}>Clear demo data</button>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Enroll a worker</h3>
          <Enroll online={online} onDone={load} />
        </div>
        <div className="card">
          <h3>Workers ({workers.length})</h3>
          <table className="table">
            <thead><tr><th>Name</th><th>ID</th><th>Face</th><th /></tr></thead>
            <tbody>
              {workers.map((w) => (
                <tr key={w.id}>
                  <td>{w.name} {w.is_demo && <span className="tag">demo</span>}</td>
                  <td className="mono">{w.employee_id}</td>
                  <td>{enrolled === null ? <span className="muted">?</span> : enrolled.has(w.id) ? '✓ enrolled' : <span className="muted">none</span>}</td>
                  <td><button className="btn ghost small" disabled={!health.gateway} onClick={() => remove(w)}>Delete</button></td>
                </tr>
              ))}
              {workers.length === 0 && <tr><td colSpan={4} className="muted">No workers yet. Enroll one, or load demo data.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Attendance</h3>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grid-2">
          <table className="table">
            <thead><tr><th>Worker</th><th>ID</th><th>Check-in</th><th>Match</th></tr></thead>
            <tbody>
              {attendance.map((a) => (
                <tr key={a.id}>
                  <td>{a.workers?.name}</td>
                  <td className="mono">{a.workers?.employee_id}</td>
                  <td>{fmtTime(a.check_in_at)}</td>
                  <td className="muted">{a.similarity != null ? a.similarity.toFixed(2) : 'demo'}</td>
                </tr>
              ))}
              {attendance.length === 0 && <tr><td colSpan={4} className="muted">Nobody checked in on {date}.</td></tr>}
            </tbody>
          </table>
          <div>
            <div className="stat-row">
              <div className="stat"><div className="stat-label">Present</div><div className="stat-value" style={{ color: '#22c55e' }}>{attendance.length}</div></div>
              <div className="stat"><div className="stat-label">Absent</div><div className="stat-value" style={{ color: '#ef4444' }}>{absent.length}</div></div>
            </div>
            {absent.length > 0 && <p className="muted small">Absent: {absent.map((w) => w.name).join(', ')}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
