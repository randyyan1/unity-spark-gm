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

  // Ratings are asked for many times a day, so remember them (and their group averages) until core inputs change.
  const cache = new WeakMap();
  const spreadCache = new WeakMap();
  let groupMeta = null;

  function ensureGroupMeta() {
    if (groupMeta) return groupMeta;
    const { ATTRIBUTES, ATTRIBUTE_GROUPS } = GM.data;
    const groupKeys = Object.keys(ATTRIBUTE_GROUPS);
    const keysByGroup = {};
    const tiltByGroup = {};
    groupKeys.forEach(group => {
      const keys = [];
      let tiltSum = 0;
      for (const k in ATTRIBUTES) {
        if (ATTRIBUTES[k].group === group) {
          keys.push(k);
          tiltSum += ATTRIBUTES[k].tilt || 0;
        }
      }
      keysByGroup[group] = keys;
      tiltByGroup[group] = keys.length ? tiltSum / keys.length : 0;
    });
    groupMeta = { groupKeys, keysByGroup, tiltByGroup };
    return groupMeta;
  }

  function mapKey(obj) {
    if (!obj) return '';
    let s = '';
    for (const k in obj) {
      const v = obj[k];
      if (v) s += `${k}:${v},`;
    }
    return s;
  }

  function entryFor(p) {
    const b = p.buckets || {};
    const key = `${p.pos}|${p.archetype}|${b.shooting}|${b.technical}|${b.iq}|${b.physical}|${mapKey(p.gym)}|${mapKey(p.skill)}|${mapKey(p.tacticSkill)}`;
    let hit = cache.get(p);
    if (!hit || hit.key !== key) {
      hit = { key, attrs: deriveAttributes(p), groups: null };
      cache.set(p, hit);
    }
    return hit;
  }

  function attributesFor(p) {
    return entryFor(p).attrs;
  }

  // Past 80 each extra point is harder to earn, so ratings in the high 90s stay special.
  function easeTop(v) {
    return v <= 80 ? v : 80 + 20 * (1 - Math.exp((80 - v) / 22));
  }

  function deriveAttributes(p, useShape = true) {
    const { ATTRIBUTES, ARCHETYPE_SHAPE } = GM.data;
    const slot = POS_INDEX[p.pos] || 0;
    const shape = useShape ? (ARCHETYPE_SHAPE[p.archetype] || {}) : {};
    const b = p.buckets || {};
    const gym = p.gym;
    const skill = p.skill;
    const tacticSkill = p.tacticSkill;
    const out = {};
    let spreads = spreadCache.get(p);
    if (!spreads || spreads._id !== p.id) {
      spreads = { _id: p.id };
      for (const key in ATTRIBUTES) spreads[key] = (hash01(`${p.id}:${key}`) - 0.5) * 22;
      spreadCache.set(p, spreads);
    }
    for (const key in ATTRIBUTES) {
      const def = ATTRIBUTES[key];
      const mix = def.mix;
      let base = 0;
      for (const bucket in mix) base += (b[bucket] || 70) * mix[bucket];
      const spread = spreads[key];
      // What he has added in the weight room, by his own work, and through team tactics comes on top.
      out[key] = Math.round(GM.core.clamp(easeTop(base + def.tilt * slot + (shape[key] || 0) + spread) + (gym?.[key] || 0) + (skill?.[key] || 0) + (tacticSkill?.[key] || 0), 25, 99));
    }
    return out;
  }

  /** Attributes without ARCHETYPE_SHAPE so playstyle mutations measure actual emergent growth. */
  function emergentAttributesFor(p) {
    return deriveAttributes(p, false);
  }

  /** Average rating for each attribute group, such as Playmaking. */
  function groupRatings(p) {
    const hit = entryFor(p);
    if (!hit.groups) {
      const { groupKeys, keysByGroup } = ensureGroupMeta();
      const attrs = hit.attrs;
      const out = {};
      for (let i = 0; i < groupKeys.length; i++) {
        const group = groupKeys[i];
        const keys = keysByGroup[group];
        let sum = 0;
        for (let j = 0; j < keys.length; j++) sum += attrs[keys[j]];
        out[group] = Math.round(keys.length ? sum / keys.length : 0);
      }
      hit.groups = out;
    }
    return hit.groups;
  }

  function letterGrade(v) {
    const steps = [[95, 'A+'], [90, 'A'], [86, 'A-'], [82, 'B+'], [78, 'B'], [74, 'B-'], [70, 'C+'], [66, 'C'], [62, 'C-'], [55, 'D']];
    return (steps.find(([min]) => v >= min) || [0, 'F'])[1];
  }

  /** Shows a stored 1 to 20 trait on the same 25 to 99 scale as every other rating. */
  function traitRating(v) {
    return Math.round(25 + ((GM.core.clamp(v, 1, 20) - 1) / 19) * 74);
  }

  function intangiblesFor(p) {
    const q = ensurePersonality(p);
    const mind = keys => traitRating(GM.core.avg(keys.map(k => q[k])));
    const blend = (trait, bucket) => Math.round(GM.core.clamp(trait * 0.6 + bucket * 0.4, 25, 99));
    return {
      clutch: blend(mind(['consistency', 'temperament', 'determination']), p.buckets?.iq || 70),
      swagger: blend(mind(['ambition', 'leadership']), p.overall || 70),
      motor: blend(mind(['professionalism', 'determination']), p.buckets?.physical || 70)
    };
  }

  /** A winning streak puts a player in takeover, which lifts their rating in games until they lose. */
  function takeoverOf(p) {
    // Judged against what is normal for the position, so not every center is a rebounder.
    const { groupKeys, tiltByGroup } = ensureGroupMeta();
    const groups = groupRatings(p);
    const slot = (POS_INDEX[p.pos] || 0) * 0.7;
    let best = groupKeys[0];
    let bestEdge = -Infinity;
    for (let i = 0; i < groupKeys.length; i++) {
      const group = groupKeys[i];
      const e = groups[group] - tiltByGroup[group] * slot;
      if (e > bestEdge) {
        bestEdge = e;
        best = group;
      }
    }
    const { clutch, swagger } = intangiblesFor(p);
    const needed = swagger >= 85 ? 2 : 3;
    const streak = p.hotStreak || 0;
    return {
      name: GM.data.TAKEOVERS[best],
      needed,
      active: streak >= needed,
      heat: Math.round(Math.min(1, streak / needed) * 100),
      boost: Number(GM.core.clamp(1.1 + (clutch - 70) * 0.02, 0.5, 1.7).toFixed(1))
    };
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

  /** The user's club from a state object that may not be loaded yet. */
  function clubOf(state) {
    return state.teams.find(t => t.id === state.userTeamId) || state.teams[0];
  }

  /** Joins names the way a sentence does: A, B and C. */
  function listOf(names) {
    return names.join(', ').replace(/, ([^,]*)$/, ' and $1');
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
    emergentAttributesFor,
    easeTop,
    ensurePersonality,
    personalityLabel,
    groupRatings,
    letterGrade,
    traitRating,
    intangiblesFor,
    takeoverOf,
    clubOf,
    listOf,
    escapeHtml,
    logDecision
  });
})(window.GM = window.GM || {});
