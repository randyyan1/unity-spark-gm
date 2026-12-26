(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * Contract talks as a scene: the general manager behind the desk, the player and the agent in front of it.
   * It borrows the people, the clock and the hands of the interviews (interviewSet.js) and the room of officeRoom.js.
   */

  const HIPS = 0.565; // how high the hips are when somebody sits
  const SEATS = { gm: [0, -0.74, 0], player: [-0.44, 1.04, Math.PI - 0.16], agent: [0.46, 1.04, Math.PI + 0.2] };
  const BLUR = 0.0085; // how soft the room behind them is, as a share of the picture's height

  /** What each camera looks at, how much of it, and from which side. The wide ones start further to one side when the offer is on screen. */
  const VIEWS = {
    side: { centre: [0, 0.86, 0.2], tall: 1.75, turn: 1.32, lift: 0.5, front: 1.7 },
    desk: { centre: [0.1, 1.0, -0.4], tall: 1.42, turn: 0.42, lift: 0.75, front: 2.5 },
    guests: { centre: [0, 1.06, 0.95], tall: 1.36, turn: Math.PI - 0.12, lift: 0.28, front: 1.5, without: 'gm' },
    sign: { centre: [-0.34, 0.98, 0.6], tall: 1.02, turn: Math.PI - 0.95, lift: 0.7, front: 1.2, without: 'gm' }
  };
  const CLOSE = { gm: 0.22, player: Math.PI + 0.24, agent: Math.PI - 0.24 };

  const T3 = () => window.THREE;
  const mix = (a, b, k) => a + (b - a) * k;

  class OfficeSet extends GM.figure.InterviewSet {
    /** people: [{ p, id: 'gm' | 'player' | 'agent', name, kit }]. */
    constructor(canvas, people, club) {
      super(canvas, 'office', people, [club.primary, club.secondary]);
      Object.assign(this, { club, view: 'side', aside: 0, signing: 0, lean: {}, far: document.createElement('canvas'), farKey: '' });
    }

    async person(who) {
      const F = GM.figure;
      const look = GM.core.appearanceOf(who.p, Math.floor(who.p.age));
      const figure = F.create(await F.load(), look, who.kit || F.kitFor(who.p, look), { full: true });
      const place = new (T3().Group)();
      place.add(figure.root);
      const holds = { L: F.shapeHand(figure, 'L', 'rest'), R: F.shapeHand(figure, 'R', 'rest') };
      await F.ready({ root: place });
      if (!this.gone) return { ...who, figure, place, holds };
      figure.dispose();
      return null;
    }

    async sit(people) {
      const O = GM.figure.office;
      const T = T3();
      this.room = O.room(this.club);
      const desk = O.desk();
      const set = new T.Group();
      set.add(desk.group);
      this.paper = desk.paper;
      this.biro = new T.Mesh(new T.CylinderGeometry(0.0045, 0.003, 0.14, 12), O.stuff('#1b1d22', 0.3, { metalness: 0.5 }));
      this.biro.castShadow = true;
      set.add(this.biro);
      const cast = [];
      for (const who of people) {
        const seat = await this.person(who);
        if (!seat) return false;
        const [x, z, turn] = SEATS[who.id];
        seat.place.position.set(x, 0, z);
        seat.place.rotation.y = turn;
        const chair = who.id === 'gm' ? O.highChair() : O.armchair();
        chair.position.copy(seat.place.position);
        chair.rotation.y = turn;
        set.add(chair);
        seat.chair = chair;
        cast.push(seat);
      }
      await GM.figure.ready({ root: set });
      await GM.figure.ready({ root: this.room });
      if (this.gone) { cast.forEach(c => c.figure.dispose()); return false; }
      cast.forEach(c => this.root.add(c.place));
      this.root.add(set);
      Object.assign(this, { cast, set, dirty: 4 });
      return true;
    }

    /** Sits somebody down on a chair, feet on the floor, leaning towards the desk by `lean`. */
    settle(c, seconds, lean) {
      const T = T3();
      const { point, turnWorld, worldP, worldQ } = GM.figure.posing;
      const { figure, place } = c;
      const { bones } = figure;
      GM.figure.stand(figure, seconds, 0.2);
      const face = new T.Quaternion().setFromEuler(place.rotation);
      const from = (x, y, z) => new T.Vector3(x, y, z).applyQuaternion(face);
      place.position.y += HIPS - worldP(bones.Hips).y;
      place.updateMatrixWorld(true);
      const flat = ['L', 'R'].map(s => worldQ(bones[`Foot${s}`]));
      ['L', 'R'].forEach((s, i) => {
        const side = i ? -1 : 1;
        const [thigh, shin, foot] = [`Thigh${s}`, `Shin${s}`, `Foot${s}`].map(n => bones[n]);
        const hip = worldP(thigh);
        const long = worldP(shin).distanceTo(hip);
        const low = worldP(foot).distanceTo(worldP(shin));
        const rise = Math.max(-0.35, Math.min(0.5, (0.085 + low * 0.97 - hip.y) / long));
        const out = side * 0.2;
        const ahead = Math.sqrt(Math.max(0.1, 1 - rise * rise - out * out));
        point(thigh, shin, hip.clone().add(from(out, rise, ahead).multiplyScalar(long)));
        point(shin, foot, worldP(shin).add(from(side * 0.04, -1, c.id === 'agent' ? 0.12 : -0.1).multiplyScalar(low)));
        foot.quaternion.copy(worldQ(shin).invert().multiply(flat[i]));
      });
      turnWorld(bones.Spine, new T.Quaternion().setFromAxisAngle(from(1, 0, 0), lean));
      turnWorld(bones.Neck, new T.Quaternion().setFromAxisAngle(from(1, 0, 0), -lean * 0.8));
      return from;
    }

    pose(seconds) {
      const T = T3();
      const { reach, point, yaw, turnWorld, worldP } = GM.figure.posing;
      const moving = !this.still;
      const t = moving ? seconds : 0;
      this.root.updateMatrixWorld(true);
      const talker = this.cast.find(c => c.id === this.speaker);
      this.cast.forEach((c, i) => {
        const talks = c === talker;
        const signs = this.signing && c.id === 'player';
        const want = signs ? 0.42 : talks ? 0.13 : c.id === 'player' ? -0.03 : 0.05;
        this.lean[c.id] = this.lean[c.id] == null || !moving ? want : mix(this.lean[c.id], want, 0.07);
        const from = this.settle(c, moving ? seconds + i * 7.3 : null, this.lean[c.id]);
        const { bones } = c.figure;

        // Eyes go to whoever speaks. The guests look at the manager while they talk, and so does he at them.
        const other = signs ? null : talks ? this.cast.find(o => o.id === (c.id === 'gm' ? 'player' : 'gm')) : talker || this.cast.find(o => o.id === (c.id === 'gm' ? 'agent' : 'gm'));
        const head = worldP(bones.Head);
        if (other) {
          const to = worldP(other.figure.bones.Head).sub(head);
          const goal = Math.atan2(to.x, to.z) - c.place.rotation.y;
          const way = Math.max(-0.95, Math.min(0.95, Math.atan2(Math.sin(goal), Math.cos(goal))));
          c.gaze = c.gaze == null || !moving ? way : mix(c.gaze, way, 0.12);
        } else c.gaze = mix(c.gaze || 0, 0, 0.12);
        turnWorld(bones.Neck, yaw(c.gaze * 0.3));
        turnWorld(bones.Head, yaw(c.gaze * 0.6 + (talks ? Math.sin(t * 1.7) * 0.04 : 0)));
        const nod = !moving ? 0 : talks ? Math.sin(t * 5.1) * 0.014 + Math.sin(t * 2.3) * 0.028 : Math.max(0, Math.sin(t * 0.9 + i * 2)) ** 14 * Math.sin(t * 7) * 0.05;
        bones.Head.rotateX(nod + (signs ? 0.34 : 0));
        bones.Head.updateMatrixWorld(true);
        this.hands(c, from, talks, signs, t, { reach, point, worldP });
      });
      if (!this.signing) {
        this.biro.position.set(0.17, 0.764, 0.02);
        this.biro.rotation.set(Math.PI / 2, 0, 0.25);
      }
      this.paper.position.set(...(this.signing ? [-0.4, 0.761, 0.25] : [0.02, 0.761, 0.02]));
      this.paper.rotation.y = this.signing ? -0.1 : 0;
    }

    /** Hands rest on the desk or the arms of the chair. One of them talks along. */
    hands(c, from, talks, signs, t, { reach, point, worldP }) {
      const T = T3();
      const { bones } = c.figure;
      const [x, z] = [c.place.position.x, c.place.position.z];
      const spot = (a, b, d) => from(a, 0, d).add(new T.Vector3(x, b, z));
      ['L', 'R'].forEach(s => {
        const side = s === 'L' ? 1 : -1;
        const wave = talks && s === 'R' && !this.still ? 1 : 0;
        c.wave = c.wave || { L: 0, R: 0 };
        c.wave[s] = mix(c.wave[s], wave, 0.1);
        const k = c.wave[s];
        const chair = c.id === 'player';
        const still = c.id === 'gm' ? [side * 0.15, 0.8, 0.49] : chair ? [side * 0.13, 0.69, 0.4] : [side * 0.1, 0.63, 0.3];
        const up = [side * 0.2, 1.0 + Math.sin(t * 2.6) * 0.035, 0.42 + Math.sin(t * 1.9) * 0.03];
        const at = signs && s === 'R' ? [-0.02 + Math.sin(t * 6) * 0.012, 0.815, 0.68] : signs ? [0.2, 0.795, 0.62] : still.map((v, n) => mix(v, up[n], k));
        reach(c.figure, s, spot(...at), from(side * (chair ? 0.5 : 0.8), -0.75, -0.45));
        const ahead = signs && s === 'R' ? [0.03, 0.775, 0.8] : [at[0] - side * mix(c.id === 'player' ? 0 : 0.07, 0.03, k), at[1] + mix(-0.012, 0.05, k), at[2] + 0.12];
        point(bones[`Hand${s}`], bones[`Fingers${s}`], spot(...ahead));
      });
      if (!signs) return;
      const tip = spot(0.01 + Math.sin(t * 6) * 0.014, 0.766, 0.82);
      const back = worldP(bones.HandR).add(new T.Vector3(0, 0.07, 0));
      const way = back.sub(tip).normalize();
      this.biro.position.copy(tip).addScaledVector(way, 0.07);
      this.biro.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), way);
    }

    /** `aside` leaves room on the right of the picture, as a share of its width, for the offer. */
    cut(speaker, view, { aside = 0, signing = false } = {}) {
      Object.assign(this, { speaker, view, aside, signing, dirty: 4 });
      const box = this.canvas.parentElement;
      box.style.animation = 'none';
      void box.offsetWidth;
      box.style.animation = '';
    }

    shot() {
      const wide = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      const one = this.cast.find(c => c.id === this.view);
      let view;
      if (one) {
        // Where the head was at the first look, or the camera would nod along.
        one.eyes = one.eyes || GM.figure.posing.worldP(one.figure.bones.Head).toArray();
        const [x, y, z] = one.eyes;
        view = { centre: [x, y - 0.06, z], tall: 0.86, turn: CLOSE[one.id], lift: 0.06, front: 0.75 };
      } else view = VIEWS[this.view];
      // A narrow window still has to show both guests.
      const tall = view.tall * Math.max(1, (one ? 1.1 : 1.45) / (wide * (1 - this.aside)));
      const shift = (this.aside / 2) * tall * wide;
      const [x, y, z] = view.centre;
      return { ...view, tall, centre: [x + Math.cos(view.turn) * shift, y + (tall - view.tall) * 0.3, z - Math.sin(view.turn) * shift], behind: 1.6, light: view.turn, glow: view.turn };
    }

    /** The room behind them, out of focus. It only has to be drawn when the camera moves. */
    backdrop(view, w, h) {
      const key = `${this.view}|${this.aside}|${w}|${h}`;
      if (key === this.farKey) return this.far;
      const shot = GM.figure.shoot({ root: this.room }, w, h, { ...view, front: 0, behind: 8 });
      if (shot.lost) return null;
      Object.assign(this.far, { width: w, height: h });
      const g = this.far.getContext('2d');
      const soft = h * BLUR;
      g.fillStyle = '#15171a';
      g.fillRect(0, 0, w, h);
      g.filter = `blur(${soft.toFixed(1)}px)`;
      g.drawImage(shot.canvas, 0, shot.top, w, h, -soft * 2, -soft * 2, w + soft * 4, h + soft * 4);
      g.filter = 'none';
      this.farKey = key;
      return this.far;
    }

    draw(seconds) {
      const { canvas } = this;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [wide, high] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
      if (!wide || !high) return;
      if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
      const scale = Math.min(1, 1200 / high) * this.detail;
      const [w, h] = [Math.round(wide * scale), Math.round(high * scale)];
      this.pose(seconds);
      const view = this.shot();
      const far = this.backdrop(view, w, h);
      if (!far) return;
      this.cast.forEach(c => { c.place.visible = c.chair.visible = c.id !== view.without; });
      const shot = GM.figure.shoot({ root: this.root }, w, h, view);
      if (shot.lost) return;
      const pen = canvas.getContext('2d');
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(far, 0, 0, w, h, 0, 0, wide, high);
      pen.drawImage(shot.canvas, 0, shot.top, w, h, 0, 0, wide, high);
      canvas.classList.add('ready');
    }

    free() {
      super.free();
      if (this.room) this.scrap(this.room);
      return false;
    }
  }

  GM.figure.officeSet = (canvas, people, club) => new OfficeSet(canvas, people, club);
})(window.GM = window.GM || {});
