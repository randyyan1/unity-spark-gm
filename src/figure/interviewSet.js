(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * The 3D picture of an interview on the arena floor: two people round a microphone. The press room (pressSet.js) and
   * the office (officeSet.js) build on it. It borrows the photo studio (studio.js), so it adds no graphics context of its own.
   */

  const UP = [0, 1, 0];
  const FLOOR = { left: -0.4, right: 0.4 };
  const MAX_HIGH = 1100;

  const T3 = () => window.THREE;
  const worldQ = o => o.getWorldQuaternion(new (T3().Quaternion)());
  const worldP = o => o.getWorldPosition(new (T3().Vector3)());

  /** Turns a bone by a rotation given in the world, keeping its twist. */
  function turnWorld(bone, q) {
    const T = T3();
    const now = worldQ(bone);
    const up = worldQ(bone.parent);
    bone.quaternion.copy(up.invert().multiply(new T.Quaternion().copy(q).multiply(now)));
    bone.updateMatrixWorld(true);
  }

  function point(bone, child, to) {
    const T = T3();
    const at = worldP(bone);
    const from = worldP(child).sub(at).normalize();
    turnWorld(bone, new T.Quaternion().setFromUnitVectors(from, to.clone().sub(at).normalize()));
  }

  /** Closest point on segment [a, b] to p. */
  function closestOnSeg(p, a, b) {
    const ab = b.clone().sub(a);
    const len2 = ab.lengthSq();
    if (len2 < 1e-6) return a.clone();
    const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / len2));
    return a.clone().addScaledVector(ab, t);
  }

  /** Pushes point p outside capsule [a, b] of radius r, biased upward/outward via fallback. */
  function clearCapsule(p, a, b, r, fallback) {
    const q = closestOnSeg(p, a, b);
    const d = p.clone().sub(q);
    const dist = d.length();
    if (dist >= r) return p;
    const dir = dist > 1e-4 ? d.divideScalar(dist) : fallback.clone().normalize();
    if (dir.y < 0.15 && fallback.y > 0.2) {
      dir.y = Math.max(0.3, Math.abs(dir.y));
      dir.normalize();
    }
    return q.addScaledVector(dir, r);
  }

  /** Puts a hand somewhere, with a forcefield keeping wrist, elbow, and forearm out of the body's own trunk, thighs, knees, and shins. */
  function reach(figure, side, target, out) {
    const T = T3();
    const { bones, scale = 1, coated } = figure;
    const [arm, fore, hand] = [`Arm${side}`, `Forearm${side}`, `Hand${side}`].map(n => bones[n]);
    const coat = (coated ? 0.014 : 0) * scale;
    const trunkR = 0.125 * scale + coat * 0.5;
    const thighR = 0.095 * scale + coat * 0.4;
    const shinR = 0.072 * scale + coat * 0.25;
    const elbowR = 0.038 * scale + coat * 0.4;
    const handR = 0.034 * scale;
    const sgn = side === 'L' ? 1 : -1;

    const chestQ = worldQ(bones.Chest);
    const escape = new T.Vector3(sgn * 0.7, 0.55, 0.45).applyQuaternion(chestQ).normalize();
    // Elbows must escape outward/downward beside the torso, never flipping upward over the shoulder.
    const elbowEscape = new T.Vector3(sgn * 0.88, -0.42, -0.22).applyQuaternion(chestQ).normalize();
    const trunkA = worldP(bones.Hips);
    const trunkB = worldP(bones.Chest).add(new T.Vector3(0, 0.18 * scale, 0).applyQuaternion(chestQ));
    const legs = ['L', 'R'].map(ls => [
      worldP(bones[`Thigh${ls}`]),
      worldP(bones[`Shin${ls}`]),
      worldP(bones[`Foot${ls}`])
    ]);

    let goal = clearCapsule(target.clone(), trunkA, trunkB, trunkR + handR * 0.6, escape);
    legs.forEach(([hip, knee, ankle]) => {
      goal = clearCapsule(goal, hip, knee, thighR + handR * 0.7, escape);
      goal = clearCapsule(goal, knee, ankle, shinR + handR * 0.5, escape);
    });

    const a = worldP(arm);
    const upper = worldP(fore).distanceTo(a);
    const lower = worldP(hand).distanceTo(worldP(fore));
    const solveArm = (wristGoal, poleVec) => {
      const line = wristGoal.clone().sub(a);
      const far = Math.min(line.length(), (upper + lower) * 0.985);
      line.normalize();
      const along = (far * far + upper * upper - lower * lower) / (2 * far);
      let bend = poleVec.clone().projectOnPlane(line);
      if (bend.lengthSq() < 1e-6) bend = escape.clone().projectOnPlane(line);
      bend.normalize();
      const rad = Math.sqrt(Math.max(0, upper * upper - along * along));
      return { line, far, along, rad, elbow: a.clone().addScaledVector(line, along).addScaledVector(bend, rad) };
    };

    let pole = out.clone();
    let solved = solveArm(goal, pole);
    // Forcefield pass on elbow & forearm midpoint against trunk, thighs, knees, and shins
    for (let pass = 0; pass < 2; pass++) {
      let elbowGoal = clearCapsule(solved.elbow, trunkA, trunkB, trunkR + elbowR, elbowEscape);
      const wristAt = a.clone().addScaledVector(solved.line, solved.far);
      const midFore = elbowGoal.clone().add(wristAt).multiplyScalar(0.5);
      let midClear = clearCapsule(midFore, trunkA, trunkB, trunkR + elbowR * 0.7, elbowEscape);
      legs.forEach(([hip, knee, ankle]) => {
        elbowGoal = clearCapsule(elbowGoal, hip, knee, thighR + elbowR, elbowEscape);
        elbowGoal = clearCapsule(elbowGoal, knee, ankle, shinR + elbowR * 0.75, elbowEscape);
        midClear = clearCapsule(midClear, hip, knee, thighR + elbowR * 0.75, escape);
      });
      const elbowPush = elbowGoal.clone().sub(solved.elbow);
      const forePush = midClear.clone().sub(midFore);
      if (elbowPush.lengthSq() + forePush.lengthSq() < 1e-6) break;
      // Push pole outward from the trunk/thigh without allowing an upward chicken-wing flip.
      pole = pole.clone().addScaledVector(elbowPush, 1.4).addScaledVector(forePush, 0.5);
      if (out.y < 0 && pole.y > -0.18) pole.y = -0.18;
      if (forePush.length() > 0.005) {
        goal.addScaledVector(forePush, 0.55);
      }
      solved = solveArm(goal, pole);
    }

    point(arm, fore, solved.elbow);
    point(fore, hand, a.clone().addScaledVector(solved.line, solved.far));
  }

  /** The turn that takes one pair of directions to another. The first of each pair is kept exactly. */
  function frameTurn(a, b, toA, toB) {
    const T = T3();
    const basis = (x, y) => {
      const u = x.clone().normalize();
      const v = y.clone().projectOnPlane(u).normalize();
      return new T.Matrix4().makeBasis(u, v, u.clone().cross(v));
    };
    return new T.Quaternion().setFromRotationMatrix(basis(toA, toB).multiply(basis(a, b).transpose()));
  }

  /**
   * Brings a hand to a thing it holds: `at` is where the middle of the grip goes and `axis` where the handle points.
   * The hand turns round the handle until the wrist is in line with the forearm, and the forearm takes part of the twist.
   */
  function carry(figure, side, hold, at, axis, out) {
    const T = T3();
    const { bones } = figure;
    const [arm, fore, hand] = [`Arm${side}`, `Forearm${side}`, `Hand${side}`].map(n => bones[n]);
    const [handle, along, middle] = [hold.handle, hold.along, hold.middle].map(v => new T.Vector3(...v));
    middle.multiplyScalar(figure.scale);
    const shoulder = worldP(arm);
    const upper = worldP(fore).distanceTo(shoulder);
    const lower = worldP(hand).distanceTo(worldP(fore));
    let way = at.clone().sub(shoulder).add(new T.Vector3(0, 0.25, 0));
    let turn;
    let wrist;
    for (let i = 0; i < 7; i++) {
      turn = frameTurn(handle, along, axis, way);
      wrist = at.clone().sub(middle.clone().applyQuaternion(turn));
      const line = wrist.clone().sub(shoulder);
      const far = Math.min(line.length(), (upper + lower) * 0.985);
      line.normalize();
      const near = (far * far + upper * upper - lower * lower) / (2 * far);
      const elbow = shoulder.clone().addScaledVector(line, near).addScaledVector(out.clone().projectOnPlane(line).normalize(), Math.sqrt(Math.max(0, upper * upper - near * near)));
      way = wrist.clone().sub(elbow);
    }
    reach(figure, side, wrist, out);
    way = worldP(hand).sub(worldP(fore)).normalize();
    const left = turn.clone().multiply(worldQ(fore).invert());
    const twist = 2 * Math.atan2(left.x * way.x + left.y * way.y + left.z * way.z, left.w);
    turnWorld(fore, new T.Quaternion().setFromAxisAngle(way, Math.atan2(Math.sin(twist), Math.cos(twist)) * 0.6));
    hand.quaternion.copy(worldQ(fore).invert().multiply(turn));
    bones[`Fingers${side}`].quaternion.identity();
    hand.updateMatrixWorld(true);
  }

  const HIPS = 0.565; // how high the hips are when somebody sits

  /**
   * Sits somebody down, feet on the floor (`c.floor`, 0 unless said otherwise), leaning forward by `lean`.
   * Returns a function that turns a direction of theirs into one of the room.
   */
  function settle(c, seconds, lean, feet = -0.1) {
    const T = T3();
    const { figure, place, floor = 0 } = c;
    const { bones } = figure;
    GM.figure.stand(figure, seconds, 0.2);
    const face = new T.Quaternion().setFromEuler(place.rotation);
    const from = (x, y, z) => new T.Vector3(x, y, z).applyQuaternion(face);
    place.position.y += floor + HIPS - worldP(bones.Hips).y;
    place.updateMatrixWorld(true);
    const flat = ['L', 'R'].map(s => worldQ(bones[`Foot${s}`]));
    ['L', 'R'].forEach((s, i) => {
      const side = i ? -1 : 1;
      const [thigh, shin, foot] = [`Thigh${s}`, `Shin${s}`, `Foot${s}`].map(n => bones[n]);
      const hip = worldP(thigh);
      const long = worldP(shin).distanceTo(hip);
      const low = worldP(foot).distanceTo(worldP(shin));
      const rise = Math.max(-0.35, Math.min(0.5, (floor + 0.085 + low * 0.97 - hip.y) / long));
      const out = side * 0.2;
      const ahead = Math.sqrt(Math.max(0.1, 1 - rise * rise - out * out));
      point(thigh, shin, hip.clone().add(from(out, rise, ahead).multiplyScalar(long)));
      point(shin, foot, worldP(shin).add(from(side * 0.04, -1, feet).multiplyScalar(low)));
      foot.quaternion.copy(worldQ(shin).invert().multiply(flat[i]));
    });
    turnWorld(bones.Spine, new T.Quaternion().setFromAxisAngle(from(1, 0, 0), lean));
    turnWorld(bones.Neck, new T.Quaternion().setFromAxisAngle(from(1, 0, 0), -lean * 0.8));
    return from;
  }

  const GRIP = 0.178; // from the head of the microphone down to the middle of the fist

  /** Puts the microphone's head somewhere and the reporter's fist on its handle. */
  function holdMic(mic, seat, head, axis, out) {
    axis.normalize();
    mic.position.copy(head);
    mic.quaternion.setFromUnitVectors(new (T3().Vector3)(...UP), axis);
    carry(seat.figure, 'L', seat.holds.L, head.clone().addScaledVector(axis, -GRIP), axis, out);
  }

  /** Where somebody's mouth is and which way it points. */
  function mouthOf(seat) {
    const T = T3();
    const h = seat.figure.bones.Head;
    const ahead = new T.Vector3(0, 0, 1).applyQuaternion(worldQ(h));
    return { ahead, at: worldP(h).addScaledVector(ahead, 0.1 * seat.figure.scale).add(new T.Vector3(0, 0.015, 0)) };
  }

  const yaw = angle => new (T3().Quaternion)().setFromAxisAngle(new (T3().Vector3)(...UP), angle);

  function box(w, h, d, colour, rough = 0.6) {
    const T = T3();
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color: colour, roughness: rough }));
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  /** A handheld microphone with the network's collar. Its head is at the origin and the handle runs down. */
  function handMic(colour) {
    const T = T3();
    const g = new T.Group();
    const part = (geometry, tint, y, rough = 0.45, metal = 0) => {
      const m = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: tint, roughness: rough, metalness: metal }));
      m.position.y = y;
      m.castShadow = true;
      g.add(m);
    };
    part(new T.SphereGeometry(0.027, 20, 14), '#17181b', 0, 0.95);
    part(new T.BoxGeometry(0.058, 0.05, 0.058), colour, -0.052, 0.4);
    part(new T.CylinderGeometry(0.0165, 0.0135, 0.19, 18), '#1b1c20', -0.165, 0.35, 0.5);
    return g;
  }

  /** The reporter's notes, held in the other hand. */
  function noteCard(colour) {
    const T = T3();
    const g = new T.Group();
    const card = box(0.105, 0.15, 0.0012, '#e9e8e3', 0.8);
    const band = box(0.105, 0.022, 0.0016, colour, 0.7);
    band.position.y = 0.064;
    g.add(card, band);
    g.visible = false;
    return g;
  }

  /** The home uniform, white like in the match, with print in the club's darker shade. */
  function inWhite(kit) {
    const bright = hex => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; };
    const print = [kit.main, kit.second, kit.ink].find(c => bright(c) < 0.6) || '#14161c';
    return { ...kit, main: '#f4f4f2', ink: print, trim: print, outline: null, second: kit.main };
  }

  class InterviewSet {
    /** people: [{ p, id, name }], the reporter first. */
    constructor(canvas, people, colours) {
      Object.assign(this, { canvas, people, colours, pen: canvas.getContext('2d'), speaker: null, view: 'two', last: 0, now: null, gone: false, detail: 1, slow: 0 });
      this.ready = this.build().catch(err => { console.warn('Interview picture failed:', err); return false; });
    }

    async build() {
      const F = GM.figure;
      const model = await F.load();
      if (!model || !(await F.openWardrobe(model))) return false;
      this.still = F.noCard || matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.root = new (T3().Group)();
      this.cast = [];
      if (!(await this.sit(this.people))) return false;
      this.frame = requestAnimationFrame(t => this.tick(t));
      return true;
    }

    /** Somebody, dressed and with their hands in the shape they need: { L: 'grip' } and so on. */
    async person(who, shapes = {}, full = false) {
      const F = GM.figure;
      const look = GM.core.appearanceOf(who.p, Math.floor(who.p.age));
      const defaultKit = who.p.isCoach ? F.kitFor(who.p, look) : (F.pregameKit ? F.pregameKit(who.p, who.teamId || who.p.teamId) : F.kitFor(who.p, look));
      const figure = F.create(await F.load(), look, who.kit || defaultKit, { full });
      const place = new (T3().Group)();
      const holds = {};
      Object.keys(shapes).forEach(side => { holds[side] = F.shapeHand(figure, side, shapes[side]); });
      place.add(figure.root);
      await F.ready({ root: place });
      if (!this.gone) return { ...who, figure, place, holds };
      figure.dispose();
      return null;
    }

    async sit(people) {
      for (const who of people) {
        const seat = await this.person(who, who === people[0] ? { L: 'grip', R: 'card' } : { L: 'rest', R: 'rest' }, true);
        if (!seat) return false;
        const guest = this.cast.length > 0;
        seat.place.position.x = guest ? FLOOR.right : FLOOR.left;
        seat.place.rotation.y = guest ? -0.62 : 0.62;
        this.root.add(seat.place);
        this.cast.push(seat);
      }
      this.mic = handMic(this.colours[0]);
      this.notes = noteCard(this.colours[0]);
      this.root.add(this.mic, this.notes);
      await GM.figure.ready({ root: this.mic });
      this.dirty = 4;
      return !this.gone;
    }

    /** Who is talking now, and what the camera shows: 'two', or one person's id for a close shot. */
    cut(speaker, view = 'two') {
      Object.assign(this, { speaker, view, dirty: 4 });
    }

    pose(seconds) {
      const t = this.still ? null : seconds;
      this.root.updateMatrixWorld(true);
      this.cast.forEach((c, i) => {
        GM.figure.stand(c.figure, t == null ? null : t + i * 7.3, 1.5);
        c.place.updateMatrixWorld(true);
        const talks = c.id === this.speaker;
        const { bones } = c.figure;
        const wave = t == null ? 0 : 1;
        // Someone who talks moves; someone who listens nods now and then.
        const nod = wave * (talks ? Math.sin(seconds * 5.1) * 0.016 + Math.sin(seconds * 2.3) * 0.03 : Math.max(0, Math.sin(seconds * 0.9 + i)) ** 14 * Math.sin(seconds * 7) * 0.05);
        const turn = wave * (talks ? Math.sin(seconds * 1.7) * 0.05 : Math.sin(seconds * 0.4) * 0.02);
        turnWorld(bones.Neck, yaw((i ? -1 : 1) * 0.05 + turn * 0.5));
        turnWorld(bones.Head, yaw((i ? -1 : 1) * 0.31 + turn * 0.5));
        bones.Head.rotateX(nod);
        bones.Head.updateMatrixWorld(true);
      });
      this.hold(seconds, t != null);
      if (t != null && GM.figure.animateHands) {
        const [reporter, guest] = this.cast;
        if (reporter) GM.figure.animateHands(reporter.figure, seconds, this.speaker === reporter.id ? 'talk' : 'idle', { L: 'grip', R: 'card' });
        if (guest) GM.figure.animateHands(guest.figure, seconds + 1.3, this.speaker === guest.id ? 'talk' : 'idle', null);
      }
    }

    /** The reporter's microphone goes to whoever is talking. */
    hold(seconds, moving) {
      const T = T3();
      const [reporter, guest] = this.cast;
      const v = (x, y, z) => new T.Vector3(x, y, z);
      const goal = this.speaker === guest.id ? 1 : 0;
      this.now = this.now == null || !moving ? goal : this.now + (goal - this.now) * 0.16;
      const [mine, theirs] = [mouthOf(reporter), mouthOf(guest)];
      const across = worldP(guest.place).sub(worldP(reporter.place)).normalize();
      // A hand's width below the mouth and a little before it, leaning towards whoever talks.
      const near = mine.at.clone().addScaledVector(mine.ahead, 0.085).add(v(0, -0.1, 0));
      const far = theirs.at.clone().addScaledVector(theirs.ahead, 0.1).addScaledVector(across, -0.05).add(v(0, -0.1, 0));
      const k = this.now * this.now * (3 - 2 * this.now);
      const head = near.lerp(far, k);
      head.z += Math.sin(k * Math.PI) * 0.06;
      const axis = mine.ahead.clone().multiplyScalar(-0.62).lerp(across.clone().multiplyScalar(0.75), k).add(v(0, 1, 0));
      const facing = c => new T.Quaternion().copy(worldQ(c.place));
      const from = (c, x, y, z) => v(x, y, z).applyQuaternion(facing(c));
      holdMic(this.mic, reporter, head, axis, from(reporter, 0.5 - 0.2 * k, -1, -0.25));

      // The other hand has the questions, in front of the lower ribs.
      const tall = reporter.figure.look.heightCm / 185;
      const breath = moving ? Math.sin(seconds * 1.3) * 0.004 : 0;
      const at = worldP(reporter.place).add(from(reporter, -0.05, 1.17 * tall + breath, 0.3));
      const { R } = reporter.holds;
      carry(reporter.figure, 'R', R, at, from(reporter, -0.25, 0.25, 0.9), from(reporter, -0.75, -1, -0.2));
      const turn = worldQ(reporter.figure.bones.HandR);
      const [along, palm] = [R.along, R.palm].map(a => v(...a).applyQuaternion(turn));
      this.notes.visible = true;
      this.notes.position.copy(at).addScaledVector(along, 0.055);
      this.notes.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(along.clone().cross(palm), along, palm));

      this.wait(guest, from, breath);
    }

    /** The guest folds their hands, a player over the hem of the shirt. */
    wait(guest, from, breath) {
      const T = T3();
      const tall = guest.figure.look.heightCm / 185;
      const here = worldP(guest.place);
      ['L', 'R'].forEach(side => {
        const s = side === 'L' ? 1 : -1;
        const { bones } = guest.figure;
        const hold = guest.holds[side];
        const hand = bones[`Hand${side}`];
        const set = (wrist, along, palm, out) => {
          reach(guest.figure, side, here.clone().add(from(guest, ...wrist)), from(guest, ...out));
          const turn = frameTurn(new T.Vector3(...hold.along), new T.Vector3(...hold.palm), from(guest, ...along), from(guest, ...palm));
          const way = worldP(hand).sub(worldP(bones[`Forearm${side}`])).normalize();
          const left = turn.clone().multiply(worldQ(bones[`Forearm${side}`]).invert());
          const twist = 2 * Math.atan2(left.x * way.x + left.y * way.y + left.z * way.z, left.w);
          turnWorld(bones[`Forearm${side}`], new T.Quaternion().setFromAxisAngle(way, Math.atan2(Math.sin(twist), Math.cos(twist)) * 0.6));
          hand.quaternion.copy(worldQ(bones[`Forearm${side}`]).invert().multiply(turn));
          hand.updateMatrixWorld(true);
        };
        set([s * 0.1, (guest.p.isCoach ? 1.07 : 1.13) * tall + breath, side === 'L' ? 0.265 : 0.235], [-s * 0.9, -0.3, 0.2], [-s * 0.2, 0.1, -1], [s, -0.45, -0.4]);
      });
    }

    shot() {
      const headOf = c => worldP(c.figure.bones.Head);
      const one = this.cast.find(c => c.id === this.view);
      const wide = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      if (one) {
        const h = headOf(one);
        const side = one === this.cast[0] ? 0.3 : -0.3;
        return { centre: [h.x - side * 0.2, h.y - 0.13, h.z], tall: Math.max(0.78, 0.7 / wide), turn: side, lift: 0 };
      }
      const top = Math.max(...this.cast.map(c => headOf(c).y)) + 0.27;
      const tall = Math.max(1.24, 1.5 / wide);
      return { centre: [0, top - tall / 2, 0], tall, turn: 0, lift: 0 };
    }

    /** Milliseconds between two pictures. */
    pace() { return 38; }

    /** Whether a picture that holds still has to be drawn again. */
    due() { return false; }

    tick(time) {
      if (this.gone) return;
      if (!this.canvas.isConnected) return this.stop();
      this.frame = requestAnimationFrame(t => this.tick(t));
      const gap = time - this.last;
      if (document.hidden || gap < this.pace() || (this.still && !this.dirty && this.last && !this.resized() && !this.due(time))) return;
      this.last = time;
      if (this.dirty) this.dirty -= 1;
      this.draw(time / 1000);
      // A slow computer gets a softer picture first, and then one that holds still.
      this.slow = gap > 95 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
      if (this.slow > 14) {
        this.slow = 0;
        if (this.detail > 0.6) this.detail *= 0.75;
        else this.still = true;
      }
    }

    resized() {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      return this.canvas.width !== Math.round(this.canvas.clientWidth * ratio);
    }

    draw(seconds) {
      const { canvas } = this;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [wide, high] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
      if (!wide || !high) return;
      if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
      const scale = Math.min(1, MAX_HIGH / high) * this.detail;
      const [w, h] = [Math.round(wide * scale), Math.round(high * scale)];
      this.pose(seconds);
      const view = this.shot();
      const shot = GM.figure.shoot({ root: this.root }, w, h, view);
      if (shot.lost) return;
      this.pen.clearRect(0, 0, wide, high);
      this.pen.imageSmoothingQuality = 'high';
      this.pen.drawImage(shot.canvas, 0, shot.top, w, h, 0, 0, wide, high);
      canvas.classList.add('ready');
    }

    scrap(group) {
      group.traverse(o => { if (o.isMesh) { if (o.material.map) o.material.map.dispose(); o.geometry.dispose(); o.material.dispose(); } });
    }

    free() {
      this.cast.forEach(c => { this.root.remove(c.place); c.figure.dispose(); });
      this.scrap(this.root);
      this.cast = [];
      return false;
    }

    stop() {
      if (this.gone) return;
      this.gone = true;
      cancelAnimationFrame(this.frame);
      if (this.frame) this.free();
    }
  }

  // The press room and the office are other rooms with the same people in them.
  Object.assign(GM.figure, { InterviewSet, posing: { worldQ, worldP, turnWorld, point, reach, yaw, settle, holdMic, mouthOf, handMic, box } });
  GM.figure.interviewSet = (canvas, people, colours) => new InterviewSet(canvas, people, colours);
})(window.GM = window.GM || {});
