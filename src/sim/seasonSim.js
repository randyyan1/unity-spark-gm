(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function startNewSeason() {
    const { getState, getUserTeam, computeOverall, clamp, saveState } = GM.core;
    const state = getState();

    state.season += 1;
    state.year += 1;
    state.dayOfYear = 1;
    state.phaseIndex = 0;
    state.gamesPlayed = 0;
    state.playoffs = null;
    state.tournamentAwards = {};

    state.teams.forEach(t => {
      t.w = 0;
      t.l = 0;
      t.gw = 0;
      t.gl = 0;
      t.ptsFor = 0;
      t.ptsAgainst = 0;
    });

    const bucketKeys = ['shooting', 'technical', 'physical', 'iq'];
    state.players.forEach(p => {
      p.age += 1;
      p.pts = 0;
      p.reb = 0;
      p.ast = 0;
      if (p.age < p.peakAge && p.overall < p.pa) {
        const delta = Math.random() < 0.65 ? 1 : 0;
        if (delta > 0) {
          bucketKeys.forEach(k => {
            p.buckets[k] = clamp((p.buckets[k] || 70) + 1, 40, 99);
          });
          p.overall = clamp(computeOverall(p.buckets, p.archetype), 55, p.pa);
        }
        p.lastDelta = delta;
      } else if (p.age > p.peakAge + 4) {
        bucketKeys.forEach(k => {
          p.buckets[k] = clamp((p.buckets[k] || 70) - 1, 40, 99);
        });
        p.overall = clamp(computeOverall(p.buckets, p.archetype), 55, 99);
        p.lastDelta = -1;
      } else {
        p.lastDelta = 0;
      }
    });

    state.gmCarouselLog.unshift({
      year: state.year,
      text: `Season ${state.season} tipped off for ${getUserTeam().name}.`
    });

    saveState();
    return { type: 'new_season', message: `Season ${state.season} (${state.year}) initialized!` };
  }

  function advanceDay() {
    const { CBA, PHASES, INJURY_TYPES } = GM.data;
    const {
      getState,
      getUserTeam,
      getTeamPlayers,
      computeOverall,
      computeTeamChemistry,
      clamp,
      formatHeight,
      pushSocial,
      saveState
    } = GM.core;
    const state = getState();

    if (state.phaseIndex === 6) {
      return startNewSeason();
    }

    if (state.phaseIndex === 0) state.phaseIndex = 1;
    state.dayOfYear = (state.dayOfYear || 1) + 1;

    // 1. Heal injuries & tick daily injury risk
    state.players.forEach(p => {
      if (!p.teamId) return;
      if (p.injury) {
        p.injury.daysLeft -= 1;
        if (p.injury.daysLeft <= 0) {
          pushSocial({
            type: 'mail',
            author: 'Medical Staff',
            tag: 'CLEARED',
            title: `${p.name} Cleared to Return`,
            body: `${p.name} (${formatHeight(p.heightCm)}) has recovered from ${p.injury.name}.`,
            entityType: 'player',
            entityId: p.id
          });
          p.injury = null;
        }
      } else if (Math.random() < 0.0022) {
        const inj = INJURY_TYPES[Math.floor(Math.random() * INJURY_TYPES.length)];
        p.injury = { name: inj.name, daysLeft: inj.days, capHit: inj.physCapHit };
        p.buckets.physical = clamp(p.buckets.physical - inj.physCapHit);
        p.overall = computeOverall(p.buckets, p.archetype);
        if (p.teamId === state.userTeamId) {
          pushSocial({
            type: 'mail',
            author: 'Medical Staff',
            tag: 'INJURY',
            title: `${p.name} Injured (${inj.name})`,
            body: `Expected out ${inj.days} days.`,
            entityType: 'player',
            entityId: p.id
          });
        }
      }
    });

    // 2. Background NBA + G League day tick
    const ut = getUserTeam();
    if (state.phaseIndex >= 1 && state.phaseIndex <= 3 && state.gamesPlayed < CBA.REG_GAMES) {
      const shuffled = [...state.teams].sort(() => Math.random() - 0.5);
      for (let i = 0; i < shuffled.length - 1; i += 2) {
        GM.sim.simGamePair(shuffled[i].id, shuffled[i + 1].id);
      }
      state.gamesPlayed += 1;
      if (state.meetingCooldown > 0) state.meetingCooldown -= 1;

      state.promises.forEach(pr => {
        if (pr.status !== 'Active') return;
        if (pr.title.includes('Playoffs')) pr.current = ut.w;
        if (pr.title.includes('Chemistry')) pr.current = computeTeamChemistry(ut, getTeamPlayers(ut.id, 'NBA')).chemistry;
        if (pr.current >= pr.target) pr.status = 'Fulfilled';
      });

      if (state.gamesPlayed % 8 === 0) {
        GM.sim.advanceScouting();
        const star = getTeamPlayers(ut.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
        pushSocial({
          type: 'fan',
          author: `${ut.short} Hoops Pod`,
          handle: `@${ut.short.toLowerCase()}Pod`,
          tag: 'FAN BUZZ',
          body: `Day ${state.dayOfYear} (${ut.w}-${ut.l}): ${star ? `${star.name} [${formatHeight(star.heightCm)}]` : 'Core'} is trending on timelines.`,
          entityType: 'player',
          entityId: star?.id,
          canReply: true
        });
      }

      if (state.gamesPlayed >= CBA.REG_GAMES) {
        state.phaseIndex = 5;
        GM.sim.setupPlayoffs();
      } else if (state.gamesPlayed >= 58 && state.phaseIndex < 3) {
        state.phaseIndex = 3;
      } else if (state.gamesPlayed >= 52 && state.phaseIndex < 2) {
        state.phaseIndex = 2;
      }
    } else if (state.phaseIndex === 5 && state.playoffs) {
      GM.sim.advancePlayoffsDay();
    }

    saveState();
    return {
      type: 'day',
      message: `Day ${state.dayOfYear} • ${PHASES[state.phaseIndex]} • Gm ${state.gamesPlayed}/${CBA.REG_GAMES}`
    };
  }

  function simGames() {
    return advanceDay();
  }

  Object.assign(GM.sim, {
    startNewSeason,
    advanceDay,
    simGames
  });
})(window.GM = window.GM || {});
