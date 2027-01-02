(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * How much tactics are worth. The squad comes first: whether it covers every job and whether the set suits it. Then
   * how well the players know what their coach wants, and between squads of equal strength, which set they run into.
   * unity/Assets/Match/Engine/MatchSim.Plan.cs does the same sum from the same tables, which matchSpec.js sends along.
   */

  const NEEDS = { offense: () => GM.data.OFFENSE_NEEDS, defense: () => GM.data.DEFENSE_NEEDS };
  const POINTS_PER_EDGE = 6.5;
  const CHOICE_POINTS = 1.2;
  const HABIT_POINTS = 0.6;
  const weigh = () => GM.data.PLAN_WEIGHTS;

  function raw(needs, five) {
    let sum = 0;
    Object.entries(needs.team).forEach(([k, w]) => { sum += w * five.reduce((t, r) => t + (r[k] || 70), 0) / five.length; });
    Object.entries(needs.best).forEach(([k, w]) => { sum += w * Math.max(...five.map(r => r[k] || 70)); });
    return sum;
  }

  const bestOf = (state, teamId) => state.players
    .filter(p => p.teamId === teamId && p.league === 'NBA')
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 5)
    .map(p => GM.core.attributesFor(p));

  const meanOf = list => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);

  /** How well a job is done by the players who would do it. */
  function jobScore(job, five) {
    return meanOf(five.map(r => meanOf(job.keys.map(k => r[k] || 70))).sort((a, b) => b - a).slice(0, job.count));
  }

  /** What a five is made for, one way or the other. */
  const lean = (need, five) => {
    if (!need.best) return pull(need, five);
    const scores = five.map(r => meanOf(need.best.map(k => r[k] || 70)));
    return Math.max(...scores) - meanOf(scores);
  };
  const pull = (need, five) => meanOf(five.map(r => meanOf(need.up.map(k => r[k] || 70)) - meanOf(need.down.map(k => r[k] || 70))));

  /** Jobs that fall well short of the rest of the five. Measured against its own level, so a weak squad can be a balanced one. */
  function gapsOf(five, league) {
    const jobs = GM.data.SQUAD_JOBS.map(job => ({ ...job, off: jobScore(job, five) - league.jobs[job.id] }));
    const level = meanOf(jobs.map(j => j.off));
    const short = jobs.map(j => ({ id: j.id, label: j.label, by: Math.max(0, level - j.off - 2) })).filter(j => j.by > 0).sort((a, b) => b.by - a.by);
    return { short, total: short.reduce((s, j) => s + j.by, 0) };
  }

  let centres = null;

  /** How the league's average five scores in every set. Fits are measured against it, so no set is easy for everybody. */
  function planCentres(state = GM.core.getState()) {
    const key = `${state.userTeamId}|${state.season}|${Math.floor((state.gamesPlayed || 0) / 20)}|${state.players.length}`;
    if (centres && centres.key === key) return centres;
    const fives = state.teams.map(t => bestOf(state, t.id)).filter(f => f.length);
    centres = { key };
    Object.keys(NEEDS).forEach(side => {
      centres[side] = Object.fromEntries(Object.entries(NEEDS[side]()).map(([name, needs]) => [name, meanOf(fives.map(f => raw(needs, f)))]));
    });
    centres.jobs = Object.fromEntries(GM.data.SQUAD_JOBS.map(job => [job.id, meanOf(fives.map(f => jobScore(job, f)))]));
    centres.choices = Object.fromEntries(Object.entries(GM.data.CHOICE_NEEDS).map(([key, need]) => [key, meanOf(fives.map(f => lean(need, f)))]));
    centres.habits = Object.fromEntries(GM.data.HABITS.map(h => [h.id, meanOf(fives.map(f => lean(h, f)))]));
    centres.gaps = meanOf(fives.map(f => gapsOf(f, centres).total));
    return centres;
  }

  /** How well each set suits these five, -1 to 1, against the other sets. A weak squad has a best set too. */
  function setFits(side, five, league = planCentres()) {
    const table = NEEDS[side]();
    const names = Object.keys(table);
    if (!five.length) return Object.fromEntries(names.map(n => [n, 0]));
    const scores = names.map(n => raw(table[n], five) - league[side][n]);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    return Object.fromEntries(names.map((n, i) => [n, GM.core.clamp((scores[i] - mean) / weigh().fitScale, -1, 1)]));
  }

  /** Whether the five covers every job, -1 to 1 around the league's average. `short` names what is missing, worst first. */
  function squadBalance(five, league = planCentres()) {
    if (!five.length) return { worth: 0, short: [] };
    const { short, total } = gapsOf(five, league);
    return { worth: GM.core.clamp((league.gaps - total) / 8, -1, 1), short };
  }

  /** What crashing, shooting threes or pressing up is worth to these five, in points. Balanced is always worth nothing. */
  function choiceWorth(five, matchPlan = {}, league = planCentres()) {
    if (!five.length) return 0;
    return Object.entries(GM.data.CHOICE_NEEDS).reduce((sum, [key, need]) => {
      const way = matchPlan[key] === need.more ? 1 : matchPlan[key] === need.less ? -1 : 0;
      return sum + way * GM.core.clamp((lean(need, five) - league.choices[key]) / 6, -1, 1) * CHOICE_POINTS;
    }, 0);
  }

  /** The habits in force: the philosophy's own, with the coach's changes on top. */
  function habitsOf(tactics = {}) {
    const from = GM.data.PHILOSOPHIES.find(p => p.id === tactics.philosophy)?.habits;
    return Object.fromEntries(GM.data.HABITS.map(({ id }) => [id, GM.core.clamp(Math.round(Number(tactics.habits?.[id] ?? from?.[id])) || 0, -1, 1)]));
  }

  /** What each habit is worth to these five, in points. */
  function habitWorth(five, habits, league = planCentres()) {
    if (!five.length) return 0;
    return GM.data.HABITS.reduce((sum, h) => sum + habits[h.id] * GM.core.clamp((lean(h, five) - league.habits[h.id]) / 6, -1, 1) * HABIT_POINTS, 0);
  }

  // Everything a plan for a few games may change. What the squad knows and who plays stay the club's.
  const PLAN_FIELDS = ['offense', 'defense', 'pace', 'matchPlan', 'philosophy', 'habits'];
  const copyPlan = from => JSON.parse(JSON.stringify(Object.fromEntries(PLAN_FIELDS.map(k => [k, from[k] ?? null]))));

  /** Changes from now on hold for this many games only. The usual plan waits in `short.usual`; 0 brings it back at once. */
  function planFor(tactics, games) {
    if (games > 0) {
      tactics.short = { left: games, usual: tactics.short?.usual || copyPlan(tactics) };
    } else if (tactics.short) {
      const { usual } = tactics.short;
      PLAN_FIELDS.forEach(k => {
        if (usual[k] == null) delete tactics[k];
        else tactics[k] = usual[k];
      });
      delete tactics.short;
    }
  }

  /** Counts a finished game off a short plan. */
  function planPlayed(tactics) {
    if (tactics?.short) planFor(tactics, tactics.short.left - 1);
  }

  /** How level two squads are, 1 for equals and falling as one pulls away. Set against set only counts this much. */
  function evenness(a, b) {
    return 1 / (1 + ((a - b) / weigh().evenGap) ** 2);
  }

  function levelOf(team, { players, minutesById } = GM.sim.selectRotation(team)) {
    const minutes = players.reduce((s, p) => s + (minutesById[p.id] || 0), 0);
    return minutes ? players.reduce((s, p) => s + (p.overall + GM.core.effectFor(team, p)) * (minutesById[p.id] || 0), 0) / minutes : 70;
  }

  const counterOf = (offense, defense) => GM.data.COUNTERS[offense]?.[defense] || 0;

  /** How well a player reads what this coach wants, 0 to 100. It grows with games, answers and training, and starts over at a new club. */
  function visionOf(p) {
    if (p.vision != null && p.visionTeam === p.teamId) return p.vision;
    return GM.core.clamp(50 + ((p.buckets?.iq || 72) - 74) * 0.7, 30, 72);
  }

  function learnVision(p, amount) {
    const now = visionOf(p);
    p.visionTeam = p.teamId;
    // The last steps are the slow ones.
    p.vision = Number(GM.core.clamp(now + (amount > 0 ? amount * (1.15 - now / 100) : amount), 5, 100).toFixed(2));
  }

  /** The likely five and what they know. */
  function planOf(team, rotation) {
    const { players, minutesById } = rotation || GM.sim.selectRotation(team);
    const five = [...players].sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0)).slice(0, 5);
    const minutes = players.reduce((s, p) => s + (minutesById[p.id] || 0), 0) || 1;
    return {
      ratings: five.map(p => GM.core.attributesFor(p)),
      vision: players.reduce((s, p) => s + visionOf(p) * (minutesById[p.id] || 0), 0) / minutes
    };
  }

  const knownOf = (team, side) => team.tactics.familiarity?.[side]?.[team.tactics[side]] ?? 25;

  const fitWorth = fit => weigh().fit * (fit < 0 ? fit * weigh().misfit : fit);

  /** One side of the ball as one number around zero. `counter` comes in already faded by how level the squads are. */
  function edgeOf({ fit, balance, counter = 0, known, vision, coach }) {
    const w = weigh();
    return fitWorth(fit) + w.balance * balance + w.counter * counter + w.know * ((known + vision) / 2 - 55) / 45 + (coach - 78) * 0.012;
  }

  /** What active per-player tactical directives are worth for these players, bounded around ±1.8 points. */
  function directiveWorth(team, rotation) {
    const instrMap = team?.tactics?.playerInstructions;
    if (!instrMap || typeof instrMap !== 'object') return 0;
    const { players = [], minutesById = {} } = rotation || GM.sim.selectRotation(team);
    const totalMin = players.reduce((s, p) => s + (minutesById[p.id] || 0), 0) || 1;
    let delta = 0;
    players.forEach(p => {
      const d = instrMap[p.id];
      if (!d) return;
      const min = minutesById[p.id] || 0;
      if (min <= 0) return;
      const a = GM.core.attributesFor(p);
      const topScore = [a.three, a.mid, a.close, a.layup, a.dunk].sort((x, y) => y - x).slice(0, 3);
      const scoreAvg = meanOf(topScore);
      let s = 0;
      if (d.shotVolume === 'green_light') s += scoreAvg >= 81 ? 0.55 : scoreAvg < 71 ? -0.55 : 0;
      else if (d.shotVolume === 'selective') s += (scoreAvg < 73 ? 0.3 : 0) + ((a.shotIq || 70) >= 78 ? 0.25 : 0);
      if (d.attackStyle === 'spot_up') s += (meanOf([a.three, a.offball]) - 74) * 0.04;
      else if (d.attackStyle === 'rim') s += (meanOf([a.layup, a.dunk, a.speedBall]) - 74) * 0.04;
      if (d.playmaking === 'creator') s += (meanOf([a.pass, a.vision, a.handle]) - 74) * 0.045;
      else if (d.playmaking === 'finisher') s += ((meanOf([a.offball, Math.max(a.dunk, a.close, a.three)]) - 72) * 0.03) + ((a.handle || 70) < 74 ? 0.2 : -0.15);
      if (d.postScreen === 'post') s += (meanOf([a.post, a.strength, a.close]) - 74) * 0.04;
      else if (d.postScreen === 'roll') s += (meanOf([a.dunk, a.standDunk, a.vertical]) - 74) * 0.04;
      else if (d.postScreen === 'pop') s += (meanOf([a.three, a.mid]) - 74) * 0.04;
      if (d.offBoards === 'crash') s += ((a.orb || 65) - 70) * 0.03;
      else if (d.offBoards === 'get_back') s += (meanOf([a.speed, a.perimD]) - 72) * 0.03;
      if (d.defBoards === 'box_out') s += (meanOf([a.drb, a.strength]) - 72) * 0.03;
      else if (d.defBoards === 'leak_out') s += (meanOf([a.speed, Math.max(a.layup, a.dunk)]) - 73) * 0.03;
      if (d.onBall === 'pressure') s += (meanOf([a.perimD, a.steal, a.agility]) - 74) * 0.04;
      else if (d.onBall === 'cushion') s += (a.agility || 72) < 70 ? 0.25 : -0.1;
      if (d.screenNav === 'switch') s += (meanOf([a.perimD, a.interiorD, a.agility]) - 73) * 0.04;
      else if (d.screenNav === 'over') s += (meanOf([a.perimD, a.agility]) - 73) * 0.035;
      else if (d.screenNav === 'under') s += (meanOf([a.help, a.interiorD]) - 73) * 0.03;
      if (d.helpDef === 'roam') s += (meanOf([a.block, a.help, a.interiorD]) - 73) * 0.04;
      else if (d.helpDef === 'stay_home') s += ((a.perimD || 70) - 72) * 0.03;
      delta += GM.core.clamp(s, -1.2, 1.2) * (min / totalMin) * 2.5;
    });
    return GM.core.clamp(delta, -1.8, 1.8);
  }

  /** What the two plans are worth against each other, in points for each team. */
  function planPoints(a, b, rotA, rotB) {
    const [pa, pb] = [planOf(a, rotA), planOf(b, rotB)];
    const even = evenness(levelOf(a, rotA), levelOf(b, rotB));
    const side = (team, plan, kind, counter) => edgeOf({
      fit: setFits(kind, plan.ratings)[team.tactics[kind]] || 0,
      balance: squadBalance(plan.ratings).worth,
      counter,
      known: knownOf(team, kind),
      vision: plan.vision,
      coach: GM.staff.bench(team, kind)
    });
    const attack = (off, planOff, rotOff, def, planDef) => {
      const c = counterOf(off.tactics.offense, def.tactics.defense) * even;
      return (side(off, planOff, 'offense', c) - side(def, planDef, 'defense', 0)) * POINTS_PER_EDGE
        + choiceWorth(planOff.ratings, off.tactics.matchPlan)
        + habitWorth(planOff.ratings, habitsOf(off.tactics))
        + directiveWorth(off, rotOff)
        + GM.core.targetWorth(off, rotOff);
    };
    return [attack(a, pa, rotA, b, pb), attack(b, pb, rotB, a, pa)];
  }

  const tempoOf = pace => {
    const n = Number(pace);
    if (!Number.isFinite(n)) return GM.data.TEMPOS[2];
    return GM.data.TEMPOS.reduce((best, t) => (Math.abs(t.pace - n) < Math.abs(best.pace - n) ? t : best));
  };

  const word = v => (v >= 0.45 ? 'Perfect fit' : v >= 0.15 ? 'Good fit' : v > -0.15 ? 'Okay fit' : v > -0.45 ? 'Poor fit' : 'Wrong squad for it');

  /** Best answer to what the other side runs, for these five. `even` is how level the squads are. */
  function bestSet(side, five, theirs, even = 1) {
    const fits = setFits(side, five);
    return Object.keys(fits)
      .map(name => ({ name, fit: fits[name], counter: theirs ? even * (side === 'offense' ? counterOf(name, theirs) : -counterOf(theirs, name)) : 0 }))
      .map(o => ({ ...o, worth: fitWorth(o.fit) + o.counter * weigh().counter }))
      .sort((a, b) => b.worth - a.worth);
  }

  /** Rival coaches pick sets for their squad before each season. The better the coach, the better the choice. */
  function choosePlans(state) {
    state.teams.forEach(team => {
      const t = team.tactics;
      if (t.plannedFor === state.season) return;
      planFor(t, 0);
      const first = t.plannedFor == null;
      t.plannedFor = state.season;
      if (team.id === state.userTeamId && (!first || state.gamesPlayed > 0)) return;
      const ratings = bestOf(state, team.id);
      if (!ratings.length) return;
      const blur = (100 - (team.staff?.headCoach?.rating || 78)) / 45;
      ['offense', 'defense'].forEach(side => {
        const fits = setFits(side, ratings, planCentres(state));
        // Nobody presses for a whole season on a whim; it costs too much.
        const seen = Object.keys(fits).map(name => ({ name, looks: fits[name] - (name === 'Full-Court Press' ? 0.45 : 0) + (Math.random() + Math.random() - 1) * blur + (name === t[side] && !first ? 0.5 : 0) }));
        t[side] = seen.sort((a, b) => b.looks - a.looks)[0].name;
      });
      const league = planCentres(state);
      const suits = p => habitWorth(ratings, p.habits, league) + (Math.random() + Math.random() - 1) * blur * 1.5;
      t.philosophy = GM.data.PHILOSOPHIES.map(p => [p.id, suits(p)]).sort((a, b) => b[1] - a[1])[0][0];
      delete t.habits;
      if (team.id === state.userTeamId) return;
      // The smaller choices only move when the squad is clearly made for one of them.
      const { choices } = planCentres(state);
      t.matchPlan = { ...GM.core.defaultMatchPlan(), ...t.matchPlan };
      Object.entries(GM.data.CHOICE_NEEDS).forEach(([key, need]) => {
        const by = lean(need, ratings) - choices[key] + (Math.random() + Math.random() - 1) * blur * 6;
        t.matchPlan[key] = by > 5 ? need.more : by < -5 ? need.less : 'Balanced';
      });
    });
  }

  const TACTIC_ATTR_CAP = 8;
  const TACTIC_TOTAL_CAP = 32;

  /** Playing or drilling a tactic naturally develops the attributes and buckets it demands. */
  function tacticDevelop(p, setName, scale = 1) {
    const spec = GM.data.TACTIC_GROWTH?.[setName];
    if (!p || !spec || scale <= 0) return;
    const age = p.age || 24;
    const ageMult = age <= 22 ? 1.45 : age <= 26 ? 1.15 : age <= 30 ? 0.85 : 0.45;
    p.tacticSkill = p.tacticSkill || {};
    const totalNow = Object.values(p.tacticSkill).reduce((s, v) => s + (v || 0), 0);
    const totalRoom = Math.max(0, 1 - totalNow / TACTIC_TOTAL_CAP);
    if (totalRoom > 0) {
      const ratings = GM.core.attributesFor(p);
      Object.entries(spec.attrs || {}).forEach(([attr, w]) => {
        const old = p.tacticSkill[attr] || 0;
        const attrRoom = Math.max(0, 1 - old / TACTIC_ATTR_CAP);
        if (attrRoom <= 0) return;
        const room = GM.core.clamp((99 - (ratings[attr] || 70)) / 18, 0.12, 1);
        const gain = 0.085 * scale * ageMult * w * room * attrRoom * totalRoom;
        if (gain > 0) p.tacticSkill[attr] = Number(Math.min(TACTIC_ATTR_CAP, old + gain).toFixed(3));
      });
    }
    if (GM.sim?.develop && p.buckets) {
      Object.entries(spec.buckets || {}).forEach(([bucket, bw]) => {
        GM.sim.develop(p, bucket, 0.014 * scale * ageMult * bw);
      });
    }
  }

  /** What a night together teaches, more with real minutes. */
  function gameTeaches(rotation, team) {
    const club = team || (rotation.players[0]?.teamId && GM.core.getTeam(rotation.players[0].teamId));
    rotation.players.forEach(p => {
      const min = rotation.minutesById[p.id] || 0;
      learnVision(p, 0.25 + min * 0.012);
      if (club?.tactics && min >= 6) {
        const scale = Math.min(1, min / 30);
        tacticDevelop(p, club.tactics.offense, scale);
        tacticDevelop(p, club.tactics.defense, scale);
      }
    });
  }

  function scoreArchetype(name, p, emergent, meanE, tacticBoost, tacticTotal) {
    const def = GM.data.ARCHETYPES[name];
    const shape = GM.data.ARCHETYPE_SHAPE[name] || {};
    if (!def) return -999;
    let shapeSum = 0;
    let sqSum = 0;
    Object.entries(shape).forEach(([k, v]) => {
      sqSum += v * v;
      const sig = ((emergent[k] - meanE) / 10)
        + ((p.tacticSkill?.[k] || 0) * 0.35)
        + ((p.skill?.[k] || 0) * 0.2)
        + ((tacticBoost[k] || 0) * 0.9);
      shapeSum += v * sig;
    });
    const shapeScore = shapeSum / Math.sqrt(sqSum + 16);
    const b = p.buckets || { shooting: 70, technical: 70, physical: 70, iq: 70 };
    const meanB = (b.shooting + b.technical + b.physical + b.iq) / 4;
    const bucketScore = Object.entries(def.weights).reduce((s, [k, w]) => s + w * ((b[k] - meanB) / 6), 0) * 1.8;
    const oldShape = GM.data.ARCHETYPE_SHAPE[p.archetype] || {};
    const contradictsOld = Object.entries(oldShape).some(([k, v]) => v < 0 && (p.tacticSkill?.[k] || 0) >= 2.5);
    const hybridBonus = tacticTotal >= 6 && contradictsOld && (def.rarity === 'uncommon' || def.rarity === 'rare') ? 0.35 : 0;
    return shapeScore + bucketScore + hybridBonus;
  }

  /** Evaluates whether accumulated tactic/skill growth has reshaped a player into a new archetype. */
  function maybeMutateArchetype(state, p, team) {
    if (!p || !p.teamId || !p.buckets || (p.age || 24) > 31 || p.mutatedSeason === state.season) return null;
    const club = team || GM.core.getTeam(p.teamId);
    const tacticTotal = Object.values(p.tacticSkill || {}).reduce((s, v) => s + (v || 0), 0);
    const skillTotal = Object.values(p.skill || {}).reduce((s, v) => s + (v || 0), 0);
    if (tacticTotal < 4.0 && skillTotal < 4.5 && (!p.bornPos || p.pos === p.bornPos)) return null;

    const emergent = GM.core.emergentAttributesFor ? GM.core.emergentAttributesFor(p) : GM.core.attributesFor(p);
    const vals = Object.values(emergent);
    const meanE = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);

    const tacticBoost = {};
    const scale = Math.min(1, tacticTotal / 10);
    if (club?.tactics) {
      [club.tactics.offense, club.tactics.defense].forEach(setName => {
        Object.entries(GM.data.TACTIC_GROWTH?.[setName]?.attrs || {}).forEach(([k, w]) => {
          tacticBoost[k] = (tacticBoost[k] || 0) + w * scale;
        });
      });
    }

    const candidates = Object.entries(GM.data.ARCHETYPES)
      .filter(([name, def]) => {
        if (name === p.archetype) return true;
        if (!(def.positions || []).includes(p.pos)) return false;
        if (def.rarity === 'rare') return (p.overall || 0) >= 76 || (p.pa || 0) >= 80;
        if (def.rarity === 'unicorn') return (p.overall || 0) >= 82 || (p.pa || 0) >= 86;
        return true;
      })
      .map(([name]) => ({ name, score: scoreArchetype(name, p, emergent, meanE, tacticBoost, tacticTotal) }))
      .sort((a, b) => b.score - a.score);

    const cur = candidates.find(c => c.name === p.archetype) || { name: p.archetype, score: scoreArchetype(p.archetype, p, emergent, meanE, tacticBoost, tacticTotal) };
    const best = candidates[0];
    if (!best || best.name === p.archetype || best.score - cur.score < 2.2) return null;

    const oldArch = p.archetype;
    const oldOvr = p.overall;
    p.archetype = best.name;
    p.wasArchetype = oldArch;
    p.mutatedSeason = state.season;
    p.overall = GM.core.computeOverall(p.buckets, p.archetype);
    if (p.overall < oldOvr) {
      const topBucket = Object.entries(GM.data.ARCHETYPES[p.archetype].weights).sort((a, b) => b[1] - a[1])[0][0];
      while (p.overall < oldOvr && (p.buckets[topBucket] || 70) < 99) {
        p.buckets[topBucket] = (p.buckets[topBucket] || 70) + 1;
        p.overall = GM.core.computeOverall(p.buckets, p.archetype);
      }
    }
    if ((!p.pos2 || p.pos2 === p.pos) && GM.core.secondaryPos) {
      p.pos2 = GM.core.secondaryPos({ ...p, pos2: null });
    }
    if (p.teamId === state.userTeamId && GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'squad',
        title: `${p.name} developed a new playstyle: ${p.archetype}`,
        body: `Playing in your ${club?.tactics?.offense || 'team'} / ${club?.tactics?.defense || 'team'} system reshaped ${p.name}'s game from ${oldArch} to ${p.archetype}.`,
        entityType: 'player',
        entityId: p.id
      });
    }
    return { from: oldArch, to: p.archetype };
  }

  function reviewArchetypeMutations(state) {
    if (!state?.players) return;
    state.players.forEach(p => {
      if (p.teamId && p.league === 'NBA') maybeMutateArchetype(state, p, GM.core.getTeam(p.teamId));
    });
  }

  // ---- Playbook management --------------------------------------------------

  const MAX_PLAYBOOK = 12;
  const IN_GAME_PLAYS = 6;
  const FALLBACK_PLAYBOOK = ['spain_pnr', 'chicago', 'hammer', 'elevator', 'pick_pop', 'iso'];

  const playById = id => (GM.data.PLAYBOOK_PLAYS && GM.data.PLAYBOOK_PLAYS[id]) || null;

  function defaultPlaybookFor(offense) {
    const list = GM.data.DEFAULT_PLAYBOOKS?.[offense] || FALLBACK_PLAYBOOK;
    return list.filter(id => !GM.data.PLAYBOOK_PLAYS || playById(id)).slice(0, IN_GAME_PLAYS);
  }

  function ensurePlaybook(team) {
    if (!team) return FALLBACK_PLAYBOOK.slice();
    team.tactics = team.tactics || { offense: 'Motion 2K', defense: 'Drop Coverage', pace: 100 };
    if (!team.tactics.playUsage || typeof team.tactics.playUsage !== 'object') team.tactics.playUsage = {};
    const seen = new Set();
    const cleaned = Array.isArray(team.tactics.playbook)
      ? team.tactics.playbook.filter(id => {
        if (!playById(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, MAX_PLAYBOOK)
      : [];
    team.tactics.playbook = cleaned.length ? cleaned : defaultPlaybookFor(team.tactics.offense);
    return team.tactics.playbook;
  }

  /** Returns the top `limit` (default 6) plays in the team's playbook ranked by usage count, breaking ties by playbook order. */
  function matchPlaybook(team, limit = IN_GAME_PLAYS) {
    const list = ensurePlaybook(team);
    const usage = team?.tactics?.playUsage || {};
    return list
      .map((id, idx) => ({ id, idx, uses: Number(usage[id]) || 0 }))
      .sort((a, b) => b.uses - a.uses || a.idx - b.idx)
      .slice(0, limit)
      .map(x => x.id);
  }

  function togglePlaybookPlay(team, playId) {
    const list = ensurePlaybook(team);
    if (!playById(playId)) return { ok: false, added: false, reason: 'Unknown play.' };
    const at = list.indexOf(playId);
    if (at >= 0) {
      if (list.length <= 1) return { ok: false, added: false, reason: 'Keep at least one play in your playbook.' };
      list.splice(at, 1);
      return { ok: true, added: false };
    }
    if (list.length >= MAX_PLAYBOOK) return { ok: false, added: false, reason: `Playbook is full (${MAX_PLAYBOOK} plays max). Remove one first.` };
    list.push(playId);
    return { ok: true, added: true };
  }

  function movePlaybookPlay(team, playId, delta) {
    const list = ensurePlaybook(team);
    const at = list.indexOf(playId);
    const next = at + delta;
    if (at < 0 || next < 0 || next >= list.length) return false;
    const [item] = list.splice(at, 1);
    list.splice(next, 0, item);
    return true;
  }

  function recordPlayUsage(team, playId) {
    if (!team?.tactics || !playById(playId)) return;
    ensurePlaybook(team);
    team.tactics.playUsage[playId] = (Number(team.tactics.playUsage[playId]) || 0) + 1;
  }

  function resetPlaybook(team) {
    if (!team) return [];
    team.tactics = team.tactics || { offense: 'Motion 2K', defense: 'Drop Coverage', pace: 100 };
    team.tactics.playbook = defaultPlaybookFor(team.tactics.offense);
    return team.tactics.playbook;
  }

  function resetPlaybookUsage(team) {
    if (!team?.tactics) return;
    team.tactics.playUsage = {};
  }

  Object.assign(GM.core, {
    POINTS_PER_EDGE, planCentres, setFits, squadBalance, evenness, levelOf, counterOf, visionOf, learnVision,
    planOf, planPoints, directiveWorth, planEdge: edgeOf, tempoOf, fitWord: word, bestSet, choosePlans,
    tacticDevelop, gameTeaches, maybeMutateArchetype, reviewArchetypeMutations,
    habitsOf, habitWorth, planFor, planPlayed,
    MAX_PLAYBOOK, IN_GAME_PLAYS, playById, defaultPlaybookFor, ensurePlaybook, matchPlaybook,
    togglePlaybookPlay, movePlaybookPlay, recordPlayUsage, resetPlaybook, resetPlaybookUsage
  });
})(window.GM = window.GM || {});
