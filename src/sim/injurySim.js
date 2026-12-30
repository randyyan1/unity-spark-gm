(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // Chance of any injury on a day for a fit player of normal durability. One day is one game.
  const DAILY_RISK = 0.004;
  const SUMMER_DAYS = 90;

  /** Small knocks are common and season-enders are rare. */
  function rollInjury() {
    const types = GM.data.INJURY_TYPES;
    let roll = Math.random() * types.reduce((sum, t) => sum + t.share, 0);
    const type = types.find(t => (roll -= t.share) < 0) || types[0];
    const [lo, hi] = type.days;
    return { name: type.name, daysLeft: lo + Math.floor(Math.random() * (hi - lo + 1)), capHit: type.physCapHit };
  }

  function tellUser(p, news, tag) {
    const about = { body: news.body, entityType: 'player', entityId: p.id };
    GM.core.pushSocial({ type: 'mail', author: 'Medical Staff', tag, title: news.title, ...about });
    GM.core.pushInbox({ category: 'injury', title: news.title, ...about });
  }

  function hurt(state, p) {
    p.injury = rollInjury();
    if (p.teamId === state.userTeamId) GM.fans.hurt(state, p, p.injury.daysLeft);
    p.buckets.physical = GM.core.clamp(p.buckets.physical - p.injury.capHit);
    p.overall = GM.core.computeOverall(p.buckets, p.archetype);
    if (state === GM.core.getState() && p.teamId && p.league === 'NBA' && GM.sim.adjustRotation) {
      const team = GM.core.getTeam(p.teamId);
      if (team && (team.id === state.userTeamId || team.tactics?.rotation?.length)) GM.sim.adjustRotation(team);
    }
    if (p.teamId === state.userTeamId) {
      tellUser(p, { title: `${p.name} is injured`, body: `${p.injury.name}. Expected out for ${GM.core.plural(p.injury.daysLeft, 'day')}.` }, 'INJURY');
    }
  }

  function recover(state, p) {
    if (p.teamId === state.userTeamId) {
      tellUser(p, { title: `${p.name} is fit again`, body: `${p.injury.name} healed. Available for selection.` }, 'CLEARED');
    }
    p.injury = null;
    p.fitness = GM.core.clamp((p.fitness || 70) + 8, 40, 100);
    if (state === GM.core.getState() && p.teamId && p.league === 'NBA' && GM.sim.adjustRotation) {
      const team = GM.core.getTeam(p.teamId);
      if (team && (team.id === state.userTeamId || team.tactics?.rotation?.length)) GM.sim.adjustRotation(team, { returnedId: p.id });
    }
  }

  /** Heals everyone by a day, then rolls for new injuries. Free agents heal too, or an injured star could never sign again. */
  function runInjuryDay(state) {
    const care = Object.fromEntries(state.teams.map(t => [t.id, 1 - (GM.staff.rating(t, 'trainer', 'Preventing injuries') - 78) * 0.008]));
    state.players.forEach(p => {
      if (p.injury) {
        p.injury.daysLeft -= 1;
        if (p.injury.daysLeft <= 0) recover(state, p);
      } else if (p.teamId && Math.random() < DAILY_RISK * GM.sim.injuryRisk(p).value * (care[p.teamId] || 1)) {
        hurt(state, p);
      }
    });
  }

  function healOverSummer(state) {
    state.players.forEach(p => {
      if (!p.injury) return;
      p.injury.daysLeft -= SUMMER_DAYS;
      if (p.injury.daysLeft <= 0) p.injury = null;
    });
  }

  Object.assign(GM.sim, { runInjuryDay, healOverSummer, hurtPlayer: hurt });
})(window.GM = window.GM || {});
