import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Stat, TypeBadge } from '../components/common';
import { COLORS, TYPE_LABEL, dayRange, fmtTime, supabase, today } from '../lib';

function Snapshot({ v, url, onClose }) {
  const box = v.box && v.frame_w ? v.box : null;
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div><TypeBadge type={v.type} /> {v.workers?.name || 'Unattributed'} · {fmtTime(v.detected_at)}</div>
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>
        <div className="snap">
          <img src={url} alt="violation snapshot" />
          {box && (
            <div className="snap-box" style={{
              left: `${(100 * box[0]) / v.frame_w}%`, top: `${(100 * box[1]) / v.frame_h}%`,
              width: `${(100 * (box[2] - box[0])) / v.frame_w}%`, height: `${(100 * (box[3] - box[1])) / v.frame_h}%`,
              borderColor: COLORS[v.type],
            }} />
          )}
        </div>
      </div>
    </div>
  );
}

export default function Violations() {
  const [date, setDate] = useState(today());
  const [type, setType] = useState('all');
  const [rows, setRows] = useState([]);
  const [urls, setUrls] = useState({});
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { start, end } = dayRange(date);
    const { data, error: err } = await supabase
      .from('violations')
      .select('id, type, confidence, source, snapshot_path, box, frame_w, frame_h, detected_at, is_demo, workers(name, employee_id)')
      .gte('detected_at', start).lt('detected_at', end)
      .order('detected_at', { ascending: false })
      .limit(1000);
    setError(err ? err.message : '');
    setRows(data || []);
    const paths = (data || []).map((r) => r.snapshot_path).filter(Boolean).slice(0, 100);
    if (paths.length) {
      // Private bucket: short-lived signed URLs, created with the user's session.
      const { data: signed } = await supabase.storage.from('violation-snapshots').createSignedUrls(paths, 3600);
      setUrls(Object.fromEntries((signed || []).filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])));
    } else setUrls({});
    setLoading(false);
  }, [date]);

  useEffect(() => { load(); }, [load]);

  const filtered = type === 'all' ? rows : rows.filter((r) => r.type === type);

  const byHour = useMemo(() => {
    const m = new Map();
    for (const r of rows) {
      const h = new Date(r.detected_at).getHours();
      const e = m.get(h) || { hour: `${String(h).padStart(2, '0')}:00`, NO_HELMET: 0, NO_VEST: 0 };
      e[r.type] += 1;
      m.set(h, e);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  }, [rows]);

  const byType = ['NO_HELMET', 'NO_VEST'].map((t) => ({ name: TYPE_LABEL[t], type: t, value: rows.filter((r) => r.type === t).length }));
  const attributed = rows.filter((r) => r.workers).length;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Violations</h1>
          <p className="muted">Read directly from the cloud database, so this page works even when the laptop is off.</p>
        </div>
        <div className="toolbar">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            <option value="NO_HELMET">No helmet</option>
            <option value="NO_VEST">No vest</option>
          </select>
          <button className="btn ghost" onClick={load}>Refresh</button>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}

      <div className="stat-row">
        <Stat label="Total" value={rows.length} />
        <Stat label="No helmet" value={byType[0].value} color={COLORS.NO_HELMET} />
        <Stat label="No vest" value={byType[1].value} color={COLORS.NO_VEST} />
        <Stat label="Attributed to a worker" value={attributed} sub={`${rows.length - attributed} unattributed`} />
      </div>

      <div className="grid-2-1">
        <div className="card">
          <h3>Violations per hour</h3>
          {byHour.length === 0 ? <p className="muted">No data for {date}.</p> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={byHour}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a3346" />
                <XAxis dataKey="hour" stroke="#8b95a7" fontSize={12} />
                <YAxis allowDecimals={false} stroke="#8b95a7" fontSize={12} />
                <Tooltip contentStyle={{ background: '#111827', border: '1px solid #2a3346' }} />
                <Legend />
                <Bar dataKey="NO_HELMET" name="No helmet" stackId="a" fill={COLORS.NO_HELMET} />
                <Bar dataKey="NO_VEST" name="No vest" stackId="a" fill={COLORS.NO_VEST} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card">
          <h3>By type</h3>
          {rows.length === 0 ? <p className="muted">No data.</p> : (
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie data={byType} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3}>
                  {byType.map((d) => <Cell key={d.type} fill={COLORS[d.type]} />)}
                </Pie>
                <Tooltip contentStyle={{ background: '#111827', border: '1px solid #2a3346' }} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="card">
        <h3>Log {loading && <span className="muted small">loading…</span>}</h3>
        <table className="table">
          <thead><tr><th>Time</th><th>Type</th><th>Worker</th><th>Confidence</th><th>Source</th><th>Snapshot</th></tr></thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>{fmtTime(r.detected_at)}</td>
                <td><TypeBadge type={r.type} /></td>
                <td>{r.workers?.name || <span className="muted">Unattributed</span>}</td>
                <td>{r.confidence != null ? `${(r.confidence * 100).toFixed(0)}%` : ''}</td>
                <td>{r.source}{r.is_demo && <span className="tag">demo</span>}</td>
                <td>{r.snapshot_path && urls[r.snapshot_path]
                  ? <img className="thumb" src={urls[r.snapshot_path]} alt="" onClick={() => setOpen(r)} />
                  : <span className="muted small">{r.is_demo ? 'demo row' : 'none'}</span>}</td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={6} className="muted">No violations on {date}.</td></tr>}
          </tbody>
        </table>
      </div>
      {open && <Snapshot v={open} url={urls[open.snapshot_path]} onClose={() => setOpen(null)} />}
    </div>
  );
}
