(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const { exp, random, round, sqrt, log, cos, PI } = Math;
  const gauss = () => sqrt(-2 * log(1 - random())) * cos(2 * PI * random());

  // Badges that add to a stat. Whole categories count for points, single badges for the rest.
  const POINT_CATS = ['Shooting', 'Finishing'];
  const REBOUND_BADGES = ['rebound_chaser', 'putback_boss'];
  const ASSIST_BADGES = ['dime_dropper', 'floor_general'];

  function badgeLift(p, counts) {
    const def = GM.core.badgeDef || (id => GM.data.BADGE_CATALOG.find(b => b.id === id));
    const tiers = (p.badges || []).reduce((sum, b) => sum + (counts(b.id, def(b.id)?.cat) ? b.tier || 0 : 0), 0);
    return 1 + tiers * 0.03;
  }

  // A young player with a lot left to give already does more with his minutes than his rating says, on both ends.
  // That makes his numbers a better clue to his potential than the scouts' label.
  const PROMISE_LIFT = 0.04;

  /** How much of the offense, the glass and the passing runs through a player for each minute on the floor. */
  function usageOf(p, isBench = false, min = 20, instr = null) {
    const a = GM.core.attributesFor(p);
    // Nobody scores in five ways, so a scorer is judged on the three things they do best.
    const scoring = [a.three, a.mid, a.close, a.layup, a.dunk].sort((x, y) => y - x).slice(0, 3);
    const scoreAvg = GM.core.avg(scoring);
    const skill = scoreAvg * 0.45 + (p.overall || 70) * 0.55;
    const lift = 1 + GM.potential.promise(p) * PROMISE_LIFT;
    // Sixth-man / bench creators carry a higher usage share against second units when playing real minutes.
    const benchRole = p.squadRole === 'sixth' || p.squadRole === 'star' || p.squadRole === 'starter';
    const benchBoost = isBench && min >= 18 && (scoreAvg >= 78 || benchRole)
      ? 1 + GM.core.clamp((scoreAvg - 72) * 0.015 + (benchRole ? 0.14 : 0.04), 0.08, 0.34)
      : 1;
    // Individual player directives from Tactics
    const rebDir = (instr?.offBoards === 'crash' ? 1.12 : instr?.offBoards === 'get_back' ? 0.94 : 1)
      * (instr?.defBoards === 'box_out' ? 1.12 : instr?.defBoards === 'leak_out' ? 0.90 : 1);
    return {
      a,
      lift,
      instr,
      pts: lift * benchBoost * exp((skill - 80) / 14.5) * (1 + Math.max(0, (p.overall || 0) - 86) * 0.014) * badgeLift(p, (id, cat) => POINT_CATS.includes(cat)),
      reb: lift * rebDir * exp((a.orb * 0.3 + a.drb * 0.7 - 74) / 20) * badgeLift(p, id => REBOUND_BADGES.includes(id)),
      ast: lift * exp((a.pass * 0.5 + a.vision * 0.5 - 74) / 13.5) * badgeLift(p, id => ASSIST_BADGES.includes(id))
    };
  }

  /** Splits a team total into whole numbers that add up to it. */
  function split(total, weights) {
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const exact = weights.map(w => (w / sum) * total);
    const out = exact.map(Math.floor);
    const left = total - out.reduce((a, b) => a + b, 0);
    exact.map((v, i) => [v - out[i], i]).sort((x, y) => y[0] - x[0]).slice(0, left).forEach(([, i]) => { out[i] += 1; });
    return out;
  }

  /** Even on a poor team the ball has to be shared, so extreme per-minute loads taper smoothly above team average. */
  function capLoad(usage, mins) {
    const totalMin = mins.reduce((a, b) => a + b, 0) || 1;
    const taper = (key, threshold, slope) => {
      const mean = usage.reduce((sum, u, i) => sum + u[key] * mins[i], 0) / totalMin || 1;
      usage.forEach(u => {
        const load = u[key] / mean;
        u[key] = load <= threshold ? load : threshold + (load - threshold) * slope;
      });
    };
    taper('pts', 1.55, 0.30);
    taper('reb', 1.85, 0.35);
    taper('ast', 2.1, 0.35);
  }

  /** A whole number that averages `mean` over many games. */
  function chanceCount(mean) {
    let n = 0;
    const floor = exp(-mean);
    for (let left = random(); left > floor && n < 12; left *= random()) n += 1;
    return n;
  }

  /** Steals, blocks and threes on a normal night. Threes are part of the points already scored. */
  function sideMeans(a, min, pts, lift = 1, instr = null) {
    const threeMod = instr?.attackStyle === 'spot_up' || instr?.postScreen === 'pop' ? 1.24 : instr?.attackStyle === 'rim' || instr?.postScreen === 'post' ? 0.76 : 1;
    const stlNav = instr?.screenNav === 'over' ? 1.06 : instr?.screenNav === 'switch' ? 1.03 : 1;
    const blkNav = instr?.screenNav === 'switch' ? 1.05 : instr?.screenNav === 'under' ? 1.06 : 1;
    const stlMod = (instr?.onBall === 'pressure' ? 1.24 : instr?.onBall === 'cushion' ? 0.85 : 1) * stlNav;
    const blkMod = (instr?.helpDef === 'roam' ? 1.24 : instr?.helpDef === 'stay_home' ? 0.85 : 1) * blkNav;
    const deep = GM.core.clamp((0.34 + (a.three - 78) * 0.016) * threeMod, 0.02, 0.55);
    return {
      stl: lift * stlMod * min * 0.026 * exp((a.steal - 76) / 25),
      blk: lift * blkMod * min * 0.0105 * exp((a.block - 72) / 14),
      tpm: (pts * deep) / 3
    };
  }

  /** One night of them. `lean` is how much more or less of each the coach asked for. */
  function sideStats(u, min, pts, lean = {}) {
    const mean = sideMeans(u.a, min, pts, u.lift, u.instr);
    const roll = key => chanceCount(mean[key] * (lean[key] || 1));
    return { stl: roll('stl'), blk: roll('blk'), tpm: Math.min(Math.floor(pts / 3), roll('tpm')) };
  }

  /** How much of the night runs through each player, by his ratings and everything the coach set except stat targets. */
  function loadsOf({ players, minutesById }) {
    const mins = players.map(p => minutesById[p.id] || 12);
    const team = players[0]?.teamId ? GM.core.getTeam(players[0].teamId) : null;
    const starterIds = new Set(team && GM.core.startingFive ? GM.core.startingFive(team, { players, minutesById }).map(p => p.id) : players.slice(0, 5).map(p => p.id));
    const dirs = team?.tactics?.playerInstructions || {};
    const state = GM.core.getState ? GM.core.getState() : null;
    const userTeam = state && state.userTeamId && team && team.id !== state.userTeamId ? GM.core.getTeam(state.userTeamId) : null;
    const oppMap = userTeam?.tactics?.oppMatchups || {};
    const usage = players.map((p, i) => {
      const u = usageOf(p, !starterIds.has(p.id), mins[i], dirs[p.id]);
      const mu = oppMap[p.id];
      if (mu && mu.coverage && mu.coverage !== 'standard') {
        const def = mu.defenderId ? GM.core.findPlayerById(mu.defenderId) : null;
        const stopper = def && (def.overall >= 82 || (GM.core.attributesFor(def).pdef || 75) >= 82);
        if (mu.coverage === 'lockdown') u.pts *= stopper ? 0.80 : 0.87;
        else if (mu.coverage === 'double') { u.pts *= 0.78; u.ast *= 1.18; }
        else if (mu.coverage === 'force_weak') u.pts *= 0.90;
        else if (mu.coverage === 'under') u.instr = { ...(u.instr || {}), attackStyle: 'rim' };
      }
      return u;
    });
    capLoad(usage, mins);
    // Stars, a post set, and a slow pace keep more of the shots with the best scorers.
    if (team && GM.core.habitsOf) {
      const habits = GM.core.habitsOf(team.tactics || {});
      const offense = team.tactics?.offense || '';
      const pace = team.tactics?.pace || 100;
      const shotPull = (habits.star > 0 ? 1.16 : 1)
        * (offense === 'Triangle Split' || offense === 'Pick & Roll Spread' ? 1.06 : 1)
        * (pace <= 96 ? 1.05 : 1);
      const totalMin = mins.reduce((a, b) => a + b, 0) || 1;
      const meanPts = usage.reduce((sum, u, i) => sum + u.pts * mins[i], 0) / totalMin || 1;
      usage.forEach(u => {
        if (shotPull !== 1) u.pts = meanPts * (1 + (u.pts / meanPts - 1) * shotPull);
        if (habits.ball) {
          const passing = ((u.a.pass || 70) + (u.a.vision || 70)) / 2;
          u.ast *= 1 + habits.ball * GM.core.clamp((passing - 76) * 0.012, -0.12, 0.2);
        }
      });
    }
    // The coach's order is applied after the load is shared, so a chosen option is not flattened back toward the ratings.
    const beforeOrder = usage.map(u => u.pts);
    usage.forEach((u, i) => {
      const lean = GM.core.usageLean ? GM.core.usageLean(team, players[i].id) : { pts: 1, ast: 1 };
      u.pts *= lean.pts;
      u.ast *= lean.ast;
    });
    // When the first option is already one of the club's best, lifting him must not take the rest of the rotation's night.
    // A clearly lesser player named first still gets the shots the coach asked for.
    const orderNow = team && GM.core.offenseOrder ? GM.core.offenseOrder(team) : null;
    const leadId = orderNow && GM.core.firstOption ? GM.core.firstOption(orderNow) : '';
    const lead = leadId && GM.core.findPlayerById ? GM.core.findPlayerById(leadId) : null;
    const clubBest = team ? Math.max(0, ...GM.core.getTeamPlayers(team.id, 'NBA').map(p => p.overall || 0)) : 0;
    if (team && GM.core.shotRole && orderNow?.set && lead && (clubBest - (lead.overall || 0)) <= 3) {
      const rest = players.map((p, i) => (GM.core.shotRole(team, p.id) === 'finisher' ? i : -1)).filter(i => i >= 0);
      const weight = ptsAt => rest.reduce((sum, i) => sum + ptsAt(i) * mins[i], 0);
      const totalBefore = beforeOrder.reduce((sum, pts, i) => sum + pts * mins[i], 0) || 1;
      const restBefore = weight(i => beforeOrder[i]);
      const totalAfter = usage.reduce((sum, u, i) => sum + u.pts * mins[i], 0) || 1;
      const restAfter = weight(i => usage[i].pts);
      const want = (restBefore / totalBefore) * 0.98;
      const have = restAfter / totalAfter;
      if (restAfter > 0 && have < want) {
        const topAfter = totalAfter - restAfter;
        const scale = (want * topAfter) / (restAfter * (1 - want));
        rest.forEach(i => { usage[i].pts *= scale; });
      }
    }
    // Everyone, a fast set, and a running pace share the night across the starting five.
    if (team && GM.core.habitsOf) {
      const habits = GM.core.habitsOf(team.tactics || {});
      const offense = team.tactics?.offense || '';
      const pace = team.tactics?.pace || 100;
      const starterShare = (habits.star < 0 ? 0.42 : 1)
        * (offense === '5-Out Pace' ? 0.78 : offense === 'Motion 2K' ? 0.92 : 1)
        * (pace >= 105 ? 0.84 : 1);
      if (starterShare < 1) {
        const idx = players.map((p, i) => (starterIds.has(p.id) ? i : -1)).filter(i => i >= 0);
        const starterMin = idx.reduce((sum, i) => sum + mins[i], 0) || 1;
        const mean = idx.reduce((sum, i) => sum + usage[i].pts * mins[i], 0) / starterMin || 1;
        idx.forEach(i => { usage[i].pts = mean * (1 + (usage[i].pts / mean - 1) * starterShare); });
      }
    }
    return { team, mins, usage };
  }

  const REBOUNDS = 43;
  const ASSISTS = 0.24; // of the points

  /** What each player gives on a normal night under this plan, before stat targets. */
  function expectedLines(rotation, score) {
    const { mins, usage } = loadsOf(rotation);
    const total = key => usage.reduce((sum, u, i) => sum + u[key] * mins[i], 0) || 1;
    const all = { pts: score / total('pts'), reb: REBOUNDS / total('reb'), ast: (score * ASSISTS) / total('ast') };
    return Object.fromEntries(rotation.players.map((p, i) => {
      const u = usage[i];
      const pts = u.pts * mins[i] * all.pts;
      return [p.id, { pts, reb: u.reb * mins[i] * all.reb, ast: u.ast * mins[i] * all.ast, ...sideMeans(u.a, mins[i], pts, u.lift, u.instr) }];
    }));
  }

  /** One team's lines for a simulated game, keyed by player id. Points always add up to the score. */
  function simBoxScore(rotation, score) {
    const { players } = rotation;
    const { team, mins, usage } = loadsOf(rotation);
    // What the coach told each player to go for moves the shares; what one takes, the others give up.
    const leans = team && GM.core.targetLean ? GM.core.targetLean(team, rotation) : {};
    usage.forEach((u, i) => ['pts', 'reb', 'ast'].forEach(key => { u[key] *= leans[players[i].id]?.[key] || 1; }));
    const lines = {};
    const share = (key, total, swing) => split(total, usage.map((u, i) => u[key] * mins[i] * Math.max(0.15, 1 + gauss() * swing)));
    // The player the offense is built around has the odd night nobody forgets. Otherwise it is the best player on the floor.
    const order = team && GM.core.offenseOrder ? GM.core.offenseOrder(team) : null;
    const chosen = order && (order.builtAround || order.first);
    const picked = chosen ? players.findIndex(p => p.id === chosen) : -1;
    const star = picked >= 0 ? picked : players.reduce((best, p, i) => ((p.overall || 0) > (players[best].overall || 0) ? i : best), 0);
    const ovr = players[star].overall || 0;
    const monster = ovr >= 85 && random() < (ovr - 82) * 0.0016 + (ovr >= 92 ? 0.004 : 0) ? (random() < 0.12 ? 8.5 : 4.8) : 0;
    const weights = usage.map((u, i) => u.pts * mins[i] * Math.max(0.15, 1 + gauss() * (i === star ? 0.16 : 0.3)) * (i === star && monster ? monster : 1));
    const pts = split(score, weights);
    const reb = share('reb', round(REBOUNDS + gauss() * 5), 0.32);
    const ast = share('ast', round(score * ASSISTS + gauss() * 3.2), 0.35);
    // Stars sometimes fill every column: pull a few boards and dimes toward the best all-round player.
    const star3 = players.reduce((best, p, i) => {
      const f = usage[i].reb * pts[i] * mins[i];
      return f > best.f ? { i, f } : best;
    }, { i: -1, f: 0 }).i;
    // A big night can fill the glass. Assists stay with whoever is setting up the shots.
    if (star3 >= 0 && pts[star3] >= 10 && random() < 0.16 + (players[star3].overall - 75) * 0.006) {
      for (let guard = 0; reb[star3] < 10 && guard < 6; guard++) {
        const from = reb.reduce((b, v, i) => (i !== star3 && v > (reb[b] || 0) ? i : b), star3 === 0 ? 1 : 0);
        if (from === star3 || reb[from] < 2) break;
        reb[from] -= 1;
        reb[star3] += 1;
      }
    }
    const load = usage.reduce((sum, u, i) => sum + u.pts * mins[i], 0) || 1;
    players.forEach((p, i) => {
      lines[p.id] = { min: mins[i], pts: pts[i], reb: reb[i], ast: ast[i], ...sideStats(usage[i], mins[i], pts[i], leans[p.id]), expected: (usage[i].pts * mins[i] / load) * score };
    });
    return lines;
  }

  /** The same shape for a game the user coached, taken from what happened on the floor. */
  function liveBoxScore({ players, minutesById }, score, box) {
    const lines = simBoxScore({ players, minutesById }, score);
    players.forEach(p => {
      const b = box[p.id];
      Object.assign(lines[p.id], { min: round(b.min), pts: b.pts, reb: b.oreb + b.dreb, ast: b.ast, stl: b.stl, blk: b.blk, tpm: b.tpm });
    });
    return lines;
  }

  function lineText(line) {
    const { plural } = GM.core;
    const parts = [['pts', 'point'], ['reb', 'rebound'], ['ast', 'assist']]
      .filter(([key]) => key === 'pts' || line[key])
      .map(([key, word]) => plural(line[key], word));
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  }

  /** The best line in a team's box score as [playerId, line]. */
  function topLine(lines) {
    return Object.entries(lines).sort(([, a], [, b]) => b.pts + b.reb * 0.8 + b.ast * 1.1 - a.pts - a.reb * 0.8 - a.ast * 1.1)[0];
  }

  Object.assign(GM.sim, { gauss, chanceCount, expectedLines, simBoxScore, liveBoxScore, topLine, lineText });
})(window.GM = window.GM || {});
