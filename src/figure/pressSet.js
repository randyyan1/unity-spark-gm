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
    /** From the back of the room, over the heads of the reporters, coming closer. */
    room: (set, h, s) => [{ eye: [s * 1.5, 1.86, 6.1], at: [s * 0.1, 0.72, 0.8], tall: 3.2 }, { eye: [s * 0.9, 1.72, 5.2], at: [0, 0.8, 0.7], tall: 2.85 }],
    /** Along the row to the table. */
    side: (set, h, s) => [{ eye: [s * 3.3, 1.75, 3.5], at: [0, 0.8, 0.75], tall: 2.8 }, { eye: [s * 2.8, 1.65, 3.8], at: [0, 0.84, 0.7], tall: 2.6 }],
    /** Everybody at the table, the camera sliding past. */
    table: (set, h, s) => {
      const tall = set.cast.length > 1 ? 2.05 : 1.75;
      return [{ eye: [s * 1.0, 1.98, 3.9], at: [s * 0.06, 1.27, 0.3], tall }, { eye: [s * 0.3, 1.95, 3.8], at: [0, 1.27, 0.3], tall: tall * 0.94 }];
    },
    /** One face behind the table. */
    close: (set, h, s) => around(h, s * 0.5, s * 0.3, 2.05, 1.24, 1.14),
    /** The same face, further round and lower. */
    low: (set, h, s) => around(h, s * 0.86, s * 0.72, 2.2, 1.34, 1.24, -0.05),
    /** From the wall, past one shoulder at the table to the reporters. */
    shoulder: (set, h) => {
      const s = Math.sign(h[0]) || 1;
      const c = set.cast.map(x => x.eyes).sort((a, b) => (b[0] - a[0]) * s)[0];
      const x = c[0] + s * 0.5;
      return [{ eye: [x + s * 0.06, c[1] + 0.14, -1.12], at: [h[0] - s * 0.1, h[1] + 0.02, h[2]], tall: 2.1 }, { eye: [x, c[1] + 0.1, -1.02], at: [h[0] - s * 0.1, h[1], h[2]], tall: 1.9 }];
    },
    /** A reporter's face, from the front of the table. */
    ask: (set, h) => around(h, Math.PI + Math.sign(h[0]) * 0.52, Math.PI + Math.sign(h[0]) * 0.36, 1.85, 1.28, 1.18, 0.2),
    /** The whole row, waiting. */
    row: (set, h, s) => [{ eye: [s * 1.25, 1.3, 0.72], at: [-s * 0.15, 0.9, 2.3], tall: 1.8 }, { eye: [s * 0.95, 1.3, 0.62], at: [-s * 0.05, 0.9, 2.3], tall: 1.7 }]
  };

  /** Round a head from one angle to another. */
  function around([x, y, z], from, to, far, tall, close, lift = 0) {
    return [[from, tall], [to, close]].map(([a, t]) => ({ eye: [x + Math.sin(a) * far, y + 0.02 + lift, z + Math.cos(a) * far], at: [x, y - t * 0.17, z], tall: t }));
  }

  // Between questions the picture changes every few seconds, like a slide show, and mostly shows the coach's face.
  const REST = ['close', 'table', 'low', 'room', 'close', 'side', 'low', 'row'];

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
        c.place.position.set(places[i], 0, 0);
        c.place.rotation.y = next.length > 1 ? (i ? -0.1 : 0.1) : 0;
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
     * Runs a reel: [{ speaker, shot, who, ms }]. `shot` is a name from SHOTS, or 'pan' to swing from whoever is in the
     * picture to `who`. `who` is whose face it is about.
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

    /** Where a head was at the first look, or the camera would nod along. */
    eyesOf(c) {
      c.eyes = c.eyes || GM.figure.posing.worldP(c.figure.bones.Head).toArray();
      return c.eyes;
    }

    next(now) {
      let cue = this.reel.shift();
      // Somebody who has not come in yet cannot be in the picture.
      while (cue && cue.who && !this.find(cue.who)) cue = this.reel.shift();
      if (!cue) {
        let name = REST[this.rest++ % REST.length];
        if (name === 'row' && this.press.length < this.row.length) name = 'table';
        cue = { speaker: this.speaker, shot: name, who: this.cast[this.rest % REST.length === 7 ? this.cast.length - 1 : 0].id, ms: 4500, idle: true };
      }
      this.turnOf = -this.turnOf;
      this.cast.forEach(c => this.eyesOf(c));
      const who = this.find(cue.who) || this.cast[0];
      const eyes = this.eyesOf(who);
      this.speaker = cue.idle ? null : cue.speaker;
      let ends;
      if (cue.shot === 'pan' && !this.still) {
        // One camera at the end of the table sees both. It stands on the reporter's side, so that both faces show.
        const from = this.find(cue.from) || this.cast[0];
        const reporter = [from, who].find(c => this.press.includes(c)) || who;
        const s = Math.sign(this.eyesOf(reporter)[0]) || 1;
        const eye = [s * 2.35, 1.42, this.cast.length > 1 ? 0.95 : 0.5]; // with two at the table, clear of the nearer one
        const [a, b] = [this.eyesOf(from), eyes];
        ends = [{ eye, at: [a[0], a[1] - 0.12, a[2]], tall: 1.4 }, { eye: [eye[0], eye[1] - 0.02, eye[2]], at: [b[0], b[1] - 0.1, b[2]], tall: 1.28 }];
      } else ends = SHOTS[cue.shot === 'pan' ? (this.press.includes(who) ? 'ask' : 'close') : cue.shot](this, eyes, this.turnOf, who);
      this.shotNow = { ...cue, ends, since: now, pan: cue.shot === 'pan' && !this.still };
      this.dirty = 4;
      if (this.onCut) this.onCut(this.shotNow);
    }

    shot(now = performance.now()) {
      if (!this.shotNow || now - this.shotNow.since > this.shotNow.ms) this.next(now);
      const { ends: [a, b], since, ms, pan } = this.shotNow;
      const past = now - since;
      const k = this.still ? 0.5 : pan ? soft(Math.min(1, Math.max(0, past - 500) / 850)) : past / ms;
      const wide = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      const t = now / 1000;
      const hand = this.still ? 0 : 0.004; // held by a person, so never quite still
      const eye = a.eye.map((v, i) => mix(v, b.eye[i], k));
      let centre;
      if (pan) {
        // The camera turns on its spot, so the way it looks is what moves evenly, not the point it looks at.
        const [p, q] = [a.at, b.at].map(p => [Math.atan2(p[0] - eye[0], p[2] - eye[2]), Math.hypot(p[0] - eye[0], p[2] - eye[2]), p[1]]);
        const angle = p[0] + wrap(q[0] - p[0]) * k;
        const far = mix(p[1], q[1], k);
        centre = [eye[0] + Math.sin(angle) * far, mix(p[2], q[2], k), eye[2] + Math.cos(angle) * far];
      } else centre = a.at.map((v, i) => mix(v, b.at[i], k));
      centre[0] += Math.sin(t * 0.83) * hand;
      centre[1] += Math.sin(t * 1.13 + 1) * hand;
      // `tall` is meant for a picture as wide as it is high. A narrow one needs a little more.
      const tall = mix(a.tall, b.tall, k) * Math.max(1, 0.95 / wide);
      const away = Math.hypot(...eye.map((v, i) => v - centre[i]));
      const light = Math.atan2(eye[0] - centre[0], eye[2] - centre[2]);
      return { eye, centre, tall, fov: (Math.atan(tall / 2 / away) * 360) / Math.PI, behind: 9, light, glow: light };
    }

    pace() { return this.shotNow && this.shotNow.pan ? 33 : 40; }

    due(now) { return !this.shotNow || now - this.shotNow.since > this.shotNow.ms; }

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
        if (!talks || atTable) return;
        this.mic.visible = true;
        const { at, ahead } = mouthOf(c);
        holdMic(this.mic, c, at.addScaledVector(ahead, 0.085).add(new T.Vector3(0, -0.1, 0)), ahead.clone().multiplyScalar(-0.6).add(new T.Vector3(0, 1, 0)), new T.Vector3(0.55, -1, -0.2).applyQuaternion(worldQ(c.place)));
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
        const still = atTable ? [side * 0.13, 0.8, 0.42] : [side * 0.1, 0.63, 0.34];
        const up = atTable ? [side * 0.21, 0.93 + Math.sin(t * 2.6 + side) * 0.035, 0.4 + Math.sin(t * 1.9) * 0.03] : [side * 0.2, 0.86 + Math.sin(t * 2.4) * 0.03, 0.4];
        const at = still.map((v, n) => mix(v, up[n], k));
        reach(c.figure, s, spot(...at), from(side * 0.85, -0.7, -0.45));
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
