(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  /**
   * The 3D pictures of an interview: two people round a microphone on the arena floor, or one or two behind the table
   * in the press room, with the journalists in the front row before them. It borrows the photo studio (studio.js), so it adds no graphics context of its own.
   */

  const UP = [0, 1, 0];
  const FLOOR = { left: -0.4, right: 0.4 };
  const SEAT = -0.44; // how far a seated person sinks behind the table
  const MAX_HIGH = 1100;
  // The front row sits lower than the table, which stands on a small stage, so the camera sees over their heads.
  const ROW = { z: 1.95, down: 1.0, x: [-0.84, 0.86, -0.27, 0.3] };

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

  /** Puts a hand somewhere, with the elbow down and a little out. */
  function reach(figure, side, target, out) {
    const T = T3();
    const { bones } = figure;
    const [arm, fore, hand] = [`Arm${side}`, `Forearm${side}`, `Hand${side}`].map(n => bones[n]);
    const a = worldP(arm);
    const upper = worldP(fore).distanceTo(a);
    const lower = worldP(hand).distanceTo(worldP(fore));
    const line = target.clone().sub(a);
    const far = Math.min(line.length(), (upper + lower) * 0.985);
    line.normalize();
    const along = (far * far + upper * upper - lower * lower) / (2 * far);
    const bend = out.clone().projectOnPlane(line).normalize();
    point(arm, fore, a.clone().addScaledVector(line, along).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along))));
    point(fore, hand, a.clone().addScaledVector(line, far));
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
    part(new T.CylinderGeometry(0.014, 0.011, 0.17, 16), '#1b1c20', -0.155, 0.35, 0.5);
    return g;
  }

  /** The table with its cloth, microphones and water. */
  function table(colour, trim, seats) {
    const T = T3();
    const g = new T.Group();
    const top = box(2.6, 0.035, 0.66, '#15161a', 0.35);
    top.position.set(0, 0.745, 0.6);
    const cloth = box(2.6, 0.74, 0.02, colour, 0.85);
    cloth.material.color.lerp(new T.Color('#1a1c1f'), 0.6);
    cloth.position.set(0, 0.36, 0.92);
    const line = box(2.6, 0.03, 0.022, trim, 0.7);
    line.position.set(0, 0.69, 0.922);
    g.add(top, cloth, line);
    seats.forEach(x => [-0.055, 0.03, 0.115].forEach((dx, i) => {
      const curve = new T.CatmullRomCurve3([[dx * 2.6, 0.76, 0.66], [dx * 2.2, 0.86, 0.6], [dx * 1.3, 0.95, 0.47], [dx, 0.985, 0.4]].map(p => new T.Vector3(p[0] + x, p[1], p[2])));
      const stem = new T.Mesh(new T.TubeGeometry(curve, 14, 0.0045, 8), new T.MeshStandardMaterial({ color: '#0f1012', roughness: 0.5, metalness: 0.4 }));
      const head = new T.Mesh(new T.CapsuleGeometry(0.016, 0.035, 6, 14), new T.MeshStandardMaterial({ color: '#101114', roughness: 0.95 }));
      head.position.set(dx + x, 0.99, 0.385);
      head.rotation.x = -1.1;
      const foot = box(0.07, 0.03, 0.05, [trim, '#c9402f', '#2f6fd0'][i], 0.5);
      foot.position.set(dx * 2.6 + x, 0.772, 0.67);
      [stem, head, foot].forEach(m => { m.castShadow = true; g.add(m); });
    }));
    const water = new T.Mesh(new T.CylinderGeometry(0.03, 0.026, 0.11, 18), new T.MeshPhysicalMaterial({ color: '#dff1ff', roughness: 0.1, transparent: true, opacity: 0.55 }));
    water.position.set((seats[seats.length - 1] || 0) + 0.29, 0.818, 0.5);
    g.add(water);
    return g;
  }

  /** A name card that stands on the table. */
  function nameCard(text, x) {
    const T = T3();
    const pad = document.createElement('canvas');
    Object.assign(pad, { width: 768, height: 160 });
    const pen = pad.getContext('2d');
    pen.fillStyle = '#e4e5e7';
    pen.fillRect(0, 0, 768, 160);
    pen.fillStyle = '#17191c';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    let size = 92;
    do { pen.font = `600 ${size}px 'Source Sans 3', sans-serif`; size -= 4; } while (pen.measureText(text).width > 700 && size > 40);
    pen.fillText(text, 384, 86);
    const print = new T.CanvasTexture(pad);
    print.colorSpace = T.SRGBColorSpace;
    print.anisotropy = 8;
    const card = new T.Mesh(new T.PlaneGeometry(0.43, 0.09), new T.MeshBasicMaterial({ map: print, color: '#c4c4c4' }));
    card.position.set(x, 0.81, 0.9);
    card.rotation.x = -0.12;
    return card;
  }

  class InterviewSet {
    /**
     * `kind` is 'air' or 'press'. people: [{ p, id, name }], for 'air' the reporter comes first.
     * `row` is the journalists in the press room. They walk in one by one, after the first picture is up.
     */
    constructor(canvas, kind, people, colours, row = []) {
      Object.assign(this, { canvas, kind, people, colours, row, press: [], seating: 0, pen: canvas.getContext('2d'), speaker: null, view: 'two', since: 0, last: 0, now: null, gone: false, detail: 1, slow: 0 });
      this.ready = this.build().catch(err => { console.warn('Interview picture failed:', err); return false; });
    }

    async build() {
      const F = GM.figure;
      const model = await F.load();
      if (!model || !(await F.openWardrobe(model))) return false;
      const T = T3();
      this.still = F.noCard || matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.root = new T.Group();
      this.cast = [];
      if (!(await this.sit(this.people))) return false;
      this.frame = requestAnimationFrame(t => this.tick(t));
      for (const [i, who] of this.row.entries()) {
        const seat = await this.person(who);
        if (!seat) return false;
        seat.place.position.set(ROW.x[i], -ROW.down - (seat.figure.look.heightCm - 185) / 125, ROW.z + (i > 1 ? 0.12 : 0));
        seat.place.rotation.y = Math.PI - ROW.x[i] * 0.3;
        const chair = box(0.5, 0.9, 0.05, '#23262b', 0.8);
        chair.position.set(0, ROW.down - 0.1 + (seat.figure.look.heightCm - 185) / 125, -0.2);
        seat.place.add(chair);
        await GM.figure.ready({ root: chair });
        if (this.gone) { seat.figure.dispose(); return false; }
        this.root.add(seat.place);
        this.press.push(seat);
        this.dirty = 4;
      }
      return true;
    }

    async person(who) {
      const F = GM.figure;
      const look = GM.core.appearanceOf(who.p, Math.floor(who.p.age));
      const figure = F.create(await F.load(), look, F.kitFor(who.p, look), { full: false });
      const place = new (T3().Group)();
      place.add(figure.root);
      await F.ready({ root: place });
      if (!this.gone) return { ...who, figure, place };
      figure.dispose();
      return null;
    }

    /** Who is in front of the camera, or behind the table. Can be called again when somebody joins or leaves. */
    async sit(people) {
      const turn = ++this.seating;
      const air = this.kind === 'air';
      const next = [];
      for (const who of people) {
        const seat = this.cast.find(c => c.id === who.id) || await this.person(who);
        if (!seat) return false;
        next.push(seat);
        if (turn === this.seating) continue;
        next.filter(c => !this.cast.includes(c)).forEach(c => c.figure.dispose());
        return true; // somebody else was asked to sit down meanwhile
      }
      const pair = next.length > 1;
      next.forEach(({ place }, i) => {
        place.position.set(air ? (i ? FLOOR.right : FLOOR.left) : pair ? (i ? 0.4 : -0.4) : 0, air ? 0 : SEAT, 0);
        place.rotation.y = air ? (i ? -0.62 : 0.62) : 0;
      });
      const set = air ? handMic(this.colours[0]) : table(this.colours[0], this.colours[1], next.map(c => c.place.position.x));
      if (!air) {
        next.forEach(c => set.add(nameCard(c.name, c.place.position.x)));
        this.mic = this.mic || handMic('#2b2e33');
        this.root.add(this.mic);
      }
      await GM.figure.ready({ root: set });
      if (this.gone) return false;
      this.cast.filter(c => !next.includes(c)).forEach(c => { this.root.remove(c.place); c.figure.dispose(); });
      if (this.set) { this.root.remove(this.set); this.scrap(this.set); }
      next.forEach(c => this.root.add(c.place));
      Object.assign(this, { cast: next, set, dirty: 4 });
      if (air) this.mic = set;
      this.root.add(set);
      return true;
    }

    /** Who is talking now, and what the camera shows: 'two', or one person's id for a close shot. A journalist's id turns the camera round. */
    cut(speaker, view = 'two') {
      Object.assign(this, { speaker, view, dirty: 4 });
    }

    pose(seconds) {
      const T = T3();
      const t = this.still ? null : seconds;
      this.root.rotation.y = 0;
      this.root.updateMatrixWorld(true);
      const asks = this.press.find(c => c.id === this.speaker);
      this.cast.forEach((c, i) => {
        GM.figure.stand(c.figure, t == null ? null : t + i * 7.3);
        c.place.updateMatrixWorld(true);
        const talks = c.id === this.speaker;
        const { bones } = c.figure;
        const wave = t == null ? 0 : 1;
        // Someone who talks moves; someone who listens nods now and then.
        const nod = wave * (talks ? Math.sin(seconds * 5.1) * 0.016 + Math.sin(seconds * 2.3) * 0.03 : Math.max(0, Math.sin(seconds * 0.9 + i)) ** 14 * Math.sin(seconds * 7) * 0.05);
        const turn = wave * (talks ? Math.sin(seconds * 1.7) * 0.05 : Math.sin(seconds * 0.4) * 0.02);
        if (this.kind === 'air') {
          turnWorld(bones.Neck, yaw((i ? -1 : 1) * 0.16 + turn));
          turnWorld(bones.Head, yaw((i ? -1 : 1) * 0.2));
        } else turnWorld(bones.Head, yaw(turn * 1.6 + (asks ? asks.place.position.x * 0.45 : this.speaker && !talks && this.cast.length > 1 ? (i ? -0.42 : 0.42) : 0)));
        bones.Head.rotateX(nod);
        bones.Head.updateMatrixWorld(true);
      });
      if (this.kind === 'air') this.hold(seconds, t != null);
      else {
        this.cast.forEach(c => {
          const x = c.place.position.x;
          reach(c.figure, 'L', new T.Vector3(x + 0.13, 0.8, 0.4), new T.Vector3(1, -0.5, -0.5));
          reach(c.figure, 'R', new T.Vector3(x - 0.13, 0.8, 0.42 + (c.id === this.speaker && t != null ? Math.sin(seconds * 2.1) * 0.02 : 0)), new T.Vector3(-1, -0.5, -0.5));
          ['L', 'R'].forEach(s => point(c.figure.bones[`Hand${s}`], c.figure.bones[`Fingers${s}`], new T.Vector3(x + (s === 'L' ? -0.05 : 0.05), 0.785, 0.62)));
        });
        this.listen(seconds, t);
      }
    }

    /** The front row looks at whoever speaks. The one who asks holds the microphone. */
    listen(seconds, t) {
      const T = T3();
      const talker = this.cast.find(c => c.id === this.speaker) || this.cast[0];
      this.mic.visible = false;
      this.press.forEach((c, i) => {
        const { bones } = c.figure;
        GM.figure.stand(c.figure, t == null ? null : t + 31 + i * 5.7);
        c.place.updateMatrixWorld(true);
        const asks = c.id === this.speaker;
        const at = c.place.position;
        const goal = Math.atan2(talker.place.position.x - at.x, talker.place.position.z - at.z) - c.place.rotation.y;
        const talk = asks && t != null ? 1 : 0;
        turnWorld(bones.Head, yaw(Math.atan2(Math.sin(goal), Math.cos(goal)) * 0.7 + talk * Math.sin(seconds * 1.9) * 0.05));
        bones.Head.rotateX(talk * (Math.sin(seconds * 5.1) * 0.016 + Math.sin(seconds * 2.3) * 0.03));
        bones.Head.updateMatrixWorld(true);
        if (!asks) return;
        const ahead = new T.Vector3(0, 0, 1).applyQuaternion(worldQ(bones.Head));
        const lean = ahead.clone().multiplyScalar(-0.45).add(new T.Vector3(0, 1, 0)).normalize();
        this.mic.visible = true;
        this.mic.position.copy(worldP(bones.Head)).addScaledVector(ahead, 0.17).add(new T.Vector3(0, -0.085, 0));
        this.mic.quaternion.setFromUnitVectors(new T.Vector3(...UP), lean);
        const grip = this.mic.position.clone().addScaledVector(lean, -0.17);
        const out = new T.Vector3(1, 0, 0).applyQuaternion(c.place.quaternion);
        reach(c.figure, 'L', grip.clone().addScaledVector(out, 0.06).addScaledVector(ahead, 0.03).add(new T.Vector3(0, -0.04, 0)), out.clone().multiplyScalar(0.5).add(new T.Vector3(0, -1, 0)));
        point(bones.HandL, bones.FingersL, grip.clone().addScaledVector(out, -0.02));
        turnWorld(bones.HandL, new T.Quaternion().setFromAxisAngle(worldP(bones.FingersL).sub(worldP(bones.HandL)).normalize(), -1.6));
        bones.FingersL.rotation.set(1.45, 0, 0);
        bones.FingersL.updateMatrixWorld(true);
      });
    }

    /** The reporter's microphone goes to whoever is talking. */
    hold(seconds, moving) {
      const T = T3();
      const [reporter, guest] = this.cast;
      const mouth = c => {
        const h = c.figure.bones.Head;
        const ahead = new T.Vector3(0, 0, 1).applyQuaternion(worldQ(h));
        return worldP(h).add(new T.Vector3(0, 0.02, 0)).addScaledVector(ahead, 0.17);
      };
      const goal = this.speaker === guest.id ? 1 : 0;
      this.now = this.now == null || !moving ? goal : this.now + (goal - this.now) * 0.16;
      const [mine, theirs] = [mouth(reporter), mouth(guest)];
      const at = mine.lerp(theirs, 0.1 + this.now * 0.84);
      at.y -= 0.075;
      at.z += 0.05;
      // The handle leans back towards the hand that holds it.
      const lean = new T.Vector3(0.5 * this.now + 0.12, 1, -0.05).normalize();
      this.mic.position.copy(at);
      this.mic.quaternion.setFromUnitVectors(new T.Vector3(...UP), lean);
      const grip = at.clone().addScaledVector(lean, -0.17);
      const b = reporter.figure.bones;
      const palm = grip.clone().add(new T.Vector3(-0.062, -0.03, -0.045));
      reach(reporter.figure, 'L', palm, new T.Vector3(-0.1, -1, 0.35));
      point(b.HandL, b.FingersL, grip.clone().add(new T.Vector3(0.02, 0.02, 0.03)));
      // The palm turns towards the handle and the fingers close round it.
      const along = worldP(b.FingersL).sub(worldP(b.HandL)).normalize();
      turnWorld(b.HandL, new T.Quaternion().setFromAxisAngle(along, -1.5 * this.now));
      b.FingersL.rotation.set(1.45, 0, 0);
      b.FingersL.updateMatrixWorld(true);
    }

    shot() {
      const headOf = c => worldP(c.figure.bones.Head);
      const one = this.cast.find(c => c.id === this.view);
      const wide = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      if (one) {
        const h = headOf(one);
        const side = this.kind === 'air' ? (one === this.cast[0] ? 0.3 : -0.3) : 0;
        return { centre: [h.x + (this.kind === 'air' ? -side * 0.2 : 0), h.y - 0.13, h.z], tall: Math.max(0.78, 0.7 / wide), turn: side, lift: 0 };
      }
      const asks = this.press.find(c => c.id === this.view);
      if (asks) {
        const h = headOf(asks);
        // The whole room is turned round instead of the camera, so the light stays in front of the face.
        return { back: true, centre: [-h.x - (h.x > 0 ? 0.08 : -0.08), h.y - 0.2, -h.z], tall: Math.max(0.96, 0.86 / wide), turn: h.x > 0 ? 0.22 : -0.22, lift: 0.05 };
      }
      const top = Math.max(...this.cast.map(c => headOf(c).y)) + 0.27;
      if (this.kind === 'air') {
        const tall = Math.max(1.24, 1.5 / wide);
        return { centre: [0, top - tall / 2, 0], tall, turn: 0, lift: 0 };
      }
      // Over the heads of the front row.
      const tall = Math.max(1.6, (this.cast.length > 1 ? 1.78 : 1.5) / wide);
      return { centre: [0, top - tall / 2 + 0.02, 0.1], tall, turn: 0.1, lift: tall * 0.55, front: 2.9 };
    }

    tick(time) {
      if (this.gone) return;
      if (!this.canvas.isConnected) return this.stop();
      this.frame = requestAnimationFrame(t => this.tick(t));
      const gap = time - this.last;
      // A room where everybody waits needs fewer pictures than one where somebody talks.
      if (document.hidden || gap < (this.kind === 'air' ? 38 : this.speaker ? 48 : 80) || (this.still && !this.dirty && this.last && !this.resized())) return;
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
      this.root.rotation.y = view.back ? Math.PI : 0;
      if (this.kind === 'press') [this.set, ...this.cast.map(c => c.place)].forEach(o => { o.visible = !view.back; });
      canvas.parentElement.classList.toggle('house', !!view.back);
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
      [...this.cast, ...this.press].forEach(c => { this.root.remove(c.place); c.figure.dispose(); this.scrap({ traverse: go => c.place.children.filter(o => o !== c.figure.root).forEach(go) }); });
      this.scrap(this.root);
      this.cast = this.press = [];
      return false;
    }

    stop() {
      if (this.gone) return;
      this.gone = true;
      cancelAnimationFrame(this.frame);
      if (this.frame) this.free();
    }
  }

  GM.figure.interviewSet = (canvas, kind, people, colours, row) => new InterviewSet(canvas, kind, people, colours, row);
})(window.GM = window.GM || {});
