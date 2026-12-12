import { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useHealth } from '../health';

const MODELS = [
  {
    name: 'YOLOv8s, fine-tuned (models/best.pt)',
    role: 'Detects helmet, vest and bare head. A bare "head" detection = NO_HELMET.',
    detail: 'Trained by us on a 22k-image construction PPE dataset (17,248 train / 2,438 val / 2,455 test), 640 px, AdamW, RTX 3070.',
    runs: 'Laptop (PyTorch, GPU if available)',
  },
  {
    name: 'YOLOv8s, COCO pretrained (models/yolov8s.pt)',
    role: 'Detects people (class "person" only). A person box with no vest box mostly inside it = NO_VEST.',
    detail: 'Needed because the PPE dataset has no person / no-vest class. The containment threshold is configurable (VEST_CONTAINMENT, default 0.5).',
    runs: 'Laptop (PyTorch)',
  },
  {
    name: 'ArcFace via InsightFace buffalo_l',
    role: 'Face detection (RetinaFace-style det_10g) + 512-d ArcFace embeddings (ResNet-50, w600k). Cosine similarity against enrolled workers.',
    detail: 'Used pretrained (not fine-tuned). Enrolment averages 3–5 captures; only the embedding is stored. Match threshold is configurable (FACE_MATCH_THRESHOLD) and has NOT been validated on a real enrolment set.',
    runs: 'Laptop (ONNX Runtime)',
  },
  {
    name: 'Llama 3.2 3B via Ollama',
    role: 'Offline report agent: writes the daily summary, key risks and recommendations, and answers questions about the day.',
    detail: 'Never computes numbers itself: the gateway counts everything and passes the stats in; the UI shows those stats beside the text and flags any number not found in them.',
    runs: 'Laptop (Ollama, fully offline)',
  },
];

const TEST_METRICS = [
  ['mAP@0.5', '0.891'], ['mAP@0.5:0.95', '0.522'], ['Precision', '0.876'], ['Recall', '0.846'],
];
const PER_CLASS = [
  ['helmet', 6749, '0.917', '0.851', '0.908', '0.577'],
  ['vest', 935, '0.824', '0.789', '0.862', '0.512'],
  ['head', 12509, '0.889', '0.898', '0.905', '0.477'],
];

function useResultsCsv() {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    fetch('/plots/results.csv').then((r) => r.text()).then((txt) => {
      const [head, ...lines] = txt.trim().split(/\r?\n/);
      const cols = head.split(',').map((c) => c.trim());
      setRows(lines.map((l) => {
        const v = l.split(',').map((x) => Number(x.trim()));
        const o = Object.fromEntries(cols.map((c, i) => [c, v[i]]));
        return { epoch: o.epoch + 1, map50: o['metrics/mAP50(B)'], map5095: o['metrics/mAP50-95(B)'] };
      }));
    }).catch(() => {});
  }, []);
  return rows;
}

export default function About() {
  const health = useHealth();
  const rows = useResultsCsv();

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>About / Models</h1>
          <p className="muted">SafeSite AI combines four deep learning models. The heavy ones run on the laptop; the website (Vercel) and database (Supabase) only store and show results.</p>
        </div>
      </div>

      <div className="model-grid">
        {MODELS.map((m, i) => (
          <div className="card model" key={m.name}>
            <div className="model-num">{i + 1}</div>
            <h3>{m.name}</h3>
            <p>{m.role}</p>
            <p className="muted small">{m.detail}</p>
            <div className="tag">{m.runs}</div>
          </div>
        ))}
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>best.pt on the held-out TEST split (2,455 images)</h3>
          <div className="stat-row">
            {TEST_METRICS.map(([k, v]) => <div className="stat" key={k}><div className="stat-label">{k}</div><div className="stat-value">{v}</div></div>)}
          </div>
          <table className="table compact">
            <thead><tr><th>Class</th><th>Test instances</th><th>Precision</th><th>Recall</th><th>mAP@0.5</th><th>mAP@0.5:0.95</th></tr></thead>
            <tbody>{PER_CLASS.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
          </table>
          <ul className="small">
            <li><b>Vest is the weakest class</b> (mAP@0.5 0.862) and the rarest: only 935 test instances vs 6,749 helmets and 12,509 heads.</li>
            <li>The training run was interrupted after epoch 46 and resumed; the resumed epochs collapsed (val mAP@0.5 fell to ~0.0002, recovered only to 0.663 by the end). We therefore use <b>best.pt</b>, the best-fitness checkpoint from before the collapse, <b>not last.pt</b>.</li>
            <li>The numbers above come from validating best.pt itself on the test split (FYP <code>ai-service/TRAINING.md</code> and <code>runs/eval_best.log</code>), not from the training curve.</li>
            <li>The person model, ArcFace and the LLM are used pretrained; we have no accuracy numbers of our own for them on site data.</li>
          </ul>
        </div>
        <div className="card">
          <h3>Validation mAP during training (results.csv)</h3>
          {rows.length > 0 && (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={rows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a3346" />
                <XAxis dataKey="epoch" stroke="#8b95a7" fontSize={12} />
                <YAxis domain={[0, 1]} stroke="#8b95a7" fontSize={12} />
                <Tooltip contentStyle={{ background: '#111827', border: '1px solid #2a3346' }} />
                <Legend />
                <ReferenceLine x={48} stroke="#ef4444" strokeDasharray="4 4" label={{ value: 'resumed', fill: '#ef4444', fontSize: 11 }} />
                <Line dataKey="map50" name="val mAP@0.5" stroke="#f59e0b" dot={false} />
                <Line dataKey="map5095" name="val mAP@0.5:0.95" stroke="#3b82f6" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
          <p className="muted small">Real training log from notebooks/runs/detect/ppe_yolov8s_v2/results.csv (epochs shown 1-based).</p>
          <div className="plots">
            <a href="/plots/test_pr_curve.png" target="_blank" rel="noreferrer"><img src="/plots/test_pr_curve.png" alt="PR curve on test split" /></a>
            <a href="/plots/test_confusion_matrix.png" target="_blank" rel="noreferrer"><img src="/plots/test_confusion_matrix.png" alt="Confusion matrix on test split" /></a>
            <a href="/plots/training_results.png" target="_blank" rel="noreferrer"><img src="/plots/training_results.png" alt="Training curves" /></a>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Where things run</h3>
        <table className="table compact">
          <tbody>
            <tr><th>Vercel</th><td>This React dashboard (static files only)</td></tr>
            <tr><th>Supabase</th><td>Postgres (workers, attendance, violations, reports), private snapshot storage, admin login. Row Level Security on every table.</td></tr>
            <tr><th>Laptop</th><td>AI service (YOLO + ArcFace, FastAPI on 127.0.0.1:8000), gateway (Node, :3001), Ollama</td></tr>
          </tbody>
        </table>
        {health.ai_service?.online && (
          <p className="muted small">AI service is running on <b>{health.ai_service.device}</b> · thresholds: PPE conf {health.ai_service.thresholds?.ppe_conf}, person conf {health.ai_service.thresholds?.person_conf}, vest containment {health.ai_service.thresholds?.vest_containment}, face match {health.ai_service.thresholds?.face_match}</p>
        )}
      </div>
    </div>
  );
}
