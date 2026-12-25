(function (GM) {
  'use strict';

  // Builds draft classes and decides what each club can see of them.
  // A prospect has three layers: the rating today, the potential everyone projects, and a hidden ceiling.
  // Scouting narrows the gap between the projection and the ceiling but never closes it.

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const BUCKETS = ['shooting', 'technical', 'physical', 'iq'];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function gauss() {
    const u = Math.max(1e-9, Math.random());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }

  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** What the media expect from the prospect ranked at this slot: rating today and potential. */
  function slotLine(slot) {
    return {
      ovr: 62.5 + 14.5 * Math.exp(-(slot - 1) / 15),
      pa: 71.5 + 15.5 * Math.exp(-(slot - 1) / 17)
    };
  }

  function rollCeiling(slot, strength) {
    const row = GM.data.DRAFT_OUTCOMES.find(r => slot <= r.upTo);
    const lift = 1 + strength * 0.2;
    const roll = Math.random();
    const star = row.star * lift;
    const starter = star + row.starter * lift;
    const outcome = roll < star ? 'star' : roll < starter ? 'starter' : roll < starter + row.rotation ? 'rotation' : 'fringe';
    const [lo, hi] = GM.data.DRAFT_CEILINGS[outcome];
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }

  function setOverall(p, target) {
    for (let i = 0; i < 6; i++) {
      const gap = target - GM.core.computeOverall(p.buckets, p.archetype);
      if (!gap) break;
      BUCKETS.forEach(k => { p.buckets[k] = Math.round(clamp(p.buckets[k] + gap, 40, 98)); });
    }
    p.overall = GM.core.computeOverall(p.buckets, p.archetype);
  }

  /** How and when a young player grows. The ceiling is hidden from everyone, including the club that owns the player. */
  function rollArc(p, ceiling) {
    const curve = p.newgen?.curve || 'steady';
    const base = curve === 'early' ? 19 : curve === 'late' ? 23 : 21;
    const surprise = ceiling - p.pa;
    const ready = Math.max(Math.floor(p.age) + 1, base + Math.floor(Math.random() * 2) + (surprise >= 6 ? 1 : 0));
    return {
      ceiling,
      ready,
      leaps: Math.max(1, Math.round((ceiling - p.overall) / 4.5)),
      log: []
    };
  }

  function measure(p) {
    const b = p.buckets;
    const noise = () => gauss() * 4;
    const inches = 25 + (b.physical + noise() - 50) * 0.28 - (p.heightCm - 200) * 0.06;
    return {
      wingspanCm: Math.round(p.heightCm + 5 + (b.physical - 65) * 0.12 + gauss() * 4),
      vertical: Number(clamp(inches, 24, 46).toFixed(1)),
      sprint: Number(clamp(3.62 - (b.physical + noise() - 60) * 0.011 + (p.heightCm - 195) * 0.006, 2.95, 3.8).toFixed(2)),
      shooting: Math.round(clamp(28 + (b.shooting + noise() - 50) * 1.05, 18, 84))
    };
  }

  function gradeOf(ovr, pa) {
    return ovr * 0.35 + pa * 0.65;
  }

  function createProspect(state, slot, pos, strength) {
    const line = slotLine(slot);
    // Top names leave school early. Late picks are often older college players.
    const age = slot <= 8 ? 18 + Math.floor(Math.random() * 3) : slot <= 20 ? 19 + Math.floor(Math.random() * 4) : 20 + Math.floor(Math.random() * 4);
    const p = GM.core.createPlayer({
      teamId: null,
      league: 'DRAFT',
      pos,
      archetype: GM.core.archetypeFor(pos),
      age,
      baseOvr: Math.round(line.ovr + 2),
      nationality: GM.core.randNation(0.55),
      isProspect: true
    });
    const seenOvr = Math.round(line.ovr + strength * 0.4 + gauss() * 0.8);
    setOverall(p, Math.round(clamp(seenOvr + gauss() * 1.8, 57, 82)));
    p.pa = Math.round(clamp(line.pa + strength * 0.9 + gauss() * 1.4, p.overall + 2, 97));
    dress(state, p, slot, { seenOvr, ceiling: rollCeiling(slot, strength) });
    return p;
  }

  /** Adds everything the draft needs to a player who already has ratings. */
  function dress(state, p, slot, { seenOvr = p.overall, ceiling }) {
    p.arc = rollArc(p, Math.max(ceiling, p.overall));
    p.peakAge = Math.max(p.peakAge || 26, p.arc.ready + 5);
    p.peakOverall = p.overall;
    p.salary = 0;
    p.draft = {
      year: state.year || GM.data.FIRST_YEAR,
      slot,
      seenOvr,
      stock: Number(gradeOf(seenOvr, p.pa).toFixed(2)),
      rank: slot,
      lastRank: slot,
      openRank: slot,
      measured: measure(p),
      worked: false
    };
  }

  function buildClass(state) {
    const size = GM.data.DRAFT.CLASS_SIZE;
    const strength = GM.newgen.classStrength(state);
    const positions = shuffled(Array.from({ length: size }, (_, i) => POSITIONS[i % 5]));
    const list = Array.from({ length: size }, (_, i) => createProspect(state, i + 1, positions[i], strength));
    rankClass(list);
    list.forEach(p => { p.draft.lastRank = p.draft.rank; p.draft.openRank = p.draft.rank; });
    return list;
  }

  /** Older saves had twelve plain prospects. They keep their names and ratings, and the class fills up around them. */
  function upgradeClass(state, list) {
    const old = [...list].sort((a, b) => gradeOf(b.overall, b.pa) - gradeOf(a.overall, a.pa));
    old.forEach((p, i) => { if (!p.draft) dress(state, p, i + 1, { ceiling: rollCeiling(i + 1, 0) }); });
    for (let slot = old.length + 1; slot <= GM.data.DRAFT.CLASS_SIZE; slot++) old.push(createProspect(state, slot, POSITIONS[slot % 5], 0));
    rankClass(old);
    return old;
  }

  function rankClass(list) {
    list.sort((a, b) => b.draft.stock - a.draft.stock);
    list.forEach((p, i) => {
      p.draft.lastRank = p.draft.rank;
      p.draft.rank = i + 1;
    });
    return list;
  }

  /** Form, hype and the combine move the public ranking during the year, usually but not always in the right direction. */
  function moveStock(list, size = 0.8) {
    list.forEach(p => {
      const truth = gradeOf(p.overall, p.arc.ceiling);
      p.draft.stock = Number((p.draft.stock + gauss() * size + (truth - p.draft.stock) * 0.015).toFixed(2));
    });
    rankClass(list);
  }

  function combineScore(p) {
    const m = p.draft.measured;
    return (m.vertical - 33) * 0.09 + (3.35 - m.sprint) * 2.5 + (m.shooting - 52) * 0.03 + (m.wingspanCm - p.heightCm - 6) * 0.05;
  }

  function scoutingSkill(state) {
    const team = GM.core.clubOf(state);
    const best = Math.max(70, ...(state.scouts || []).map(s => s.accuracy || 80));
    const lead = team.staff?.scoutLead?.rating || 76;
    const eye = ((state.manager?.attrs?.judgement || 10) - 10) * 0.8;
    return clamp((best * 0.5 + lead * 0.5 + eye - 60) / 40, 0.15, 1);
  }

  /** Everything your club believes about a prospect. Good scouts who have seen enough can disagree with the media. */
  function read(state, p) {
    const d = p.draft;
    if (state.fogMode === false) {
      return { known: 1, ovr: [p.overall, p.overall], ceiling: [p.arc.ceiling, p.arc.ceiling], grade: gradeOf(p.overall, p.arc.ceiling), verdict: verdictFor(p.arc.ceiling - p.pa) };
    }
    const known = (p.scoutKnowledge || 0) / 100;
    const skill = scoutingSkill(state);
    const trust = known * (0.25 + skill * 0.5);
    const bias = (GM.core.hash01(`${p.id}:${state.userTeamId}:read`) - 0.5) * 7 * (1 - skill * 0.5) * known;
    const ovrMid = d.seenOvr + (p.overall - d.seenOvr) * Math.min(1, known * 1.2);
    const topMid = p.pa + (p.arc.ceiling - p.pa) * trust + bias;
    const ovrErr = Math.round((1 - known) * 4);
    const topErr = 2 + Math.round((1 - known) * 6 + (1 - skill) * 2);
    const lo = Math.round(clamp(ovrMid - ovrErr, 50, 99));
    const hi = Math.round(clamp(ovrMid + ovrErr, 50, 99));
    return {
      known,
      ovr: [lo, hi],
      ceiling: [Math.round(clamp(topMid - topErr, lo, 99)), Math.round(clamp(topMid + topErr, hi, 99))],
      grade: gradeOf(ovrMid, topMid),
      verdict: known >= 0.75 ? verdictFor(topMid - p.pa) : null
    };
  }

  function verdictFor(gap) {
    if (gap >= 3) return 'gem';
    if (gap <= -4) return 'risk';
    return 'fair';
  }

  function span([lo, hi]) {
    return lo === hi ? `${lo}` : `${lo}-${hi}`;
  }

  /** Our own order: scouts' grade, with anyone you ranked by hand first and anyone you ruled out last. */
  function boardOrder(state, list = state.draftClass) {
    const board = state.draft?.board || [];
    const avoid = state.draft?.avoid || [];
    const place = p => {
      const i = board.indexOf(p.id);
      return i >= 0 ? i : avoid.includes(p.id) ? 9999 : 500;
    };
    return list.map(p => ({ p, at: place(p), grade: read(state, p).grade })).sort((a, b) => a.at - b.at || b.grade - a.grade).map(x => x.p);
  }

  // How a scout says a rating in a sentence, where the label alone sounds odd.
  const SPOKEN = {
    layup: 'finishing at the rim', dunk: 'dunking on the drive', standDunk: 'dunking in traffic', three: 'three-point shooting', mid: 'mid-range shooting',
    ft: 'free-throw shooting', shotIq: 'shot selection', pass: 'passing', vision: 'court vision', handle: 'ball handling', speedBall: 'speed with the ball',
    steal: 'quick hands', block: 'shot blocking', orb: 'offensive rebounding', drb: 'defensive rebounding'
  };

  function strengths(p) {
    const attrs = Object.entries(GM.core.attributesFor(p)).sort((a, b) => b[1] - a[1]);
    const label = key => GM.data.ATTRIBUTES[key].label;
    const spoken = key => SPOKEN[key] || label(key).toLowerCase();
    return { best: attrs.slice(0, 3).map(([k]) => label(k)), worst: attrs.slice(-3).reverse().map(([k]) => label(k)), spoken: attrs.slice(0, 2).map(([k]) => spoken(k)), weakest: spoken(attrs[attrs.length - 1][0]) };
  }

  /** One plain-language paragraph per prospect, written from what your scouts know. */
  function scoutTake(state, p) {
    const r = read(state, p);
    if (r.known < 0.4) return `Our scouts have not seen enough of ${p.name} yet. The media have ${p.name} at ${p.draft.rank}.`;
    const { spoken, weakest } = strengths(p);
    const body = `Stands out for ${spoken.join(' and ')}. Weakest at ${weakest}.`;
    if (r.verdict === 'gem') return `${body} We think the media are too low on this one.`;
    if (r.verdict === 'risk') return `${body} We don't see the upside others do.`;
    if (r.verdict === 'fair') return `${body} The media ranking looks about right.`;
    return `${body} We need a longer look to judge the ceiling.`;
  }

  GM.draftClass = {
    POSITIONS,
    BUCKETS,
    gauss,
    gradeOf,
    setOverall,
    rollArc,
    buildClass,
    upgradeClass,
    rankClass,
    moveStock,
    combineScore,
    scoutingSkill,
    read,
    span,
    boardOrder,
    strengths,
    scoutTake
  };
})(window.GM = window.GM || {});
