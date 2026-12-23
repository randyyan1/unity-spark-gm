(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function simGamePair(homeId, awayId, options = {}) {
    const { isPlayoff = false } = options;
    const { avg } = GM.core;
    const { getTeam, getTeamPlayers, computeTeamChemistry } = GM.core;

    const ht = getTeam(homeId);
    const at = getTeam(awayId);
    const hp = getTeamPlayers(homeId, 'NBA')
      .filter(p => !p.injury)
      .sort((a, b) => b.targetMpg - a.targetMpg || b.overall - a.overall)
      .slice(0, 9);
    const ap = getTeamPlayers(awayId, 'NBA')
      .filter(p => !p.injury)
      .sort((a, b) => b.targetMpg - a.targetMpg || b.overall - a.overall)
      .slice(0, 9);

    const hChem = computeTeamChemistry(ht, hp);
    const aChem = computeTeamChemistry(at, ap);
    const hStrength = avg(hp.map(p => p.overall)) + hChem.courtOvrBonus + 2.5;
    const aStrength = avg(ap.map(p => p.overall)) + aChem.courtOvrBonus;

    const paceFactor = ((ht.tactics?.pace || 100) + (at.tactics?.pace || 100)) / 200;
    let hScore = Math.round(98 * paceFactor + (hStrength - aStrength) * 0.65 + (Math.random() - 0.5) * 18);
    let aScore = Math.round(98 * paceFactor + (aStrength - hStrength) * 0.65 + (Math.random() - 0.5) * 18);
    if (hScore === aScore) hScore += Math.random() > 0.5 ? 2 : -2;
    hScore = Math.max(78, hScore);
    aScore = Math.max(78, aScore);

    if (!isPlayoff) {
      ht.ptsFor += hScore;
      ht.ptsAgainst += aScore;
      at.ptsFor += aScore;
      at.ptsAgainst += hScore;

      // Preserves prototype behavior: NBA and G League tick together until a dedicated G League schedule is added
      if (hScore > aScore) {
        ht.w += 1;
        at.l += 1;
        ht.gw += 1;
        at.gl += 1;
      } else {
        at.w += 1;
        ht.l += 1;
        at.gw += 1;
        at.gl += 1;
      }
    }

    hp.forEach((p, idx) => {
      const share = idx < 5 ? 0.16 : 0.05;
      p.pts += Math.max(1, Math.round(hScore * share * (0.7 + Math.random() * 0.6)));
      p.reb += Math.round((p.buckets.physical / 22) * (idx < 5 ? 1 : 0.4));
      p.ast += Math.round((p.buckets.technical / 28) * (idx < 3 ? 1 : 0.35));
    });

    ap.forEach((p, idx) => {
      const share = idx < 5 ? 0.16 : 0.05;
      p.pts += Math.max(1, Math.round(aScore * share * (0.7 + Math.random() * 0.6)));
      p.reb += Math.round((p.buckets.physical / 22) * (idx < 5 ? 1 : 0.4));
      p.ast += Math.round((p.buckets.technical / 28) * (idx < 3 ? 1 : 0.35));
    });

    return { hScore, aScore };
  }

  GM.sim.simGamePair = simGamePair;
})(window.GM = window.GM || {});
