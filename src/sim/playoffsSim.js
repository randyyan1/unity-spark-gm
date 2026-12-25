(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function setupPlayoffs() {
    const state = GM.core.getState();
    const ranked = [...state.teams].sort(
      (a, b) => (b.w - a.w) || ((b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst))
    );
    state.playoffs = {
      round: 1,
      name: 'Quarterfinals (Best of 7)',
      champion: null,
      series: [
        { a: ranked[0].id, b: ranked[7].id, aw: 0, bw: 0, winner: null },
        { a: ranked[1].id, b: ranked[6].id, aw: 0, bw: 0, winner: null },
        { a: ranked[2].id, b: ranked[5].id, aw: 0, bw: 0, winner: null },
        { a: ranked[3].id, b: ranked[4].id, aw: 0, bw: 0, winner: null }
      ]
    };
  }

  function runOffseasonTransition(champId) {
    const state = GM.core.getState();
    const { getTeam, getUserTeam, getTeamPlayers, pushSocial } = GM.core;
    const champ = getTeam(champId);

    state.phaseIndex = 6;
    state.seasonLedger.unshift({
      season: state.season,
      year: state.year,
      champion: champ.name,
      userRecord: `${getUserTeam().w}-${getUserTeam().l}`
    });

    const star = getTeamPlayers(champ.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
    if (star && !state.hallOfFame.some(h => h.id === star.id)) {
      state.hallOfFame.unshift({ id: star.id, name: star.name, team: champ.name, season: state.season });
    }

    pushSocial({
      type: 'mail',
      author: 'Commissioner Office',
      tag: 'FINALS',
      title: `${champ.name} Win Season ${state.season} Title!`,
      body: `The offseason is open. The draft lottery is next, then draft night and undrafted signings.`,
      entityType: 'team',
      entityId: champ.id
    });
  }

  function advancePlayoffsDay(liveMatch = null) {
    const state = GM.core.getState();
    const po = state.playoffs;
    if (!po) return;

    po.series.forEach(s => {
      if (s.winner) return;
      const res = GM.sim.playGame(s.a, s.b, { liveMatch, isPlayoff: true });
      if (res.hScore > res.aScore) s.aw += 1;
      else s.bw += 1;
      if (s.aw === 4) s.winner = s.a;
      if (s.bw === 4) s.winner = s.b;
    });

    if (po.series.every(s => s.winner)) {
      if (po.round === 1) {
        po.round = 2;
        po.name = 'Conference Finals (Best of 7)';
        po.series = [
          { a: po.series[0].winner, b: po.series[1].winner, aw: 0, bw: 0, winner: null },
          { a: po.series[2].winner, b: po.series[3].winner, aw: 0, bw: 0, winner: null }
        ];
      } else if (po.round === 2) {
        po.round = 3;
        po.name = 'NBA Finals (Best of 7)';
        po.series = [{ a: po.series[0].winner, b: po.series[1].winner, aw: 0, bw: 0, winner: null }];
      } else {
        po.champion = po.series[0].winner;
        runOffseasonTransition(po.champion);
      }
    }
  }

  Object.assign(GM.sim, {
    setupPlayoffs,
    runOffseasonTransition,
    advancePlayoffsDay
  });
})(window.GM = window.GM || {});
