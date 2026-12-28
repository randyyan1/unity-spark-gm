(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /** Every played regular-season game for a club, oldest first. */
  function resultsFor(state, teamId) {
    const rows = [];
    (state.schedule || []).forEach(round => round.games.forEach(g => {
      if (!g.played || (g.homeId !== teamId && g.awayId !== teamId)) return;
      const home = g.homeId === teamId;
      const forPts = home ? g.hScore : g.aScore;
      const agPts = home ? g.aScore : g.hScore;
      rows.push({ round: round.round, home, oppId: home ? g.awayId : g.homeId, forPts, agPts, margin: forPts - agPts, won: forPts > agPts });
    }));
    return rows;
  }

  function userResults(state) {
    return resultsFor(state, state.userTeamId);
  }

  function record(rows) {
    const w = rows.filter(r => r.won).length;
    return `${w}-${rows.length - w}`;
  }

  function teamAnalytics(state) {
    const rows = state.teams.map(team => {
      const res = resultsFor(state, team.id);
      const roster = state.players.filter(p => p.teamId === team.id && p.league === 'NBA').sort((a, b) => b.overall - a.overall);
      const n = Math.max(1, res.length);
      const eight = roster.slice(0, 8);
      const mean = key => GM.core.avg(eight.map(p => GM.core.attributesFor(p)[key]));
      return {
        team,
        games: res.length,
        off: res.reduce((s, r) => s + r.forPts, 0) / n,
        def: res.reduce((s, r) => s + r.agPts, 0) / n,
        net: res.reduce((s, r) => s + r.margin, 0) / n,
        home: record(res.filter(r => r.home)),
        away: record(res.filter(r => !r.home)),
        close: record(res.filter(r => Math.abs(r.margin) <= 5)),
        last10: record(res.slice(-10)),
        rating: GM.core.avg(eight.map(p => p.overall)),
        age: GM.core.avg(roster.map(p => p.age)),
        profile: { three: mean('three'), post: mean('post'), rebound: mean('drb'), perimD: mean('perimD'), interiorD: mean('interiorD'), speed: mean('speed'), pass: mean('pass') }
      };
    });
    return rows;
  }

  function rankOf(rows, teamId, value, lowIsGood) {
    const sorted = [...rows].sort((a, b) => (lowIsGood ? value(a) - value(b) : value(b) - value(a)));
    return sorted.findIndex(r => r.team.id === teamId) + 1;
  }

  /** Suggested plan against the next opponent, based on what their roster does well and badly. */
  function opponentReport(state) {
    const next = GM.sim.nextUserMatch(state);
    if (!next) return null;
    const oppId = next.homeId === state.userTeamId ? next.awayId : next.homeId;
    const rows = teamAnalytics(state);
    const opp = rows.find(r => r.team.id === oppId);
    const labels = { three: 'three-point shooting', post: 'post scoring', rebound: 'rebounding', perimD: 'perimeter defense', interiorD: 'rim protection', speed: 'transition speed', pass: 'ball movement' };
    const gaps = Object.keys(labels).map(key => ({
      key,
      label: labels[key],
      edge: opp.profile[key] - GM.core.avg(rows.map(r => r.profile[key]))
    })).sort((a, b) => b.edge - a.edge);
    const strengths = gaps.slice(0, 2);
    const weaknesses = gaps.slice(-2).reverse();
    const has = (list, key) => list.some(x => x.key === key);
    const plan = {
      threeVolume: has(weaknesses, 'perimD') ? 'High' : has(strengths, 'perimD') ? 'Low' : 'Balanced',
      crashBoards: has(weaknesses, 'rebound') ? 'Crash' : has(strengths, 'speed') ? 'Get Back' : 'Balanced',
      defIntensity: has(weaknesses, 'pass') ? 'Aggressive' : has(strengths, 'pass') ? 'Conservative' : 'Balanced'
    };
    const defense = has(strengths, 'three') ? 'Switch Everything' : has(strengths, 'post') ? '2-3 Zone' : has(weaknesses, 'three') ? 'Drop Coverage' : null;
    const roster = state.players.filter(p => p.teamId === oppId && p.league === 'NBA').sort((a, b) => b.overall - a.overall);
    return {
      next,
      opp,
      strengths,
      weaknesses,
      plan,
      defense,
      keyMen: roster.filter(p => !p.injury).slice(0, 3),
      injured: roster.filter(p => p.injury),
      meetings: resultsFor(state, state.userTeamId).filter(r => r.oppId === oppId)
    };
  }

  function applyOpponentPlan() {
    const state = GM.core.getState();
    const report = opponentReport(state);
    if (!report) return { ok: false, message: 'No opponent report available.' };
    const team = GM.core.getUserTeam();
    if (!team.tactics.short) GM.core.planFor(team.tactics, 1);
    Object.assign(team.tactics.matchPlan, report.plan);
    GM.core.logDecision('training', 'opponent_plan', {});
    GM.core.saveState();
    return { ok: true, message: `Match plan set for ${report.opp.team.short}. Your usual plan comes back afterwards.` };
  }

  Object.assign(GM.sim, { resultsFor, userResults, teamAnalytics, rankOf, opponentReport, applyOpponentPlan });
})(window.GM = window.GM || {});
