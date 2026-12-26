(function (GM) {
  'use strict';

  // Two-way link with Study Forge. Each app writes one summary file of its own and reads the other's.
  // Neither ever opens the other's save data. Everything read here is checked and clamped first.
  const IMPORT_KEY = 'unity_spark_gm_sf_signals_v2';
  const EXPORT_SCHEMA = 'bm-signals/2';
  const SF_SCHEMA = 'study-forge-signals/2';
  const CHANNELS = ['if_cond', 'connection', 'visual_cloze', 'before_if', 'after_if', 'if_not'];
  const FATIGUE_KEYS = ['b0_10', 'b10_25', 'b25_45', 'b45p'];
  const EXPORT_DELAY_MS = 1500;
  const REFRESH_MS = 60 * 1000;

  let loaded = null;
  let loadedAt = 0;
  let exportTimer = 0;
  let lastExport = null;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function num(value, lo, hi, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value, lo, hi) : fallback;
  }

  function cleanTally(raw, keys) {
    const out = {};
    keys.forEach(k => {
      const cell = raw && typeof raw === 'object' && raw[k] && typeof raw[k] === 'object' ? raw[k] : {};
      const n = Math.round(num(cell.n, 0, 1e6, 0));
      out[k] = { ok: Math.round(num(cell.ok, 0, n, 0)), n };
    });
    return out;
  }

  function cleanHuman(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      samples: Math.round(num(raw.samples, 0, 1e6, 0)),
      recall: num(raw.recall, 0, 1, 0.5),
      fragile: num(raw.fragile, 0, 1, 0),
      revised: num(raw.revised, 0, 1, 0),
      depth: num(raw.depth, 0, 1, 0.5),
      challenge: num(raw.challenge, -1, 1, 0),
      rhythm: num(raw.rhythm, 0, 1, 0.5),
      fatigue: cleanTally(raw.fatigue, FATIGUE_KEYS)
    };
  }

  function normalizeSignals(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const weights = raw.generation && raw.generation.angleWeights;
    if (!weights || typeof weights !== 'object') return null;
    const angleWeights = {};
    CHANNELS.forEach(ch => { angleWeights[ch] = num(weights[ch], 0.4, 2, 1); });
    return {
      schema: raw.schema === SF_SCHEMA ? SF_SCHEMA : 'legacy',
      exportedAt: typeof raw.exportedAt === 'string' && Number.isFinite(Date.parse(raw.exportedAt)) ? raw.exportedAt : null,
      angleWeights,
      human: raw.schema === SF_SCHEMA ? cleanHuman(raw.human) : null
    };
  }

  function readImported() {
    try {
      return normalizeSignals(JSON.parse(localStorage.getItem(IMPORT_KEY) || 'null'));
    } catch (err) {
      return null;
    }
  }

  function readLive() {
    if (!window.desktopAPI || !window.desktopAPI.readStudyForgeSignals) return null;
    try {
      return normalizeSignals(window.desktopAPI.readStudyForgeSignals());
    } catch (err) {
      return null;
    }
  }

  // The newer of the live file and a hand-imported one wins. The bundled defaults are the last resort.
  function loadSignals(force = false) {
    if (loaded && !force) return loaded;
    const options = [['live', readLive()], ['imported', readImported()]].filter(o => o[1]);
    options.sort((a, b) => Date.parse(b[1].exportedAt || 0) - Date.parse(a[1].exportedAt || 0));
    const best = options[0] || ['bundled', normalizeSignals(GM.data.studyForgeSignals)];
    loaded = { present: !!best[1], origin: best[1] ? best[0] : 'absent', signals: best[1] };
    loadedAt = Date.now();
    return loaded;
  }

  function applySignalsToNet(state, force = false) {
    const current = loadSignals(force);
    const net = GM.neural.ensureNet(state);
    const w = current.signals ? current.signals.angleWeights : null;
    net.gates = CHANNELS.map(ch => (w ? w[ch] : 1));
    net.bridge = { present: current.present, origin: current.origin };
    return current;
  }

  function ratio(cell) {
    return cell.n >= 5 ? cell.ok / cell.n : null;
  }

  function staminaOf(fatigue) {
    const early = ratio(fatigue.b0_10);
    const late = ratio({ ok: fatigue.b25_45.ok + fatigue.b45p.ok, n: fatigue.b25_45.n + fatigue.b45p.n });
    if (early === null || late === null || early === 0) return null;
    return clamp(0.5 + (late / early - 0.85) * 1.5, 0, 1);
  }

  // One picture of the real person, 0 to 1 per trait, from study habits and play combined.
  // weight grows with the amount of evidence, so a few clicks cannot swing a draft class.
  function humanModel() {
    const sf = loadSignals().signals;
    const study = sf && sf.human ? sf.human : null;
    const play = GM.playLog.summary();
    const nStudy = study ? study.samples : 0;
    const total = nStudy + play.samples;
    const mix = (a, wa, b, wb) => {
      const pairs = [[a, wa], [b, wb]].filter(p => p[0] !== null && p[1] > 0);
      const sum = pairs.reduce((s, p) => s + p[1], 0);
      return sum ? clamp(pairs.reduce((s, p) => s + p[0] * p[1], 0) / sum, 0, 1) : 0.5;
    };
    const paceSpread = play.pace.n >= 8 && play.pace.med ? clamp((play.pace.p75 - play.pace.p25) / play.pace.med / 2, 0, 1) : null;
    return {
      weight: Number((total / (total + 60)).toFixed(3)),
      studySamples: nStudy,
      playSamples: play.samples,
      learning: mix(study ? study.recall : null, nStudy, play.scored >= 5 ? play.success : null, play.scored),
      consistency: mix(study ? clamp(study.rhythm * (1 - study.fragile), 0, 1) : null, nStudy, paceSpread === null ? null : 1 - paceSpread, play.pace.n),
      stamina: mix(study ? staminaOf(study.fatigue) : null, nStudy, staminaOf(play.fatigue), play.scored),
      depth: mix(study ? clamp(study.depth * 0.7 + study.revised * 0.3 + 0.2, 0, 1) : null, nStudy, null, 0),
      boldness: mix(study ? (study.challenge + 1) / 2 : null, nStudy, play.repeatRate === null ? null : 1 - play.repeatRate, play.samples)
    };
  }

  // Counts, rates and timings only. No names, no career data, nothing typed by the person.
  function collectExport() {
    const state = GM.core.getState();
    GM.playLog.ingestMatch(state);
    const press = state.press || { history: [] };
    const answers = {};
    press.history.filter(h => !h.delegated).forEach(h => { answers[h.answer] = (answers[h.answer] || 0) + 1; });
    const management = {};
    (Array.isArray(state.decisionLog) ? state.decisionLog : []).forEach(d => {
      if (d && typeof d.type === 'string') management[d.type.slice(0, 16)] = (management[d.type.slice(0, 16)] || 0) + 1;
    });
    return {
      schema: EXPORT_SCHEMA,
      game: 'Unity Spark GM', // the game's old name, kept because Study Forge reads this file
      exportedAt: new Date().toISOString(),
      play: GM.playLog.summary(),
      pressAnswers: answers,
      // How the squad's media voices are changing: counts only, no names.
      pressVoices: GM.playerVoice ? GM.playerVoice.exportSummary(state) : null,
      management
    };
  }

  function exportSignals() {
    clearTimeout(exportTimer);
    exportTimer = 0;
    lastExport = collectExport();
    if (window.desktopAPI && window.desktopAPI.writeBmSignals) {
      try {
        const res = window.desktopAPI.writeBmSignals(lastExport);
        lastExport.written = !!(res && res.ok);
      } catch (err) {
        lastExport.written = false;
      }
    }
    return lastExport;
  }

  // Saving happens on nearly every click, so the summary is written at most once per pause.
  function scheduleExport() {
    if (exportTimer) return;
    exportTimer = setTimeout(() => {
      exportSignals();
      if (Date.now() - loadedAt > REFRESH_MS) applySignalsToNet(GM.core.getState(), true);
    }, EXPORT_DELAY_MS);
  }

  function importText(text) {
    let raw = null;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      return { ok: false, message: 'That file is not readable.' };
    }
    const clean = raw && raw.schema === SF_SCHEMA ? normalizeSignals(raw) : null;
    if (!clean) return { ok: false, message: 'That is not a Study Forge link file.' };
    localStorage.setItem(IMPORT_KEY, JSON.stringify({ schema: SF_SCHEMA, exportedAt: clean.exportedAt, generation: { angleWeights: clean.angleWeights }, human: clean.human }));
    applySignalsToNet(GM.core.getState(), true);
    GM.core.saveState();
    return { ok: true, message: 'Study Forge data loaded.' };
  }

  function status() {
    const current = loadSignals();
    return {
      present: current.present,
      origin: current.origin,
      exportedAt: current.signals ? current.signals.exportedAt : null,
      written: lastExport ? lastExport.written === true : null
    };
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', () => { if (exportTimer) exportSignals(); });
  }

  GM.bridge = {
    IMPORT_KEY,
    EXPORT_SCHEMA,
    SF_SCHEMA,
    normalizeSignals,
    loadSignals,
    applySignalsToNet,
    humanModel,
    collectExport,
    exportSignals,
    scheduleExport,
    importText,
    status
  };
})(window.GM = window.GM || {});
