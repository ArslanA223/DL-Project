// Offline report agent: Ollama (llama3.2:3b by default) over the factual daily stats.
import { config } from './config.js';
import { unsupportedNumbers } from './stats.js';

export class OllamaError extends Error {}

const RULES = `Rules:
- Use ONLY the facts in the JSON data. Never invent, estimate or extrapolate numbers, names or times.
- If something is not in the data, say it is not available.
- NO_HELMET = a worker seen without a helmet. NO_VEST = a worker seen without a hi-vis vest.
- "unattributed" violations are ones where no enrolled face was recognised.
- The "facts" list is already correct: prefer quoting it over reading the tables.
- Counts are violations, not people ("5 no-helmet violations", not "5 workers").
- Be concise and practical, written for a site safety supervisor.`;

async function ollamaChat(messages, { json = false, timeoutMs = 120000 } = {}) {
  let res;
  try {
    res = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollamaModel,
        messages,
        stream: false,
        ...(json ? { format: 'json' } : {}),
        options: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new OllamaError(`Ollama is not reachable at ${config.ollamaUrl}. Is it running? (${err.message})`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 404) throw new OllamaError(`Model "${config.ollamaModel}" not found. Run: ollama pull ${config.ollamaModel}`);
    throw new OllamaError(`Ollama error ${res.status}: ${text.slice(0, 200)}`);
  }
  const body = await res.json();
  return body.message?.content || '';
}

export async function ollamaStatus() {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return { online: false, model: config.ollamaModel };
    const { models = [] } = await res.json();
    const names = models.map((m) => m.name);
    const available = names.some((n) => n === config.ollamaModel || n === `${config.ollamaModel}:latest`);
    return { online: true, model: config.ollamaModel, model_available: available };
  } catch {
    return { online: false, model: config.ollamaModel };
  }
}

const asList = (x) => (Array.isArray(x) ? x.map(String) : x ? [String(x)] : []);

export async function generateReport(stats) {
  const messages = [
    {
      role: 'system',
      content: `You write daily PPE safety reports for a construction site.\n${RULES}\n` +
        'Reply with a JSON object: {"summary": string (3-5 sentences), "key_risks": string[] (2-4 items), "recommendations": string[] (2-4 items)}.',
    },
    { role: 'user', content: `Daily data (JSON):\n${JSON.stringify(stats)}` },
  ];
  const raw = await ollamaChat(messages, { json: true });
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = { summary: raw };
  }
  const content = {
    summary: String(parsed.summary || '').trim(),
    key_risks: asList(parsed.key_risks),
    recommendations: asList(parsed.recommendations),
  };
  const allText = [content.summary, ...content.key_risks, ...content.recommendations].join(' ');
  content.unsupported_numbers = unsupportedNumbers(allText, stats);
  return { content, raw };
}

export async function answerQuestion(stats, question, history = []) {
  const messages = [
    {
      role: 'system',
      content: `You answer questions about one day of PPE violations and attendance on a construction site.\n${RULES}\n` +
        `Answer in at most 4 sentences.\nDaily data (JSON):\n${JSON.stringify(stats)}`,
    },
    ...history.slice(-6).filter((m) => ['user', 'assistant'].includes(m.role)).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) })),
    { role: 'user', content: question },
  ];
  const answer = (await ollamaChat(messages)).trim();
  return { answer, unsupported_numbers: unsupportedNumbers(answer, stats) };
}
