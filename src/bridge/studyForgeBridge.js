(function (GM) {
  'use strict';

  GM.bridge = GM.bridge || {};

  const IMPORT_KEY = 'unity_spark_gm_sf_signals_v1';
  const EXPORT_KEY = 'unity_spark_gm_bm_signals_v1';

  function safeParse(raw) {
    try {
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function readBundledSignals() {
    if (GM.data && GM.data.studyForgeSignals) return GM.data.studyForgeSignals;
    return null;
  }

  function readRuntimeImport() {
    try {
      if (typeof localStorage !== 'undefined') {
        const local = safeParse(localStorage.getItem(IMPORT_KEY));
        if (local) return local;
      }
    } catch (err) {
      /* optional bridge */
    }
    if (typeof window !== 'undefined' && window.desktopAPI && typeof window.desktopAPI.readStudyForgeSignals === 'function') {
      try {
        return window.desktopAPI.readStudyForgeSignals() || null;
      } catch (err) {
        return null;
      }
    }
    return null;
  }

  function gate(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.max(0.4, Math.min(2, n)) : 1;
  }

  function normalizeSignals(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const weights = raw.generation && raw.generation.angleWeights ? raw.generation.angleWeights : null;
    if (!weights) return null;
    return {
      source: raw.source || 'study-forge',
      angleWeights: weights,
      quads: (raw.decision && raw.decision.quads) || ['do', 'schedule', 'quick', 'reflect'],
      exportedAt: raw.exportedAt || null,
      fallbackPolicy: (raw.decision && raw.decision.fallbackPolicy) || 'baseline-unless-neural-beats'
    };
  }

  function loadSignals() {
    const runtime = normalizeSignals(readRuntimeImport());
    if (runtime) return { present: true, origin: 'runtime-import', signals: runtime };
    const bundled = normalizeSignals(readBundledSignals());
    if (bundled) return { present: true, origin: 'bundled-defaults', signals: bundled };
    return { present: false, origin: 'absent', signals: null };
  }

  function applySignalsToNet(state) {
    const loaded = loadSignals();
    const net = GM.neural && GM.neural.ensureNet ? GM.neural.ensureNet(state) : null;
    if (!net) return loaded;
    if (!loaded.present) {
      net.gates = [1, 1, 1, 1, 1, 1];
      net.bridge = { present: false, origin: 'absent' };
      return loaded;
    }
    const w = loaded.signals.angleWeights;
    net.gates = [
      gate(w.if_cond),
      gate(w.connection),
      gate(w.visual_cloze),
      gate(w.before_if),
      gate(w.after_if),
      gate(w.if_not)
    ];
    net.bridge = { present: true, origin: loaded.origin, quads: loaded.signals.quads };
    return loaded;
  }

  function collectExport(state) {
    const s = state || GM.core.getState();
    const ut = s.teams.find(t => t.id === s.userTeamId) || s.teams[0];
    const roster = (s.players || []).filter(p => p.teamId === s.userTeamId && p.league === 'NBA');
    const avg = (key, fallback) => roster.length
      ? roster.reduce((sum, p) => sum + (p[key] == null ? fallback : p[key]), 0) / roster.length
      : fallback;
    return {
      game: 'Unity Spark GM',
      exportedAt: new Date().toISOString(),
      season: s.season,
      dayOfYear: s.dayOfYear,
      team: ut ? ut.short : null,
      record: ut ? { w: ut.w, l: ut.l } : null,
      fanApproval: s.fanApproval,
      mediaRep: s.mediaRep,
      ownerPatience: ut ? ut.ownerPatience : null,
      interview: s.lastInterview || null,
      neural: GM.neural && GM.neural.outlookStatus ? GM.neural.outlookStatus(s) : null,
      roster: {
        count: roster.length,
        avgOverall: Number(avg('overall', 75).toFixed(2)),
        avgForm: Number(avg('form', 74).toFixed(2)),
        avgMorale: Number(avg('morale', 76).toFixed(2)),
        avgFitness: Number(avg('fitness', 90).toFixed(2))
      },
      players: roster.slice(0, 15).map(p => ({
        name: p.name,
        overall: p.overall,
        form: p.form,
        morale: p.morale,
        fitness: p.fitness
      }))
    };
  }

  function exportSignals(state) {
    const payload = collectExport(state);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(EXPORT_KEY, JSON.stringify(payload));
      }
    } catch (err) {
      /* optional */
    }
    if (typeof window !== 'undefined' && window.desktopAPI && typeof window.desktopAPI.writeBmSignals === 'function') {
      try {
        window.desktopAPI.writeBmSignals(payload);
      } catch (err) {
        /* optional */
      }
    }
    if (state) state.bridgeExport = payload;
    return payload;
  }

  function status() {
    const loaded = loadSignals();
    return {
      present: loaded.present,
      origin: loaded.origin,
      exportedAt: loaded.signals ? loaded.signals.exportedAt : null,
      exportKey: EXPORT_KEY
    };
  }

  Object.assign(GM.bridge, {
    IMPORT_KEY,
    EXPORT_KEY,
    loadSignals,
    applySignalsToNet,
    collectExport,
    exportSignals,
    status
  });
})(window.GM = window.GM || {});
