(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  const POS_INDEX = { PG: -2, SG: -1, SF: 0, PF: 1, C: 2 };

  // Stable 0..1 number for a player and a key, so derived values never need saving.
  function hash01(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 15;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  }

  // Attributes and best roles are asked for many times a day, so remember them until the ratings change.
  const cache = new WeakMap();

  function cached(p) {
    const b = p.buckets || {};
    const key = `${p.pos}|${b.shooting}|${b.technical}|${b.iq}|${b.physical}`;
    let hit = cache.get(p);
    if (!hit || hit.key !== key) {
      hit = { key, attrs: deriveAttributes(p), best: {} };
      cache.set(p, hit);
    }
    return hit;
  }

  function attributesFor(p) {
    return cached(p).attrs;
  }

  function deriveAttributes(p) {
    const { ATTRIBUTES } = GM.data;
    const slot = POS_INDEX[p.pos] || 0;
    const out = {};
    Object.entries(ATTRIBUTES).forEach(([key, def]) => {
      const base = ((p.buckets?.[def.bucket] || 70) - 40) / 3;
      const spread = (hash01(`${p.id}:${key}`) - 0.5) * 5;
      out[key] = Math.round(GM.core.clamp(base + def.bias * slot + spread, 1, 20));
    });
    return out;
  }

  function ensurePersonality(p) {
    p.personality = p.personality || {};
    GM.data.PERSONALITY_KEYS.forEach(key => {
      if (p.personality[key] == null) {
        const roll = (hash01(`${p.id}:${key}:a`) + hash01(`${p.id}:${key}:b`)) / 2;
        const ageLift = key === 'leadership' ? ((p.age || 24) - 26) * 0.4 : 0;
        p.personality[key] = Math.round(GM.core.clamp(2 + roll * 17 + ageLift, 1, 20));
      }
    });
    return p.personality;
  }

  function personalityLabel(p) {
    const q = ensurePersonality(p);
    if (q.professionalism >= 16 && q.determination >= 14) return 'Model Pro';
    if (q.leadership >= 16 && q.determination >= 12) return 'Born Leader';
    if (q.ambition >= 16 && q.loyalty <= 8) return 'Mercenary';
    if (q.temperament <= 5) return 'Volatile';
    if (q.professionalism <= 6) return 'Casual';
    if (q.determination >= 15) return 'Driven';
    if (q.loyalty >= 16) return 'Very Loyal';
    if (q.ambition >= 15) return 'Ambitious';
    if (q.professionalism >= 13) return 'Professional';
    if (q.determination <= 6) return 'Low Determination';
    if (q.temperament >= 15) return 'Even-Tempered';
    return 'Balanced';
  }

  function roleFit(p, roleId, phase) {
    const role = (phase === 'off' ? GM.data.ROLES_OFF : GM.data.ROLES_ON)[roleId];
    if (!role) return 0;
    const attrs = attributesFor(p);
    let sum = 0;
    let weight = 0;
    Object.entries(role.attrs).forEach(([key, w]) => {
      sum += attrs[key] * w;
      weight += w;
    });
    const posIdx = role.pos.indexOf(p.pos);
    const penalty = posIdx === -1 ? 18 : posIdx * 2;
    return Math.round(GM.core.clamp((sum / weight) * 5 - penalty, 1, 100));
  }

  function bestRole(p, phase) {
    const { best } = cached(p);
    if (!best[phase]) {
      const roles = phase === 'off' ? GM.data.ROLES_OFF : GM.data.ROLES_ON;
      best[phase] = Object.keys(roles)
        .map(id => ({ id, fit: roleFit(p, id, phase) }))
        .sort((a, b) => b.fit - a.fit)[0].id;
    }
    return best[phase];
  }

  function roleOf(team, p) {
    const saved = team.tactics?.roles?.[p.id];
    return { on: saved?.on || bestRole(p, 'on'), off: saved?.off || bestRole(p, 'off') };
  }

  /** The user's club from a state object that may not be loaded yet. */
  function clubOf(state) {
    return state.teams.find(t => t.id === state.userTeamId) || state.teams[0];
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, ch => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
  }

  function logDecision(type, choice, context) {
    const state = GM.core.getState();
    state.decisionLog = state.decisionLog || [];
    state.decisionLog.unshift({ season: state.season, day: state.dayOfYear, type, choice, context: context || {} });
    if (state.decisionLog.length > 200) state.decisionLog.length = 200;
  }

  Object.assign(GM.core, {
    hash01,
    attributesFor,
    ensurePersonality,
    personalityLabel,
    roleFit,
    bestRole,
    roleOf,
    clubOf,
    escapeHtml,
    logDecision
  });
})(window.GM = window.GM || {});
