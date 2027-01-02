(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Possession engine used as the coached-game fallback when Unity cannot run.
   * Unity is the coached engine. This file reads the same tactic table and the
   * same matchSpec orders (tactics, rotation, playbook) so a fallback game
   * starts from the same plan. No DOM and no rendering: each call to
   * nextPossession() resolves one trip and returns a record that a renderer can
   * act out (2D, 3D, or an external client). Court positions are in feet with
   * the offence attacking +x: rim at x=41.75, sideline at z=25.
   */

  const QUARTER = 720;
  const OVERTIME = 300;
  const RIM_X = 41.75;
  const TIMEOUTS = 7;
  const FOUL_LIMIT = 6;
  const BONUS = 5;

  const BASE_PLAYS = {
    auto: { label: 'Auto', short: 'Auto', hint: 'Run the called offense' },
    pnr: { label: 'Pick & Roll', short: 'Pick & Roll', hint: 'Your ball handler off a big screen' },
    iso: { label: 'Isolation', short: 'Isolation', hint: 'Clear out for one player' },
    post: { label: 'Post Up', short: 'Post Up', hint: 'Feed a big on the block' },
    three: { label: 'Spot-Up 3', short: 'Spot-Up 3', hint: 'Screen a shooter open' },
    cut: { label: 'Backdoor Cut', short: 'Backdoor', hint: 'Punish tight or pressing defenses' }
  };
  const PLAYS = { ...BASE_PLAYS };
  function syncPlays() {
    if (GM.data && GM.data.PLAYBOOK_PLAYS) Object.assign(PLAYS, GM.data.PLAYBOOK_PLAYS);
    return PLAYS;
  }
  function playDef(id) {
    if (!id) return null;
    syncPlays();
    return (GM.data && GM.data.PLAYBOOK_PLAYS && GM.data.PLAYBOOK_PLAYS[id]) || BASE_PLAYS[id] || null;
  }
  syncPlays();

  const SHOUTS = {
    encourage: { label: 'Encourage', hint: 'Lifts players low on confidence' },
    demand: { label: 'Demand More', hint: 'More effort, costs energy' },
    calm: { label: 'Calm Down', hint: 'Fewer turnovers and fouls' },
    praise: { label: 'Praise', hint: 'Works when you are playing well' },
    focus: { label: 'Lock In', hint: 'Sharpens defensive rotations & attention' },
    push: { label: 'Push Pace', hint: 'Accelerates transition attacks' },
    share: { label: 'Move the Ball', hint: 'Boosts passing & assist creation' },
    fire: { label: 'Fire Them Up', hint: 'Big momentum swing, high risk/reward' }
  };

  const TALKS = {
    calm: { label: 'Trust the plan', pre: 'You know the plan and you have put in the work. Go and play.', text: 'Stay with what we worked on. The shots will come.' },
    fire: { label: 'Light a fire', pre: 'They think they can push you around. Hit them first.', text: 'That is not good enough. I want to see some fight.' },
    praise: { label: 'Praise them', pre: 'I would not swap this group for anyone. Enjoy it out there.', text: 'Great work. Keep doing exactly that.' },
    focus: { label: 'Lock in on defense', pre: 'First five possessions, five stops. Set the tone.', text: 'Get stops. Everything starts at that end.' }
  };

  // Shot mix by zone: rim, mid, three.
  const SET_MIX = {
    '5-Out Pace': [0.36, 0.14, 0.50],
    'Motion 2K': [0.42, 0.20, 0.38],
    'Horns Flare': [0.38, 0.22, 0.40],
    'Triangle Split': [0.40, 0.31, 0.29],
    'Pick & Roll Spread': [0.44, 0.17, 0.39]
  };
  const PLAY_MIX = {
    pnr: [0.52, 0.22, 0.26],
    iso: [0.42, 0.36, 0.22],
    post: [0.62, 0.32, 0.06],
    three: [0.04, 0.10, 0.86],
    cut: [0.82, 0.08, 0.10]
  };
  // Percentage-point change to opponent make chance by zone, then turnovers, fouls, energy drain.
  const SHELLS = {
    'Drop Coverage': { rim: -0.035, mid: 0.025, three: 0.015, to: 0, foul: 0, drain: 1 },
    'Switch Everything': { rim: 0.035, mid: -0.015, three: -0.02, to: 0, foul: 0, drain: 1.05 },
    'Ice Side P&R': { rim: -0.015, mid: -0.01, three: 0.01, to: 0.005, foul: 0, drain: 1 },
    '2-3 Zone': { rim: -0.04, mid: 0, three: 0.045, to: 0.003, foul: -0.02, drain: 0.88 },
    'Full-Court Press': { rim: 0.032, mid: 0, three: 0, to: 0.045, foul: 0.03, drain: 1.35 }
  };
  const intensityOf = name => GM.data.tacticRule('defIntensity', name);
  const boardsOf = name => GM.data.tacticRule('crashBoards', name);
  const threesOf = name => GM.data.tacticRule('threeVolume', name);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Ratings with what the coach's stat targets make a player lean on, and let go. */
  function withTargets(ratings, lean) {
    Object.entries(GM.core.targetNudges(lean)).forEach(([key, by]) => { if (ratings[key] != null) ratings[key] = clamp(ratings[key] + by, 25, 99); });
    return ratings;
  }
  GM.match.withTargets = withTargets;

  function createMatch({ homeId, awayId, userTeamId, isPlayoff = false, label = '', seed = null }) {
    const { getTeam, getTeamPlayers, computeTeamChemistry } = GM.core;
    const rng = seed == null ? Math.random : seededRandom(seed);
    const rand = (lo, hi) => lo + rng() * (hi - lo);
    const chance = p => rng() < p;
    const pickWeighted = (items, weightOf) => {
      const weights = items.map(i => Math.max(0.0001, weightOf(i)));
      let r = rng() * weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    };

    function buildSide(teamId) {
      const { team, rotation, tactics, starters } = GM.match.ordersOf(teamId);
      const { minutesById } = rotation;
      // What he was told in the week is on his mind from the tip, until a timeout changes it.
      const briefs = GM.core.targetBriefs(team, rotation);
      const leans = GM.core.targetLean(team, rotation);
      const available = getTeamPlayers(teamId, 'NBA').filter(p => !p.injury);
      const chem = computeTeamChemistry(team, getTeamPlayers(teamId, 'NBA'));
      const players = {};
      const numbers = jerseys(available);
      const called = shortNames(available);
      available.forEach(p => {
        players[p.id] = {
          id: p.id,
          name: p.name,
          last: called[p.id],
          number: numbers[p.id],
          pos: GM.core.placeOf(team, p),
          posLabel: GM.core.posLabel(p),
          place: GM.core.effectFor(team, p),
          heightCm: p.heightCm || 200,
          overall: GM.core.ratingAt(p, GM.core.placeOf(team, p)),
          archetype: p.archetype,
          archetypeFamily: GM.core.archetypeFamily(p.archetype),
          shooting: p.buckets.shooting,
          technical: p.buckets.technical,
          physical: p.buckets.physical,
          iq: p.buckets.iq,
          badges: (p.badges || []).reduce((m, b) => { m[b.id] = b.tier; return m; }, {}),
          form: p.form == null ? 74 : p.form,
          targetMin: minutesById[p.id] || 0,
          ratings: withTargets({ ...GM.core.attributesFor(p), ...GM.core.intangiblesFor(p) }, leans[p.id]),
          vision: GM.core.visionOf(p),
          lessons: { ...p.lessons },
          brief: briefs[p.id] || { kind: '', fits: 0 },
          energy: clamp(p.fitness == null ? 90 : p.fitness, 45, 100),
          confidence: clamp(50 + ((p.morale || 75) - 75) * 0.5 + ((p.form || 74) - 74) * 0.5, 20, 80),
          foulsOut: false
        };
      });
      const lineup = starters.slice();
      return {
        id: teamId,
        name: team.name,
        short: team.short,
        ai: teamId !== userTeamId,
        coach: Math.round(GM.staff.bench(team)),
        chemistry: chem.courtOvrBonus,
        known: { offense: { ...team.tactics.familiarity?.offense }, defense: { ...team.tactics.familiarity?.defense } },
        tactics: { ...tactics, playbook: tactics.playbook.slice() },
        players,
        lineup,
        score: 0,
        byQuarter: [],
        fouls: 0,
        timeouts: TIMEOUTS,
        momentum: 0,
        run: 0,
        focusTarget: teamId === userTeamId && GM.core.offenseOrder ? (GM.core.firstOption(GM.core.offenseOrder(team)) || null) : null,
        play: { type: 'auto', playerId: null, keep: false },
        doubleId: null,
        matchups: {},
        subQueue: [],
        // The assistant leaves the starters on for the first four minutes, even with a better man on the bench.
        holds: Object.fromEntries(lineup.map(id => [id, 240])),
        shoutReadyAt: 0,
        shoutsUsed: {},
        effect: { effort: 0, calm: 0, until: 0 },
        lastTimeoutAt: -999
      };
    }

    const sides = [buildSide(homeId), buildSide(awayId)];
    // Set against set decides more between level squads than when one is far better.
    const even = GM.core.evenness(...[homeId, awayId].map(id => GM.core.levelOf(getTeam(id))));
    const userSide = sides.findIndex(s => s.id === userTeamId);
    const box = {};
    sides.forEach(side => Object.values(side.players).forEach(p => {
      box[p.id] = {
        teamId: side.id, min: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0,
        oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, pm: 0
      };
    }));

    const m = {
      even,
      homeId, awayId, isPlayoff, label, sides, userSide, box,
      q: 1,
      clock: QUARTER,
      offense: 0,
      tipWinner: 0,
      startType: 'tip',
      carryShotClock: null,
      over: false,
      autoSubs: false,
      autoCoach: false,
      breakPending: null,
      events: [],
      decisions: [],
      shots: [],
      moraleDelta: {},
      taught: {},
      talks: [],
      moves: {},
      possessions: 0
    };

    const elapsed = () => (m.q <= 4 ? (m.q - 1) * QUARTER + (QUARTER - m.clock) : 4 * QUARTER + (m.q - 5) * OVERTIME + (OVERTIME - m.clock));
    const clockText = (sec = m.clock) => {
      const s = Math.max(0, Math.ceil(sec));
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };
    const onFloor = side => side.lineup.map(id => side.players[id]);
    const bench = side => Object.values(side.players).filter(p => !side.lineup.includes(p.id));
    const sideOf = playerId => sides.find(s => s.players[playerId]);
    const margin = idx => sides[idx].score - sides[1 - idx].score;

    function log(type, text, extra = {}) {
      const event = { q: m.q, clock: clockText(extra.at), type, text, hScore: sides[0].score, aScore: sides[1].score, ...extra };
      delete event.at;
      m.events.push(event);
      return event;
    }

    function decide(type, detail, auto = false) {
      if (userSide < 0) return;
      m.decisions.push({ q: m.q, clock: clockText(), margin: margin(userSide), type, detail, auto });
    }

    // ---- ratings -----------------------------------------------------------

    function condition(p) {
      const tired = p.energy >= 70 ? 1 : 1 - (70 - p.energy) * 0.0042;
      return tired * (1 + (p.confidence - 50) * 0.0009);
    }
    const skill = (p, key) => (p[key] + p.place) * condition(p);
    const defence = p => (skill(p, 'iq') * 0.45 + skill(p, 'physical') * 0.55) + ((p.archetypeFamily || GM.core.archetypeFamily(p.archetype)) === 'Two-Way Anchor' ? 4 : (p.archetypeFamily || GM.core.archetypeFamily(p.archetype)) === '3&D Wing' ? 3 : 0);
    const badge = (p, id) => (p.badges[id] || 0);
    const effort = side => (elapsed() < side.effect.until ? side.effect : { effort: 0, calm: 0 });

    function usage(p) {
      const base = Math.pow(Math.max(1, (skill(p, 'shooting') + skill(p, 'technical') + p.overall) / 3 - 52), 1.7);
      const side = sides.find(s => s.players[p.id]);
      const lean = side && GM.core.usageLean ? GM.core.usageLean(GM.core.getTeam(side.id), p.id).pts : 1;
      return base * lean;
    }

    function zoneMix(side, play) {
      const base = SET_MIX[side.tactics.offense] || SET_MIX['Motion 2K'];
      const pMix = playDef(play)?.mix || PLAY_MIX[play];
      const mix = (pMix ? base.map((v, i) => v * 0.3 + pMix[i] * 0.7) : base).slice();
      const shift = threesOf(side.tactics.threeVolume).mix;
      mix[2] = clamp(mix[2] + shift, 0.03, 0.9);
      mix[0] = Math.max(0.05, mix[0] - shift * 0.6);
      mix[1] = Math.max(0.05, mix[1] - shift * 0.4);
      const pull = clamp((side.tactics.look || 0) * 0.06, -mix[1] * 0.5, mix[0] * 0.5);
      mix[0] -= pull;
      mix[1] += pull;
      return mix;
    }

    /** Who guards whom. The coach's assignments win, then everyone else matches up in lineup order. */
    function matchupsFor(defSide, offSide) {
      const map = {};
      const free = defSide.lineup.slice();
      offSide.lineup.forEach(offId => {
        const wanted = defSide.matchups[offId];
        if (wanted && free.includes(wanted)) {
          map[offId] = wanted;
          free.splice(free.indexOf(wanted), 1);
        }
      });
      offSide.lineup.forEach((offId, i) => {
        if (map[offId]) return;
        const natural = defSide.lineup[i];
        const pick = free.includes(natural) ? natural : free[0];
        map[offId] = pick;
        free.splice(free.indexOf(pick), 1);
      });
      return map;
    }

    function spotFor(zone) {
      if (zone === 'rim') return { x: RIM_X - rand(0.5, 3.5), z: rand(-3, 3) };
      if (zone === 'three') {
        if (chance(0.3)) return { x: rand(34, 41), z: (chance(0.5) ? 1 : -1) * 22.6 };
        const a = rand(-1.1, 1.1);
        const r = rand(24.4, 26.5);
        return { x: RIM_X - Math.cos(a) * r, z: clamp(Math.sin(a) * r, -22, 22) };
      }
      const a = rand(-1.3, 1.3);
      const r = rand(9, 18);
      return { x: RIM_X - Math.cos(a) * r, z: Math.sin(a) * r };
    }

    // ---- coaching ----------------------------------------------------------

    /** byHand holds the ids the coach asked for, so only the assistant's changes are logged as automatic. */
    function applySubs(side, byHand = new Set()) {
      const applied = [];
      side.subQueue.forEach(({ outId, inId }) => {
        const slot = side.lineup.indexOf(outId);
        const incoming = side.players[inId];
        if (slot < 0 || !incoming || incoming.foulsOut || side.lineup.includes(inId)) return;
        side.lineup[slot] = inId;
        applied.push({ outId, inId });
      });
      side.subQueue = [];
      if (applied.length) {
        orderLineup(side);
        log('sub', `${side.short} sub: ${applied.map(s => `${side.players[s.inId].last} for ${side.players[s.outId].last}`).join(', ')}.`, { teamId: side.id });
        if (sides.indexOf(side) === userSide) applied.filter(s => !byHand.has(s.inId)).forEach(s => decide('sub', s, true));
      }
      return applied;
    }

    function orderLineup(side) {
      const order = ['PG', 'SG', 'SF', 'PF', 'C'];
      side.lineup.sort((a, b) => {
        const pa = side.players[a];
        const pb = side.players[b];
        return order.indexOf(pa.pos) - order.indexOf(pb.pos) || pa.heightCm - pb.heightCm;
      });
    }

    /** Assistant rotation: rests tired players, protects foul trouble, closes with the best five. */
    function planRotation(side) {
      const gone = elapsed();
      const closing = m.q >= 4 && m.clock < 330 && Math.abs(margin(0)) <= 14;
      const garbage = m.q === 4 && m.clock < 300 && Math.abs(margin(0)) >= 22;
      const perfAdj = p => {
        const b = box[p.id];
        if (!b) return 0;
        const hot = (b.fga >= 4 && b.fgm / b.fga >= 0.56) || b.pts >= 16 || p.confidence >= 74;
        const cold = b.fga >= 5 && b.fgm / b.fga <= 0.24 && b.pts <= 6;
        return (hot ? 9 : 0) + (cold ? -6 : 0) + clamp((p.confidence - 50) * 0.12, -4, 5);
      };
      const value = p => {
        const share = Math.max(0.12, gone / (4 * QUARTER));
        const owed = p.targetMin * share - box[p.id].min;
        const foulTrouble = box[p.id].pf >= Math.min(5, m.q + 1) && !closing ? 14 : 0;
        const fatigue = Math.max(0, 74 - p.energy) * (closing ? 0.28 : 0.92);
        const roleBonus = ((p.roleRank ?? 2) - 2) * (closing ? 3.2 : 2.2);
        if (garbage) return -p.overall - fatigue;
        return p.overall * (closing ? 1.45 : 0.68) + clamp(owed * 3.0, -16, 16) * (closing ? 0.2 : 1) + perfAdj(p) + roleBonus - foulTrouble - fatigue;
      };
      const queued = new Set(side.subQueue.flatMap(s => [s.outId, s.inId]));
      // The coach's own changes stand for a few minutes before the assistant may touch them.
      Object.keys(side.holds).filter(id => side.holds[id] > gone).forEach(id => queued.add(id));
      const outs = onFloor(side).filter(p => !queued.has(p.id)).sort((a, b) => value(a) - value(b));
      const ins = bench(side).filter(p => !p.foulsOut && !queued.has(p.id) && (p.targetMin > 0 || garbage)).sort((a, b) => value(b) - value(a));
      const posOf = p => (Array.isArray(p.eligiblePos) && p.eligiblePos.length ? p.eligiblePos : [p.pos]);
      const canCover = (incoming, outgoing) => {
        const inPos = posOf(incoming);
        const outPos = posOf(outgoing);
        return inPos.some(pos => outPos.includes(pos));
      };
      outs.forEach(out => {
        const idx = ins.findIndex(p => canCover(p, out) && value(p) > value(out) + 6);
        const wide = ins.findIndex(p => value(p) > value(out) + 14);
        const use = idx >= 0 ? idx : wide;
        if (use < 0) return;
        side.subQueue.push({ outId: out.id, inId: ins[use].id });
        ins.splice(use, 1);
      });
    }

    function takeTimeout(side, auto) {
      if (side.timeouts <= 0) return false;
      const idx = sides.indexOf(side);
      const other = sides[1 - idx];
      side.timeouts -= 1;
      side.lastTimeoutAt = elapsed();
      other.momentum *= 0.35;
      side.momentum = Math.max(side.momentum, 0);
      other.run = 0;
      sides.forEach(s => {
        onFloor(s).forEach(p => { p.energy = clamp(p.energy + 5, 0, 100); });
        bench(s).forEach(p => { p.energy = clamp(p.energy + 4, 0, 100); });
      });
      onFloor(side).forEach(p => { p.confidence = clamp(p.confidence + 3, 5, 95); });
      log('timeout', `Timeout ${side.name}. ${side.timeouts} left.`, { teamId: side.id });
      if (idx === userSide) decide('timeout', { left: side.timeouts }, auto);
      return true;
    }

    function runAssistant(side) {
      const idx = sides.indexOf(side);
      const other = sides[1 - idx];
      const t = side.tactics;
      const behind = -margin(idx);
      const note = (type, detail) => { if (idx === userSide) decide(type, detail, true); };
      if (other.run >= 9 && side.timeouts > 1 && elapsed() - side.lastTimeoutAt > 150) takeTimeout(side, true);
      if (!chance(0.04 + side.coach * 0.0006)) return;
      const late = m.q >= 4 && m.clock < 360;
      if (late && behind >= 9 && t.defense !== 'Full-Court Press') {
        t.defense = 'Full-Court Press';
        t.threeVolume = 'High';
        t.pace = Math.min(110, t.pace + 6);
        note('defense', t.defense);
        log('tactic', `${side.short} switch to a full-court press.`, { teamId: side.id });
      } else if (t.defense === 'Full-Court Press' && (behind < 3 || side.fouls >= BONUS)) {
        t.defense = 'Drop Coverage';
        note('defense', t.defense);
        log('tactic', `${side.short} call off the press.`, { teamId: side.id });
      } else {
        const zones = zoneTotals(1 - idx);
        if (zones.three.fga >= 12 && zones.three.pct > 0.44 && t.defense !== 'Switch Everything') {
          t.defense = 'Switch Everything';
          note('defense', t.defense);
          log('tactic', `${side.short} start switching to take away the three.`, { teamId: side.id });
        } else if (zones.rim.fga >= 14 && zones.rim.pct > 0.68 && t.defense !== '2-3 Zone') {
          t.defense = '2-3 Zone';
          note('defense', t.defense);
          log('tactic', `${side.short} drop into a 2-3 zone to protect the rim.`, { teamId: side.id });
        }
      }
      const hot = other.lineup.map(id => other.players[id]).sort((a, b) => box[b.id].pts - box[a.id].pts)[0];
      side.doubleId = hot && box[hot.id].pts >= 24 && box[hot.id].fgm / Math.max(1, box[hot.id].fga) > 0.52 ? hot.id : null;
    }

    function zoneTotals(sideIdx) {
      const out = {};
      ['rim', 'mid', 'three'].forEach(zone => {
        const list = m.shots.filter(s => s.side === sideIdx && s.zone === zone);
        const fgm = list.filter(s => s.made).length;
        out[zone] = { fga: list.length, fgm, pct: list.length ? fgm / list.length : 0 };
      });
      return out;
    }

    // ---- possession --------------------------------------------------------

    function addFoul(defSide, fouler, at) {
      box[fouler.id].pf += 1;
      defSide.fouls += 1;
      if (box[fouler.id].pf >= FOUL_LIMIT) {
        fouler.foulsOut = true;
        log('foulout', `${fouler.name} fouls out.`, { teamId: defSide.id, playerId: fouler.id, at });
      }
    }

    function replaceFouledOut(side) {
      onFloor(side).filter(p => p.foulsOut).forEach(out => {
        side.subQueue = side.subQueue.filter(s => s.outId !== out.id);
        const taken = new Set(side.subQueue.map(s => s.inId));
        const sub = bench(side)
          .filter(p => !p.foulsOut && !taken.has(p.id))
          .sort((a, b) => ((b.pos === out.pos) - (a.pos === out.pos)) * 6 + b.overall - a.overall)[0];
        // With nobody left on the bench the player stays on, as the real rule allows.
        if (sub) side.subQueue.push({ outId: out.id, inId: sub.id });
      });
    }

    function points(sideIdx, player, pts) {
      const side = sides[sideIdx];
      const other = sides[1 - sideIdx];
      side.score += pts;
      side.byQuarter[m.q - 1] = (side.byQuarter[m.q - 1] || 0) + pts;
      box[player.id].pts += pts;
      side.lineup.forEach(id => { box[id].pm += pts; });
      other.lineup.forEach(id => { box[id].pm -= pts; });
      side.run += pts;
      other.run = 0;
      side.momentum = clamp(side.momentum + pts * 4, -100, 100);
      other.momentum = clamp(other.momentum - pts * 3, -100, 100);
    }

    function shootFreeThrows(sideIdx, shooter, count) {
      const results = [];
      for (let i = 0; i < count; i++) {
        const made = chance(clamp(0.5 + (skill(shooter, 'shooting') - 60) * 0.0105, 0.42, 0.94));
        box[shooter.id].fta += 1;
        if (made) {
          box[shooter.id].ftm += 1;
          points(sideIdx, shooter, 1);
        }
        results.push(made);
      }
      return results;
    }

    function rebound(offSide, defSide) {
      const crash = boardsOf(offSide.tactics.crashBoards).oreb;
      const boxOut = boardsOf(defSide.tactics.crashBoards).boxOut;
      const weight = p => Math.pow((skill(p, 'physical') * 0.6 + (p.heightCm - 170) * 0.9) / 60, 3) * (1 + badge(p, 'rebound_chaser') * 0.08);
      const off = onFloor(offSide);
      const def = onFloor(defSide);
      const offW = off.reduce((s, p) => s + weight(p), 0) * 0.33 * crash * boxOut * (defSide.tactics.defense === '2-3 Zone' ? 1.12 : 1);
      const defW = def.reduce((s, p) => s + weight(p), 0);
      const offensive = chance(offW / (offW + defW));
      const player = pickWeighted(offensive ? off : def, weight);
      box[player.id][offensive ? 'oreb' : 'dreb'] += 1;
      return { playerId: player.id, offensive };
    }

    /** What the plan is worth to one side: the set, the answer to the other bench, and five players who know it. */
    function planWorth(side, kind, counter) {
      const five = onFloor(side);
      const vision = five.reduce((sum, p) => sum + p.vision, 0) / five.length;
      const ratings = five.map(p => p.ratings);
      return GM.core.planEdge({
        fit: GM.core.setFits(kind, ratings)[side.tactics[kind]] || 0,
        balance: GM.core.squadBalance(ratings).worth,
        counter,
        known: side.known[kind][side.tactics[kind]] ?? 25,
        vision,
        coach: side.coach
      });
    }

    /** A player told what to do does more of it, and does it better when it suits him. */
    function briefed(p, zone) {
      const { kind, fits } = p.brief;
      const wanted = { shoot: 1, space: zone === 'three' ? 1 : 0, attack: zone === 'rim' ? 1 : 0 }[kind] || 0;
      return wanted * (fits ? 0.02 : -0.01);
    }

    function brief(playerId, kind, fits, gain) {
      const p = user().players[playerId];
      p.brief = { kind, fits };
      p.vision = clamp(p.vision + gain, 5, 100);
      decide('answer', { playerId, kind });
    }

    function makeChance({ shooter, defender, zone, offSide, defSide, play, transition, helped, doubled, rushed }) {
      const shell = SHELLS[defSide.tactics.defense] || SHELLS['Drop Coverage'];
      const grit = intensityOf(defSide.tactics.defIntensity);
      const attack = zone === 'rim'
        ? skill(shooter, 'physical') * 0.55 + skill(shooter, 'technical') * 0.45 + badge(shooter, 'posterizer')
        : skill(shooter, 'shooting') * 0.8 + skill(shooter, 'technical') * 0.2 + badge(shooter, 'deadeye') + (zone === 'three' ? badge(shooter, 'limitless_range') : 0);
      const guard = defence(defender) + badge(defender, zone === 'rim' ? 'anchor_rim' : 'challenger');
      const reach = (shooter.heightCm - defender.heightCm) * (zone === 'three' ? 0.0008 : 0.0018);
      const base = { rim: 0.575, mid: 0.392, three: 0.338 }[zone];
      let p = base + (attack - guard) * (zone === 'three' ? 0.0021 : 0.0026) + reach;
      const risk = defSide.tactics.risk || 0;
      p += shell[zone] + grit.make + risk * 0.008;
      p += (offSide.chemistry - defSide.chemistry) * 0.0025;
      p += clamp(offSide.momentum - defSide.momentum, -100, 100) * 0.0002;
      p += (sides[0] === offSide ? 0.009 : -0.009);
      p += (planWorth(offSide, 'offense', GM.core.counterOf(offSide.tactics.offense, defSide.tactics.defense) * even) - planWorth(defSide, 'defense', 0)) * 0.034;
      p += briefed(shooter, zone) - (['clamp', 'anchor'].includes(defender.brief.kind) ? (defender.brief.fits ? 0.02 : 0.005) : 0);
      p += (effort(offSide).effort - effort(defSide).effort) * 0.012;
      if (transition) p += zone === 'rim' ? 0.1 : 0.02;
      if (helped) p += 0.035;
      if (doubled) p -= 0.075;
      if (rushed) p -= 0.08;
      const pDef = playDef(play);
      if (pDef && pDef.makeBonus) p += pDef.makeBonus;
      if (pDef && pDef.bestAgainst && pDef.bestAgainst.includes(defSide.tactics.defense)) p += 0.035;
      if (pDef && pDef.weakAgainst && pDef.weakAgainst.includes(defSide.tactics.defense)) p -= 0.025;
      if ((play === 'cut' || play === 'princeton_chin') && (defSide.tactics.defIntensity === 'Aggressive' || defSide.tactics.defense === 'Full-Court Press')) p += 0.03;
      if (play === 'cut' && defSide.tactics.defense === '2-3 Zone') p -= 0.025;
      if (play === 'three' && defSide.tactics.defense === '2-3 Zone') p += 0.015;
      if (play === 'iso' && defSide.tactics.defense === 'Switch Everything') p += 0.015;
      if (play === 'pnr' && defSide.tactics.defense === 'Switch Everything') p -= 0.01;
      return clamp(p, 0.08, 0.93);
    }

    function choosePlay(offSide) {
      const called = offSide.play;
      const onCourt = id => id && offSide.lineup.includes(id);
      if (called.type !== 'auto') {
        const play = { type: called.type, playerId: onCourt(called.playerId) ? called.playerId : null, called: true };
        if (!called.keep) offSide.play = { type: 'auto', playerId: null, keep: false };
        return play;
      }
      const book = offSide.tactics.playbook;
      if (Array.isArray(book) && book.length) {
        if (rng() < 0.55) return { type: book[Math.floor(rng() * book.length)], playerId: null, called: false };
        return { type: 'auto', playerId: null, called: false };
      }
      const bySet = { 'Pick & Roll Spread': ['pnr', 'pnr', 'three'], 'Triangle Split': ['post', 'cut', 'auto'], 'Horns Flare': ['three', 'pnr', 'auto'] };
      const options = bySet[offSide.tactics.offense] || ['auto', 'auto', 'pnr', 'cut', 'iso', 'three'];
      return { type: options[Math.floor(rng() * options.length)], playerId: null, called: false };
    }

    function pickShooter(offSide, play, zone) {
      const five = onFloor(offSide);
      const pDef = playDef(play.type);
      const role = pDef?.role || '';
      if (play.playerId && chance(role === 'roller' || play.type === 'pnr' ? 0.55 : 0.8)) return offSide.players[play.playerId];
      const w = p => {
        let v = Math.pow(usage(p), 1 + (offSide.tactics.star || 0) * 0.25);
        if (zone === 'three') v *= Math.pow(p.shooting / 75, 4);
        if (zone === 'rim') v *= Math.pow((p.physical + p.technical) / 150, 2);
        if (role === 'big' || play.type === 'post') v *= p.pos === 'C' || p.pos === 'PF' ? 2.8 : 0.55;
        else if (role === 'roller' || play.type === 'pnr') v *= p.pos === 'PG' || p.pos === 'C' || p.pos === 'PF' ? 1.75 : 0.85;
        else if (role === 'shooter') v *= Math.pow(p.shooting / 72, 2.2);
        else if (role === 'cutter') v *= Math.pow((p.iq + p.physical) / 145, 1.8);
        else if (role === 'handler' || role === 'iso') v *= Math.pow((p.technical + p.shooting) / 145, 1.5);
        if (offSide.focusTarget === p.id) {
          const clubBest = Math.max(...Object.values(offSide.players).map(man => man.overall || 0));
          // A lesser player named first needs a bigger pull. The club's best player already leads without taking the night.
          v *= (clubBest - (p.overall || 0)) >= 4 ? 2.25 : 1.55;
        }
        v *= { shoot: 1.35, attack: zone === 'rim' ? 1.35 : 1, space: zone === 'three' ? 1.35 : 0.9, feed: 0.7, rest: 0.6 }[p.brief.kind] || 1;
        return v;
      };
      return pickWeighted(five, w);
    }

    /** Pass chain that ends with the shooter. The last passer gets the assist if the shot counts as assisted. */
    function buildTouches(offSide, shooter, play, dur, startType, firstId) {
      const five = offSide.lineup;
      const order = GM.core.offenseOrder ? GM.core.offenseOrder(GM.core.getTeam(offSide.id)) : null;
      const lead = order && (order.builtAround || order.first);
      const handler = firstId && five.includes(firstId) ? firstId : (lead && five.includes(lead) ? lead : five[0]);
      const chain = [handler];
      if (firstId && handler !== five[0] && startType === 'rebound' && dur > 6) chain.push(five[0]);
      const pDef = playDef(play.type);
      const minPasses = pDef && typeof pDef.passes === 'number' ? pDef.passes : (play.type === 'iso' ? 0 : 1);
      const extra = minPasses === 0 ? 0 : dur > 9 ? Math.floor(rng() * (3 + (offSide.tactics.ball || 0))) + (dur > 6 ? minPasses : 0) : (dur > 6 ? minPasses : 0);
      for (let i = 0; i < extra; i++) {
        const options = five.filter(id => id !== chain[chain.length - 1] && id !== shooter.id);
        // Playmakers touch the ball more, so the best passers collect the assists.
        const w = options.map(id => {
          const man = offSide.players[id];
          const family = man.archetypeFamily || (GM.core.archetypeFamily ? GM.core.archetypeFamily(man.archetype) : '');
          const passing = ((man.ratings?.pass || 70) + (man.ratings?.vision || man.vision || 70)) / 2;
          // A playmaker still sets up the shot when he is not the first or second option.
          const setup = family === 'Floor General' ? 1.45 : 1;
          const hub = order && id === order.builtAround ? 1.2 : 1;
          return Math.max(1, passing - 52) * setup * hub;
        });
        let r = rng() * w.reduce((a, b) => a + b, 0), k = 0;
        while (k < w.length - 1 && (r -= w[k]) > 0) k++;
        chain.push(options[k]);
      }
      if (chain[chain.length - 1] !== shooter.id) chain.push(shooter.id);
      const advance = startType === 'orb' ? 0.6 : Math.min(dur * 0.42, 6);
      return chain.map((playerId, i) => ({
        playerId,
        t: i === 0 ? 0 : advance + (dur - advance - 0.9) * (i / chain.length)
      }));
    }

    function drainEnergy(seconds, offSide, defSide) {
      [offSide, defSide].forEach((side, i) => {
        const shell = SHELLS[side.tactics.defense] || SHELLS['Drop Coverage'];
        const grit = intensityOf(side.tactics.defIntensity);
        const work = (i === 1 ? shell.drain * grit.drain : 1) * (1 + (side.tactics.pace - 100) * 0.012) * (1 + effort(side).effort * 0.25);
        onFloor(side).forEach(p => {
          p.energy = clamp(p.energy - seconds * 0.04 * work * (1.35 - p.physical * 0.0042), 5, 100);
          box[p.id].min += seconds / 60;
        });
        bench(side).forEach(p => { p.energy = clamp(p.energy + seconds * 0.03, 0, 99); });
      });
    }

    /** Resolves the next trip down the floor and returns the record a renderer plays back. */
    function nextPossession() {
      if (m.over) return null;
      const subs = [];
      // A missed shot with a defensive board is live ball, so nobody can check in until play stops.
      const deadBall = m.startType !== 'rebound' && m.startType !== 'steal';
      sides.forEach((side, i) => {
        if (side.ai || m.autoCoach) runAssistant(side);
        replaceFouledOut(side);
        if (deadBall || side.lineup.some(id => side.players[id].foulsOut)) {
          const assisted = side.ai || m.autoSubs || m.autoCoach;
          const byHand = new Set(side.subQueue.map(s => s.inId));
          if (assisted) planRotation(side);
          applySubs(side, byHand).forEach(s => subs.push({ side: i, ...s }));
        }
      });

      const offIdx = m.offense;
      const offSide = sides[offIdx];
      const defSide = sides[1 - offIdx];
      const startClock = m.clock;
      const startType = m.startType;
      // Sending bodies to the offensive glass leaves fewer back to stop the break.
      const leak = boardsOf(defSide.tactics.crashBoards).leak;
      const transition = startType === 'steal' || (startType === 'rebound' && chance(0.1 + (offSide.tactics.pace - 96) * 0.012 + leak));
      const play = choosePlay(offSide);
      const matchup = matchupsFor(defSide, offSide);
      const shell = SHELLS[defSide.tactics.defense] || SHELLS['Drop Coverage'];
      const grit = intensityOf(defSide.tactics.defIntensity);
      const record = {
        q: m.q, clockStart: startClock, side: offIdx, startType, transition, subs,
        play: play.type, called: play.called, set: offSide.tactics.offense, defense: defSide.tactics.defense,
        lineups: [sides[0].lineup.slice(), sides[1].lineup.slice()],
        matchup, doubleId: null, scoreStart: [sides[0].score, sides[1].score], segments: [], highlight: null
      };

      let next = null;
      let firstId = m.carrierId || null;
      let segStart = startType;
      let guardLoop = 0;

      while (!next && guardLoop++ < 6) {
        const orb = segStart === 'orb';
        const lateTrail = m.q >= 4 && m.clock < 45 && margin(1 - offIdx) < 0 && margin(1 - offIdx) >= -9;
        const mean = orb ? 4.5 : transition && guardLoop === 1 ? 5.2 : 16.4 - (offSide.tactics.pace - 100) * 0.22 + (offSide.tactics.shot || 0) * 0.9;
        let dur = clamp(mean + (rng() + rng() + rng() - 1.5) * 7.5, orb ? 1.6 : 3.2, orb ? 13 : 23.4);
        const milk = m.q >= 4 && m.clock < 120 && margin(offIdx) > 0;
        if (milk) dur = clamp(dur + 5, 3, 23.4);
        if (m.q >= 4 && m.clock < 60 && margin(offIdx) < -3) dur = Math.min(dur, rand(4, 9));

        // Trailing late, the defence fouls on purpose to stop the clock.
        if (lateTrail && !orb && m.clock > 3) {
          const target = pickWeighted(onFloor(offSide), p => 140 - p.shooting);
          const fouler = defSide.players[matchup[target.id]];
          dur = Math.min(m.clock, rand(2, 5));
          m.clock -= dur;
          drainEnergy(dur, offSide, defSide);
          addFoul(defSide, fouler, m.clock);
          const seg = { start: segStart, dur, touches: [{ playerId: firstId && offSide.lineup.includes(firstId) ? firstId : target.id, t: 0 }], end: { type: 'foul', foulerId: fouler.id, playerId: target.id, intentional: true, fts: [] } };
          if (seg.touches[0].playerId !== target.id) seg.touches.push({ playerId: target.id, t: dur * 0.4 });
          if (defSide.fouls >= BONUS) seg.end.fts = shootFreeThrows(offIdx, target, 2);
          log('foul', `${fouler.last} fouls ${target.last} on purpose.${ftText(target, seg.end.fts)}`, { teamId: defSide.id, playerId: fouler.id });
          record.segments.push(seg);
          next = afterFreeThrows(seg, offIdx) || { offense: offIdx, start: 'side' };
          break;
        }

        const expiring = dur >= m.clock - 0.3;
        if (expiring) dur = Math.max(0.8, m.clock - 0.2);
        const careless = clamp(0.128 - (skill(offSide.players[offSide.lineup[0]], 'technical') - 78) * 0.0018, 0.07, 0.2);
        const toChance = clamp(careless + shell.to + grit.to + (defSide.tactics.risk || 0) * 0.01 + (offSide.tactics.ball || 0) * 0.004 - effort(offSide).calm * 0.014 + effort(defSide).effort * 0.008 - (orb ? 0.06 : 0), 0.03, 0.27);
        const mix = zoneMix(offSide, play.type);
        let zone = transition && guardLoop === 1 ? (chance(0.68) ? 'rim' : 'three') : pickWeighted(['rim', 'mid', 'three'], z => mix[['rim', 'mid', 'three'].indexOf(z)]);
        if (orb && chance(0.6)) zone = 'rim';
        if (expiring && dur < 3) zone = 'three';
        let shooter = pickShooter(offSide, play, zone);

        let doubled = false;
        if (defSide.doubleId && defSide.doubleId === shooter.id) {
          doubled = true;
          record.doubleId = shooter.id;
          // A smart target finds the open man out of the double.
          if (chance(clamp(0.25 + (shooter.iq - 70) * 0.012, 0.1, 0.6))) {
            shooter = pickWeighted(onFloor(offSide).filter(p => p.id !== shooter.id), usage);
            doubled = false;
          }
        } else if (defSide.doubleId && offSide.lineup.includes(defSide.doubleId)) {
          record.doubleId = defSide.doubleId;
        }
        const openLook = record.doubleId && record.doubleId !== shooter.id;

        const touches = buildTouches(offSide, shooter, play, dur, segStart, firstId);
        const seg = { start: segStart, dur, touches, end: null };

        if (!expiring && chance(toChance)) {
          const loser = offSide.players[touches[Math.floor(rng() * touches.length)].playerId];
          const stolen = chance(0.56);
          const thief = stolen ? pickWeighted(onFloor(defSide), p => Math.pow(defence(p) / 70, 3)) : null;
          const at = touches.findIndex(t => t.playerId === loser.id);
          seg.touches = touches.slice(0, at + 1);
          seg.dur = Math.max(1.5, dur * rand(0.5, 0.95), (seg.touches[at].t || 0) + 0.7);
          m.clock = Math.max(0, m.clock - seg.dur);
          drainEnergy(seg.dur, offSide, defSide);
          box[loser.id].to += 1;
          loser.confidence = clamp(loser.confidence - 3, 5, 95);
          offSide.momentum = clamp(offSide.momentum - 6, -100, 100);
          defSide.momentum = clamp(defSide.momentum + 6, -100, 100);
          if (thief) box[thief.id].stl += 1;
          seg.end = { type: 'turnover', playerId: loser.id, stealId: thief ? thief.id : null };
          log('turnover', thief ? `${thief.name} picks off ${loser.last}.` : (chance(0.24) ? `${loser.name} is called for traveling.` : `${loser.name} throws it away.`), { teamId: offSide.id, playerId: loser.id });
          record.segments.push(seg);
          next = { offense: 1 - offIdx, start: thief ? 'steal' : 'side', carrierId: thief ? thief.id : null };
          break;
        }

        // Non-shooting foul: the offence keeps the ball on the side.
        if (!expiring && chance(clamp(0.098 + grit.foul + shell.foul - effort(defSide).calm * 0.012, 0.01, 0.2))) {
          const victim = offSide.players[touches[touches.length - 1].playerId];
          const fouler = defSide.players[matchup[victim.id]];
          seg.dur = Math.max(1.5, dur * rand(0.4, 0.8));
          seg.touches = touches.filter(t => t.t < seg.dur - 0.5);
          const holder = offSide.players[seg.touches[seg.touches.length - 1].playerId];
          m.clock = Math.max(0, m.clock - seg.dur);
          drainEnergy(seg.dur, offSide, defSide);
          addFoul(defSide, fouler, m.clock);
          const bonus = defSide.fouls >= BONUS;
          seg.end = { type: 'foul', foulerId: fouler.id, playerId: holder.id, fts: bonus ? shootFreeThrows(offIdx, holder, 2) : [] };
          log('foul', `Foul on ${fouler.name} (${box[fouler.id].pf} PF).${ftText(holder, seg.end.fts)}`, { teamId: defSide.id, playerId: fouler.id });
          record.segments.push(seg);
          next = bonus ? afterFreeThrows(seg, offIdx) : { offense: offIdx, start: 'side', carrierId: null };
          break;
        }

        const defender = defSide.players[matchup[shooter.id]];
        const passer = touches.length > 1 ? offSide.players[touches[touches.length - 2].playerId] : null;
        const helped = passer && chance(clamp(0.64 + (skill(passer, 'technical') - 75) * 0.014 + badge(passer, 'dime_dropper') * 0.03 + (playDef(play.type)?.assistBonus || 0), 0.25, 0.96));
        const p = makeChance({ shooter, defender, zone, offSide, defSide, play: play.type, transition: transition && guardLoop === 1, helped: helped || openLook, doubled, rushed: expiring && dur < 4 });
        const made = chance(p);
        const three = zone === 'three';
        const spot = spotFor(zone);
        const foulBase = zone === 'rim' ? 0.25 : zone === 'mid' ? 0.07 : 0.018;
        const fouled = chance(clamp(foulBase * (made ? 0.42 : 1.15) + grit.foul * 0.5 + shell.foul * 0.4 - effort(defSide).calm * 0.012, 0, 0.4));
        const blocker = !made && !fouled && zone !== 'three' && chance(zone === 'rim' ? 0.24 : 0.07)
          ? pickWeighted(onFloor(defSide), d => Math.pow((d.heightCm - 170) / 30, 3) * (1 + badge(d, 'anchor_rim') * 0.15)) : null;
        const dunk = zone === 'rim' && made && shooter.physical >= 74 && chance(0.32 + badge(shooter, 'posterizer') * 0.07 + (transition ? 0.2 : 0));

        m.clock = Math.max(0, m.clock - dur);
        drainEnergy(dur, offSide, defSide);
        const shotCounts = made || !fouled;
        const end = {
          type: 'shot', playerId: shooter.id, defenderId: defender.id, zone, spot, made, pts: made ? (three ? 3 : 2) : 0,
          assistId: null, blockId: blocker ? blocker.id : null, dunk, foulerId: null, fts: [], buzzer: expiring,
          open: p > (three ? 0.4 : 0.6), chance: p, reb: null
        };
        if (shotCounts) {
          box[shooter.id].fga += 1;
          if (three) box[shooter.id].tpa += 1;
          m.shots.push({ side: offIdx, playerId: shooter.id, zone, made, x: spot.x, z: spot.z, q: m.q });
        }
        if (made) {
          box[shooter.id].fgm += 1;
          if (three) box[shooter.id].tpm += 1;
          points(offIdx, shooter, end.pts);
          shooter.confidence = clamp(shooter.confidence + (three ? 5 : 3), 5, 95);
          if (helped) {
            end.assistId = passer.id;
            box[passer.id].ast += 1;
          }
        } else if (shotCounts) {
          shooter.confidence = clamp(shooter.confidence - 2, 5, 95);
          offSide.momentum = clamp(offSide.momentum - 3, -100, 100);
        }
        if (blocker) {
          box[blocker.id].blk += 1;
          defSide.momentum = clamp(defSide.momentum + 7, -100, 100);
        }
        if (fouled) {
          end.foulerId = defender.id;
          addFoul(defSide, defender, m.clock);
          end.fts = shootFreeThrows(offIdx, shooter, made ? 1 : three ? 3 : 2);
        }
        seg.end = end;
        record.segments.push(seg);
        log(made ? 'score' : 'miss', shotText({ shooter, passer, blocker, defender, end }), { teamId: offSide.id, playerId: shooter.id, pts: end.pts + end.fts.filter(Boolean).length });

        if (fouled) {
          next = afterFreeThrows(seg, offIdx);
          if (next && next.start === 'orb') {
            segStart = 'orb';
            firstId = next.carrierId;
            next = m.clock > 0.5 ? null : { offense: 1 - offIdx, start: 'baseline' };
          }
        } else if (made) {
          next = { offense: 1 - offIdx, start: 'baseline' };
        } else if (m.clock <= 0.3) {
          next = { offense: 1 - offIdx, start: 'baseline' };
        } else {
          end.reb = rebound(offSide, defSide);
          if (end.reb.offensive) {
            segStart = 'orb';
            firstId = end.reb.playerId;
            log('oreb', `${offSide.players[firstId].name} keeps it alive on the glass.`, { teamId: offSide.id, playerId: firstId });
          } else {
            next = { offense: 1 - offIdx, start: 'rebound', carrierId: end.reb.playerId };
          }
        }
      }
      if (!next) next = { offense: 1 - offIdx, start: 'side' };

      m.possessions += 1;
      m.offense = next.offense;
      m.startType = next.start === 'orb' ? 'side' : next.start;
      m.carrierId = next.carrierId || null;
      sides.forEach(s => { s.momentum *= 0.965; });

      record.clockEnd = m.clock;
      record.score = [sides[0].score, sides[1].score];
      record.highlight = highlightOf(record);
      if (m.clock <= 0.3) endPeriod(record);
      return record;
    }

    function ftText(player, fts) {
      return fts.length ? ` ${player.last} makes ${fts.filter(Boolean).length} of ${fts.length} at the line.` : '';
    }

    function afterFreeThrows(seg, offIdx) {
      const fts = seg.end.fts;
      if (!fts.length) return null;
      if (fts[fts.length - 1]) return { offense: 1 - offIdx, start: 'baseline' };
      if (m.clock <= 0.3) return { offense: 1 - offIdx, start: 'baseline' };
      const reb = rebound(sides[offIdx], sides[1 - offIdx]);
      if (reb.offensive && !chance(0.4)) {
        // Free-throw boards mostly go to the defence, which has the inside spots.
        box[reb.playerId].oreb -= 1;
        const def = sides[1 - offIdx];
        const taker = pickWeighted(onFloor(def), p => p.heightCm - 180);
        box[taker.id].dreb += 1;
        reb.playerId = taker.id;
        reb.offensive = false;
      }
      seg.end.reb = reb;
      return reb.offensive
        ? { offense: offIdx, start: seg.end.type === 'shot' ? 'orb' : 'side', carrierId: reb.playerId }
        : { offense: 1 - offIdx, start: 'rebound', carrierId: reb.playerId };
    }

    function endPeriod(record) {
      m.clock = 0;
      const tied = sides[0].score === sides[1].score;
      const finished = m.q >= 4 && !tied;
      record.periodEnd = finished ? 'final' : m.q === 2 ? 'half' : 'quarter';
      if (finished) {
        m.over = true;
        log('final', `Final: ${sides[0].short} ${sides[0].score} – ${sides[1].score} ${sides[1].short}`);
        return;
      }
      log('period', m.q === 2 ? `Halftime. ${sides[0].short} ${sides[0].score}, ${sides[1].short} ${sides[1].score}.` : `End of ${periodName(m.q)}.`);
      const rest = m.q === 2 ? 16 : 5;
      sides.forEach(s => {
        Object.values(s.players).forEach(p => { p.energy = clamp(p.energy + rest, 0, 99); });
        s.fouls = 0;
        s.momentum *= 0.5;
        s.run = 0;
      });
      m.breakPending = { q: m.q, half: m.q === 2, overtimeNext: m.q >= 4 };
      m.q += 1;
      m.clock = m.q <= 4 ? QUARTER : OVERTIME;
      // Tip winner starts Q1 and Q4, the other side starts Q2 and Q3.
      m.offense = m.q === 2 || m.q === 3 ? 1 - m.tipWinner : m.q === 4 ? m.tipWinner : (chance(0.5) ? 0 : 1);
      m.startType = m.q > 4 ? 'tip' : 'side';
      m.carrierId = null;
    }

    function highlightOf(record) {
      const last = record.segments[record.segments.length - 1].end;
      const close = Math.abs(record.score[0] - record.score[1]) <= 8;
      if (record.startType === 'tip') return 'Tip-off';
      if (m.q >= 4 && record.clockStart < 150 && close) return 'Clutch time';
      if (last.type === 'shot') {
        if (last.buzzer && last.made) return 'Buzzer beater';
        if (last.dunk) return 'Dunk';
        if (last.blockId) return 'Block';
        if (last.made && last.fts.length) return 'And one';
        if (last.made && last.zone === 'three' && (sides[record.side].run >= 6 || last.chance < 0.3)) return 'Big three';
        if (last.made && record.called) return 'Called play';
      }
      if (last.stealId && record.segments.length === 1 && chance(0.3)) return 'Steal';
      return null;
    }

    function shotText({ shooter, passer, blocker, defender, end }) {
      const where = end.zone === 'three' ? 'three' : end.zone === 'mid' ? 'jumper' : end.dunk ? 'dunk' : 'layup';
      if (blocker) return `${blocker.name} blocks ${shooter.last}.`;
      let text;
      if (end.made) {
        text = end.dunk ? `${shooter.name} throws it down` : end.zone === 'three' ? `${shooter.name} hits the three` : `${shooter.name} scores on a ${where}`;
        if (end.assistId) text += `, from ${passer.last}`;
        text += `. ${sides[0].short} ${sides[0].score}-${sides[1].score} ${sides[1].short}.`;
      } else if (end.foulerId) {
        text = `${defender.last} fouls ${shooter.last} on the shot.`;
      } else {
        text = `${shooter.name} misses the ${where}.`;
      }
      if (end.made && end.foulerId) text += ` And the foul on ${defender.last}.`;
      return text + ftText(shooter, end.fts);
    }

    // ---- public coaching commands -------------------------------------------

    const user = () => sides[userSide];

    function queueSub(outId, inId) {
      const side = user();
      const incoming = side.players[inId];
      if (!side.lineup.includes(outId) || !incoming || side.lineup.includes(inId)) return { ok: false, message: 'Pick one player on the floor and one on the bench.' };
      if (incoming.foulsOut) return { ok: false, message: `${incoming.name} has fouled out.` };
      side.subQueue = side.subQueue.filter(s => s.outId !== outId && s.inId !== inId);
      side.subQueue.push({ outId, inId });
      side.holds[outId] = elapsed() + 300;
      side.holds[inId] = elapsed() + 300;
      decide('sub', { outId, inId });
      return { ok: true, message: `${incoming.last} checks in for ${side.players[outId].last} at the next stoppage.` };
    }

    function cancelSub(outId) {
      user().subQueue = user().subQueue.filter(s => s.outId !== outId);
    }

    function callTimeout() {
      const side = user();
      if (m.over) return { ok: false, message: 'The game is over.' };
      if (!takeTimeout(side, false)) return { ok: false, message: 'No timeouts left.' };
      const subs = applySubs(side, new Set(side.subQueue.map(s => s.inId))).map(s => ({ side: userSide, ...s }));
      // A timeout stops play, so the next trip starts from an inbound and subs are legal again.
      if (m.startType === 'rebound' || m.startType === 'steal') {
        m.startType = 'side';
        m.carrierId = null;
      }
      return { ok: true, message: `Timeout. ${side.timeouts} left.`, subs };
    }

    function setTactic(field, value) {
      const side = user();
      if (side.tactics[field] === value) return;
      const habit = GM.data.HABITS.some(h => h.id === field);
      if (habit && side.tactics[field] === Number(value)) return;
      side.tactics[field] = field === 'pace' ? clamp(Number(value) || 100, 90, 112) : habit ? Number(value) : value;
      const type = field === 'offense' || field === 'defense' || field === 'pace' ? field : 'plan';
      decide(type, type === 'plan' ? { [field]: side.tactics[field] } : side.tactics[field]);
    }

    function callPlay(type, playerId = null, keep = false) {
      if (!playDef(type)) return;
      user().play = { type, playerId: playerId || null, keep: !!keep };
      if (type !== 'auto') decide('play', { type, playerId, keep: !!keep });
    }

    function setFocus(playerId) {
      user().focusTarget = playerId || null;
      decide('plan', { focus: playerId || null });
    }

    function setMatchup(offId, defId) {
      const map = user().matchups;
      Object.keys(map).forEach(k => { if (map[k] === defId) delete map[k]; });
      if (defId) map[offId] = defId;
      else delete map[offId];
      decide('matchup', { offId, defId: defId || null });
    }

    function setDouble(playerId) {
      user().doubleId = playerId || null;
      decide('double', { playerId: playerId || null });
    }

    function shout(type) {
      const side = user();
      if (!SHOUTS[type]) return { ok: false, message: 'Unknown instruction.' };
      const wait = side.shoutReadyAt - elapsed();
      if (wait > 0) return { ok: false, message: `They just heard from you. Try again in ${Math.ceil(wait / 60)} min of game time.` };
      side.shoutReadyAt = elapsed() + 150;
      const diff = margin(userSide);
      const five = onFloor(side);
      // The same words lose their pull each time they are used.
      const pull = Math.pow(0.65, side.shoutsUsed[type] || 0);
      side.shoutsUsed[type] = (side.shoutsUsed[type] || 0) + 1;
      let message;
      let goodShout = true;
      if (type === 'encourage') {
        five.forEach(p => { p.confidence = clamp(p.confidence + (p.confidence < 50 ? 8 : 2) * pull, 5, 95); });
        goodShout = true;
        message = 'The group lifts its head.';
      } else if (type === 'demand') {
        const angry = diff > 8;
        side.effect = { effort: angry ? 0.3 * pull : pull, calm: 0, until: elapsed() + 180 };
        five.forEach(p => { p.confidence = clamp(p.confidence + (angry ? -4 : 1), 5, 95); });
        goodShout = !angry;
        message = angry ? 'They think you are being harsh with this lead.' : 'They pick up the effort.';
      } else if (type === 'calm') {
        side.effect = { effort: 0, calm: pull, until: elapsed() + 180 };
        goodShout = true;
        message = 'They settle down and value the ball.';
      } else if (type === 'focus') {
        side.effect = { effort: 0.4 * pull, calm: 0.65 * pull, until: elapsed() + 180 };
        goodShout = true;
        message = 'Rotations tighten immediately.';
      } else if (type === 'push') {
        const tired = five.reduce((s, p) => s + p.energy, 0) / 5 < 62;
        side.effect = { effort: (tired ? 0.35 : 0.85) * pull, calm: 0, until: elapsed() + 160 };
        goodShout = !tired;
        message = tired ? 'Heavy legs struggle to push tempo.' : 'They explode out in transition.';
      } else if (type === 'share') {
        side.effect = { effort: 0.1 * pull, calm: 0.75 * pull, until: elapsed() + 180 };
        five.forEach(p => { p.confidence = clamp(p.confidence + 2.5 * pull, 5, 95); });
        goodShout = true;
        message = 'Ball movement picks up immediately.';
      } else if (type === 'fire') {
        const risky = diff > 10;
        side.effect = { effort: (risky ? 0.25 : 1.15) * pull, calm: risky ? -0.2 : 0, until: elapsed() + 180 };
        five.forEach(p => { p.confidence = clamp(p.confidence + (risky ? -3 : 6 * pull), 5, 95); });
        side.momentum = clamp(side.momentum + (risky ? -4 : 10 * pull), -100, 100);
        goodShout = !risky;
        message = risky ? 'They look overheated.' : 'The sideline erupts with intensity!';
      } else {
        const earned = side.run >= 5 || diff > 0;
        five.forEach(p => { p.confidence = clamp(p.confidence + (earned ? 5 * pull : -2), 5, 95); });
        goodShout = earned;
        message = earned ? 'They feed off the praise.' : 'It rings hollow with the way this is going.';
      }
      if (GM.dialogueEngine && GM.dialogueEngine.shoutLine) {
        const sLine = GM.dialogueEngine.shoutLine(type, goodShout, side.name);
        message = `"${sLine.call}" — ${sLine.reaction}`;
      }
      if (pull < 0.3) message = 'They have heard it all before tonight.';
      decide('shout', { type });
      log('shout', `${SHOUTS[type].label}: ${message}`, { teamId: side.id });
      return { ok: true, message };
    }

    /** Pre-game, quarter and halftime talk. The same words land differently when leading or trailing. */
    function teamTalk(type) {
      const side = user();
      if (!TALKS[type]) return { ok: false, message: '' };
      const diff = margin(userSide);
      const reactions = [];
      Object.values(side.players).filter(p => p.targetMin > 0).forEach(p => {
        let d;
        if (type === 'calm') d = diff < -12 ? 1 : 3;
        else if (type === 'fire') d = diff <= -6 ? 7 : diff >= 8 ? -6 : 1;
        else if (type === 'praise') d = diff >= 5 ? 5 : diff <= -6 ? -4 : 2;
        else d = 1;
        // Veterans with a high read of the game take criticism better than young players do.
        if (type === 'fire') d += p.iq >= 80 ? 2 : p.iq < 72 ? -3 : 0;
        d += Math.round(rand(-2, 2));
        p.confidence = clamp(p.confidence + d, 5, 95);
        m.moraleDelta[p.id] = clamp((m.moraleDelta[p.id] || 0) + Math.sign(d), -3, 3);
        reactions.push({ playerId: p.id, name: p.name, delta: d, mood: d >= 4 ? 'Fired up' : d >= 1 ? 'Focused' : d >= -1 ? 'Unmoved' : 'Deflated' });
      });
      if (type === 'fire' || type === 'focus') side.effect = { effort: type === 'focus' ? 0.7 : 0.5, calm: type === 'focus' ? 0.4 : 0, until: elapsed() + 240 };
      if (type === 'calm') side.effect = { effort: 0, calm: 0.7, until: elapsed() + 240 };
      decide('talk', { type });
      return { ok: true, reactions };
    }

    /**
     * What was said in the locker room (speech.js), already weighed: [[playerId, points of confidence]], and how hard and
     * how calmly the team starts because of it.
     */
    function lift(took, { effort = 0, calm = 0, seconds = 0 } = {}) {
      took.forEach(([id, delta]) => {
        const p = user().players[id];
        if (!p) return;
        p.confidence = clamp(p.confidence + delta, 5, 95);
        m.moraleDelta[id] = clamp((m.moraleDelta[id] || 0) + Math.sign(delta), -3, 3);
      });
      if (seconds > 0) user().effect = { effort, calm, until: elapsed() + seconds };
    }

    /** Assistant coach notes, most urgent first. Each carries one action the UI can apply directly. */
    function advice() {
      if (userSide < 0 || m.over) return [];
      const side = user();
      const other = sides[1 - userSide];
      const notes = [];
      const queuedOut = new Set(side.subQueue.map(s => s.outId));
      const queuedIn = new Set(side.subQueue.map(s => s.inId));
      const spot = p => ['PG', 'SG', 'SF', 'PF', 'C'].indexOf(p.pos);
      // Every step away from the position costs a sub five points of rating, so a center never comes on for a tired guard.
      const freshest = out => {
        const value = p => p.overall + p.energy * 0.2 - Math.abs(spot(p) - spot(out)) * 5;
        return bench(side).filter(p => !p.foulsOut && !queuedIn.has(p.id)).sort((x, y) => value(y) - value(x))[0];
      };
      onFloor(side).forEach(p => {
        if (queuedOut.has(p.id)) return;
        const fouls = box[p.id].pf;
        const sub = freshest(p);
        if (!sub) return;
        if (fouls >= 5 || (fouls >= m.q + 1 && m.q <= 3)) notes.push({ rank: 90 + fouls, text: `${p.last} has ${fouls} fouls.`, action: { type: 'sub', outId: p.id, inId: sub.id }, label: `Bring on ${sub.last}` });
        else if (p.energy < 58 && sub.energy > p.energy + 12) notes.push({ rank: 80 - p.energy * 0.3, text: `${p.last} is running on empty (${Math.round(p.energy)}%).`, action: { type: 'sub', outId: p.id, inId: sub.id }, label: `Bring on ${sub.last}` });
      });
      if (other.run >= 8 && side.timeouts > 0) notes.push({ rank: 95, text: `${other.short} are on a ${other.run}-0 run.`, action: { type: 'timeout' }, label: 'Call timeout' });
      const zones = zoneTotals(1 - userSide);
      if (zones.three.fga >= 9 && zones.three.pct >= 0.42 && side.tactics.defense !== 'Switch Everything') notes.push({ rank: 70, text: `${other.short} are ${zones.three.fgm}/${zones.three.fga} from three.`, action: { type: 'tactic', field: 'defense', value: 'Switch Everything' }, label: 'Switch everything' });
      else if (zones.rim.fga >= 10 && zones.rim.pct >= 0.66 && side.tactics.defense !== '2-3 Zone') notes.push({ rank: 68, text: `${other.short} are ${zones.rim.fgm}/${zones.rim.fga} at the rim.`, action: { type: 'tactic', field: 'defense', value: '2-3 Zone' }, label: 'Go 2-3 zone' });
      const hot = onFloor(other).sort((a, b) => box[b.id].pts - box[a.id].pts)[0];
      if (hot && box[hot.id].pts >= 14 && box[hot.id].fgm / Math.max(1, box[hot.id].fga) > 0.5 && side.doubleId !== hot.id) notes.push({ rank: 66, text: `${hot.last} has ${box[hot.id].pts} on ${box[hot.id].fgm}/${box[hot.id].fga}.`, action: { type: 'double', playerId: hot.id }, label: `Double ${hot.last}` });
      if (side.tactics.defense === 'Full-Court Press' && onFloor(side).some(p => p.energy < 62)) notes.push({ rank: 72, text: 'The press is wearing your five down.', action: { type: 'tactic', field: 'defense', value: 'Drop Coverage' }, label: 'Call off the press' });
      const mine = onFloor(side);
      const mism = mine
        .map(p => ({ p, d: other.players[matchupsFor(other, side)[p.id]] }))
        .map(x => ({ ...x, gap: x.p.overall - x.d.overall + (x.p.heightCm - x.d.heightCm) * 0.4 }))
        .sort((a, b) => b.gap - a.gap)[0];
      if (mism && mism.gap >= 8 && side.play.type === 'auto') {
        const type = mism.p.pos === 'C' || mism.p.pos === 'PF' ? 'post' : 'iso';
        notes.push({ rank: 50, text: `${mism.p.last} has a mismatch on ${mism.d.last}.`, action: { type: 'play', play: type, playerId: mism.p.id }, label: `${PLAYS[type].label} for ${mism.p.last}` });
      }
      return notes.sort((a, b) => b.rank - a.rank).slice(0, 3);
    }

    /** What a box score line was worth, in points. */
    const worth = b => b.pts + b.fgm * 0.4 - b.fga * 0.7 - (b.fta - b.ftm) * 0.4 + b.oreb * 0.7 + b.dreb * 0.4
      + b.ast * 0.7 + b.stl + b.blk * 0.7 - b.pf * 0.3 - b.to;
    const won = playerId => m.over && margin(sides.indexOf(sideOf(playerId))) > 0;

    /** The best rating of the night, so the sheet never names one man and marks another higher. A short cameo does not count. */
    function playerOfTheGame() {
      const played = Object.keys(box).filter(id => box[id].min > 0);
      const long = played.filter(id => box[id].min >= 15);
      return (long.length ? long : played).reduce((a, b) => (rating(b) - rating(a) || worth(box[b]) - worth(box[a])) > 0 ? b : a);
    }

    /** FM-style match rating out of 10: what the player added, against what an average player adds in the same minutes. */
    function rating(playerId) {
      const b = box[playerId];
      if (!b || b.min < 1) return null;
      const edge = worth(b) - b.min * 0.38;
      // Big nights flatten out, so a 10 stays rare.
      return clamp(6.3 + (edge > 0 ? 3 * (1 - Math.exp(-edge / 14)) : edge * 0.16) + clamp(b.pm, -20, 20) * 0.02 + (won(playerId) ? 0.3 : 0), 3, 10);
    }

    function teamStats(idx) {
      const total = { pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0 };
      Object.keys(sides[idx].players).forEach(id => Object.keys(total).forEach(k => { total[k] += box[id][k]; }));
      total.paint = m.shots.filter(s => s.side === idx && s.zone === 'rim' && s.made).length * 2;
      return total;
    }

    function simToEnd() {
      let guard = 0;
      while (!m.over && guard++ < 900) nextPossession();
    }

    /** Everything season code needs to record the game. Call once the match is over. */
    function toResult() {
      const best = playerOfTheGame();
      const star = sideOf(best).players[best];
      const line = box[best];
      const manual = m.decisions.filter(d => !d.auto);
      return {
        homeId, awayId,
        hScore: sides[0].score,
        aScore: sides[1].score,
        box, moraleDelta: m.moraleDelta,
        taught: m.taught,
        talks: m.talks,
        moves: m.moves,
        decisions: m.decisions.slice(-200),
        coach: { manual: manual.length, auto: m.decisions.length - manual.length, timeoutsLeft: userSide >= 0 ? sides[userSide].timeouts : null },
        quarters: sides.map(s => s.byQuarter.slice()),
        plan: userSide >= 0 ? [sides[userSide].tactics.offense, sides[1 - userSide].tactics.defense] : null,
        events: m.events.filter(e => e.type !== 'miss' && e.type !== 'oreb'),
        summary: `Player of the game: ${star.name} (${line.pts} PTS, ${line.oreb + line.dreb} REB, ${line.ast} AST).`
      };
    }

    m.tipWinner = chance(0.5) ? 0 : 1;
    m.offense = m.tipWinner;
    log('tip', `${sides[0].name} and ${sides[1].name} are ready to tip off.`);

    return Object.assign(m, {
      nextPossession, simToEnd, toResult, clockText, elapsed, onFloor, bench, sideOf, margin,
      matchupsFor, zoneTotals, rating, playerOfTheGame, teamStats, advice,
      queueSub, cancelSub, callTimeout, setTactic, callPlay, setFocus, setMatchup, setDouble, shout, teamTalk, lift, brief
    });
  }

  function periodName(q) {
    return q <= 4 ? `Q${q}` : q === 5 ? 'OT' : `OT${q - 4}`;
  }

  /** The name each player goes by in the feed: the surname, with an initial when a team-mate shares it. */
  function shortNames(players) {
    const last = p => p.name.split(' ').slice(1).join(' ') || p.name;
    const count = {};
    players.forEach(p => { count[last(p)] = (count[last(p)] || 0) + 1; });
    return Object.fromEntries(players.map(p => [p.id, count[last(p)] > 1 && last(p) !== p.name ? `${p.name[0]}. ${last(p)}` : last(p)]));
  }

  /** The shirt number of everyone in a squad. Their own if it is free (a borrowed player may clash), otherwise the next one. */
  function jerseys(players) {
    const numbers = {};
    const taken = new Set();
    const give = (p, n) => {
      while (taken.has(n)) n = (n + 1) % 56;
      taken.add(n);
      numbers[p.id] = n;
    };
    const own = p => p.number != null;
    players.filter(own).forEach(p => give(p, p.number));
    players.filter(p => !own(p)).forEach(p => give(p, [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 56));
    return numbers;
  }

  Object.assign(GM.match, { createMatch, jerseys, shortNames, PLAYS, SHOUTS, TALKS, periodName, RIM_X, QUARTER, OVERTIME });
})(window.GM = window.GM || {});
