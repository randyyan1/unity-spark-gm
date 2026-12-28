(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Turns possession records from the match engine into movement. It owns no
   * drawing: update(dt) returns a plain frame (players, ball, clock, score) that
   * the 3D court, the 2D board, or any other renderer can draw.
   * Units are feet, centre court is the origin, x runs between the baskets.
   */

  const RIM_X = 41.75;
  const RIM_Y = 10;
  const HALF_X = 47;
  const HALF_Z = 25;

  // Five spots per offence, guard to centre, attacking +x.
  const FORMATIONS = {
    '5-Out Pace': [[19, 0], [26, 17], [26, -17], [40, 21.5], [39, -21.5]],
    'Motion 2K': [[19, 2], [26, -17], [28, 17], [31, -7], [38, 8]],
    'Horns Flare': [[17, 0], [39, 21.5], [39, -21.5], [29, 7.5], [29, -7.5]],
    'Triangle Split': [[20, 7], [26, -16], [39, 21], [29, 17], [37, 9]],
    'Pick & Roll Spread': [[18, 0], [27, 18], [39, -21.5], [39, 21.5], [23, 3]]
  };
  const ZONE_SPOTS = [[25, 7], [25, -7], [35, 14], [35, -14], [39, 0]];
  const LANE = [[38.5, 8.6], [38.5, -8.6], [35, 8.6], [35, -8.6]];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function benchSpot(side, slot = 0) {
    return { x: (side === 0 ? -1 : 1) * (12 + slot * 2.7), z: -30.5 };
  }

  /** Home attacks +x in the first half and -x after it. */
  function attackDir(side, q) {
    return (side === 0 ? 1 : -1) * (q <= 2 ? 1 : -1);
  }

  function createPlayback(match) {
    const agents = new Map();
    let leaving = [];
    let rec = null;
    let dir = 1;
    let t = 0;
    let total = 0;
    let spans = [];
    let phases = [];
    let clockMap = [];
    let cues = [];
    let actions = [];
    let score = [0, 0];
    let clock = match.clock;
    let shotClock = 24;
    let fired = [];
    const ball = { x: 0, y: 4, z: 0, spin: 0, heldBy: null };

    function agent(id) {
      let a = agents.get(id);
      if (!a) {
        const side = match.sides.findIndex(s => s.players[id]);
        const spot = benchSpot(side, 1);
        a = {
          id, side, x: spot.x, z: spot.z + 3, vx: 0, vz: 0, y: 0, heading: 0,
          stride: Math.random() * 6, seed: Math.random() * 6.28, action: null, actionT: 0,
          stance: false, height: clamp(200 + ((match.sides[side].players[id].heightCm || 200) - 200) * 1.45, 166, 242) / 30.48
        };
        agents.set(id, a);
      }
      return a;
    }

    const flip = (x, z) => ({ x: x * dir, z: z * dir });
    const rim = () => ({ x: RIM_X * dir, y: RIM_Y, z: 0 });

    // ---- timeline ----------------------------------------------------------

    function act(playerId, type, at, dur, extra) {
      actions.push({ playerId, type, t0: at, t1: at + dur, ...extra });
    }

    function buildTimeline() {
      let T = 0;
      const off = rec.lineups[rec.side];
      const def = rec.lineups[1 - rec.side];
      const first = rec.segments[0].touches[0].playerId;
      const phase = (mode, len, extra) => {
        phases.push({ mode, t0: T, t1: T + len, ...extra });
        T += len;
      };
      const span = (kind, t0, t1, extra) => spans.push({ kind, t0, t1, ...extra });

      if (rec.startType === 'tip') {
        phase('tip', 2.4);
        span('toss', 0, 1.5);
        span('pass', 1.5, 2.4, { fromPos: { x: 0, y: 10.5, z: 0 }, to: first });
        act(off[4], 'jump', 1.0, 0.9, { height: 2.4, reach: true });
        act(def[4], 'jump', 1.05, 0.85, { height: 2.1, reach: true });
      } else if (rec.startType === 'baseline' || rec.startType === 'side') {
        const thrower = off[3] === first ? off[2] : off[3];
        const from = rec.startType === 'baseline' ? { x: -HALF_X - 1.5, z: 6 } : { x: rec.q % 2 ? 4 : -8, z: HALF_Z + 1.2 };
        phase('inbound', 1.9, { thrower, from });
        span('held', 0, 1.4, { by: thrower, chest: true });
        span('pass', 1.4, 1.9, { from: thrower, to: first });
        act(thrower, 'pass', 1.25, 0.4);
      }

      let left = rec.clockStart;
      rec.segments.forEach((seg, i) => {
        const T0 = T;
        const end = seg.end;
        const holder = seg.touches[seg.touches.length - 1].playerId;
        phase('live', seg.dur, { seg, index: i, holder });
        clockMap.push({ t0: T0, t1: T, c0: left, c1: Math.max(0, left - seg.dur), shot: seg.start === 'orb' ? 14 : 24 });
        left = Math.max(0, left - seg.dur);

        seg.touches.forEach((touch, k) => {
          const next = seg.touches[k + 1];
          const start = T0 + touch.t;
          if (next) {
            const passAt = Math.max(start + 0.12, T0 + next.t - 0.45);
            span('held', start, passAt, { by: touch.playerId });
            span('pass', passAt, T0 + next.t, { from: touch.playerId, to: next.playerId });
            act(touch.playerId, 'pass', passAt - 0.15, 0.4);
          } else {
            span('held', start, T, { by: touch.playerId });
          }
        });

        if (end.type === 'shot') shotTimeline(seg, end, phase, span, () => T, def);
        else if (end.type === 'turnover') {
          const at = T;
          phase('after', end.stealId ? 0.5 : 1.3, { seg });
          if (end.stealId) {
            span('pass', at, at + 0.4, { from: end.playerId, to: end.stealId });
            span('held', at + 0.4, T, { by: end.stealId });
            act(end.stealId, 'reach', at - 0.2, 0.6);
            cues.push({ t: at + 0.2, type: 'steal' });
          } else {
            const wide = flip(rec.side ? 20 : 30, 29);
            span('loose', at, T, { from: end.playerId, toPos: { x: wide.x, y: 0.4, z: wide.z } });
            cues.push({ t: at + 0.6, type: 'whistle' });
          }
        } else {
          const at = T;
          phase('after', 1.1, { seg });
          span('held', at, T, { by: end.playerId, chest: true });
          act(end.foulerId, 'reach', at - 0.35, 0.6);
          cues.push({ t: at, type: 'whistle' });
          freeThrows(end, phase, span, () => T);
          if (end.reb) reboundSpan(end.reb, phase, span, () => T, seg);
        }
      });

      if (rec.periodEnd) clockMap[clockMap.length - 1].c1 = 0;
      const last = rec.segments[rec.segments.length - 1].end;
      const scored = last.made || (last.fts && last.fts.length && last.fts[last.fts.length - 1]);
      const at = T;
      phase('after', rec.periodEnd ? 1.6 : scored ? 0.7 : 0.15, { seg: rec.segments[rec.segments.length - 1] });
      const tail = spans[spans.length - 1];
      if (tail.kind === 'held') span('held', at, T, { by: tail.by });
      if (rec.periodEnd) cues.push({ t: at, type: 'buzzer' });
      total = T;
    }

    function shotTimeline(seg, end, phase, span, now, def) {
      const at = now();
      const flight = end.dunk ? 0.3 : end.zone === 'rim' ? 0.5 : end.zone === 'mid' ? 0.85 : 1.1;
      act(end.playerId, end.dunk ? 'dunk' : end.zone === 'rim' ? 'layup' : 'shoot', at - (end.dunk ? 0.55 : 0.4), end.dunk ? 1.15 : 0.95, {
        height: end.dunk ? 3 : end.zone === 'rim' ? 1.9 : 1.3
      });
      const contest = end.blockId || end.defenderId;
      if (def.includes(contest)) act(contest, 'jump', at - 0.2, 0.8, { height: end.blockId ? 2.8 : 1.2, reach: true });
      if (end.foulerId) cues.push({ t: at, type: 'whistle' });

      if (end.blockId) {
        phase('after', 0.3, { seg });
        span('pass', at, at + 0.3, { from: end.playerId, toPos: { x: rim().x - dir * 7, y: 8, z: 5 } });
        cues.push({ t: at + 0.1, type: 'block' });
      } else {
        phase('after', flight + (end.made ? 0.55 : 0), { seg });
        span('shot', at, at + flight, { from: end.playerId, dunk: end.dunk, layup: end.zone === 'rim', miss: !end.made });
        if (end.made) {
          span('net', at + flight, at + flight + 0.55, {});
          cues.push({ t: at + flight, type: 'score', side: rec.side, pts: end.pts, big: end.dunk || end.pts === 3 });
        } else {
          cues.push({ t: at + flight, type: 'rim' });
        }
      }
      if (end.fts.length) freeThrows(end, phase, span, now);
      if (end.reb) reboundSpan(end.reb, phase, span, now, seg);
    }

    function freeThrows(end, phase, span, now) {
      if (!end.fts.length) return;
      const setup = now();
      phase('ft', 1.5, { shooter: end.playerId });
      span('held', setup, setup + 1.5, { by: end.playerId, chest: true });
      end.fts.forEach((made, i) => {
        const at = now();
        phase('ft', 2.1, { shooter: end.playerId });
        span('held', at, at + 0.9, { by: end.playerId, chest: true });
        act(end.playerId, 'shoot', at + 0.5, 0.95, { height: 0.15 });
        span('shot', at + 0.9, at + 1.8, { from: end.playerId, miss: !made });
        const lastMiss = i === end.fts.length - 1 && end.reb;
        if (!lastMiss) span('net', at + 1.8, at + 2.1, {});
        cues.push(made ? { t: at + 1.8, type: 'score', side: rec.side, pts: 1 } : { t: at + 1.8, type: 'rim' });
      });
    }

    function reboundSpan(reb, phase, span, now, seg) {
      const at = now();
      phase('board', 0.75, { rebounder: reb.playerId, seg });
      span('carom', at, at + 0.6, { to: reb.playerId });
      span('held', at + 0.6, at + 0.75, { by: reb.playerId, chest: true });
      act(reb.playerId, 'jump', at + 0.1, 0.8, { height: 1.9, reach: true });
    }

    /**
     * Starts acting out a possession. With cut=true players jump to their marks,
     * and long build-ups are trimmed so a highlight opens close to the action.
     */
    function load(record, { cut = false } = {}) {
      rec = record;
      dir = attackDir(rec.side, rec.q);
      spans = [];
      phases = [];
      clockMap = [];
      cues = [];
      actions = [];
      fired = [];
      score = rec.scoreStart.slice();
      t = 0;
      buildTimeline();
      cues.sort((a, b) => a.t - b.t);

      const active = new Set([...rec.lineups[0], ...rec.lineups[1]]);
      [...agents.keys()].forEach(id => {
        if (active.has(id)) return;
        const a = agents.get(id);
        agents.delete(id);
        if (!cut) leaving.push({ ...a, life: 5 });
      });
      if (cut) leaving = [];
      active.forEach(agent);

      if (cut) {
        const lastSeg = clockMap[clockMap.length - 1];
        const start = rec.startType === 'tip' ? 0 : Math.max(0, lastSeg.t1 - 8);
        t = start;
        while (cues.length && cues[0].t < t) {
          const cue = cues.shift();
          if (cue.type === 'score') score[cue.side] += cue.pts;
        }
        [...active].forEach(id => {
          const a = agent(id);
          const target = targetFor(a);
          a.x = target.x;
          a.z = target.z;
          a.vx = 0;
          a.vz = 0;
        });
      }
    }

    // ---- where everyone wants to be ----------------------------------------

    const phaseAt = time => phases.find(p => time < p.t1) || phases[phases.length - 1];
    const spanAt = time => spans.find(s => time >= s.t0 && time < s.t1) || spans.filter(s => s.t0 <= time).pop() || spans[0];

    function offenceSpot(id, phase) {
      const five = rec.lineups[rec.side];
      const slot = five.indexOf(id);
      const spots = FORMATIONS[rec.set] || FORMATIONS['Motion 2K'];
      const since = t - (phase.t0 || 0);
      // Off-ball players trade places so the offence never stands still.
      const beat = Math.floor(since / 4.2);
      const swap = slot > 0 && slot < 3 ? 1 + ((slot - 1 + beat) % 2) : slot;
      const [x, z] = spots[swap];
      const sway = Math.sin(t * 0.9 + slot * 1.7);
      return { x: x + sway * 1.4, z: z + Math.cos(t * 0.7 + slot * 2.1) * 1.8 };
    }

    function liveOffence(a, phase) {
      const seg = phase.seg;
      const end = seg.end;
      const since = t - phase.t0;
      const spot = offenceSpot(a.id, phase);
      const shooting = end.type === 'shot' && end.playerId === a.id;
      const remaining = phase.t1 - t;
      if (shooting) {
        const lead = end.zone === 'rim' ? 1.7 : end.zone === 'mid' ? 1.6 : 2.2;
        if (remaining < lead) {
          const finish = end.dunk ? { x: RIM_X - 2.2, z: clamp(end.spot.z, -1.5, 1.5) } : end.spot;
          return { ...flip(finish.x, finish.z), by: remaining };
        }
      }
      const engine = (GM.data && GM.data.PLAYBOOK_PLAYS && GM.data.PLAYBOOK_PLAYS[rec.play]?.engine) || rec.play;
      const five = rec.lineups[rec.side];
      if (['pnr', 'spain_pnr', 'horns_twist', 'double_drag', 'pick_pop', 'ghost_screen'].includes(engine) && remaining < 5.5 && remaining > 1.7) {
        const screener = five[4] === phase.holder ? five[3] : five[4];
        const screener2 = five.find(id => id !== phase.holder && id !== screener);
        if (a.id === screener) return { ...flip(engine === 'ghost_screen' && remaining < 3.4 ? 26 : 24, engine === 'ghost_screen' && remaining < 3.4 ? 16 : 3.5) };
        if (['spain_pnr', 'horns_twist', 'double_drag'].includes(engine) && a.id === screener2) {
          return { ...flip(engine === 'spain_pnr' ? 32 : 27, engine === 'horns_twist' ? -5.5 : -1.5) };
        }
        if (a.id === phase.holder) return { ...flip(21, engine === 'horns_twist' && remaining < 3.6 ? -3 : 0) };
      }
      if (['three', 'elevator', 'hammer', 'floppy', 'stagger_away', 'flare_slip'].includes(engine) && remaining < 5.5 && remaining > 1.8) {
        const s1 = five[4] === phase.holder ? five[3] : five[4];
        const s2 = five[3] === phase.holder || five[3] === s1 ? five[2] : five[3];
        if (engine === 'elevator') {
          if (a.id === s1) return { ...flip(29, 3.2) };
          if (a.id === s2) return { ...flip(29, -3.2) };
          if (a.id === phase.holder) return { ...flip(20, 0) };
        } else if (engine === 'hammer') {
          if (a.id === s1) return { ...flip(36.5, -15) };
          if (a.id === phase.holder) return { ...flip(40, -21.5) };
        } else {
          if (a.id === s1) return { ...flip(31, 12) };
          if (['floppy', 'stagger_away'].includes(engine) && a.id === s2) return { ...flip(32.5, engine === 'floppy' ? -12 : 16) };
          if (a.id === phase.holder) return { ...flip(24, 17.5) };
        }
      }
      if (['chicago', 'zoom_dho', 'split_cuts', 'princeton_chin', 'cut', 'drive_kick'].includes(engine) && remaining < 5.5 && remaining > 1.6) {
        const hub = five[4] === phase.holder ? five[3] : five[4];
        if (engine === 'drive_kick' && a.id === phase.holder) return { ...flip(34, Math.sin(t * 2) * 2) };
        if (['chicago', 'zoom_dho'].includes(engine)) {
          if (a.id === hub) return { ...flip(25, 14) };
          if (a.id === phase.holder) return { ...flip(23, 16) };
        }
        if (['split_cuts', 'princeton_chin'].includes(engine)) {
          if (a.id === hub) return { ...flip(engine === 'split_cuts' ? 35 : 27, 7) };
          if (a.id === phase.holder && remaining < 3.5) return { ...flip(38, 2) };
        }
        if (engine === 'cut' && a.id === phase.holder && remaining < 3.6) return { ...flip(39, 1.5) };
      }
      if (['post', 'high_low', 'duck_in', 'elbow_get'].includes(engine) && remaining < 6) {
        const hi = five[3] === phase.holder ? five[4] : five[3];
        if (engine === 'high_low' && a.id === hi) return { ...flip(27.5, 4) };
        if (a.id === phase.holder) return { ...flip(engine === 'elbow_get' ? 28 : 36.5, engine === 'elbow_get' ? 7.5 : 8.5) };
      }
      if (['iso', 'mismatch_hunt'].includes(engine) && remaining < 6) {
        if (a.id === phase.holder) return { ...flip(24, Math.sin(t * 2) * 3) };
        if (engine === 'mismatch_hunt' && remaining > 4.2 && a.id === five[1]) return { ...flip(22, 3) };
        return { ...flip(spot.x, spot.z > 0 ? 20 : -20) };
      }
      // Bringing it up: the first handler walks it over half court, wings sprint ahead.
      if (seg.start !== 'orb' && since < 4 && a.id === seg.touches[0].playerId) {
        return flip(lerp(-28, spot.x, clamp(since / 3.6, 0, 1)), spot.z * 0.6);
      }
      return flip(spot.x, spot.z);
    }

    function defenceTarget(a, phase) {
      const map = rec.matchup;
      const offIds = rec.lineups[rec.side];
      const manId = offIds.find(id => map[id] === a.id) || offIds[rec.lineups[1 - rec.side].indexOf(a.id)];
      const man = agent(manId);
      const hoop = rim();
      const slot = rec.lineups[1 - rec.side].indexOf(a.id);
      const ballDepth = ball.x * dir;
      const pressed = rec.defense === 'Full-Court Press';

      if (rec.defense === '2-3 Zone' && phase.mode !== 'board') {
        const [zx, zz] = ZONE_SPOTS[slot];
        const spot = flip(zx, zz);
        return { x: spot.x, z: spot.z + (clamp(ball.z, -20, 20) - spot.z) * 0.3 };
      }
      const onBall = ball.heldBy === manId;
      // Off the ball, drop back to protect the rim until the offence crosses half court.
      if (!pressed && ballDepth < -2 && !onBall) return flip(24 + slot * 3, [8, -8, 14, -14, 0][slot]);

      const dx = hoop.x - man.x;
      const dz = hoop.z - man.z;
      const dist = Math.hypot(dx, dz) || 1;
      let gap = onBall ? (pressed ? 2.6 : 3.4) : clamp(dist * 0.28, 2.6, 7);
      if (rec.defense === 'Drop Coverage' && slot === 4) gap = Math.max(gap, dist - 9);
      gap = Math.min(gap, Math.max(0, dist - 1));
      let x = man.x + (dx / dist) * gap;
      let z = man.z + (dz / dist) * gap;
      if (rec.doubleId && !onBall && ball.heldBy === rec.doubleId && ballDepth > 8) {
        const target = agent(rec.doubleId);
        const free = rec.lineups[1 - rec.side]
          .filter(id => map[rec.doubleId] !== id)
          .sort((p, q) => Math.hypot(agent(p).x - target.x, agent(p).z - target.z) - Math.hypot(agent(q).x - target.x, agent(q).z - target.z))[0];
        if (free === a.id) {
          x = target.x + dir * 0.8;
          z = target.z + (target.z > 0 ? -3 : 3);
        }
      } else if (!onBall) {
        x = lerp(x, ball.x, 0.1);
        z = lerp(z, ball.z, 0.12);
      }
      return { x, z };
    }

    function targetFor(a) {
      const phase = phaseAt(t);
      const offence = a.side === rec.side;
      const five = rec.lineups[a.side];
      const slot = five.indexOf(a.id);

      if (phase.mode === 'tip') {
        const own = attackDir(a.side, rec.q);
        if (slot === 4) return { x: -own * 1.6, z: 0 };
        const angle = [0.9, 2.2, -0.9, -2.2][slot];
        return { x: -own * Math.abs(Math.cos(angle)) * 8 - own * 1.5, z: Math.sin(angle) * 9 };
      }
      if (phase.mode === 'inbound') {
        if (a.id === phase.thrower) return { x: phase.from.x * dir, z: phase.from.z };
        if (offence) {
          if (a.id === rec.segments[0].touches[0].playerId) return { x: (phase.from.x + (phase.from.z > HALF_Z ? 6 : 11)) * dir, z: phase.from.z > HALF_Z ? 14 : 0 };
          const [x, z] = (FORMATIONS[rec.set] || FORMATIONS['Motion 2K'])[slot];
          return flip(x * 0.55, z);
        }
        return defenceTarget(a, phase);
      }
      if (phase.mode === 'ft') {
        if (a.id === phase.shooter) return flip(RIM_X - 13.75, 0);
        const others = five.filter(id => id !== phase.shooter);
        const i = others.indexOf(a.id);
        if (!offence && i < 2) return flip(...LANE[i]);
        if (offence && i >= 2) return flip(...LANE[i]);
        return flip(18, offence ? [-15, -5][i] : [5, 10, 15][i - 2]);
      }
      if (phase.mode === 'board') {
        if (a.id === phase.rebounder) return { ...caromSpot(), by: Math.max(0.1, phase.t0 + 0.55 - t) };
        const hoop = rim();
        const angle = slot * 1.1 - 2.2;
        const r = offence ? 11 : 7;
        return { x: hoop.x - dir * Math.cos(angle) * r, z: Math.sin(angle) * r };
      }
      if (phase.mode === 'after') {
        const scorer = phase.seg.end.playerId === a.id;
        if (scorer) return { x: a.x, z: a.z };
        return offence ? { x: a.x + (0 - a.x) * 0.08, z: a.z } : defenceTarget(a, phase);
      }
      return offence ? liveOffence(a, phase) : defenceTarget(a, phase);
    }

    function caromSpot() {
      const n = Math.sin((rec.clockStart + rec.scoreStart[0]) * 12.9898) * 6;
      return { x: (RIM_X - 5.5) * dir, z: clamp(n, -8, 8) };
    }

    // ---- stepping ----------------------------------------------------------

    function move(a, dt) {
      const target = targetFor(a);
      const phase = phaseAt(t);
      let dx = target.x - a.x;
      let dz = target.z - a.z;
      const dist = Math.hypot(dx, dz);
      const sprint = rec.transition || ball.x * dir < 0 ? 24 : 17;
      const cap = phase.mode === 'ft' || phase.mode === 'after' ? 14 : sprint;
      let speed = Math.min(cap, dist * 3.2);
      if (target.by) speed = Math.max(speed, Math.min(34, dist / Math.max(0.12, target.by - 0.15)));
      if (dist < 0.25) speed = 0;
      const wantX = dist ? (dx / dist) * speed : 0;
      const wantZ = dist ? (dz / dist) * speed : 0;
      const grip = 1 - Math.exp(-dt * (target.by ? 16 : 7));
      a.vx = lerp(a.vx, wantX, grip);
      a.vz = lerp(a.vz, wantZ, grip);
      if (!target.by) {
        agents.forEach(b => {
          if (b === a) return;
          dx = a.x - b.x;
          dz = a.z - b.z;
          const d = Math.hypot(dx, dz) || 0.01;
          if (d < 2.5) {
            a.vx += (dx / d) * (2.5 - d) * 26 * dt;
            a.vz += (dz / d) * (2.5 - d) * 26 * dt;
          }
        });
      }
      const action = actions.find(k => k.playerId === a.id && t >= k.t0 && t < k.t1);
      const holdingSpan = spanAt(t);
      const holdingStill = holdingSpan && holdingSpan.kind === 'held' && holdingSpan.by === a.id && holdingSpan.chest && !(action && (action.type === 'shoot' || action.type === 'layup' || action.type === 'dunk'));
      if (holdingStill) {
        a.vx *= 0.2;
        a.vz *= 0.2;
      }
      a.x += a.vx * dt;
      a.z += a.vz * dt;
      const v = Math.hypot(a.vx, a.vz);
      a.speed = v;
      a.stride += v * dt * 1.15;

      a.action = action ? action.type : null;
      a.reach = !!(action && action.reach);
      a.actionT = action ? (t - action.t0) / (action.t1 - action.t0) : 0;
      a.y = action && action.height ? Math.sin(Math.PI * a.actionT) * action.height : 0;
      a.hasBall = ball.heldBy === a.id;
      a.stance = a.side !== rec.side && phase.mode === 'live' && v < 13;

      let face;
      if (action && action.type !== 'pass' && action.type !== 'reach') {
        const hoop = rim();
        face = a.side === rec.side && rec.startType !== 'tip' ? Math.atan2(hoop.x - a.x, hoop.z - a.z) : Math.atan2(ball.x - a.x, ball.z - a.z);
      } else if (v > 9 && !a.stance) {
        face = Math.atan2(a.vx, a.vz);
      } else if (a.hasBall && a.side === rec.side) {
        const hoop = rim();
        face = Math.atan2(hoop.x - a.x, hoop.z - a.z);
      } else {
        face = Math.atan2(ball.x - a.x, ball.z - a.z);
      }
      let turn = face - a.heading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      a.heading += turn * (1 - Math.exp(-dt * 9));
    }

    /** Where the ball sits in a player's hands, matching the poses the renderer draws. */
    function hands(id, chest) {
      const a = agent(id);
      const fx = Math.sin(a.heading);
      const fz = Math.cos(a.heading);
      if (a.action === 'shoot' || a.action === 'layup' || a.action === 'dunk') {
        const lift = clamp(a.actionT * 2.4, 0, 1);
        return { x: a.x + fx * 0.9, y: a.y + lerp(a.height * 0.62, a.height * 1.12, lift), z: a.z + fz * 0.9 };
      }
      if (chest || a.action) return { x: a.x + fx * 1.3, y: a.y + a.height * 0.66, z: a.z + fz * 1.3 };
      const bounce = Math.abs(Math.cos(t * (5.6 + (a.speed || 0) * 0.14)));
      const rx = Math.sin(a.heading - 0.75);
      const rz = Math.cos(a.heading - 0.75);
      return { x: a.x + rx * 1.8, y: lerp(0.45, a.height * 0.46, bounce), z: a.z + rz * 1.8, dribble: bounce };
    }

    function arc(from, to, k, height) {
      return { x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k) + Math.sin(Math.PI * k) * height, z: lerp(from.z, to.z, k) };
    }

    function moveBall(dt) {
      const s = spanAt(t);
      const k = clamp((t - s.t0) / Math.max(0.01, s.t1 - s.t0), 0, 1);
      // Launch points are frozen at release so the arc does not bend while the passer runs on.
      const launch = () => {
        if (!s.launch) s.launch = s.fromPos || (s.from ? { ...hands(s.from, true) } : { ...rim() });
        return s.launch;
      };
      let p;
      ball.heldBy = null;
      if (s.kind === 'held') {
        ball.heldBy = s.by;
        p = hands(s.by, s.chest);
      } else if (s.kind === 'toss') {
        p = { x: 0, y: 4 + Math.sin(k * Math.PI * 0.62) * 8, z: 0 };
      } else if (s.kind === 'pass') {
        const to = s.toPos || hands(s.to, true);
        const from = launch();
        const far = Math.hypot(to.x - from.x, to.z - from.z);
        p = arc(from, to, k, clamp(far * 0.06, 0.2, 2.5));
      } else if (s.kind === 'shot') {
        if (!s.launch) {
          const a = agent(s.from);
          s.launch = { x: a.x + Math.sin(a.heading) * 0.9, y: a.y + a.height * 1.12, z: a.z + Math.cos(a.heading) * 0.9 };
        }
        const hoop = rim();
        const off = s.miss ? { x: hoop.x - dir * 0.7, y: RIM_Y + 0.45, z: 0.5 } : hoop;
        const far = Math.hypot(off.x - s.launch.x, off.z - s.launch.z);
        p = arc(s.launch, off, k, s.dunk ? 0.4 : s.layup ? 1.6 : clamp(far * 0.26, 2.4, 7));
      } else if (s.kind === 'net') {
        const hoop = rim();
        p = { x: hoop.x, y: lerp(RIM_Y, 1, k * k), z: 0 };
      } else if (s.kind === 'carom') {
        const hoop = rim();
        p = arc({ x: hoop.x - dir * 0.7, y: RIM_Y + 0.45, z: 0.5 }, hands(s.to, true), k, 2.6);
      } else {
        p = arc(launch(), s.toPos, k, 1.2);
      }
      // A new holder picks the ball up over a moment instead of it snapping to the hand.
      const reachFor = Math.hypot(p.x - ball.x, p.y - ball.y, p.z - ball.z);
      const reachMax = 75 * dt;
      if (s.kind === 'held' && reachFor > Math.max(3, reachMax)) {
        const f = reachMax / reachFor;
        p = { x: lerp(ball.x, p.x, f), y: lerp(ball.y, p.y, f), z: lerp(ball.z, p.z, f) };
      }
      const travelled = Math.hypot(p.x - ball.x, p.z - ball.z, p.y - ball.y);
      ball.x = p.x;
      ball.y = p.y;
      ball.z = p.z;
      ball.spin += travelled * 0.6;
    }

    function readClock() {
      const live = clockMap.find(c => t < c.t1);
      if (!live) {
        clock = clockMap[clockMap.length - 1].c1;
        return;
      }
      const k = clamp((t - live.t0) / (live.t1 - live.t0), 0, 1);
      clock = lerp(live.c0, live.c1, k);
      shotClock = clamp(live.shot - (live.c0 - clock), 0, Math.min(live.shot, clock));
    }

    /** Advances the scene. Long steps are split so 8x speed stays stable. */
    function update(dt) {
      fired = [];
      if (!rec) return frame();
      let left = Math.min(dt, Math.max(0, total - t));
      while (left > 1e-6) {
        const step = Math.min(left, 1 / 30);
        t += step;
        left -= step;
        agents.forEach(a => move(a, step));
        const liveAgents = [...agents.values()];
        const minDist = 2.35;
        for (let pass = 0; pass < 3; pass += 1) {
          for (let i = 0; i < liveAgents.length; i += 1) {
            for (let j = i + 1; j < liveAgents.length; j += 1) {
              const a = liveAgents[i];
              const b = liveAgents[j];
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const d = Math.hypot(dx, dz);
              if (d >= minDist) continue;
              const nx = d > 1e-4 ? dx / d : Math.cos(a.heading || 0);
              const nz = d > 1e-4 ? dz / d : -Math.sin(a.heading || 0);
              const push = (minDist - d) * 0.5;
              a.x = clamp(a.x - nx * push, -HALF_X + 0.8, HALF_X - 0.8);
              a.z = clamp(a.z - nz * push, -HALF_Z + 0.8, HALF_Z - 0.8);
              b.x = clamp(b.x + nx * push, -HALF_X + 0.8, HALF_X - 0.8);
              b.z = clamp(b.z + nz * push, -HALF_Z + 0.8, HALF_Z - 0.8);
            }
          }
        }
        moveBall(step);
        leaving.forEach(a => {
          const spot = benchSpot(a.side, 1);
          const dx = spot.x - a.x;
          const dz = spot.z - a.z;
          const d = Math.hypot(dx, dz) || 1;
          const v = Math.min(12, d * 3);
          a.x += (dx / d) * v * step;
          a.z += (dz / d) * v * step;
          a.speed = v;
          a.stride += v * step * 1.15;
          a.heading = Math.atan2(dx, dz);
          a.action = null;
          a.y = 0;
          a.stance = false;
          a.hasBall = false;
          a.life -= step;
          if (d < 1.5) a.life = 0;
        });
        leaving = leaving.filter(a => a.life > 0);
        while (cues.length && cues[0].t <= t) {
          const cue = cues.shift();
          if (cue.type === 'score') score[cue.side] += cue.pts;
          fired.push(cue);
        }
      }
      readClock();
      return frame();
    }

    function frame() {
      return {
        players: [...agents.values(), ...leaving],
        ball,
        clock,
        shotClock,
        q: rec ? rec.q : 1,
        score,
        offence: rec ? rec.side : 0,
        dir,
        cues: fired,
        mode: rec ? phaseAt(t).mode : 'idle'
      };
    }

    return {
      load,
      update,
      frame,
      get done() { return !rec || t >= total - 1e-6; },
      get record() { return rec; },
      get duration() { return total; }
    };
  }

  Object.assign(GM.match, { createPlayback, attackDir, benchSpot });
})(window.GM = window.GM || {});
