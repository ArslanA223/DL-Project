// Builds the compact, factual daily summary that is shown to the user AND sent to the LLM.
import { dayRange, hhmm, timezone } from './time.js';

const TYPES = ['NO_HELMET', 'NO_VEST'];

export async function fetchDay(supabase, date) {
  const { start, end } = dayRange(date);
  const [workers, attendance, violations] = await Promise.all([
    supabase.from('workers').select('id, name, employee_id').order('name'),
    supabase.from('attendance').select('worker_id, check_in_at').eq('date', date),
    supabase.from('violations').select('type, worker_id, detected_at')
      .gte('detected_at', start).lt('detected_at', end).order('detected_at'),
  ]);
  for (const r of [workers, attendance, violations]) if (r.error) throw r.error;
  return { workers: workers.data, attendance: attendance.data, violations: violations.data };
}

export function buildStats(date, { workers, attendance, violations }) {
  const byId = new Map(workers.map((w) => [w.id, w]));
  const totals = { violations: violations.length, attributed: 0, unattributed: 0 };
  for (const t of TYPES) totals[t] = 0;

  const perWorker = new Map();
  const perHour = new Map();
  for (const v of violations) {
    totals[v.type] = (totals[v.type] || 0) + 1;
    const hour = `${hhmm(v.detected_at).slice(0, 2)}:00`;
    const h = perHour.get(hour) || { hour, NO_HELMET: 0, NO_VEST: 0, total: 0 };
    h[v.type] += 1;
    h.total += 1;
    perHour.set(hour, h);

    const w = v.worker_id && byId.get(v.worker_id);
    if (w) {
      totals.attributed += 1;
      const row = perWorker.get(w.id) || { name: w.name, employee_id: w.employee_id, NO_HELMET: 0, NO_VEST: 0, total: 0 };
      row[v.type] += 1;
      row.total += 1;
      perWorker.set(w.id, row);
    } else {
      totals.unattributed += 1;
    }
  }

  const present = attendance
    .map((a) => ({ ...byId.get(a.worker_id), check_in: hhmm(a.check_in_at) }))
    .filter((p) => p.name)
    .sort((a, b) => a.check_in.localeCompare(b.check_in));
  const presentIds = new Set(attendance.map((a) => a.worker_id));
  const absent = workers.filter((w) => !presentIds.has(w.id)).map((w) => ({ name: w.name, employee_id: w.employee_id }));

  const byHour = [...perHour.values()].sort((a, b) => a.hour.localeCompare(b.hour));
  const peak = byHour.reduce((best, h) => (!best || h.total > best.total ? h : best), null);

  const byWorker = [...perWorker.values()].sort((a, b) => b.total - a.total);
  const top = byWorker.length ? byWorker[0].total : 0;

  return {
    date,
    timezone: timezone(),
    // Plain-sentence facts computed here so a small LLM does not have to
    // read them out of the tables (and mix up totals with per-worker counts).
    facts: [
      `${totals.violations} violations in total: ${totals.NO_HELMET} no-helmet and ${totals.NO_VEST} no-vest.`,
      `${totals.attributed} violations were linked to a recognised worker, ${totals.unattributed} were not.`,
      top
        ? `Most violations by one worker: ${byWorker.filter((w) => w.total === top).map((w) => w.name).join(' and ')} with ${top} each.`
        : 'No violation was linked to a recognised worker.',
      `${byWorker.length} different recognised workers had violations.`,
      peak
        ? `Busiest hour${byHour.filter((h) => h.total === peak.total).length > 1 ? 's (tied)' : ''}: ${byHour.filter((h) => h.total === peak.total).map((h) => h.hour).join(' and ')} with ${peak.total} violations each.`
        : 'No violations, so no busiest hour.',
      `${present.length} of ${workers.length} enrolled workers checked in; absent: ${absent.map((w) => w.name).join(', ') || 'nobody'}.`,
    ],
    totals,
    by_worker: byWorker,
    by_hour: byHour,
    peak_hour: peak ? { hour: peak.hour, violations: peak.total } : null,
    attendance: {
      enrolled_workers: workers.length,
      present_count: present.length,
      absent_count: absent.length,
      present: present.map((p) => ({ name: p.name, employee_id: p.employee_id, check_in: p.check_in })),
      absent,
    },
  };
}

/** Every number that legitimately appears in the stats (used to flag invented numbers). */
export function allowedNumbers(stats) {
  const nums = new Set();
  const walk = (x) => {
    if (typeof x === 'number') nums.add(x);
    else if (typeof x === 'string') for (const m of x.match(/\d+(\.\d+)?/g) || []) nums.add(Number(m));
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  walk(stats);
  // derived values a reader would reasonably state
  const t = stats.totals;
  if (t.violations) for (const k of ['NO_HELMET', 'NO_VEST', 'attributed', 'unattributed']) nums.add(Math.round((100 * t[k]) / t.violations));
  const a = stats.attendance;
  if (a.enrolled_workers) nums.add(Math.round((100 * a.present_count) / a.enrolled_workers)), nums.add(Math.round((100 * a.absent_count) / a.enrolled_workers));
  return nums;
}

export function unsupportedNumbers(text, stats) {
  const allowed = allowedNumbers(stats);
  const found = (text.match(/\d+(\.\d+)?/g) || []).map(Number);
  return [...new Set(found.filter((n) => !allowed.has(n) && n > 1))];
}
