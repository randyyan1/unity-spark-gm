(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  function averageRoleFit(team, roster) {
    const { avg, roleOf, roleFit } = GM.core;
    if (!roleOf || !roster.length) return 75;
    const main = [...roster].sort((a, b) => b.overall - a.overall).slice(0, 8);
    return avg(main.map(p => {
      const role = roleOf(team, p);
      return (roleFit(p, role.on, 'on') + roleFit(p, role.off, 'off')) / 2;
    }));
  }

  function computeTeamChemistry(team, roster = null) {
    const { avg, clamp, getTeamPlayers } = GM.core;
    const list = roster || getTeamPlayers(team.id, 'NBA');
    const avgMorale = avg(list.map(p => p.morale || 75));
    const coachBonus = ((team.staff?.headCoach?.rating || 78) - 75) * 0.4;
    // Dressing room: 60 is neutral for both, so clubs without dynamics data are unaffected.
    const cohesion = team.dynamics ? team.dynamics.cohesion : 60;
    const support = team.dynamics ? team.dynamics.support : 60;
    const roomBonus = (cohesion - 60) * 0.1 + (support - 60) * 0.06;
    const chemistry = Math.round(clamp(avgMorale * 0.85 + coachBonus + 8 + roomBonus, 45, 99));
    // Tactics: how well the squad knows the system and how well the main men suit their roles.
    const familiarity = GM.sim?.familiarityOf ? GM.sim.familiarityOf(team) : 65;
    const roleScore = averageRoleFit(team, list);
    const courtOvrBonus = Number(((chemistry - 75) * 0.14 + (familiarity - 65) * 0.03 + (roleScore - 75) * 0.05).toFixed(1));
    const devSpeedMult = Number((0.8 + (chemistry / 100) * 0.5).toFixed(2));
    return { chemistry, courtOvrBonus, devSpeedMult, familiarity: Math.round(familiarity), roleFit: Math.round(roleScore) };
  }

  GM.core.computeTeamChemistry = computeTeamChemistry;
})(window.GM = window.GM || {});
