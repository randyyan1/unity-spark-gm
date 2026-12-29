(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // The written report on a player's page: strengths, worries and how the player would fit your squad.
  // It only says what your club could know. Ratings you have not seen exactly are described, not counted.

  const MOST = 5;

  const ordinal = n => ['', 'best', 'second-best', 'third-best', 'fourth-best', 'fifth-best'][n] || `number ${n}`;

  function skillWords(p, exact) {
    const { ATTRIBUTES } = GM.data;
    const list = Object.entries(GM.core.attributesFor(p)).sort((a, b) => b[1] - a[1]);
    const line = ([key, v]) => ({ v, text: `${ATTRIBUTES[key].label} ${exact ? v : GM.core.letterGrade(v)}` });
    return {
      good: list.filter(([, v]) => v >= 78).slice(0, 3).map(line),
      bad: list.filter(([, v]) => v <= 58).slice(-3).reverse().map(line)
    };
  }

  /** How sure you can be about the rating: the number itself, or the middle of the scouts' range. */
  function ratingNow(state, p, exact) {
    if (exact) return p.overall;
    if (p.league === 'DRAFT' && p.draft) return GM.core.avg(GM.draftClass.read(state, p).ovr);
    return p.overall;
  }

  function squadFit(state, p, exact, pot) {
    const rivals = state.players.filter(x => x.teamId === state.userTeamId && x.league === 'NBA' && x.pos === p.pos && x !== p).map(x => x.overall).sort((a, b) => b - a);
    const place = rivals.filter(v => v > ratingNow(state, p, exact)).length + 1;
    const mine = p.teamId === state.userTeamId;
    if (!rivals.length) return mine ? `Your only ${p.pos}.` : `You have no ${p.pos}, so this would fill a hole.`;
    const now = `${mine ? 'Your' : 'Would be your'} ${ordinal(place)} ${p.pos} today`;
    const later = pot.level && place > 1 && pot.mid > rivals[0] + 1 && p.age <= 25 ? ', and could become the best' : '';
    return `${now}${later}.`;
  }

  function reportOn(state, p, exact) {
    const pot = GM.potential.read(state, p);
    const league = state.players.includes(p);
    const age = Math.floor(p.age);
    const q = GM.core.ensurePersonality(p);
    const skills = skillWords(p, exact);
    const pros = skills.good.map(s => s.text);
    const cons = skills.bad.map(s => s.text);

    if (pot.level >= 2 && age <= 25 && GM.potential.classIndex(pot.mid) <= 1) pros.unshift(`${pot.cls.label} potential`);
    if (pot.bloomer) pros.unshift('Late bloomer: far better than the media think');
    if (pot.level >= 3 && age <= 25 && pot.gap <= -4) cons.unshift('The media expect too much');
    if (pot.level >= 3 && age <= 24 && pot.mid - ratingNow(state, p, exact) < 3) cons.push('Little room left to grow');
    const stride = GM.potential.stride(state, p);
    if (stride) pros.push(`Should make the big jump ${stride}`);

    if (q.professionalism >= 15) pros.push('Works hard every day');
    else if (q.professionalism <= 6) cons.push('Poor work habits slow the progress');
    if (q.temperament <= 5) cons.push('Short temper under pressure');
    if (q.leadership >= 16) pros.push('A leader in the dressing room');

    if (league && p.teamId) {
      const market = GM.sim.marketSalary(p);
      if (p.salary && market >= p.salary * 1.35 && p.contractYears > 1) pros.push(`A cheap deal: $${p.salary}M, worth $${market}M`);
      if (p.salary > market * 1.35) cons.push(`Overpaid: $${p.salary}M, worth $${market}M`);
      if (p.contractYears === 1) cons.push('In the last year of the deal');
      if (GM.sim.injuryRisk(p).label === 'High') cons.push('High injury risk');
    }
    if (p.injury) cons.unshift(`Out for ${GM.core.plural(p.injury.daysLeft, 'day')}: ${p.injury.name}`);
    if (age >= 32) cons.push('Past the best years');
    return { pros: pros.slice(0, MOST), cons: cons.slice(0, MOST), fit: squadFit(state, p, exact, pot), pot };
  }

  function tierFor(v) {
    if (v >= 88) return 'elite';
    if (v >= 80) return 'hot';
    if (v >= 72) return 'warm';
    if (v >= 64) return 'avg';
    return 'cold';
  }

  function zoneValue(v, exact) {
    return exact ? String(Math.round(v)) : GM.core.letterGrade(Math.round(v));
  }

  /** Rich basketball scouting dossier: shot/impact zones, ceiling-floor projection, active scheme fit, tendencies & cap intel. */
  function dossierOn(state, p, exact) {
    const base = reportOn(state, p, exact);
    const a = GM.core.attributesFor(p);
    const avg = list => list.reduce((s, v) => s + (v || 70), 0) / Math.max(1, list.length);
    const zone = (label, vals) => {
      const score = avg(vals);
      return { label, score: Math.round(score), tier: tierFor(score), text: zoneValue(score, exact) };
    };
    const zones = {
      rim: zone('Rim', [a.layup, a.dunk, a.standDunk]),
      paint: zone('Paint', [a.close, a.post]),
      mid: zone('Mid-Range', [a.mid, a.shotIq]),
      corner3: zone('Corner 3', [a.three, a.offball]),
      pullup3: zone('Top 3', [a.three, a.handle, a.shotIq]),
      playmaking: zone('Creation', [a.pass, a.vision, a.handle]),
      perimeterD: zone('PoA D', [a.perimD, a.steal, a.agility]),
      interiorD: zone('Rim D', [a.interiorD, a.block, a.drb])
    };

    const pot = base.pot || GM.potential.read(state, p);
    const now = ratingNow(state, p, exact);
    const floorVal = Math.max(55, Math.round(Math.min(now, pot.range ? pot.range[0] : now)));
    const ceilVal = Math.round(pot.range ? pot.range[1] : pot.mid || now);
    const mediaLabel = pot.media ? pot.media.label : 'Unknown';
    const mediaSplit = pot.bloomer
      ? `Sleeper / Late Bloomer · Media sees ${mediaLabel}, tape shows ${pot.cls?.label || 'higher'}`
      : pot.level >= 3 && pot.gap <= -4
        ? `Media Overhype · Consensus rates higher than our tape`
        : pot.level >= 2
          ? `Consensus: ${mediaLabel} · Tape: ${pot.cls?.label || 'Unknown'}`
          : 'Early tape only — keep scouting to sharpen range';

    const projection = {
      floorLabel: exact ? String(floorVal) : GM.core.classOf ? GM.core.classOf(floorVal).label : `Low ${pot.cls?.label || ''}`.trim(),
      nowLabel: exact ? String(Math.round(now)) : GM.core.letterGrade(Math.round(now)),
      ceilingLabel: pot.level ? (exact && pot.settled ? String(ceilVal) : (pot.cls?.label || 'Unknown')) : 'Unknown',
      floorVal,
      nowVal: Math.round(now),
      ceilVal,
      mediaSplit,
      confidenceLevel: pot.level || 0,
      confidenceLabel: pot.accuracy?.label || 'Unscouted'
    };

    // Scheme fit against the user's active offense & defense sets and starting-5 balance gaps.
    const ut = GM.core.getUserTeam && GM.core.getUserTeam();
    let schemeFit = { offense: ut?.tactics?.offense || 'Motion 2K', defense: ut?.tactics?.defense || 'Drop Coverage', score: 0, label: 'Balanced fit', fills: [] };
    if (ut?.tactics && GM.data.OFFENSE_NEEDS && GM.data.DEFENSE_NEEDS) {
      const scoreNeeds = needs => {
        if (!needs) return 70;
        let sum = 0;
        let wsum = 0;
        Object.entries({ ...(needs.team || {}), ...(needs.best || {}) }).forEach(([k, w]) => {
          sum += (a[k] || 70) * w;
          wsum += w;
        });
        return wsum ? sum / wsum : 70;
      };
      const offScore = scoreNeeds(GM.data.OFFENSE_NEEDS[ut.tactics.offense]);
      const defScore = scoreNeeds(GM.data.DEFENSE_NEEDS[ut.tactics.defense]);
      const fitScore = Math.round((offScore + defScore) / 2);
      const fills = [];
      if (GM.core.squadBalance && GM.core.planOf) {
        const gaps = GM.core.squadBalance(GM.core.planOf(ut).ratings).short || [];
        gaps.slice(0, 2).forEach(g => fills.push(g.label));
      }
      if (!fills.length) {
        if (zones.corner3.score >= 78 || zones.pullup3.score >= 78) fills.push('Floor spacing');
        if (zones.interiorD.score >= 78) fills.push('Rim protection');
        if (zones.playmaking.score >= 78) fills.push('Ball creation');
        if (zones.perimeterD.score >= 78) fills.push('Point-of-attack D');
      }
      schemeFit = {
        offense: ut.tactics.offense,
        defense: ut.tactics.defense,
        score: fitScore,
        offScore: Math.round(offScore),
        defScore: Math.round(defScore),
        label: fitScore >= 82 ? 'Plug-and-play fit' : fitScore >= 75 ? 'Strong scheme fit' : fitScore >= 68 ? 'Workable fit' : 'Scheme adjustment needed',
        fills: fills.slice(0, 3)
      };
    }

    // Signature film tendencies from GM.moves
    const tendencies = [];
    if (GM.moves && GM.data.MOVES) {
      const pick = kind => {
        const fav = GM.moves.favourite?.(p, kind);
        const found = GM.data.MOVES[kind]?.find(m => m.id === fav);
        return found ? found.label : '';
      };
      const h = pick('handle');
      const f = pick('form');
      if (h) tendencies.push(`${h} handle`);
      if (f) tendencies.push(`${f} release`);
      const t = GM.core.takeoverOf?.(p);
      if (t?.name) tendencies.push(`Takeover: ${t.name}`);
    }

    const market = GM.sim.marketSalary ? GM.sim.marketSalary(p) : (p.salary || 8);
    let capIntel = { verdict: 'Rookie-scale / Draft asset', salary: p.salary || 0, market, years: p.contractYears || 0, tone: 'info' };
    if (p.teamId && p.salary) {
      const ratio = p.salary / Math.max(1, market);
      if (ratio <= 0.78 && p.contractYears > 1) capIntel = { verdict: 'Undervalued bargain deal', salary: p.salary, market, years: p.contractYears, tone: 'good' };
      else if (ratio >= 1.3) capIntel = { verdict: 'Heavy cap hit vs. market', salary: p.salary, market, years: p.contractYears, tone: 'bad' };
      else if (p.contractYears <= 1) capIntel = { verdict: 'Expiring rental / cap flexibility', salary: p.salary, market, years: p.contractYears, tone: 'warn' };
      else capIntel = { verdict: 'Fair market value', salary: p.salary, market, years: p.contractYears, tone: 'slate' };
    } else if (!p.teamId && p.league === 'FA') {
      capIntel = { verdict: 'Open market free agent', salary: 0, market, years: 0, tone: 'good' };
    }

    return {
      ...base,
      zones,
      projection,
      schemeFit,
      tendencies,
      capIntel,
      filmNotes: {
        offense: base.pros.slice(0, 3),
        concerns: base.cons.slice(0, 3)
      }
    };
  }

  GM.core.reportOn = reportOn;
  GM.core.dossierOn = dossierOn;
})(window.GM = window.GM || {});
