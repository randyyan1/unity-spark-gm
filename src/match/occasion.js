(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * What kind of night a game is, for the crowd in the Unity arena (unity/Assets/Match/Show/Crowd.cs reads it as
   * spec.occasion). A Tuesday in January, opening night, a rivalry, or the playoffs with a shirt and a towel on every seat.
   */

  // Rivalries the whole league knows. Teams that are not in this league are simply never matched.
  const RIVALS = [
    ['BOS', 'LAL'], ['BOS', 'NYK'], ['BOS', 'PHI'], ['BOS', 'MIA'], ['LAL', 'LAC'], ['NYK', 'BKN'], ['NYK', 'BRK'],
    ['NYK', 'MIA'], ['NYK', 'IND'], ['CHI', 'DET'], ['CHI', 'CLE'], ['GSW', 'CLE'], ['DAL', 'SAS'], ['HOU', 'SAS'],
    ['LAL', 'SAS'], ['LAL', 'DEN'], ['PHX', 'LAL'], ['DEN', 'MIN'], ['MIL', 'BOS'], ['OKC', 'DAL'], ['MEM', 'GSW']
  ];
  const isRival = (a, b) => RIVALS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

  const nickname = team => String(team?.name || '').trim().split(' ').pop();

  /** Home games played before tonight, and the run of wins (positive) or losses (negative) the team is on. */
  function form(state, teamId) {
    const rounds = Array.isArray(state?.schedule) ? state.schedule : [];
    let homeGames = 0;
    let streak = 0;
    [...rounds].sort((a, b) => (a.round || 0) - (b.round || 0)).forEach(r => (r.games || []).forEach(g => {
      if (!g.played || (g.homeId !== teamId && g.awayId !== teamId)) return;
      if (g.homeId === teamId) homeGames++;
      const won = g.homeId === teamId ? g.hScore > g.aScore : g.aScore > g.hScore;
      streak = won ? (streak > 0 ? streak + 1 : 1) : (streak < 0 ? streak - 1 : -1);
    }));
    return { homeGames, streak };
  }

  /** Home players who could make history tonight, from whatever career records the save keeps. */
  function watchList(teamId) {
    const players = GM.core.getTeamPlayers ? GM.core.getTeamPlayers(teamId, 'NBA') : [];
    const team = GM.core.getTeam(teamId) || {};
    const record = team.records?.points || 0;
    return players
      .filter(p => p.careerHigh || p.careerPoints || record)
      .map(p => {
        const careerPoints = p.careerPoints || 0;
        const next = careerPoints > 0 ? Math.ceil((careerPoints + 1) / 5000) * 5000 : 0;
        return {
          playerId: p.id,
          careerHigh: p.careerHigh || 0,
          teamRecord: record,
          careerPoints,
          milestone: next && next - careerPoints <= 60 ? next : 0
        };
      })
      .filter(w => w.careerHigh || w.teamRecord || w.milestone);
  }

  function occasionFor(fixture = {}) {
    const { homeId, awayId } = fixture;
    const state = GM.core.getState ? GM.core.getState() : null;
    const home = GM.core.getTeam(homeId);
    const away = GM.core.getTeam(awayId);
    const [primary, secondary] = (GM.data.TEAM_COLORS || {})[homeId] || ['#1f5fae', '#ffffff'];
    const { homeGames, streak } = form(state, homeId);
    const rivalry = isRival(homeId, awayId);
    const night = {
      kind: 'regular',
      round: '',
      game: 0,
      homeWins: 0,
      awayWins: 0,
      rivalry,
      rival: rivalry ? nickname(away).toUpperCase() : '',
      homeStreak: streak,
      capacity: 19000,
      giveaway: '',
      towel: '',
      chant: `LET'S GO ${nickname(home).toUpperCase()}`,
      watch: watchList(homeId)
    };
    const series = fixture.series;
    if (series?.playIn || /play-?in/i.test(fixture.label || '')) {
      // One game, win or go home.
      night.kind = 'playin';
      night.round = 'Play-in';
      night.giveaway = primary;
      night.towel = secondary;
    } else if (fixture.isPlayoff && series) {
      const homeIsA = series.a === homeId;
      const round = String(fixture.label || '').split(',')[0] || state?.playoffs?.name || '';
      night.kind = /^NBA Finals/i.test(round) ? 'finals' : 'playoffs';
      night.round = round;
      night.homeWins = homeIsA ? series.aw || 0 : series.bw || 0;
      night.awayWins = homeIsA ? series.bw || 0 : series.aw || 0;
      night.game = night.homeWins + night.awayWins + 1;
      // A shirt and a towel on every seat; buildings switch colours from game to game.
      night.giveaway = night.game % 2 === 1 ? primary : secondary;
      night.towel = night.game % 2 === 1 ? secondary : primary;
    } else if (homeGames === 0 && (state?.phaseIndex == null || state.phaseIndex <= 3)) {
      night.kind = 'opener';
      night.giveaway = primary;
    }
    return night;
  }

  Object.assign(GM.match, { occasionFor, isRival });
})(window.GM = window.GM || {});
