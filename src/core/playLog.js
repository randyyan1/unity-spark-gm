(function (GM) {
  'use strict';

  // Records how the person actually plays: which choice, how long they took, how it turned out.
  // Kept outside the career save, so it survives a new career and can never damage one.
  const LOG_KEY = 'unity_spark_gm_play_log_v1';
  const MAX_ENTRIES = 300;
  const IDLE_SEC = 180;
  const SESSION_GAP_MS = 30 * 60 * 1000;
  const FATIGUE_KEYS = ['b0_10', 'b10_25', 'b25_45', 'b45p'];
  const HOUR_KEYS = ['morning', 'afternoon', 'evening', 'night'];

  let log = null;
  let lastMark = Date.now();
  let sessionStart = Date.now();

  function emptyLog() {
    return { ver: 1, entries: [], matchKeys: [] };
  }

  function load() {
    if (log) return log;
    log = emptyLog();
    try {
      const raw = JSON.parse(localStorage.getItem(LOG_KEY) || 'null');
      if (raw && Array.isArray(raw.entries)) {
        log.entries = raw.entries.filter(e => e && typeof e.kind === 'string').slice(-MAX_ENTRIES);
        log.matchKeys = Array.isArray(raw.matchKeys) ? raw.matchKeys.slice(-20) : [];
      }
    } catch (err) {
      /* an unreadable log starts over */
    }
    return log;
  }

  function persist() {
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(log));
    } catch (err) {
      /* optional */
    }
  }

  function hourKey(hour) {
    if (hour >= 5 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 17) return 'afternoon';
    if (hour >= 17 && hour < 22) return 'evening';
    return 'night';
  }

  function fatigueKey(min) {
    if (min < 10) return 'b0_10';
    if (min < 25) return 'b10_25';
    if (min < 45) return 'b25_45';
    return 'b45p';
  }

  // Starts the thinking clock. Called on every screen change or action.
  function mark(now = Date.now()) {
    if (now - lastMark > SESSION_GAP_MS) sessionStart = now;
    lastMark = now;
  }

  function record({ kind, choice = '', ok = null, timed = true }, now = Date.now()) {
    const store = load();
    const sec = (now - lastMark) / 1000;
    mark(now);
    const entry = {
      ts: now,
      kind: String(kind).slice(0, 16),
      choice: String(choice).slice(0, 32),
      sec: timed && sec > 0.2 && sec <= IDLE_SEC ? Number(sec.toFixed(1)) : null,
      ok: typeof ok === 'boolean' ? ok : null,
      min: Math.max(0, Math.round((now - sessionStart) / 60000)),
      hour: new Date(now).getHours()
    };
    store.entries.push(entry);
    if (store.entries.length > MAX_ENTRIES) store.entries.splice(0, store.entries.length - MAX_ENTRIES);
    persist();
    return entry;
  }

  function hashText(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  // Reads the in-match coaching calls once per match. A call worked if the margin held or improved by the next call.
  function ingestMatch(state) {
    const decisions = state && state.lastMatch && state.lastMatch.decisions;
    if (!Array.isArray(decisions) || !decisions.length) return 0;
    const store = load();
    const key = hashText(JSON.stringify(decisions));
    if (store.matchKeys.includes(key)) return 0;
    store.matchKeys.push(key);
    if (store.matchKeys.length > 20) store.matchKeys.shift();
    let added = 0;
    decisions.forEach((d, i) => {
      if (!d || d.auto) return;
      const next = decisions[i + 1];
      const ok = next && Number.isFinite(next.margin) && Number.isFinite(d.margin) ? next.margin >= d.margin : null;
      record({ kind: 'match', choice: d.type || '', ok, timed: false });
      added += 1;
    });
    persist();
    return added;
  }

  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return Number((sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)).toFixed(2));
  }

  function tally(keys, entries, keyOf) {
    const out = {};
    keys.forEach(k => { out[k] = { ok: 0, n: 0 }; });
    entries.forEach(e => {
      if (e.ok === null) return;
      const cell = out[keyOf(e)];
      cell.n += 1;
      if (e.ok) cell.ok += 1;
    });
    return out;
  }

  function summary() {
    const entries = load().entries;
    const scored = entries.filter(e => e.ok !== null);
    const secs = entries.filter(e => e.sec !== null).map(e => e.sec).sort((a, b) => a - b);
    const byKind = {};
    const lastChoice = {};
    let repeats = 0;
    let comparable = 0;
    entries.forEach(e => {
      const row = byKind[e.kind] || (byKind[e.kind] = { n: 0, scored: 0, ok: 0 });
      row.n += 1;
      if (e.ok !== null) row.scored += 1;
      if (e.ok) row.ok += 1;
      if (e.choice) {
        if (lastChoice[e.kind]) {
          comparable += 1;
          if (lastChoice[e.kind] === e.choice) repeats += 1;
        }
        lastChoice[e.kind] = e.choice;
      }
    });
    return {
      samples: entries.length,
      scored: scored.length,
      success: scored.length ? Number((scored.filter(e => e.ok).length / scored.length).toFixed(4)) : null,
      pace: { n: secs.length, p25: quantile(secs, 0.25), med: quantile(secs, 0.5), p75: quantile(secs, 0.75) },
      repeatRate: comparable ? Number((repeats / comparable).toFixed(4)) : null,
      fatigue: tally(FATIGUE_KEYS, entries, e => fatigueKey(e.min)),
      hours: tally(HOUR_KEYS, entries, e => hourKey(e.hour)),
      byKind
    };
  }

  // Wraps the buttons in the interface, so only real clicks are counted and simulated clubs never are.
  const TRACKED = {
    executeTrade: { kind: 'trade', choice: () => 'propose' },
    respondToOffer: { kind: 'offer', choice: args => (String(args[1]) === 'true' ? 'accept' : 'decline'), scored: false },
    submitContractOffer: { kind: 'contract', choice: () => 'offer' },
    setTactic: { kind: 'tactics', choice: args => `${args[0]}:${args[1]}` },
    setMatchPlan: { kind: 'tactics', choice: args => `${args[0]}:${args[1]}` },
    setTrainingFocus: { kind: 'training', choice: args => args[1] },
    assignScout: { kind: 'scouting', choice: () => 'assign' }
  };

  function instrument(actions) {
    Object.keys(actions).forEach(name => {
      const original = actions[name];
      if (typeof original !== 'function' || original.tracked) return;
      const spec = TRACKED[name];
      const wrapped = function (...args) {
        const now = Date.now();
        const result = original.apply(this, args);
        if (spec) {
          const scored = spec.scored !== false && result && typeof result.ok === 'boolean';
          record({ kind: spec.kind, choice: spec.choice(args), ok: scored ? result.ok : null }, now);
        } else {
          mark(now);
        }
        return result;
      };
      wrapped.tracked = true;
      actions[name] = wrapped;
    });
  }

  function reset() {
    log = emptyLog();
    persist();
  }

  GM.playLog = { LOG_KEY, MAX_ENTRIES, mark, record, ingestMatch, summary, instrument, reset };
})(window.GM = window.GM || {});
