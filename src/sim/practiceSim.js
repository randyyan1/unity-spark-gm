(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  /**
   * One practice before the next day: led by the coach on the court, or simulated by the staff. Either way it goes
   * through the same drills and the same grades, and training that day pays out by how well it went.
   * Without one, the weekly schedule runs as it always has.
   *
   * A drill result is { kind, players | box, reps, sides, score } exactly as the Unity court reports it.
   */

  const PLAIN = 55;               // the mark for a drill that went the way this squad should do it
  const RIGHT = 20;
  const WRONG = -12;
  const BOX = ['pts', 'fgm', 'fga', 'reb', 'ast', 'stl', 'blk', 'to'];

  const unit = v => GM.core.clamp((v - 25) / 74, 0, 1.1);
  const sum = list => list.reduce((s, x) => s + x, 0);
  const last = p => p.name.split(' ').slice(1).join(' ') || p.name;
  const next = state => (state.dayOfYear || 1) + 1;
  const isNow = (state, x) => !!x && x.season === state.season && x.day === next(state);

  // ---- the plan ---------------------------------------------------------------

  /** What the next practice will work on: that day's plan. */
  function practicePlan(state) {
    const { sessions, pace } = GM.sim.dayPlan(state, next(state));
    return { sessions, pace, drills: drillsFor(sessions) };
  }

  function drillsFor(sessions) {
    const { SESSION_DRILLS, MORE_DRILLS, TRAINING_SESSIONS } = GM.data;
    const list = [...new Set(sessions.flatMap(id => SESSION_DRILLS[id] || []))];
    const load = sum(sessions.map(id => TRAINING_SESSIONS[id]?.load || 0));
    if (load > 0) MORE_DRILLS.forEach(id => { if (list.length < 4 && !list.includes(id)) list.push(id); });
    return list.slice(0, 4);
  }

  function setPracticePlan(change) {
    const state = GM.core.getState();
    if (practiceDone(state)) return;
    GM.sim.setDayPlan(next(state), change);
  }

  /** The practice already held for the next day, or null. */
  const practiceDone = state => (isNow(state, state.practice) ? state.practice : null);

  /** The practice that counts for the day being played, once the calendar has moved on to it. */
  function practiceToday(state, team) {
    const p = state.practice;
    return p && team.id === state.userTeamId && p.club === team.id && p.season === state.season && p.day === state.dayOfYear ? p : null;
  }

  /** Why there can be no practice now, or ''. */
  function practiceBar(state) {
    if (state.job?.status === 'fired') return 'You have no team to coach.';
    if (state.phaseIndex === 6) return 'It is the offseason. Practice starts again with the new season.';
    if (practiceDone(state)) return 'You have already practiced. The next one is after your next day.';
    if (!practicePlan(state).drills.length) return 'This is a rest day. Change a session if you want to practice.';
    return '';
  }

  // ---- who takes part ------------------------------------------------------------

  /** Two groups: the first five and their backups against everybody else. The G League and the staff make up the numbers. */
  function practiceGroups(state) {
    const team = GM.core.getUserTeam();
    const { getTeamPlayers } = GM.core;
    const rotation = GM.sim.selectRotation(team);
    const { minutesById } = rotation;
    const starts = Object.fromEntries(GM.core.startingFive(team, rotation).map(p => [p.id, 1]));
    const fit = league => getTeamPlayers(team.id, league).filter(p => !p.injury);
    const squad = fit('NBA').sort((a, b) => (starts[b.id] || 0) - (starts[a.id] || 0) || (minutesById[b.id] || 0) - (minutesById[a.id] || 0) || b.overall - a.overall);
    if (squad.length < 10) squad.push(...fit('GLEAGUE').sort((a, b) => b.overall - a.overall).slice(0, 10 - squad.length));
    const weakest = squad[squad.length - 1];
    for (let i = 0; squad.length < 10; i += 1) {
      squad.push({ ...weakest, id: `staff_${i}`, name: GM.data.FILL_INS[i], number: 90 + i, badges: [], look: null, stats: null, staff: true });
    }
    const groups = [squad.slice(0, 5), squad.slice(5, 10)];
    squad.slice(10, 16).forEach((p, i) => groups[i % 2].push(p));
    return groups;
  }

  /** What the club faces next, so the other group can play like them. */
  function nextRival(state) {
    const game = GM.sim.nextUserMatch(state);
    const id = game && (game.homeId === state.userTeamId ? game.awayId : game.homeId);
    return state.teams.find(t => t.id === id) || null;
  }

  // ---- a drill without pictures ------------------------------------------------------

  // The same sums as Open() and LineUp() in PracticeScene.cs.
  const openShot = p => {
    const r = GM.core.attributesFor(p);
    return GM.core.clamp(0.16 + 0.55 * unit(Math.max(r.three, r.mid - 4)), 0.2, 0.85);
  };

  const LIMIT = 11;
  const runTime = (p, run, off = 0) => {
    const r = GM.core.attributesFor(p);
    const top = GM.core.clamp(4.6 + 2.5 * unit(r.speed) - run * (0.62 - 0.5 * unit(r.stamina)) - Math.max(0, 80 - (p.fitness || 90)) * 0.02 + off, 3.6, 7);
    return 52.8 / top + 0.42 * top;
  };

  function strength(five, keys) {
    return sum(five.map(p => { const r = GM.core.attributesFor(p); return sum(keys.map(k => r[k])) / keys.length; })) / five.length;
  }

  function simTrip(att, def, one, rng, told = 0) {
    const edge = (one
      ? (strength([att], ['handle', 'layup', 'three']) - strength([def], ['perimD', 'interiorD'])) * 0.004
      : (strength(att, ['shotIq', 'three', 'layup', 'pass']) - strength(def, ['perimD', 'interiorD', 'help'])) * 0.004) + told;
    const by = one ? att : att[Math.floor(rng() * att.length)];
    const on = one ? def : def[Math.floor(rng() * def.length)];
    const luck = rng();
    if (luck < (one ? 0.08 : 0.1)) return { by, on, points: 0, lost: true, zone: null };
    if (luck < (one ? 0.26 : 0.22)) return { by, on, points: 0, lost: false, fouled: true };
    const r = GM.core.attributesFor(by);
    const zone = rng() < 0.2 + r.three / 260 ? 'three' : rng() < 0.62 ? 'rim' : 'mid';
    const made = rng() < { three: 0.36, rim: 0.6, mid: 0.43 }[zone] + edge;
    return { by, on, points: made ? (zone === 'three' ? 3 : 2) : 0, lost: false, zone, made };
  }

  // ---- calls: what the coach can say while a drill runs -----------------------------------

  const highest = (five, value) => Math.max(...five.map(p => value(GM.core.attributesFor(p))));
  const RATED = {
    pnr: five => (highest(five, r => (r.speedBall + r.pass) / 2) + highest(five, r => (r.dunk + r.layup) / 2)) / 2,
    iso: five => highest(five, r => (r.handle + r.layup) / 2),
    three: five => sum(five.map(p => GM.core.attributesFor(p).three).sort((a, b) => b - a).slice(0, 3)) / 3,
    post: five => highest(five, r => r.post)
  };
  const AGAINST = { pnr: ['interiorD', 'help'], iso: ['perimD'], three: ['perimD', 'help'], post: ['interiorD'] };

  /** The calls for a drill, best first: [[id, label, worth], ...]. */
  function drillCalls(id, groups, state = GM.core.getState()) {
    const { kind } = GM.data.DRILLS[id];
    if (kind === 'defense') {
      const set = nextRival(state)?.tactics.offense;
      return Object.keys(GM.data.DEFENSE_NEEDS).map(name => [name, name, set ? -GM.core.counterOf(set, name) : 0]).sort((a, b) => b[2] - a[2]);
    }
    if (kind !== 'offense' && kind !== 'scrimmage') return [];
    const [us, them] = groups.map(g => g.slice(0, 5));
    return GM.data.DRILL_CALLS.offense.map(([call, label]) => [call, label, (RATED[call](us) - strength(them, AGAINST[call])) / 40]).sort((a, b) => b[2] - a[2]);
  }

  /** Who on the staff speaks up in a drill, and how often they are right. */
  function helperFor(side) {
    const team = GM.core.getUserTeam();
    const post = side === 'offense' ? 'assistantOffense' : 'assistantDefense';
    const who = GM.staff.lead(team, post);
    return who && { id: who.id, name: who.name, sees: GM.core.clamp(0.4 + (GM.staff.rating(team, post) - 60) * 0.015, 0.35, 0.92) };
  }

  /** What an assistant would call next: { name, call }. Whatever they have been running for three trips is being read by now. */
  function drillAdvice(id, groups, worn = '', rng = Math.random) {
    const list = drillCalls(id, groups).filter(c => c[0] !== worn);
    const who = list.length && helperFor(GM.data.DRILLS[id].kind === 'defense' ? 'defense' : 'offense');
    return who ? { name: last(who), call: list[rng() < who.sees ? 0 : 1][0] } : null;
  }

  /** Somebody who just made a mistake, for the coach to take aside: { playerId, text, facts, right }, or null. */
  function drillSlip(id, reps, groups) {
    const { kind } = GM.data.DRILLS[id];
    const rep = reps[reps.length - 1];
    if (!rep) return null;
    const scored = rep.points > 0;
    const pid = rep.lost && kind !== 'defense' ? rep.by : scored && kind !== 'offense' ? rep.on : null;
    const p = pid && groups.flat().find(x => x.id === pid && !x.staff);
    if (!p) return null;
    const q = GM.core.ensurePersonality(p);
    const morale = Math.round(p.morale ?? 75);
    // Those who are driven and level take a hard word well, as long as they are not down already.
    const tough = (q.determination - 10) * 0.4 + (q.professionalism - 10) * 0.3 + (q.temperament - 10) * 0.3;
    return {
      playerId: p.id,
      text: `${last(p)} ${rep.lost ? 'lost the ball' : 'got beat'}.`,
      facts: [['Character', GM.core.personalityLabel(p)], ['Morale', morale]],
      right: tough > 0.5 && morale >= 65 ? 'hard' : 'teach'
    };
  }

  /** The coach takes him aside during the drill. */
  function answerSlip(practice, slip, how) {
    const right = how === slip.right;
    practice.touch = (practice.touch || 0) + (right ? 4 : -3);
    practice.learn[slip.playerId] = (practice.learn[slip.playerId] || 0) + (right ? 0.5 : 0);
    practice.effects = practice.effects || { form: {}, vision: {}, morale: {} };
    practice.effects.form[slip.playerId] = (practice.effects.form[slip.playerId] || 0) + (right ? 2 : -1);
    practice.effects.vision[slip.playerId] = (practice.effects.vision[slip.playerId] || 0) + (right ? 2 : 0);
    practice.effects.morale[slip.playerId] = (practice.effects.morale[slip.playerId] || 0) + (right ? 2 : how === 'hard' ? -3 : -1);
    if (!right) practice.bonus[slip.playerId] = (practice.bonus[slip.playerId] || 0) - 0.03;
    return right;
  }

  const CALL_NAMES = () => Object.fromEntries([...GM.data.DRILL_CALLS.offense, ...Object.keys(GM.data.DEFENSE_NEEDS).map(n => [n, n])]);

  /** What came of the coach's own part in a drill, in one line, or ''. */
  function callsLine(result) {
    const { plural } = GM.core;
    if (result.kind === 'shooting') {
      const own = Object.values(result.worked || {});
      const n = sum(own.map(r => r[1]));
      return n ? `With you beside them: ${sum(own.map(r => r[0]))} of ${n}.` : '';
    }
    const called = (result.reps || []).filter(r => r.call && r.call !== 'auto');
    if (!called.length) return '';
    if (result.kind === 'ones') return `${called.filter(r => !r.points && !r.fouled).length} stops in the ${called.length} you coached.`;
    const by = Object.entries(called.reduce((all, r) => ({ ...all, [r.call]: [...(all[r.call] || []), r.points] }), {}));
    const [call, points] = by.sort((a, b) => (sum(b[1]) / b[1].length - sum(a[1]) / a[1].length) * (result.kind === 'defense' ? -1 : 1))[0];
    return `${CALL_NAMES()[call]}: ${plural(sum(points), 'point')} in ${plural(points.length, 'trip')}.`;
  }

  /** Plays a drill on paper and hands back what the court would have reported. `call` is what the coach chose for it. */
  function simulateDrill(id, groups, rng = Math.random, call = '') {
    const drill = GM.data.DRILLS[id];
    const rank = call ? drillCalls(id, groups).findIndex(c => c[0] === call) : -1;
    const told = rank < 0 ? 0 : [0.12, 0.07, 0.02][rank] ?? -0.05;
    const all = groups.flat();
    if (drill.kind === 'shooting') {
      const players = {};
      groups.flatMap(g => g.slice(0, 6)).forEach(p => {
        players[p.id] = [Array.from({ length: drill.reps }).filter(() => rng() < openShot(p)).length, drill.reps];
      });
      return { kind: drill.kind, players };
    }
    if (drill.kind === 'sprints') {
      const players = {};
      all.forEach(p => {
        const times = Array.from({ length: drill.reps }).map((_, run) => runTime(p, run, (rng() - 0.5) * 0.4));
        players[p.id] = [times.filter(t => t <= LIMIT).length, drill.reps, Math.min(...times)];
      });
      return { kind: drill.kind, players };
    }
    const box = {};
    const line = p => (box[p.id] = box[p.id] || [0, 0, 0, 0, 0, 0, 0, 0]);
    const zones = () => ({ rim: [0, 0], mid: [0, 0], three: [0, 0], ast: 0, to: 0, oreb: 0 });
    const sides = [zones(), zones()];
    const score = [0, 0];
    const reps = [];
    const fives = groups.map(g => g.slice(0, 5));
    const trips = drill.reps || 20;
    for (let i = 0; i < trips; i += 1) {
      const side = drill.kind === 'offense' ? 0 : drill.kind === 'defense' ? 1 : i % 2;
      const one = drill.kind === 'ones';
      const pair = Math.floor(i / 2) % 5;
      const t = one ? simTrip(fives[side][pair], fives[1 - side][pair], true, rng) : simTrip(fives[side], fives[1 - side], false, rng, drill.kind === 'defense' ? -told : drill.kind === 'offense' ? told : 0);
      const mine = line(t.by);
      score[side] += t.points;
      mine[0] += t.points;
      if (t.lost) { mine[7] += 1; sides[side].to += 1; line(t.on)[5] += 1; } else if (!t.fouled) {
        mine[2] += 1;
        sides[side][t.zone][1] += 1;
        if (t.made) { mine[1] += 1; sides[side][t.zone][0] += 1; } else line(t.on)[3] += 1;
        if (t.made && !one && rng() < 0.6) { sides[side].ast += 1; line(fives[side][(fives[side].indexOf(t.by) + 1) % 5])[4] += 1; }
        if (!t.made && rng() < 0.22) sides[side].oreb += 1;
      }
      reps.push({ side, points: t.points, by: t.by.id, on: t.on.id, lost: t.lost, fouled: !!t.fouled, call: call || 'auto' });
    }
    return { kind: drill.kind, box, sides, score, reps: drill.kind === 'scrimmage' ? [] : reps, trips };
  }

  // ---- the mark -------------------------------------------------------------------------

  const total = s => s.rim[0] * 2 + s.mid[0] * 2 + s.three[0] * 3;
  const taken = s => s.rim[1] + s.mid[1] + s.three[1];
  const hit = s => s.rim[0] + s.mid[0] + s.three[0];

  /** What happened in a sentence, and a mark out of 100 against what these players should manage. */
  function judge(id, result, groups) {
    const { clamp, plural } = GM.core;
    const squad = Object.fromEntries(groups.flat().map(p => [p.id, p]));
    let mark = PLAIN;
    let line = '';
    if (result.kind === 'shooting') {
      const shot = Object.entries(result.players).filter(([pid, [, n]]) => n && squad[pid]);
      const made = sum(shot.map(([, r]) => r[0]));
      const n = sum(shot.map(([, r]) => r[1]));
      const par = sum(shot.map(([pid, r]) => openShot(squad[pid]) * r[1]));
      mark += n ? ((made - par) / n) * 215 : -PLAIN;
      line = `${made} of ${n} went in. This group should make about ${Math.round(par)}.`;
    } else if (result.kind === 'sprints') {
      const ran = Object.entries(result.players).filter(([pid]) => squad[pid]);
      const runs = ran.map(([, r]) => r);
      const par = sum(ran.map(([pid, r]) => Array.from({ length: r[1] }).filter((_, run) => runTime(squad[pid], run) <= LIMIT).length));
      const good = sum(runs.map(r => r[0]));
      const n = sum(runs.map(r => r[1]));
      mark += n ? ((good - par) / n) * 110 : -PLAIN;
      line = `${good} of ${n} runs beat the clock. This group should manage about ${par}.`;
    } else if (result.kind === 'ones') {
      const n = result.reps.length;
      const good = result.reps.filter(r => r.points || r.fouled).length;
      // Where the coach told the defender how to guard, a stop is what counts.
      const worth = r => ((r.points || r.fouled ? 1 : 0) - 0.6) * (r.call && r.call !== 'auto' ? -1 : 1);
      mark += n ? (sum(result.reps.map(worth)) / n) * 60 : -PLAIN;
      line = `The man with the ball won ${good} of ${n}.`;
    } else if (result.kind === 'scrimmage') {
      const [a, b] = result.sides;
      const passes = a.ast + b.ast;
      const lost = a.to + b.to;
      const shots = Math.max(1, taken(a) + taken(b));
      mark += taken(a) + taken(b) ? ((total(a) + total(b)) / shots - 1.05) * 45 + (passes / Math.max(1, hit(a) + hit(b)) - 0.55) * 20 - (lost / shots - 0.15) * 60 : -PLAIN;
      line = `The first group ${result.score[0] === result.score[1] ? 'tied' : result.score[0] > result.score[1] ? 'won' : 'lost'} ${result.score[0]}-${result.score[1]}.`;
    } else {
      const ours = result.kind === 'offense';
      const trips = result.reps.length;
      const points = sum(result.reps.map(r => r.points)) + result.reps.filter(r => r.fouled && !r.points).length;
      const each = trips ? points / trips : 0;
      mark += trips ? (ours ? each - 1.1 : 0.9 - each) * 24 : -PLAIN;
      const stops = result.reps.filter(r => !r.points && !r.fouled).length;
      line = ours ? `${plural(points, 'point')} from ${plural(trips, 'trip')}.` : `${plural(stops, 'stop')} in ${plural(trips, 'trip')}.`;
    }
    return { mark: clamp(Math.round(mark), 5, 95), line };
  }

  const GRADES = [[88, 'A+'], [80, 'A'], [72, 'A-'], [66, 'B+'], [60, 'B'], [54, 'B-'], [48, 'C+'], [42, 'C'], [36, 'C-'], [25, 'D']];
  const practiceGrade = mark => (GRADES.find(([min]) => mark >= min) || [0, 'F'])[1];

  /** The best two in a drill, who take a little extra from it. */
  function standouts(result, groups) {
    const real = new Set(groups.flat().filter(p => !p.staff).map(p => p.id));
    const worth = result.players
      ? Object.entries(result.players).map(([id, [good, n, best]]) => [id, n ? good / n - (best || 0) * 0.01 : 0])
      : Object.entries(result.box).map(([id, b]) => [id, b[0] + b[3] * 0.7 + b[4] + b[5] * 1.2 + b[6] * 1.2 - b[7] - (b[2] - b[1]) * 0.6]);
    return worth.filter(([id, w]) => real.has(id) && w > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
  }

  // ---- what the coach says about it ------------------------------------------------------------

  const best = pairs => pairs.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const mean = (list, key) => Math.round(sum(list.map(p => p[key] ?? 80)) / Math.max(1, list.length));

  const POINTS = {
    shooting(result, groups) {
      const real = groups.flat().filter(p => !p.staff && result.players[p.id]?.[1]);
      const p = real.sort((a, b) => result.players[a.id][0] / result.players[a.id][1] - result.players[b.id][0] / result.players[b.id][1])[0];
      if (!p) return null;
      const r = GM.core.attributesFor(p);
      const [made, n] = result.players[p.id];
      const right = (p.fitness || 90) < 70 ? 'rest' : Math.max(r.three, r.mid) >= 78 ? 'keep' : 'closer';
      return {
        playerId: p.id,
        text: `${last(p)} made ${made} of ${n}.`,
        facts: [['Three-point', r.three], ['Mid-range', r.mid], ['Fitness', Math.round(p.fitness || 90)]],
        options: [
          ['keep', 'Keep shooting.'],
          ['closer', 'Step in closer.'],
          ['rest', 'Get some water.']
        ],
        right,
        why: { keep: 'He is a real shooter.', closer: 'He does not have the range yet.', rest: 'His legs were gone.' }[right]
      };
    },
    ones(result, groups) {
      const squad = Object.fromEntries(groups.flat().map(p => [p.id, p]));
      const beaten = result.reps.filter(r => (r.points || r.fouled) && squad[r.on] && squad[r.by] && !squad[r.on].staff);
      if (!beaten.length) return null;
      const worst = beaten.sort((a, b) => b.points - a.points)[0];
      const d = squad[worst.on];
      const p = squad[worst.by];
      const r = GM.core.attributesFor(p);
      const big = p.pos === 'C' || p.pos === 'PF';
      const right = best([['crowd', r.three], ['gap', r.speedBall], ['low', big ? r.post : 0]]);
      return {
        playerId: d.id,
        text: `${last(p)} scored on ${last(d)}.`,
        facts: [['Three-point', r.three], ['Speed with ball', r.speedBall], ...(big ? [['Post game', r.post]] : [])],
        options: [
          ['crowd', 'Take away his shot.'],
          ['gap', 'Stay in front of him.'],
          ['low', 'Hold the post.']
        ],
        right,
        why: { crowd: 'His jumper is his best weapon.', gap: 'He wins with his first step.', low: 'He scores in the post.' }[right]
      };
    },
    offense(result) {
      const s = result.sides[0];
      const made = hit(s);
      const right = s.to >= 2 ? 'care' : s.ast * 2 <= made ? 'move' : 'trust';
      return {
        text: `${made} of ${taken(s)} shots went in.`,
        facts: [['Turnovers', s.to], ['Assisted baskets', `${s.ast} of ${made}`]],
        options: [
          ['care', 'Take care of the ball.'],
          ['move', 'One more pass.'],
          ['trust', 'Keep taking those shots.']
        ],
        right,
        why: { care: 'Too many lost balls.', move: 'The ball stuck.', trust: 'The looks were good.' }[right]
      };
    },
    walk(result, groups, state) {
      const rival = nextRival(state);
      if (!rival) return POINTS.offense(result);
      const shell = rival.tactics.defense;
      const ranked = Object.keys(GM.data.OFFENSE_NEEDS).map(name => [name, GM.core.counterOf(name, shell)]).sort((a, b) => b[1] - a[1]);
      const shown = [ranked[0], ranked[Math.floor(ranked.length / 2)], ranked[ranked.length - 1]].sort((a, b) => a[0].localeCompare(b[0]));
      return {
        text: `The ${GM.core.nickname(rival)} play ${shell}.`,
        facts: [['Your offense', GM.core.getUserTeam().tactics.offense]],
        options: shown.map(([name]) => [name, name]),
        right: ranked[0][0],
        why: `Nothing hurts ${shell} more.`
      };
    },
    defense(result) {
      const s = result.sides[1];
      const right = best([['close', s.three[0] * 3], ['paint', s.rim[0] * 2], ['box', s.oreb * 2.2]]);
      return {
        text: 'What do they clean up first?',
        facts: [['Threes given up', s.three[0]], ['Baskets at the rim', s.rim[0]], ['Second chances', s.oreb]],
        options: [
          ['close', 'Get out to shooters.'],
          ['paint', 'Protect the paint.'],
          ['box', 'Box out.']
        ],
        right,
        why: { close: 'The points came from outside.', paint: 'They lived at the rim.', box: 'Too many second chances.' }[right]
      };
    },
    sprints(result, groups) {
      const real = groups.flat().filter(p => !p.staff);
      const fitness = mean(real, 'fitness');
      const morale = mean(real, 'morale');
      const right = fitness < 74 ? 'stop' : morale < 72 ? 'praise' : 'again';
      return {
        text: 'Hands on knees.',
        facts: [['Average fitness', fitness], ['Average morale', morale]],
        options: [
          ['again', 'One more run.'],
          ['praise', 'Good work.'],
          ['stop', 'That is enough.']
        ],
        right,
        why: { again: 'They had one more in them.', praise: 'They needed to hear it.', stop: 'Their legs were gone.' }[right]
      };
    },
    scrimmage(result) {
      const gap = result.score[0] - result.score[1];
      const right = gap >= 4 ? 'level' : gap <= -3 ? 'challenge' : 'finish';
      return {
        text: `First group ${result.score[0]}, second group ${result.score[1]}.`,
        facts: [],
        options: [
          ['level', 'That is our level.'],
          ['challenge', 'First group, wake up.'],
          ['finish', 'Every trip counts.']
        ],
        right,
        why: { level: 'They won clearly.', challenge: 'The second group was better.', finish: 'It was that close.' }[right]
      };
    }
  };

  /** The one thing to say after a drill: { playerId, text, facts, options, right, why }, or null when there is nothing to say. */
  function coachingPoint(id, result, groups, state = GM.core.getState()) {
    const make = POINTS[id] || POINTS[result.kind];
    // Stopped before anything happened, there is nothing to talk about.
    const empty = result.players ? !Object.values(result.players).some(r => r[1]) : result.sides.every(s => !taken(s) && !s.to);
    return empty ? null : make(result, groups, state);
  }

  // ---- running one ---------------------------------------------------------------------------------

  function openPractice(how) {
    const state = GM.core.getState();
    const { sessions, pace, drills } = practicePlan(state);
    return { how, sessions, pace, drills, groups: practiceGroups(state), marks: [], bonus: {}, learn: {} };
  }

  /** Adds a finished drill. `said` is the option the coach chose, or null. */
  function closeDrill(practice, id, result, point, said) {
    const judged = judge(id, result, practice.groups);
    const { line } = judged;
    const mark = GM.core.clamp(judged.mark + (practice.touch || 0), 5, 95);
    practice.touch = 0;
    // Whoever had the coach beside him for a while takes something from it.
    Object.entries(result.worked || {}).filter(([, r]) => r[1] >= 3).slice(0, 4).forEach(([pid]) => { practice.learn[pid] = (practice.learn[pid] || 0) + 0.5; });
    const right = point && said ? said === point.right : null;
    const score = GM.core.clamp(mark + (right == null ? 0 : right ? RIGHT : WRONG), 0, 100);
    const top = standouts(result, practice.groups);
    top.forEach(pid => { practice.bonus[pid] = (practice.bonus[pid] || 0) + 0.06; });
    const heard = point?.playerId ? [point.playerId] : practice.groups.flat().filter(p => !p.staff).map(p => p.id);
    if (right) heard.forEach(pid => { practice.learn[pid] = (practice.learn[pid] || 0) + (point.playerId ? 1 : 0.25); });
    if (right != null && point.playerId) practice.bonus[point.playerId] = (practice.bonus[point.playerId] || 0) + (right ? 0.1 : -0.05);
    const entry = { id, score, grade: practiceGrade(score), line, calls: callsLine(result), right, top };
    practice.marks.push(entry);
    return entry;
  }

  /** The staff take a drill. The better the assistants, the more often they see what matters. */
  function staffDrill(practice, id, rng = Math.random) {
    const result = simulateDrill(id, practice.groups, rng);
    const point = coachingPoint(id, result, practice.groups);
    const team = GM.core.getUserTeam();
    const eye = (GM.staff.rating(team, 'assistantOffense') + GM.staff.rating(team, 'assistantDefense')) / 2;
    const sees = GM.core.clamp(0.25 + (eye - 60) * 0.0125, 0.15, 0.75);
    const wrong = point && point.options.find(o => o[0] !== point.right)[0];
    return closeDrill(practice, id, result, point, point && (rng() < sees ? point.right : wrong));
  }

  /** Ends the practice and keeps it for the next day's training. Drills not reached are taken by the staff. */
  function finishPractice(practice) {
    const state = GM.core.getState();
    const { plural } = GM.core;
    practice.drills.slice(practice.marks.length).forEach(id => { staffDrill(practice, id).staff = practice.how === 'led'; });
    const pace = GM.data.PRACTICE_PACE[practice.pace];
    const score = Math.round(sum(practice.marks.map(m => m.score)) / practice.marks.length);
    const team = GM.core.getUserTeam();
    const { clamp } = GM.core;
    const famGain = practice.how === 'led' ? clamp(Math.round((score - 35) / 14) + 1, 1, 5) : clamp(Math.round((score - 45) / 20), 0, 2);
    if (team?.tactics && famGain) {
      const t = team.tactics;
      if (!t.familiarity || typeof t.familiarity !== 'object') t.familiarity = { offense: {}, defense: {} };
      t.familiarity.offense = t.familiarity.offense && typeof t.familiarity.offense === 'object' ? t.familiarity.offense : {};
      t.familiarity.defense = t.familiarity.defense && typeof t.familiarity.defense === 'object' ? t.familiarity.defense : {};
      if (t.offense) t.familiarity.offense[t.offense] = clamp((t.familiarity.offense[t.offense] ?? 25) + famGain, 0, 100);
      if (t.defense) t.familiarity.defense[t.defense] = clamp((t.familiarity.defense[t.defense] ?? 25) + famGain, 0, 100);
    }
    const fx = practice.effects || { form: {}, vision: {}, morale: {} };
    const touched = new Set([...Object.keys(practice.bonus || {}), ...Object.keys(practice.learn || {}), ...Object.keys(fx.form || {}), ...Object.keys(fx.vision || {}), ...Object.keys(fx.morale || {})]);
    let formCount = 0;
    touched.forEach(pid => {
      const p = GM.core.findPlayerById(pid);
      if (!p || p.teamId !== state.userTeamId) return;
      const b = practice.bonus[pid] || 0;
      const l = practice.learn[pid] || 0;
      const df = (fx.form[pid] || 0) + (b >= 0.05 ? 2 : b < 0 ? -1 : score >= 70 ? 1 : 0);
      const dv = (fx.vision[pid] || 0) + (l >= 0.5 ? 2 : l > 0 ? 1 : 0);
      const dm = (fx.morale[pid] || 0) + (score >= 72 ? 2 : score < 40 ? -1 : 0);
      if (df) { p.form = clamp((p.form ?? 50) + df, 10, 100); if (df > 0) formCount += 1; }
      if (dv) p.vision = clamp((p.vision ?? 50) + dv, 10, 100);
      if (dm) p.morale = clamp((p.morale ?? 75) + dm, 10, 100);
    });
    state.practice = {
      season: state.season,
      day: next(state),
      club: state.userTeamId,
      how: practice.how,
      sessions: practice.sessions,
      pace: practice.pace,
      load: pace.load,
      effect: Number(((0.68 + 0.006 * score) * pace.gain).toFixed(3)),
      score,
      grade: practiceGrade(score),
      marks: practice.marks,
      bonus: practice.bonus,
      learn: practice.learn,
      applied: { fam: famGain, formCount }
    };
    GM.core.logDecision('training', practice.how === 'led' ? 'practice_led' : 'practice_simulated', { sessions: practice.sessions, pace: practice.pace, grade: state.practice.grade });
    GM.core.saveState();
    return { ok: true, message: `Practice ${state.practice.grade}. ${effectText(state.practice)}${famGain ? ` · +${famGain} Familiarity` : ''}.` };
  }

  /** "Training +12%" */
  function effectText(practice) {
    const by = Math.round((practice.effect - 1) * 100);
    return `Training ${by < 0 ? '-' : '+'}${Math.abs(by)}%`;
  }

  function simulatePractice() {
    const bar = practiceBar(GM.core.getState());
    if (bar) return { ok: false, message: bar };
    return finishPractice(openPractice('simulated'));
  }

  Object.assign(GM.sim, {
    practicePlan, setPracticePlan, practiceDone, practiceToday, practiceBar, practiceGroups, nextRival, simulateDrill,
    drillCalls, drillAdvice, drillSlip, answerSlip, helperFor,
    judgeDrill: judge, practiceGrade, coachingPoint, openPractice, closeDrill, staffDrill, finishPractice, simulatePractice, effectText,
    PRACTICE_BOX: BOX
  });
})(window.GM = window.GM || {});
