(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * The press conference as a scene: one or two people behind the table, the reporters before it, and a camera that goes to
   * whoever talks. What the camera does is a reel of shots (play). When the reel is over it keeps moving quietly between
   * the table, the faces and the room until somebody speaks again.
   */

  // Where the reporters sit: how far to the side, how far from the table, and which way the chair faces.
  const ROW = [[-0.98, 2.2, 0.3], [0.98, 2.2, -0.3], [-0.34, 2.32, 0.1], [0.34, 2.32, -0.1]].map(([x, z, turn]) => [x, z, Math.PI + turn]);
  const PAIR = 0.42;

  const T3 = () => window.THREE;
  const mix = (a, b, k) => a + (b - a) * k;
  const soft = k => k * k * (3 - 2 * k);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  /**
   * The shots. Each gets the scene, where a head is, and a side (1 or -1) that changes from shot to shot. It gives the two
   * ends of the movement: { eye, at, tall }, `tall` being how many metres of the subject fit in the picture.
   */
  const SHOTS = {
    /** Wide establishing room view over the reporters toward the table. */
    room: (set, h, s) => [{ eye: [s * 1.45, 1.92, 6.0], at: [0, 0.92, 0.65], tall: 3.35 }, { eye: [s * 1.25, 1.88, 5.6], at: [0, 0.92, 0.65], tall: 3.25 }],
    /** Wide diagonal table view showing both panelists and foreground reporters (preferred TV angle). */
    side: (set, h, s) => [{ eye: [s * 2.9, 1.72, 3.85], at: [0, 0.98, 0.72], tall: 2.95 }, { eye: [s * 2.75, 1.7, 3.9], at: [0, 0.98, 0.72], tall: 2.88 }],
    /** Everybody at the table, comfortably framed without over-zoom. */
    table: (set, h, s) => {
      const tall = set.cast.length > 1 ? 2.65 : 2.35;
      return [{ eye: [s * 1.45, 1.78, 4.35], at: [0, 1.15, 0.45], tall }, { eye: [s * 1.2, 1.76, 4.25], at: [0, 1.15, 0.45], tall: tall * 0.98 }];
    },
    /** Medium-wide shot for the speaker (never over-zoomed into the face). */
    close: (set, h, s) => around(h, s * 0.6, s * 0.52, 3.05, 2.05, 2.0),
    /** Gentle diagonal medium-wide shot. */
    low: (set, h, s) => around(h, s * 0.95, s * 0.88, 3.25, 2.2, 2.15, 0.05),
    /** From behind the table past one shoulder toward the reporters asking questions. */
    shoulder: (set, h) => {
      const s = Math.sign(h[0]) || 1;
      const c = set.cast.map(x => x.eyes).sort((a, b) => (b[0] - a[0]) * s)[0];
      const x = c[0] + s * 0.68;
      return [{ eye: [x + s * 0.1, c[1] + 0.18, -1.25], at: [0, 1.02, 2.1], tall: 2.55 }, { eye: [x + s * 0.06, c[1] + 0.16, -1.2], at: [0, 1.02, 2.1], tall: 2.5 }];
    },
    /** Facing the reporters row cleanly as they ask a question. */
    ask: (set, h) => around(h, Math.PI + Math.sign(h[0]) * 0.42, Math.PI + Math.sign(h[0]) * 0.36, 2.95, 2.15, 2.1, 0.25),
    /** The whole row of reporters. */
    row: (set, h, s) => [{ eye: [s * 1.15, 1.5, 0.35], at: [0, 0.98, 2.28], tall: 2.45 }, { eye: [s * 0.95, 1.48, 0.3], at: [0, 0.98, 2.28], tall: 2.4 }]
  };

  /** Round a head from one angle to another. */
  function around([x, y, z], from, to, far, tall, close, lift = 0) {
    return [[from, tall], [to, close]].map(([a, t]) => ({ eye: [x + Math.sin(a) * far, y + 0.06 + lift, z + Math.cos(a) * far], at: [x, y - t * 0.14, z], tall: t }));
  }

  class PressSet extends GM.figure.InterviewSet {
    /** `row` is the reporters, `club` is { short, nick, primary, secondary }. */
    constructor(canvas, people, club, row) {
      super(canvas, people, [club.primary, club.secondary]);
      Object.assign(this, { club, row, press: [], seating: 0, feels: {}, reel: [], shotNow: null, turnOf: 1, rest: 0, onCut: null });
    }

    async sit(people) {
      const T = T3();
      const { pressRoom, posing } = GM.figure;
      const turn = ++this.seating;
      if (!this.house) {
        this.house = pressRoom.room(this.club, ROW);
        await GM.figure.ready({ root: this.house });
        if (this.gone) return false;
        this.root.add(this.house);
        this.mic = posing.handMic('#2b2e33');
        this.mic.visible = false;
        await GM.figure.ready({ root: this.mic });
        this.root.add(this.mic);
      }
      const next = [];
      for (const who of people) {
        const seat = this.cast.find(c => c.id === who.id) || await this.person(who, { L: 'rest', R: 'rest' }, true);
        if (!seat) return false;
        next.push(seat);
        if (turn === this.seating) continue;
        next.filter(c => !this.cast.includes(c)).forEach(c => c.figure.dispose());
        return true; // somebody else was asked to sit down meanwhile
      }
      const set = new T.Group();
      const places = next.map((c, i) => (next.length > 1 ? (i ? PAIR : -PAIR) : 0));
      set.add(pressRoom.table(this.colours[0], this.colours[1], places));
      next.forEach((c, i) => {
        c.seatX = places[i];
        c.seatYaw = next.length > 1 ? (i ? -0.1 : 0.1) : 0;
        // Start slightly off-stage so panelists walk up to the table when the conference begins.
        const fresh = !this.still && !this.cast.includes(c);
        c.walkX = fresh ? (i === 0 ? -1.95 : 1.95) : places[i];
        c.place.position.set(c.walkX, 0, fresh ? -0.32 : 0);
        c.place.rotation.y = fresh ? (i === 0 ? 1.2 : -1.2) : c.seatYaw;
        c.eyes = null;
        const chair = pressRoom.seat();
        chair.position.x = places[i];
        set.add(chair, pressRoom.nameCard(c.name, places[i]));
      });
      await GM.figure.ready({ root: set });
      if (this.gone) return false;
      this.cast.filter(c => !next.includes(c)).forEach(c => { this.root.remove(c.place); c.figure.dispose(); });
      if (this.set) { this.root.remove(this.set); this.scrap(this.set); }
      next.forEach(c => this.root.add(c.place));
      this.root.add(set);
      Object.assign(this, { cast: next, set, dirty: 4 });
      this.shotNow = null;
      return true;
    }

    /** The reporters come in one by one, after the first picture is up. */
    async build() {
      if (!(await super.build())) return false;
      for (const [i, who] of this.row.entries()) {
        const c = await this.person(who, { L: 'grip', R: 'rest' }, true);
        if (!c) return false;
        const [x, z, turn] = ROW[i % ROW.length];
        c.place.position.set(x, 0, z);
        c.place.rotation.y = turn;
        c.floor = GM.figure.pressRoom.STAGE;
        this.root.add(c.place);
        this.press.push(c);
        this.dirty = 4;
      }
      return true;
    }

    // ---- the camera ----------------------------------------------------------------------------

    /**
     * Runs a reel: [{ speaker, shot, who, ms }]. Holds the last angle live rather than cycling random slideshow cuts.
     */
    play(reel) {
      this.reel = reel.slice();
      this.shotNow = null;
      this.dirty = 4;
    }

    /** How somebody takes what was said: 1 nods, -1 shakes the head. */
    react(id, feels) {
      this.feels[id] = { feels, since: null };
      this.dirty = 4;
    }

    find(id) {
      return this.cast.find(c => c.id === id) || this.press.find(c => c.id === id);
    }

    /** Where a head sits at the table. */
    eyesOf(c) {
      c.eyes = c.eyes || GM.figure.posing.worldP(c.figure.bones.Head).toArray();
      return c.eyes;
    }

    next(now) {
      let cue = this.reel.shift();
      while (cue && cue.who && !this.find(cue.who)) cue = this.reel.shift();
      if (!cue) {
        // Hold the current live shot calmly instead of cycling a rapid slideshow.
        if (this.shotNow) {
          this.shotNow = { ...this.shotNow, since: now - this.shotNow.ms, hold: true };
          return;
        }
        cue = { speaker: null, shot: 'side', who: this.cast[0].id, ms: 9000, hold: true };
      }
      this.turnOf = -this.turnOf;
      this.cast.forEach(c => this.eyesOf(c));
      const who = this.find(cue.who) || this.cast[0];
      const eyes = this.eyesOf(who);
      this.speaker = cue.hold ? this.speaker : cue.speaker;
      let ends;
      if (cue.shot === 'pan' && !this.still) {
        // One steady wide side camera pans slowly only when focus switches between reporters and panelists.
        const from = this.find(cue.from) || this.cast[0];
        const reporter = [from, who].find(c => this.press.includes(c)) || who;
        const s = Math.sign(this.eyesOf(reporter)[0]) || 1;
        const eye = [s * 2.95, 1.66, 3.35];
        const [a, b] = [this.eyesOf(from), eyes];
        ends = [{ eye, at: [a[0], a[1] - 0.14, a[2]], tall: 2.35 }, { eye, at: [b[0], b[1] - 0.12, b[2]], tall: 2.25 }];
      } else ends = SHOTS[cue.shot === 'pan' ? (this.press.includes(who) ? 'row' : 'side') : cue.shot](this, eyes, this.turnOf, who);
      this.shotNow = { ...cue, ends, since: now, pan: cue.shot === 'pan' && !this.still, panMs: cue.panMs || 2600 };
      this.dirty = 4;
      if (this.onCut) this.onCut(this.shotNow);
    }

    shot(now = performance.now()) {
      if (!this.shotNow || (!this.shotNow.hold && now - this.shotNow.since > this.shotNow.ms && this.reel.length > 0)) this.next(now);
      const { ends: [a, b], since, ms, pan, panMs = 2600, hold } = this.shotNow;
      const past = Math.max(0, now - since);
      const k = this.still ? 0.5 : hold ? 1 : pan ? soft(Math.min(1, past / panMs)) : Math.min(1, past / Math.max(1, ms));
      const wide = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      const t = now / 1000;
      const hand = this.still ? 0 : 0.0025;
      const eye = a.eye.map((v, i) => mix(v, b.eye[i], k));
      let centre;
      if (pan) {
        const [p, q] = [a.at, b.at].map(pt => [Math.atan2(pt[0] - eye[0], pt[2] - eye[2]), Math.hypot(pt[0] - eye[0], pt[2] - eye[2]), pt[1]]);
        const angle = p[0] + wrap(q[0] - p[0]) * k;
        const far = mix(p[1], q[1], k);
        centre = [eye[0] + Math.sin(angle) * far, mix(p[2], q[2], k), eye[2] + Math.cos(angle) * far];
      } else centre = a.at.map((v, i) => mix(v, b.at[i], k));
      centre[0] += Math.sin(t * 0.65) * hand;
      centre[1] += Math.sin(t * 0.9 + 1) * hand;
      const tall = mix(a.tall, b.tall, k) * Math.max(1, 0.95 / wide);
      const away = Math.hypot(...eye.map((v, i) => v - centre[i]));
      const light = Math.atan2(eye[0] - centre[0], eye[2] - centre[2]);
      return { eye, centre, tall, fov: (Math.atan(tall / 2 / away) * 360) / Math.PI, behind: 9, light, glow: light };
    }

    pace() { return this.shotNow && this.shotNow.pan ? 30 : 40; }

    due(now) { return !this.shotNow || (this.reel.length > 0 && now - this.shotNow.since > this.shotNow.ms); }

    // ---- the people ------------------------------------------------------------------------------

    pose(seconds) {
      const T = T3();
      const { settle, turnWorld, worldP, worldQ, yaw, holdMic, mouthOf } = GM.figure.posing;
      const moving = !this.still;
      const talker = this.find(this.speaker);
      const asked = this.press.find(c => c.id === (this.speaker || this.asker)) || this.press.find(c => c.id === this.asker);
      if (talker && this.press.includes(talker)) this.asker = talker.id;
      this.mic.visible = false;
      this.root.updateMatrixWorld(true);
      [...this.cast, ...this.press].forEach((c, i) => {
        const atTable = this.cast.includes(c);
        // Smooth walk-in slide to chair on arrival.
        if (atTable && c.seatX != null && Math.abs((c.walkX ?? c.seatX) - c.seatX) > 0.015) {
          c.walkX = mix(c.walkX, c.seatX, 0.08);
          c.place.position.x = c.walkX;
          c.place.position.z = mix(c.place.position.z, 0, 0.1);
          c.place.rotation.y = mix(c.place.rotation.y, c.seatYaw || 0, 0.1);
          c.eyes = null;
          this.dirty = 4;
        } else if (atTable && c.seatX != null) {
          c.place.position.x = c.seatX;
          c.place.position.z = 0;
          c.place.rotation.y = c.seatYaw || 0;
        }
        const talks = c === talker;
        const want = talks ? 0.13 : atTable ? 0.07 : 0.02 + (i % 2) * 0.05;
        c.lean = c.lean == null || !moving ? want : mix(c.lean, want, 0.07);
        const from = settle(c, moving ? seconds + i * 7.3 : null, c.lean, atTable ? -0.1 : i % 2 ? 0.1 : -0.12);
        const { bones } = c.figure;

        // Everybody looks at whoever talks. Whoever talks looks at the reporter who asked, or at the table.
        const other = talks ? (atTable ? asked : this.cast[0]) : talker || (atTable ? asked : this.cast[0]);
        let way = 0;
        if (other && other !== c) {
          const to = worldP(other.figure.bones.Head).sub(worldP(bones.Head));
          way = Math.max(-0.95, Math.min(0.95, wrap(Math.atan2(to.x, to.z) - c.place.rotation.y)));
        }
        c.gaze = c.gaze == null || !moving ? way : mix(c.gaze, way, 0.12);
        const [yes, no] = this.answer(c, seconds, moving);
        turnWorld(bones.Neck, yaw(c.gaze * 0.3));
        turnWorld(bones.Head, yaw(c.gaze * 0.6 + no + (talks && moving ? Math.sin(seconds * 1.7) * 0.05 : 0)));
        bones.Head.rotateX(yes + (!moving ? 0 : talks ? Math.sin(seconds * 5.1) * 0.014 + Math.sin(seconds * 2.3) * 0.028 : Math.max(0, Math.sin(seconds * 0.9 + i * 2)) ** 14 * Math.sin(seconds * 7) * 0.05));
        bones.Head.updateMatrixWorld(true);
        this.hands(c, from, talks && moving, atTable, seconds);
        if (talks && !atTable) {
          this.mic.visible = true;
          const { at, ahead } = mouthOf(c);
          holdMic(this.mic, c, at.addScaledVector(ahead, 0.085).add(new T.Vector3(0, -0.1, 0)), ahead.clone().multiplyScalar(-0.6).add(new T.Vector3(0, 1, 0)), new T.Vector3(0.55, -1, -0.2).applyQuaternion(worldQ(c.place)));
        }
        if (moving && GM.figure.animateHands) {
          GM.figure.animateHands(c.figure, seconds + i * 1.1, talks ? 'talk' : atTable ? 'table' : 'idle', talks && !atTable ? { L: 'grip' } : null);
        }
      });
    }

    /** The nod or the shake of the head after an answer, over in two seconds. */
    answer(c, seconds, moving) {
      const said = this.feels[c.id];
      if (!said || !moving) return [0, 0];
      if (said.since == null) said.since = seconds;
      const t = seconds - said.since;
      if (t > 2.2) { delete this.feels[c.id]; return [0, 0]; }
      const k = Math.sin((t / 2.2) * Math.PI);
      return said.feels > 0 ? [Math.sin(t * 7.5) * 0.085 * k + 0.03 * k, 0] : [0.05 * k, Math.sin(t * 6.5) * 0.13 * k];
    }

    /** At the table the hands lie before the microphones and one talks along. The reporters have them in their laps. */
    hands(c, from, talks, atTable, t) {
      const T = T3();
      const { reach, point } = GM.figure.posing;
      const { bones } = c.figure;
      const { x, z } = c.place.position;
      const floor = c.floor || 0;
      const spot = (a, b, d) => from(a, 0, d).add(new T.Vector3(x, b + floor, z));
      c.wave = c.wave || { L: 0, R: 0 };
      ['L', 'R'].forEach(s => {
        const side = s === 'L' ? 1 : -1;
        const free = talks && (atTable ? Math.sin(t * 0.5 + x * 3) > (s === 'R' ? -0.45 : 0.55) : s === 'R');
        const k = c.wave[s] = mix(c.wave[s], free ? 1 : 0, 0.1);
        const still = atTable ? [side * 0.13, 0.8, 0.42] : [side * 0.13, 0.67, 0.34];
        const up = atTable ? [side * 0.21, 0.93 + Math.sin(t * 2.6 + side) * 0.035, 0.4 + Math.sin(t * 1.9) * 0.03] : [side * 0.21, 0.87 + Math.sin(t * 2.4) * 0.03, 0.4];
        const at = still.map((v, n) => mix(v, up[n], k));
        reach(c.figure, s, spot(...at), from(side * 0.9, -0.55, -0.35));
        point(bones[`Hand${s}`], bones[`Fingers${s}`], spot(at[0] - side * mix(0.09, 0.03, k), at[1] + mix(-0.012, 0.05, k), at[2] + mix(0.1, 0.12, k)));
      });
    }

    free() {
      this.press.forEach(c => { this.root.remove(c.place); c.figure.dispose(); });
      this.press = [];
      return super.free();
    }
  }

  GM.figure.pressSet = (canvas, people, club, row) => new PressSet(canvas, people, club, row);
})(window.GM = window.GM || {});
