// Debounce + cooldown so one worker is not logged 30 times a second.
//
// debounce: a violation (type + worker, or "unknown") must be seen in
//           `debounceFrames` consecutive frames of the same client session.
// cooldown: after logging, the same type + worker is not logged again for
//           `cooldownSeconds`.

export class ViolationGate {
  constructor({ debounceFrames = 3, cooldownSeconds = 30, now = () => Date.now() } = {}) {
    this.debounceFrames = Math.max(1, debounceFrames);
    this.cooldownMs = cooldownSeconds * 1000;
    this.now = now;
    this.streaks = new Map(); // session -> Map(key -> count)
    this.lastLogged = new Map(); // key -> timestamp
  }

  static key(v) {
    return `${v.type}:${v.worker_id || 'unknown'}`;
  }

  /** Returns the subset of `violations` that should be logged now. */
  filter(session, violations, { skipDebounce = false } = {}) {
    const prev = this.streaks.get(session) || new Map();
    const next = new Map();
    const toLog = [];
    const seen = new Set();
    for (const v of violations) {
      const k = ViolationGate.key(v);
      if (seen.has(k)) continue; // one per key per frame
      seen.add(k);
      const count = (prev.get(k) || 0) + 1;
      next.set(k, count);
      const ready = skipDebounce || count >= this.debounceFrames;
      const last = this.lastLogged.get(k);
      const cooled = last === undefined || this.now() - last >= this.cooldownMs;
      if (ready && cooled) {
        this.lastLogged.set(k, this.now());
        toLog.push(v);
      }
    }
    this.streaks.set(session, next); // keys missing this frame reset to 0
    if (this.streaks.size > 200) this.streaks.delete(this.streaks.keys().next().value);
    return toLog;
  }
}
