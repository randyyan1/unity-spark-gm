(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function defaultMinutes(roster) {
    const sorted = [...roster].sort((a, b) => b.targetMpg - a.targetMpg || b.overall - a.overall);
    const mins = {};
    sorted.forEach((p, idx) => {
      if (idx < 5) mins[p.id] = 32;
      else if (idx < 9) mins[p.id] = 20;
      else mins[p.id] = 0;
    });
    return mins;
  }

  function selectRotation(team) {
    const { getTeamPlayers } = GM.core;
    const healthy = getTeamPlayers(team.id, 'NBA').filter(p => !p.injury);
    const plan = team.tactics?.matchPlan || {};
    const assigned = Array.isArray(team.tactics?.rotation) ? team.tactics.rotation : [];
    const minutesById = {};

    if (assigned.length) {
      assigned.forEach(row => {
        minutesById[row.playerId] = Math.max(0, Number(row.minutes) || 0);
      });
    } else {
      Object.assign(minutesById, defaultMinutes(healthy));
    }

    let pool = healthy
      .filter(p => (minutesById[p.id] || 0) > 0)
      .sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0) || b.overall - a.overall);

    if (pool.length < 5) {
      pool = healthy.sort((a, b) => b.overall - a.overall).slice(0, 9);
      Object.assign(minutesById, defaultMinutes(pool));
    }

    if (plan.restStars) {
      pool.slice(0, 2).forEach(p => {
        minutesById[p.id] = Math.min(minutesById[p.id] || 28, 26);
      });
    }

    const used = pool.slice(0, 9);
    used.forEach(p => {
      if (!minutesById[p.id]) minutesById[p.id] = 12;
    });
    return { players: used, minutesById };
  }

  function playerImpact(p, minutes) {
    const fit = (p.fitness == null ? 90 : p.fitness) / 100;
    const formAdj = ((p.form == null ? 74 : p.form) - 74) * 0.12;
    const moraleAdj = ((p.morale == null ? 76 : p.morale) - 76) * 0.06;
    const takeover = GM.core.takeoverOf(p);
    const streak = takeover.active ? takeover.boost : (p.coldStreak || 0) >= 3 ? -1.1 : 0;
    const weight = Math.max(8, minutes || p.targetMpg || 18);
    return {
      rating: ((p.overall || 70) + formAdj + moraleAdj + streak + GM.core.badgeImpact(p)) * (0.8 + 0.2 * fit),
      weight
    };
  }

  function teamStrength(team, rotation) {
    const { computeTeamChemistry, getTeamPlayers } = GM.core;
    const chem = computeTeamChemistry(team, getTeamPlayers(team.id, 'NBA'));
    let weighted = 0;
    let total = 0;
    rotation.players.forEach(p => {
      const impact = playerImpact(p, rotation.minutesById[p.id]);
      weighted += impact.rating * impact.weight;
      total += impact.weight;
    });
    const avgRating = total ? weighted / total : 70;
    const plan = team.tactics?.matchPlan || {};
    let planBonus = 0;
    if (plan.crashBoards === 'Crash') planBonus += 0.6;
    if (plan.defIntensity === 'Aggressive') planBonus += 0.8;
    if (plan.threeVolume === 'High') planBonus += 0.3;
    if (team.tactics?.offense === '5-Out Pace') planBonus += 0.25;
    if (team.tactics?.defense === 'Switch Everything') planBonus += 0.2;
    return avgRating + chem.courtOvrBonus + planBonus;
  }

  function applyBoxScore(players, minutesById, score) {
    players.forEach(p => {
      const mins = minutesById[p.id] || 12;
      const share = Math.max(0.03, mins / 240);
      p.pts += Math.max(1, Math.round(score * share * (0.75 + Math.random() * 0.5)));
      p.reb += Math.round((p.buckets.physical / 22) * (mins / 28));
      p.ast += Math.round((p.buckets.technical / 28) * (mins / 30));
    });
  }

  function buildPlayLog(home, away, hScore, aScore, hRot, aRot) {
    const events = [];
    let hs = 0;
    let as = 0;
    const quarters = [0, 1, 2, 3];
    events.push({ q: 1, clock: '12:00', type: 'tip', text: `${home.short} and ${away.short} tip off.` });

    function pickScorer(rot) {
      const weighted = [];
      rot.players.forEach(p => {
        const w = Math.max(1, Math.round((rot.minutesById[p.id] || 10) / 4));
        for (let i = 0; i < w; i++) weighted.push(p);
      });
      return weighted[Math.floor(Math.random() * weighted.length)] || rot.players[0];
    }

    quarters.forEach(qi => {
      const q = qi + 1;
      const targetH = q === 4 ? hScore : Math.round((hScore / 4) * q);
      const targetA = q === 4 ? aScore : Math.round((aScore / 4) * q);
      let clock = 12 * 60;
      while ((hs < targetH || as < targetA) && clock > 8) {
        clock -= 18 + Math.floor(Math.random() * 16);
        const homeBall = Math.random() < 0.5;
        const scoringHome = hs < targetH && (as >= targetA || homeBall);
        const team = scoringHome ? home : away;
        const rot = scoringHome ? hRot : aRot;
        const shooter = pickScorer(rot);
        if (!shooter) break;
        const three = Math.random() < (team.tactics?.matchPlan?.threeVolume === 'High' ? 0.42 : 0.28);
        const pts = three ? 3 : 2;
        if (scoringHome) hs = Math.min(targetH, hs + pts);
        else as = Math.min(targetA, as + pts);
        const mm = String(Math.max(0, Math.floor(clock / 60))).padStart(2, '0');
        const ss = String(Math.max(0, clock % 60)).padStart(2, '0');
        events.push({
          q,
          clock: `${mm}:${ss}`,
          type: 'score',
          teamId: team.id,
          playerId: shooter.id,
          pts,
          hScore: hs,
          aScore: as,
          text: `${shooter.name} ${three ? 'hits a three' : 'scores'} (${team.short}). ${home.short} ${hs}-${as} ${away.short}`
        });
      }
      if (q < 4) {
        const bench = (hRot.players[5] || aRot.players[5]);
        if (bench) {
          events.push({
            q,
            clock: '00:00',
            type: 'sub',
            playerId: bench.id,
            text: `End of Q${q}. Bench unit checks in, including ${bench.name}.`
          });
        }
      }
    });

    hs = hScore;
    as = aScore;
    events.push({
      q: 4,
      clock: '00:00',
      type: 'final',
      hScore,
      aScore,
      text: `Final: ${home.short} ${hScore} – ${aScore} ${away.short}`
    });
    return events;
  }

  function simGamePair(homeId, awayId, options = {}) {
    const { isPlayoff = false, logPlay = false } = options;
    const { getTeam } = GM.core;

    const ht = getTeam(homeId);
    const at = getTeam(awayId);
    const hRot = selectRotation(ht);
    const aRot = selectRotation(at);
    const hStrength = teamStrength(ht, hRot) + 2.5;
    const aStrength = teamStrength(at, aRot);

    const paceFactor = ((ht.tactics?.pace || 100) + (at.tactics?.pace || 100)) / 200;
    const threeSwing = ((ht.tactics?.matchPlan?.threeVolume === 'High' ? 4 : 0) + (at.tactics?.matchPlan?.threeVolume === 'High' ? 4 : 0));
    let hScore = Math.round(98 * paceFactor + (hStrength - aStrength) * 0.65 + (Math.random() - 0.5) * (18 + threeSwing));
    let aScore = Math.round(98 * paceFactor + (aStrength - hStrength) * 0.65 + (Math.random() - 0.5) * (18 + threeSwing));
    if (ht.tactics?.matchPlan?.defIntensity === 'Aggressive') aScore -= 2;
    if (at.tactics?.matchPlan?.defIntensity === 'Aggressive') hScore -= 2;
    if (hScore === aScore) hScore += Math.random() > 0.5 ? 2 : -2;
    hScore = Math.max(78, hScore);
    aScore = Math.max(78, aScore);

    return commitGame({ ht, at, hRot, aRot, hScore, aScore, isPlayoff, logPlay });
  }

  /** Writes one finished game to standings, stats, condition, money, inbox and board. */
  function commitGame({ ht, at, hRot, aRot, hScore, aScore, isPlayoff = false, logPlay = false, live = null }) {
    const { getState } = GM.core;
    const homeId = ht.id;
    const awayId = at.id;

    if (!isPlayoff) {
      ht.ptsFor += hScore;
      ht.ptsAgainst += aScore;
      at.ptsFor += aScore;
      at.ptsAgainst += hScore;

      if (hScore > aScore) {
        ht.w += 1;
        at.l += 1;
        ht.gw += 1;
        at.gl += 1;
      } else {
        at.w += 1;
        ht.l += 1;
        at.gw += 1;
        ht.gl += 1;
      }
    }

    if (live) {
      [...hRot.players, ...aRot.players].forEach(p => {
        const line = live.box[p.id];
        if (!line) return;
        p.pts += line.pts;
        p.reb += line.oreb + line.dreb;
        p.ast += line.ast;
      });
    } else {
      applyBoxScore(hRot.players, hRot.minutesById, hScore);
      applyBoxScore(aRot.players, aRot.minutesById, aScore);
    }

    if (GM.sim.applyPostGameCondition) {
      GM.sim.applyPostGameCondition(ht, hRot.players, hRot.minutesById, hScore > aScore, hScore);
      GM.sim.applyPostGameCondition(at, aRot.players, aRot.minutesById, aScore > hScore, aScore);
    }
    if (GM.sim.applyGameFinance) {
      GM.sim.applyGameFinance(ht, { home: true, won: hScore > aScore });
      GM.sim.applyGameFinance(at, { home: false, won: aScore > hScore });
    }

    const result = {
      homeId,
      awayId,
      hScore,
      aScore,
      homePlayers: hRot.players.map(p => p.id),
      awayPlayers: aRot.players.map(p => p.id)
    };

    const state = getState();
    const involvesUser = homeId === state.userTeamId || awayId === state.userTeamId;
    if (involvesUser || logPlay) {
      result.events = live ? live.events : buildPlayLog(ht, at, hScore, aScore, hRot, aRot);
      if (live) Object.assign(result, { decisions: live.decisions, coach: live.coach, quarters: live.quarters });
      state.lastMatch = result;
      if (GM.core.pushInbox) {
        const userHome = homeId === state.userTeamId;
        const won = userHome ? hScore > aScore : aScore > hScore;
        GM.core.pushInbox({
          category: 'result',
          title: `${won ? 'Win' : 'Loss'}: ${ht.short} ${hScore} – ${aScore} ${at.short}`,
          body: live ? live.summary : `${ht.name} ${hScore}, ${at.name} ${aScore}. Rotation and match plan were applied.`,
          entityType: 'team',
          entityId: state.userTeamId
        });
      }
      if (GM.sim.reviewBoard) {
        GM.sim.reviewBoard(state, {
          won: homeId === state.userTeamId ? hScore > aScore : aScore > hScore,
          hScore,
          aScore
        });
      }
    }

    return result;
  }

  /** Records a game the user coached. Minutes, points and morale come from what happened on the floor. */
  function commitLiveGame(live, { isPlayoff = false } = {}) {
    const { getTeam, findPlayerById, clamp } = GM.core;
    const rotationFor = teamId => {
      const players = Object.keys(live.box)
        .filter(id => live.box[id].teamId === teamId && live.box[id].min > 0)
        .map(findPlayerById)
        .filter(Boolean);
      const minutesById = {};
      players.forEach(p => { minutesById[p.id] = Math.max(1, Math.round(live.box[p.id].min)); });
      return { players, minutesById };
    };
    const result = commitGame({
      ht: getTeam(live.homeId),
      at: getTeam(live.awayId),
      hRot: rotationFor(live.homeId),
      aRot: rotationFor(live.awayId),
      hScore: live.hScore,
      aScore: live.aScore,
      isPlayoff,
      live
    });
    Object.entries(live.moraleDelta || {}).forEach(([id, delta]) => {
      const p = findPlayerById(id);
      if (p) p.morale = clamp((p.morale || 76) + delta, 1, 100);
    });
    return result;
  }

  Object.assign(GM.sim, {
    simGamePair,
    commitLiveGame,
    teamStrength,
    selectRotation,
    defaultMinutes
  });
})(window.GM = window.GM || {});
