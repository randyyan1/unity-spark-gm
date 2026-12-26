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

  GM.core.reportOn = reportOn;
})(window.GM = window.GM || {});
