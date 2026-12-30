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
    let rotNote = '';
    if (state === GM.core.getState() && p.teamId && p.league === 'NBA' && GM.sim.adjustRotation) {
      const team = GM.core.getTeam(p.teamId);
      if (team && (team.id === state.userTeamId || team.tactics?.rotation?.length)) {
        GM.sim.adjustRotation(team);
        if (team.id === state.userTeamId) rotNote = ' Staff adjusted your rotation minutes to cover the gap.';
      }
    }
    if (p.teamId === state.userTeamId) {
      tellUser(p, { title: `${p.name} is injured`, body: `${p.injury.name}. Expected out for ${GM.core.plural(p.injury.daysLeft, 'day')}.${rotNote}` }, 'INJURY');
    }
  }

  function recover(state, p) {
    const healed = p.injury.name;
    p.injury = null;
    p.fitness = GM.core.clamp((p.fitness || 70) + 8, 40, 100);
    let rotNote = '';
    if (state === GM.core.getState() && p.teamId && p.league === 'NBA' && GM.sim.adjustRotation) {
      const team = GM.core.getTeam(p.teamId);
      if (team && (team.id === state.userTeamId || team.tactics?.rotation?.length)) {
        GM.sim.adjustRotation(team, { returnedId: p.id });
        if (team.id === state.userTeamId) rotNote = ' Staff worked them back into your rotation.';
      }
    }
    if (p.teamId === state.userTeamId) {
      tellUser(p, { title: `${p.name} is fit again`, body: `${healed} healed. Available for selection.${rotNote}` }, 'CLEARED');
    }
  }

  /** Heals everyone by a day, then rolls for new injuries. Free agents heal too, or an injured star could never sign again. */
  function runInjuryDay(state) {
    const care = Object.fromEntries(state.teams.map(t => [t.id, 1 - (GM.staff.rating(t, 'trainer', 'Preventing injuries') - 78) * 0.008]));
    const gameDay = GM.sim.isMatchDay ? GM.sim.isMatchDay(state, state.dayOfYear) : true;
    const userRest = GM.sim.isRecoveryDay ? GM.sim.isRecoveryDay(state, state.dayOfYear) : false;
    state.players.forEach(p => {
      if (p.injury) {
        p.injury.daysLeft -= 1;
        if (p.injury.daysLeft <= 0) recover(state, p);
      } else if (p.teamId) {
        const dayFactor = gameDay ? 1 : (userRest && p.teamId === state.userTeamId ? 0.06 : 0.18);
        if (Math.random() < DAILY_RISK * dayFactor * GM.sim.injuryRisk(p).value * (care[p.teamId] || 1)) {
          hurt(state, p);
        }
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
