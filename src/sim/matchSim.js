(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const AVERAGE_SCORE = 112;
  const POINTS_PER_RATING = 0.55;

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

  /** The shared three-volume row for this club's match plan. Crash and intensity still score through planPoints. */
  function tacticPlan(team) {
    return GM.data.tacticRule('threeVolume', team.tactics?.matchPlan?.threeVolume);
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

    const rested = plan.restStars ? pool.slice(0, 2).map(p => p.id) : [];
    rested.forEach(id => { minutesById[id] = Math.min(minutesById[id], 26); });

    // Those who are fit share the minutes of those who are not.
    const played = Object.fromEntries(pool.map(p => [p.id, minutesById[p.id]]));
    return { players: pool, minutesById: GM.core.shareOut(played, rested) };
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
      weighted += (impact.rating + GM.core.effectFor(team, p)) * impact.weight;
      total += impact.weight;
    });
    const avgRating = total ? weighted / total : 70;
    return avgRating + chem.courtOvrBonus;
  }

  /** Playoff numbers are kept apart, so they never change a player's season averages. */
  function applyBoxScore(players, lines, isPlayoff) {
    players.forEach(p => {
      const line = lines[p.id];
      if (!line) return;
      p.gameHighs = p.gameHighs || { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 };
      if (!isPlayoff) p.seasonHighs = p.seasonHighs || { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 };
      ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm'].forEach(key => {
        const val = Number(line[key] || 0);
        if (val > (p.gameHighs[key] || 0)) p.gameHighs[key] = val;
        if (!isPlayoff && val > (p.seasonHighs[key] || 0)) p.seasonHighs[key] = val;
      });
      if (isPlayoff) {
        p.post = p.post || { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 };
        p.post.gp += 1;
        p.post.min += line.min;
      }
      const totals = isPlayoff ? p.post : p;
      ['pts', 'reb', 'ast'].forEach(key => { totals[key] += line[key]; });
      if (isPlayoff) return;
      // Counted apart, with their own number of games, because careers begun earlier have none.
      p.extra = p.extra || { gp: 0, stl: 0, blk: 0, tpm: 0 };
      p.extra.gp += 1;
      ['stl', 'blk', 'tpm'].forEach(key => { p.extra[key] += line[key]; });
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
        const three = Math.random() < tacticPlan(team).rate;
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
    const { isPlayoff = false, playIn = false, logPlay = false } = options;
    const { getTeam } = GM.core;

    const ht = getTeam(homeId);
    const at = getTeam(awayId);
    const hRot = selectRotation(ht);
    const aRot = selectRotation(at);
    const hStrength = teamStrength(ht, hRot) + 2.5;
    const aStrength = teamStrength(at, aRot);

    const paceFactor = ((ht.tactics?.pace || 100) + (at.tactics?.pace || 100)) / 200;
    // A night's shooting moves a score by about nine points either way, more when teams live on threes.
    const threes = [ht, at].reduce((n, t) => n + tacticPlan(t).extraVariance, 0);
    const edge = (hStrength - aStrength) * POINTS_PER_RATING;
    // What each bench gets out of its plan: the right sets for the squad, the right answer to the other side, and players who know it.
    const [hPlan, aPlan] = GM.core.planPoints(ht, at, hRot, aRot);
    let hScore = Math.round(AVERAGE_SCORE * paceFactor + edge + hPlan + GM.sim.gauss() * (9 + threes));
    let aScore = Math.round(AVERAGE_SCORE * paceFactor - edge + aPlan + GM.sim.gauss() * (9 + threes));
    if (hScore === aScore) hScore += Math.random() > 0.5 ? 2 : -2;
    hScore = Math.max(80, hScore);
    aScore = Math.max(80, aScore);

    return commitGame({ ht, at, hRot, aRot, hScore, aScore, isPlayoff, playIn, logPlay });
  }

  /** Writes one finished game to standings, stats, condition, money, inbox and board. */
  function commitGame({ ht, at, hRot, aRot, hScore, aScore, isPlayoff = false, playIn = false, logPlay = false, live = null }) {
    const { getState } = GM.core;
    const homeId = ht.id;
    const awayId = at.id;
    // Learned from first, while the records and form are still what they were at tip-off.
    GM.neural.learnMatch(GM.neural.matchFeatures(ht, at, hRot, aRot), hScore > aScore);
    if (!live) GM.moves.practise([...hRot.players, ...aRot.players]);

    if (!isPlayoff) {
      ht.ptsFor += hScore;
      ht.ptsAgainst += aScore;
      at.ptsFor += aScore;
      at.ptsAgainst += hScore;

      if (hScore > aScore) {
        ht.w += 1;
        at.l += 1;
      } else {
        at.w += 1;
        ht.l += 1;
      }
    }

    const hLines = live ? GM.sim.liveBoxScore(hRot, hScore, live.box) : GM.sim.simBoxScore(hRot, hScore);
    const aLines = live ? GM.sim.liveBoxScore(aRot, aScore, live.box) : GM.sim.simBoxScore(aRot, aScore);
    // The play-in belongs to neither the season nor the playoffs, so it counts towards no averages.
    if (!playIn) {
      applyBoxScore(hRot.players, hLines, isPlayoff);
      applyBoxScore(aRot.players, aLines, isPlayoff);
      if (GM.core.recordPositionMinutes) {
        GM.core.recordPositionMinutes(ht, hRot.players, hRot.minutesById);
        GM.core.recordPositionMinutes(at, aRot.players, aRot.minutesById);
      }
    }

    GM.core.planPlayed(ht.tactics);
    GM.core.planPlayed(at.tactics);
    GM.core.gameTeaches(hRot, ht);
    GM.core.gameTeaches(aRot, at);
    if (GM.sim.applyPostGameCondition) {
      GM.sim.applyPostGameCondition(ht, hRot.players, hRot.minutesById, hScore > aScore, hLines);
      GM.sim.applyPostGameCondition(at, aRot.players, aRot.minutesById, aScore > hScore, aLines);
    }
    if (GM.sim.applyGameFinance) {
      GM.sim.applyGameFinance(ht, { home: true, won: hScore > aScore });
      GM.sim.applyGameFinance(at, { home: false, won: aScore > hScore });
    }

    const result = {
      season: getState().season,
      day: getState().dayOfYear,
      homeId,
      awayId,
      hScore,
      aScore,
      homePlayers: hRot.players.map(p => p.id),
      awayPlayers: aRot.players.map(p => p.id)
    };

    const state = getState();
    const involvesUser = homeId === state.userTeamId || awayId === state.userTeamId;
    if (involvesUser) {
      result.book = {
        home: GM.sim.writeSide(hRot.players, hLines, live?.box),
        away: GM.sim.writeSide(aRot.players, aLines, live?.box),
        ...(live?.quarters ? { q: live.quarters } : {})
      };
    }
    if (involvesUser || logPlay) {
      result.events = live ? live.events : buildPlayLog(ht, at, hScore, aScore, hRot, aRot);
      if (live) Object.assign(result, { decisions: live.decisions, coach: live.coach, quarters: live.quarters });
      state.lastMatch = result;
      if (GM.core.pushInbox) {
        const userHome = homeId === state.userTeamId;
        const won = userHome ? hScore > aScore : aScore > hScore;
        const [bestId, best] = GM.sim.topLine(userHome ? hLines : aLines) || [];
        const [rivalId, rival] = GM.sim.topLine(userHome ? aLines : hLines) || [];
        const margin = Math.abs(hScore - aScore);
        const feel = margin <= 4 ? 'It went down to the last shots.' : margin >= 20 ? (won ? 'It was never close.' : 'It got away early.') : '';
        GM.core.pushInbox({
          category: 'result',
          title: `${won ? 'Win' : 'Loss'}: ${ht.short} ${hScore} – ${aScore} ${at.short}`,
          body: live ? live.summary : [
            best && `${GM.core.findPlayerById(bestId).name} ${won ? 'led the way with' : 'had'} ${GM.sim.lineText(best)}${won ? '' : ', and it was not enough'}.`,
            rival && `${GM.core.findPlayerById(rivalId).name} had ${rival.pts} for the ${userHome ? at.name : ht.name}.`,
            feel
          ].filter(Boolean).join(' '),
          entityType: 'team',
          entityId: state.userTeamId
        });
      }
      if (GM.sim.reviewBoard) {
        const userHome = homeId === state.userTeamId;
        GM.fans.game(state, {
          won: userHome ? hScore > aScore : aScore > hScore,
          us: userHome ? hScore : aScore,
          them: userHome ? aScore : hScore,
          home: userHome,
          opp: userHome ? at : ht,
          isPlayoff: isPlayoff && !playIn,
          lines: userHome ? hLines : aLines,
          oppLines: userHome ? aLines : hLines
        });
        GM.sim.reviewBoard(state, {
          won: userHome ? hScore > aScore : aScore > hScore,
          hScore,
          aScore,
          // What the press room needs to ask about this game, not a template.
          userHome,
          oppId: userHome ? awayId : homeId,
          isPlayoff,
          coached: !!live,
          lines: userHome ? hLines : aLines,
          oppLines: userHome ? aLines : hLines,
          ...(live ? { box: live.box, quarters: live.quarters, taught: live.taught, plan: live.plan } : {})
        });
      }
    }

    return result;
  }

  /** Records a game the user coached. Minutes, points and morale come from what happened on the floor. */
  function commitLiveGame(live, { isPlayoff = false, playIn = false } = {}) {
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
      playIn,
      live
    });
    GM.moves.learnGame(live.moves);
    Object.entries(live.moraleDelta || {}).forEach(([id, delta]) => {
      const p = findPlayerById(id);
      if (p) p.morale = clamp((p.morale || 76) + delta, 1, 100);
    });
    // What was cleared up in timeouts stays with them.
    Object.entries(live.taught || {}).forEach(([id, lesson]) => {
      const p = findPlayerById(id);
      if (!p) return;
      GM.core.learnVision(p, lesson.vision);
      p.lessons = { ...p.lessons };
      lesson.topics.forEach(({ topic, answer }) => {
        const had = p.lessons[topic];
        p.lessons[topic] = { answer, times: had && had.answer === answer ? had.times + 1 : 1 };
      });
    });
    settleTalks(live);
    return result;
  }

  /** What the coach said afterwards carries into the next day, and the same speech twice running falls flat. */
  function settleTalks(live) {
    const state = GM.core.getState();
    const talks = live.talks || [];
    state.lastTalks = { ...state.lastTalks, ...Object.fromEntries(talks.filter(t => t.step === 'open').map(t => [t.moment, t.id])) };
    const next = talks.find(t => t.next);
    if (!next) return;
    GM.core.getTeamPlayers(state.userTeamId, 'NBA').forEach(p => {
      if (next.next === 'rest') p.fitness = GM.core.clamp((p.fitness || 90) + 4, 40, 100);
      if (next.next === 'film') GM.core.learnVision(p, 0.8);
      if (next.next === 'forward') p.morale = GM.core.clamp((p.morale || 76) + 1, 1, 100);
    });
  }

  Object.assign(GM.sim, {
    simGamePair,
    commitLiveGame,
    teamStrength,
    selectRotation,
    defaultMinutes
  });
})(window.GM = window.GM || {});
