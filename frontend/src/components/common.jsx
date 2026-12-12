import { useEffect, useRef, useState } from 'react';
import { COLORS, TYPE_LABEL } from '../lib';

export function useWebcam() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [state, setState] = useState('off'); // off | starting | on | error
  const [error, setError] = useState('');

  async function start() {
    setState('starting');
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setState('on');
    } catch (err) {
      const msg = err.name === 'NotAllowedError'
        ? 'Camera permission denied. Allow the camera in the browser address bar and try again.'
        : err.name === 'NotFoundError' ? 'No camera found. Use the "Upload video / image" mode instead.' : err.message;
      setError(msg);
      setState('error');
    }
  }

  function stop() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState('off');
  }

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);
  return { videoRef, state, error, start, stop };
}

/** Grab the current frame of a <video>/<img> as a JPEG blob (downscaled). */
export function grabFrame(el, maxSide = 640, quality = 0.8) {
  const w = el.videoWidth || el.naturalWidth;
  const h = el.videoHeight || el.naturalHeight;
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
}

function label(ctx, text, x, y, color) {
  ctx.font = '600 13px Inter, system-ui, sans-serif';
  const w = ctx.measureText(text).width + 8;
  const ty = y < 18 ? y + 18 : y;
  ctx.fillStyle = color;
  ctx.fillRect(x, ty - 18, w, 18);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x + 4, ty - 5);
}

function rect(ctx, b, color, dashed = false, width = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dashed ? [6, 4] : []);
  ctx.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
  ctx.setLineDash([]);
}

/** Draw a /detect result onto a canvas whose width/height match the analysed frame. */
export function drawResult(canvas, result) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!result) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  canvas.width = result.width;
  canvas.height = result.height;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const p of result.persons || []) {
    if (!p.considered) continue;
    rect(ctx, p.box, p.has_vest ? COLORS.person : COLORS.NO_VEST, true, p.has_vest ? 1.5 : 2.5);
    if (!p.has_vest) label(ctx, `NO VEST ${(p.conf * 100).toFixed(0)}%`, p.box[0], p.box[3] - 2 + 18 > result.height ? p.box[3] - 2 : p.box[3] + 16, COLORS.NO_VEST);
  }
  for (const d of result.detections || []) {
    const color = COLORS[d.label] || '#fff';
    rect(ctx, d.box, color, false, d.label === 'head' ? 3 : 2);
    label(ctx, `${d.label === 'head' ? 'NO HELMET' : d.label} ${(d.conf * 100).toFixed(0)}%`, d.box[0], d.box[1], color);
  }
  for (const f of result.faces || []) {
    rect(ctx, f.box, COLORS.face, false, 1.5);
    const who = f.worker_name || 'Unknown';
    const sim = f.similarity != null ? ` ${f.similarity.toFixed(2)}` : '';
    label(ctx, `${who}${sim}`, f.box[0], f.box[3] + 18, COLORS.face);
  }
}

export function TypeBadge({ type }) {
  return <span className="badge" style={{ background: COLORS[type] }}>{TYPE_LABEL[type] || type}</span>;
}

export function OfflineBox({ what = 'Local AI service offline', children }) {
  return (
    <div className="offline">
      <div className="offline-icon">⏻</div>
      <div>
        <div className="offline-title">{what}</div>
        <div className="muted">{children || 'Start the laptop services with start-local.bat. History, charts and tables keep working from the cloud database.'}</div>
      </div>
    </div>
  );
}

export function Stat({ label: l, value, sub, color }) {
  return (
    <div className="stat">
      <div className="stat-label">{l}</div>
      <div className="stat-value" style={color ? { color } : undefined}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}
