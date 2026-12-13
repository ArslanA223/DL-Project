import { useEffect, useRef, useState } from 'react';
import { OfflineBox, TypeBadge, drawResult, grabFrame, useWebcam } from '../components/common';
import { aiOnline, useHealth } from '../health';
import { api, fmtTime } from '../lib';

const SESSION = Math.random().toString(36).slice(2, 10);

export default function LiveMonitor() {
  const health = useHealth();
  const online = aiOnline(health);
  const [mode, setMode] = useState('webcam'); // webcam | file
  const cam = useWebcam();
  const fileVideoRef = useRef(null);
  const imgRef = useRef(null);
  const overlayRef = useRef(null);
  const [file, setFile] = useState(null); // { url, kind: 'video'|'image' }
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [result, setResult] = useState(null);
  const [perf, setPerf] = useState({ fps: 0, latency: 0 });
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');

  const pushEvents = (r) => {
    const now = new Date().toISOString();
    const items = [
      ...(r.logged || []).map((v) => ({ id: v.id, kind: 'violation', type: v.type, who: v.worker_name, at: v.detected_at })),
      ...(r.attendance || []).map((a) => ({ id: `${a.worker_id}-${now}`, kind: 'attendance', who: a.worker_name, at: now })),
    ];
    if (items.length) setEvents((e) => [...items, ...e].slice(0, 30));
  };

  async function analyse(el, { single = false } = {}) {
    const blob = await grabFrame(el);
    if (!blob) return null;
    const form = new FormData();
    form.append('image', blob, 'frame.jpg');
    form.append('source', mode === 'webcam' ? 'webcam' : 'upload');
    form.append('session', SESSION);
    form.append('single', String(single));
    const t0 = performance.now();
    const r = await api('/api/detect', { method: 'POST', form });
    r.latency = performance.now() - t0;
    return r;
  }

  async function loop(el) {
    let frames = 0;
    let since = performance.now();
    while (runningRef.current) {
      try {
        if (!el.paused && !el.ended) {
          const r = await analyse(el);
          if (r && runningRef.current) {
            setResult(r);
            drawResult(overlayRef.current, r);
            pushEvents(r);
            frames += 1;
            const now = performance.now();
            if (now - since > 1000) {
              setPerf({ fps: (frames * 1000) / (now - since), latency: r.latency });
              frames = 0;
              since = now;
            }
            setError('');
          }
        } else {
          await new Promise((res) => setTimeout(res, 200));
        }
      } catch (err) {
        setError(err.message);
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
  }

  async function startRun() {
    setError('');
    let el;
    if (mode === 'webcam') {
      if (cam.state !== 'on') await cam.start();
      el = cam.videoRef.current;
    } else {
      el = fileVideoRef.current;
      el.play();
    }
    runningRef.current = true;
    setRunning(true);
    loop(el);
  }

  function stopRun() {
    runningRef.current = false;
    setRunning(false);
    drawResult(overlayRef.current, null); // don't leave stale boxes over a stopped camera
    if (mode === 'webcam') cam.stop();
    else fileVideoRef.current?.pause();
  }

  async function analyseImage() {
    setError('');
    try {
      const r = await analyse(imgRef.current, { single: true });
      setResult(r);
      drawResult(overlayRef.current, r);
      pushEvents(r);
      setPerf({ fps: 0, latency: r.latency });
    } catch (err) {
      setError(err.message);
    }
  }

  function onFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    stopRun();
    if (file) URL.revokeObjectURL(file.url);
    setFile({ url: URL.createObjectURL(f), kind: f.type.startsWith('video') ? 'video' : 'image', name: f.name });
    setResult(null);
    drawResult(overlayRef.current, null);
  }

  function switchMode(m) {
    stopRun();
    setMode(m);
    setResult(null);
    drawResult(overlayRef.current, null);
  }

  useEffect(() => () => { runningRef.current = false; }, []);

  const violations = result?.violations || [];
  const faces = result?.faces || [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Live Monitor</h1>
          <p className="muted">Webcam frames go to the laptop's AI service: fine-tuned YOLOv8s (helmet / vest / bare head), COCO YOLOv8s (person → NO_VEST) and ArcFace (who is it).</p>
        </div>
        <div className="seg">
          <button className={mode === 'webcam' ? 'on' : ''} onClick={() => switchMode('webcam')}>Webcam</button>
          <button className={mode === 'file' ? 'on' : ''} onClick={() => switchMode('file')}>Upload video / image</button>
        </div>
      </div>

      {!online && <OfflineBox />}

      <div className="grid-live">
        <div className="card">
          <div className="viewer">
            {mode === 'webcam' && <video ref={cam.videoRef} muted playsInline className="media" />}
            {mode === 'file' && file?.kind === 'video' && <video ref={fileVideoRef} src={file.url} muted loop playsInline controls className="media" />}
            {mode === 'file' && file?.kind === 'image' && <img ref={imgRef} src={file.url} alt="uploaded" className="media" onLoad={analyseImage} />}
            {(mode === 'webcam' ? cam.state !== 'on' : !file) && (
              <div className="viewer-empty">
                {mode === 'webcam' ? (cam.error || 'Camera is off') : 'Choose a construction-site video or image'}
              </div>
            )}
            <canvas ref={overlayRef} className="overlay" />
          </div>
          <div className="toolbar">
            {mode === 'file' && <label className="btn ghost">Choose file<input type="file" accept="video/*,image/*" hidden onChange={onFile} /></label>}
            {(mode === 'webcam' || file?.kind === 'video') && (
              running
                ? <button className="btn danger" onClick={stopRun}>Stop</button>
                : <button className="btn primary" disabled={!online || (mode === 'file' && !file)} onClick={startRun}>Start monitoring</button>
            )}
            {file?.kind === 'image' && mode === 'file' && <button className="btn primary" disabled={!online} onClick={analyseImage}>Analyse again</button>}
            <span className="muted small">
              {perf.latency ? `${perf.fps ? `${perf.fps.toFixed(1)} fps · ` : ''}${perf.latency.toFixed(0)} ms round trip` : ''}
              {result?.timing_ms ? ` · YOLO ${result.timing_ms.yolo} ms · face ${result.timing_ms.face} ms` : ''}
            </span>
          </div>
          {error && <div className="alert error">{error}</div>}
          <div className="legend">
            <span><i style={{ background: '#22c55e' }} />helmet</span>
            <span><i style={{ background: '#3b82f6' }} />vest</span>
            <span><i style={{ background: '#ef4444' }} />bare head = no helmet</span>
            <span><i style={{ background: '#f59e0b' }} />person without vest</span>
            <span><i style={{ background: '#a855f7' }} />face (ArcFace)</span>
          </div>
        </div>

        <div className="side-stack">
          <div className="card">
            <h3>This frame</h3>
            {!result && <p className="muted">No frame analysed yet.</p>}
            {result && violations.length === 0 && <p className="ok-text">✓ No PPE violations</p>}
            <ul className="list">
              {violations.map((v, i) => (
                <li key={i}><TypeBadge type={v.type} /> <span>{v.worker_name || 'Unattributed'}</span><span className="muted small">{(v.conf * 100).toFixed(0)}%</span></li>
              ))}
            </ul>
            {result && (
              <>
                <h4>Faces</h4>
                {faces.length === 0 && <p className="muted small">No face found</p>}
                <ul className="list">
                  {faces.map((f, i) => (
                    <li key={i}><span className="face-dot" /> <span>{f.worker_name || 'Unknown'}</span><span className="muted small">{f.similarity != null ? `sim ${f.similarity.toFixed(2)}` : ''}</span></li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="card">
            <h3>Logged events</h3>
            <p className="muted small">A violation is saved only after it appears in {3} consecutive frames, then the same type + worker is muted for 30 s (configurable in gateway/.env).</p>
            {events.length === 0 && <p className="muted">Nothing logged yet.</p>}
            <ul className="list">
              {events.map((e) => (
                <li key={e.id}>
                  {e.kind === 'violation' ? <TypeBadge type={e.type} /> : <span className="badge" style={{ background: '#22c55e' }}>Check-in</span>}
                  <span>{e.who || (e.kind === 'violation' ? 'Unattributed' : '')}</span>
                  <span className="muted small">{fmtTime(e.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
