(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // How badges grow. Playing time, training focus, a chosen badge and a mentor all add progress towards
  // the next tier. Ratings set the ceiling, so badges also fade when a player ages out of them.

  const MAX_BADGES = 8;

  function tellUser(state, p, title, body) {
    if (p.teamId !== state.userTeamId) return;
    GM.core.pushInbox({ category: 'awards', title, body, entityType: 'player', entityId: p.id });
  }

  function raise(state, p, def) {
    const { BADGE_TIERS } = GM.data;
    let badge = p.badges.find(b => b.id === def.id);
    if (badge) badge.tier += 1;
    else {
      badge = { id: def.id, tier: 1 };
      p.badges.push(badge);
    }
    p.badgeXp[def.id] = 0;
    tellUser(state, p, `${p.name}: ${BADGE_TIERS[badge.tier]} ${def.label}`, `${p.name} reached ${BADGE_TIERS[badge.tier]} on ${def.label}. ${def.watch}`);
    return badge;
  }

  const canGrow = (p, option) => {
    const badge = p.badges.find(b => b.id === option.def.id);
    if (!badge) return p.badges.filter(b => !GM.core.badgeDef(b.id)?.flaw).length < MAX_BADGES;
    return badge.tier < option.cap;
  };

  /** Badges the player could move up now, given their ratings. */
  function growableBadges(p) {
    return GM.core.badgeOptions(p).filter(o => canGrow(p, o));
  }

  function mentorOf(state, p) {
    const team = state.teams.find(t => t.id === p.teamId);
    const group = team?.training?.mentoring.find(g => g.menteeIds.includes(p.id));
    return group ? state.players.find(x => x.id === group.mentorId) : null;
  }

  /** Weekly progress for each badge, as a share of 100. */
  function badgeGain(state, p, def) {
    const { clamp } = GM.core;
    const owned = p.badges.find(b => b.id === def.id);
    const minutes = clamp((p.avgMin || 0) / 24, 0.2, 1.3);
    const youth = p.age <= 24 ? 1.3 : p.age <= 29 ? 1 : 0.7;
    let gain = owned ? 1.2 * minutes : 0;
    if ((GM.data.FOCUS_BADGES[p.trainingFocus] || []).includes(def.cat)) gain += 1.5;
    // Coaches at other clubs are less deliberate about it than a GM who picks the badge.
    if (p.badgeFocus === def.id) gain += p.teamId === state.userTeamId ? 7 : 2.5;
    const mentor = mentorOf(state, p);
    if (mentor && (mentor.badges.find(b => b.id === def.id)?.tier || 0) > (owned?.tier || 0)) gain += 3;
    return gain * youth * clamp((p.trainRating || 6.6) / 6.6, 0.7, 1.3);
  }

  function workOnFlaw(state, p, def) {
    p.badgeXp[def.id] = (p.badgeXp[def.id] || 0) + 6 + GM.core.ensurePersonality(p).professionalism * 0.4;
    if (p.badgeXp[def.id] < 100) return;
    p.badges = p.badges.filter(b => b.id !== def.id);
    delete p.badgeXp[def.id];
    p.badgeFocus = null;
    tellUser(state, p, `${p.name} fixed a bad habit`, `The staff have coached ${def.label} out of ${p.name}'s game.`);
  }

  function fadeBadges(state, p) {
    const { badgeDef, badgeCap, AGE_GRACE } = GM.core;
    p.badges = p.badges.filter(b => {
      const def = badgeDef(b.id);
      if (!def) return false;
      if (def.flaw || b.tier <= badgeCap(p, def, AGE_GRACE)) return true;
      b.tier -= 1;
      p.badgeXp[b.id] = 50;
      tellUser(state, p, `${p.name} lost a step`, `${def.label} dropped to ${b.tier ? GM.data.BADGE_TIERS[b.tier] : 'nothing'} as the ratings behind it fell.`);
      return b.tier > 0;
    });
  }

  function runBadgeDay(state) {
    if (state.dayOfYear % 7 !== 0) return;
    state.players.forEach(p => {
      if (!p.teamId) return;
      fadeBadges(state, p);
      if (p.injury) return;
      const focus = GM.core.badgeDef(p.badgeFocus);
      if (focus?.flaw) workOnFlaw(state, p, focus);
      const options = growableBadges(p);
      if (p.teamId !== state.userTeamId) p.badgeFocus = options[0]?.def.id || null;
      options.forEach(({ def }) => {
        const gain = badgeGain(state, p, def);
        if (!gain) return;
        p.badgeXp[def.id] = Number(((p.badgeXp[def.id] || 0) + gain).toFixed(1));
        if (p.badgeXp[def.id] >= 100) raise(state, p, def);
      });
      if (state.dayOfYear % 28 === 0 && (p.trainRating || 0) >= 7.2) p.badgeTokens = Math.min(5, (p.badgeTokens || 0) + 1);
    });
  }

  function giveSeasonTokens(state) {
    state.players.forEach(p => { if (p.teamId) p.badgeTokens = Math.min(5, (p.badgeTokens || 0) + 1); });
  }

  /** Spends a token on one badge, or on the one closest to its next tier. */
  function spendBadgeToken(playerId, badgeId) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === playerId && x.teamId === state.userTeamId);
    if (!p) return { ok: false, message: 'Pick one of your players.' };
    if (!(p.badgeTokens > 0)) return { ok: false, message: `${p.name} has no badge tokens.` };
    const options = growableBadges(p);
    const choice = badgeId ? options.find(o => o.def.id === badgeId)
      : [...options].sort((a, b) => (p.badgeXp[b.def.id] || 0) - (p.badgeXp[a.def.id] || 0))[0];
    if (!choice) return { ok: false, message: `${p.name}'s ratings aren't high enough for the next tier yet.` };
    p.badgeTokens -= 1;
    const badge = raise(state, p, choice.def);
    GM.core.logDecision('training', 'badge_token', { badge: choice.def.id });
    GM.core.saveState();
    return { ok: true, message: `${p.name} now has ${GM.data.BADGE_TIERS[badge.tier]} ${choice.def.label}.` };
  }

  function setBadgeFocus(playerId, badgeId) {
    const p = GM.core.findPlayerById(playerId);
    const def = GM.core.badgeDef(badgeId);
    p.badgeFocus = def ? def.id : null;
    GM.core.logDecision('training', 'badge_focus', { badge: p.badgeFocus });
    GM.core.saveState();
    if (!def) return { ok: true, message: `${p.name} has no badge to work on.` };
    return { ok: true, message: def.flaw ? `${p.name} will work on losing ${def.label}.` : `${p.name} will work on ${def.label}.` };
  }

  Object.assign(GM.sim, { runBadgeDay, giveSeasonTokens, growableBadges, spendBadgeToken, setBadgeFocus });
})(window.GM = window.GM || {});
