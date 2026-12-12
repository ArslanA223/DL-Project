import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import express from 'express';

import { createApp } from '../src/app.js';
import { buildStats, unsupportedNumbers } from '../src/stats.js';
import { ViolationGate } from '../src/violationGate.js';

describe('ViolationGate', () => {
  it('debounces then applies cooldown', () => {
    let t = 0;
    const g = new ViolationGate({ debounceFrames: 3, cooldownSeconds: 30, now: () => t });
    const v = [{ type: 'NO_HELMET', worker_id: null }];
    assert.equal(g.filter('s', v).length, 0);
    assert.equal(g.filter('s', v).length, 0);
    assert.equal(g.filter('s', v).length, 1); // 3rd consecutive frame
    t = 10_000;
    assert.equal(g.filter('s', v).length, 0); // cooling down
    t = 31_000;
    assert.equal(g.filter('s', v).length, 1);
  });

  it('resets the streak when a frame is clean', () => {
    const g = new ViolationGate({ debounceFrames: 2, cooldownSeconds: 0 });
    const v = [{ type: 'NO_VEST', worker_id: 'w1' }];
    g.filter('s', v);
    g.filter('s', []);
    assert.equal(g.filter('s', v).length, 0);
    assert.equal(g.filter('s', v).length, 1);
  });

  it('single images skip the debounce but not the cooldown', () => {
    const g = new ViolationGate({ debounceFrames: 3, cooldownSeconds: 30 });
    const v = [{ type: 'NO_VEST', worker_id: null }];
    assert.equal(g.filter('u', v, { skipDebounce: true }).length, 1);
    assert.equal(g.filter('u', v, { skipDebounce: true }).length, 0);
  });
});

describe('stats', () => {
  const day = {
    workers: [{ id: 'a', name: 'Ali', employee_id: 'E1' }, { id: 'b', name: 'Sara', employee_id: 'E2' }],
    attendance: [{ worker_id: 'a', check_in_at: new Date(2026, 11, 13, 8, 5).toISOString() }],
    violations: [
      { type: 'NO_HELMET', worker_id: 'a', detected_at: new Date(2026, 11, 13, 9, 10).toISOString() },
      { type: 'NO_HELMET', worker_id: null, detected_at: new Date(2026, 11, 13, 9, 50).toISOString() },
      { type: 'NO_VEST', worker_id: 'a', detected_at: new Date(2026, 11, 13, 14, 0).toISOString() },
    ],
  };
  const s = buildStats('2026-12-13', day);

  it('counts by type, worker, hour and absence', () => {
    assert.deepEqual([s.totals.violations, s.totals.NO_HELMET, s.totals.NO_VEST, s.totals.unattributed], [3, 2, 1, 1]);
    assert.equal(s.by_worker[0].name, 'Ali');
    assert.equal(s.by_worker[0].total, 2);
    assert.deepEqual(s.peak_hour, { hour: '09:00', violations: 2 });
    assert.equal(s.attendance.present[0].check_in, '08:05');
    assert.deepEqual(s.attendance.absent.map((w) => w.name), ['Sara']);
  });

  it('flags numbers that are not in the data', () => {
    assert.deepEqual(unsupportedNumbers('There were 3 violations, 2 without helmets, peak at 09:00.', s), []);
    assert.deepEqual(unsupportedNumbers('There were 17 violations.', s), [17]);
  });
});

describe('app (auth, CORS, private network, AI proxy)', () => {
  let fakeAi, aiUrl, server, base;
  before(async () => {
    const ai = express();
    ai.post('/detect', (_req, res) => res.json({
      width: 640, height: 480, detections: [{ label: 'head', conf: 0.9, box: [1, 2, 3, 4] }], persons: [],
      violations: [{ type: 'NO_HELMET', conf: 0.9, box: [1, 2, 3, 4], worker_id: null }], faces: [], timing_ms: {},
    }));
    ai.get('/health', (_req, res) => res.json({ status: 'ok', device: 'cpu', models: {}, gallery_size: 0, gallery_hash: '' }));
    await new Promise((r) => { fakeAi = ai.listen(0, '127.0.0.1', r); });
    aiUrl = `http://127.0.0.1:${fakeAi.address().port}`;

    const app = createApp({
      supabase: null,
      aiServiceUrl: aiUrl,
      verifyToken: async (t) => (t === 'good-token' ? { id: 'u1' } : null),
    });
    await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { server.close(); fakeAi.close(); });

  it('answers the private-network preflight for an allowed origin', async () => {
    const r = await fetch(`${base}/api/detect`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' },
    });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(r.headers.get('access-control-allow-private-network'), 'true');
  });

  it('rejects other origins', async () => {
    const r = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
  });

  it('requires a valid token', async () => {
    const fd = () => { const f = new FormData(); f.append('image', new Blob([Buffer.from('x')]), 'a.jpg'); return f; };
    assert.equal((await fetch(`${base}/api/detect`, { method: 'POST', body: fd() })).status, 401);
    assert.equal((await fetch(`${base}/api/detect`, { method: 'POST', body: fd(), headers: { Authorization: 'Bearer bad' } })).status, 401);
    const ok = await fetch(`${base}/api/detect`, { method: 'POST', body: fd(), headers: { Authorization: 'Bearer good-token' } });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.violations[0].type, 'NO_HELMET');
    assert.deepEqual(body.logged, []); // no Supabase -> nothing logged
  });

  it('reports health without auth', async () => {
    const body = await (await fetch(`${base}/api/health`)).json();
    assert.equal(body.gateway, 'ok');
    assert.equal(body.ai_service.online, true);
    assert.equal(body.supabase_configured, false);
  });

  it('says clearly when Supabase is not configured', async () => {
    const r = await fetch(`${base}/api/reports/stats`, { headers: { Authorization: 'Bearer good-token' } });
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /Supabase is not configured/);
  });
});
