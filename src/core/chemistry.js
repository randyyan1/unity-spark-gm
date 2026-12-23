(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  function computeTeamChemistry(team, roster = null) {
    const { avg, clamp, getTeamPlayers } = GM.core;
    const list = roster || getTeamPlayers(team.id, 'NBA');
    const avgMorale = avg(list.map(p => p.morale || 75));
    const coachBonus = ((team.staff?.headCoach?.rating || 78) - 75) * 0.4;
    const chemistry = Math.round(clamp(avgMorale * 0.85 + coachBonus + 8, 45, 99));
    const courtOvrBonus = Number(((chemistry - 75) * 0.14).toFixed(1));
    const devSpeedMult = Number((0.8 + (chemistry / 100) * 0.5).toFixed(2));
    return { chemistry, courtOvrBonus, devSpeedMult };
  }

  GM.core.computeTeamChemistry = computeTeamChemistry;
})(window.GM = window.GM || {});
