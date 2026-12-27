(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // The moving 3D models on Home and in a player's profile: they breathe, turn when dragged, and the profile can show
  // any age. They are drawn by the same studio as the pictures and copied into their own canvas.

  const YOUNGEST = 18;
  const OLDEST = 40;
  const SHARP = 1.35;
  const REST = 15000; // without a key, a click or a mouse move for this long, everyone stands still
  const live = new Set();
  let touched = 0; // when the user last did something

  /** Whether anyone is looking: the window is in front, and it was used a moment ago. */
  const watched = () => document.hasFocus() && !document.hidden && performance.now() - touched < REST;

  /** Someone is at the computer again, so resting models go on breathing at once. */
  function touch() {
    touched = performance.now();
    live.forEach(man => man.wake());
  }

  /** Markup for the model. Give `stage` a fixed size; the picture fills in until the model is ready. */
  function stage(p) {
    return `<div class="figure-stage" data-figure="${p.id}">${GM.ui.portrait(p)}<canvas tabindex="0" role="img" aria-label="3D model of ${GM.core.escapeHtml(p.name)}. Drag or use the arrow keys to turn it."></canvas></div>`;
  }

  function controls(p) {
    const now = Math.floor(p.age);
    return `
      <div class="figure-tools">
        <div class="figure-views" role="group" aria-label="View">
          <button class="on" data-view="bust">Face</button><button data-view="full">Full body</button>
        </div>
        <label class="figure-years"><span>Through the years</span><input type="range" min="${Math.min(YOUNGEST, now)}" max="${Math.max(OLDEST, now)}" value="${now}" /></label>
        <p class="figure-note" aria-live="polite">${note(p, now)}</p>
      </div>`;
  }

  function note(p, age) {
    const now = Math.floor(p.age);
    const weight = GM.core.formatWeight(GM.core.lookOf(p, age).weightKg);
    const gap = Math.abs(age - now), years = `${gap} ${gap === 1 ? 'year' : 'years'}`;
    return `Age ${age}, ${!gap ? 'today' : age < now ? `${years} ago` : `in ${years}`}. ${weight}`;
  }

  class Live {
    constructor(box, p, model, view = 'bust') {
      Object.assign(this, { box, p, model, age: Math.floor(p.age), view, turn: 0.16, spin: 0, detail: GM.figure.noCard ? 0.75 : 1, slow: 0, still: GM.figure.noCard || matchMedia('(prefers-reduced-motion: reduce)').matches });
      this.canvas = box.querySelector('canvas');
      this.pen = this.canvas.getContext('2d');
      this.tools = box.closest('.hero')?.querySelector('.figure-tools');
      this.listen();
      this.zoom = view === 'full' ? 1 : 0;
      this.last = 0;
      this.clock = 0;
      this.dress().then(() => { this.frame = requestAnimationFrame(t => this.tick(t)); });
    }

    /** Builds him again, at the age on the slider. */
    async dress() {
      this.dressing = true;
      const old = this.figure;
      const look = GM.core.appearanceOf(this.p, this.age);
      if (this.p.isCoach && !(await GM.figure.openWardrobe(this.model))) throw new Error('no clothes for the coach');
      let figure = early(this.p, look);
      if (!figure) {
        figure = GM.figure.create(this.model, look, GM.figure.kitFor(this.p, look), { full: true });
        await GM.figure.ready(figure);
      }
      this.dressing = false;
      if (this.gone) return figure.dispose();
      this.figure = figure;
      this.near = GM.figure.framing(this.figure, 'bust');
      this.far = GM.figure.framing(this.figure, 'full');
      if (old) old.dispose();
      this.dirty = true;
      if (this.changed) this.show(this.changed);
      return undefined;
    }

    /** Someone else, or the same man after a change. While one is being dressed, only the newest change waits. */
    show(p) {
      this.changed = this.dressing ? p : null;
      if (this.dressing) return;
      this.p = p;
      this.age = Math.floor(p.age);
      this.dress();
    }

    /** Walks up to his face, or back to see all of him. */
    look(view) {
      this.view = view;
      if (this.still) this.zoom = view === 'full' ? 1 : 0;
      this.dirty = true;
    }

    listen() {
      const { canvas } = this;
      canvas.addEventListener('pointerdown', e => {
        canvas.setPointerCapture(e.pointerId);
        this.grip = { x: e.clientX, turn: this.turn };
      });
      canvas.addEventListener('pointermove', e => {
        if (!this.grip) return;
        this.spin = -e.movementX * 0.011;
        this.turn = this.grip.turn - (e.clientX - this.grip.x) * 0.011;
        this.dirty = true;
      });
      const drop = () => { this.grip = null; };
      canvas.addEventListener('pointerup', drop);
      canvas.addEventListener('pointercancel', drop);
      canvas.addEventListener('keydown', e => {
        const way = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
        if (!way) return;
        e.preventDefault();
        this.turn += way * 0.2;
        this.dirty = true;
      });
      if (!this.tools) return;
      this.tools.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        this.look(b.dataset.view);
        this.tools.querySelectorAll('[data-view]').forEach(o => {
          o.classList.toggle('on', o === b);
          o.setAttribute('aria-pressed', o === b);
        });
      }));
      this.tools.querySelector('input').addEventListener('input', e => {
        this.next = Number(e.target.value);
        this.tools.querySelector('.figure-note').textContent = note(this.p, this.next);
      });
    }

    tick(time) {
      if (!this.canvas.isConnected || !this.canvas.offsetParent) return this.stop();
      if (this.step(time)) {
        this.frame = requestAnimationFrame(t => this.tick(t));
        return undefined;
      }
      // At rest nothing is drawn. He only looks up now and then, to see whether something changed.
      this.rested = true;
      this.nap = setTimeout(() => this.wake(), 250);
      return undefined;
    }

    /** Ends a rest early. */
    wake() {
      if (!this.nap || this.gone) return;
      clearTimeout(this.nap);
      this.nap = 0;
      this.frame = requestAnimationFrame(t => this.tick(t));
    }

    /** One frame. Returns false when there is nothing to draw until something changes. */
    step(time) {
      if (this.covered() || document.hidden) return false;
      const resized = this.resized(time);
      if (resized === 'still going') return true;
      if (resized) this.dirty = true;
      const goal = this.view === 'full' ? 1 : 0;
      const moving = this.grip || Math.abs(this.spin) > 0.0005 || Math.abs(goal - this.zoom) > 0.002 || this.dirty || this.next != null;
      if (!moving && (this.still || !watched())) return false;
      // Breathing does not need every frame; a hand on the model does.
      const gap = time - this.last;
      if (gap < (moving ? 15 : 40)) return true;
      this.last = time;
      if (this.next != null && !this.dressing) {
        if (this.next !== this.age) {
          this.age = this.next;
          this.dress();
        }
        this.next = null;
      }
      const step = Math.min(gap, 60) / 1000;
      this.clock += step; // stops while he rests, so he goes on from the same breath
      this.zoom += (goal - this.zoom) * Math.min(1, step * 7);
      if (!this.grip) {
        this.turn += this.spin;
        this.spin *= Math.pow(0.004, step);
      }
      this.dirty = false;
      this.draw(this.clock);
      // Going to full screen always costs a few slow frames, and a rest is not one. Neither says anything about the computer.
      if (!resized && !this.rested) this.pace(gap, moving);
      this.rested = false;
      return true;
    }

    /** Whether his box has a new size, as in full screen. A model that holds still has to be drawn again then too. */
    resized(time) {
      const size = [this.canvas.clientWidth, this.canvas.clientHeight, window.devicePixelRatio].join();
      if (size !== this.size) Object.assign(this, { size, sizedAt: time });
      if (size === this.drawn) return false;
      // Without a graphics card every picture is slow, so it waits until the window has settled.
      return GM.figure.noCard && this.drawn && time - this.sizedAt < 150 ? 'still going' : true;
    }

    /** Whether a pop-up or the match is in front of him. */
    covered() {
      if (this.box.closest('#generic-modal, #front')) return false;
      return ['generic-modal-backdrop', 'match-view'].some(id => {
        const cover = document.getElementById(id);
        return cover && !cover.classList.contains('hidden');
      });
    }

    draw(seconds) {
      const { canvas, near, far, zoom } = this;
      const mix = (a, b) => a + (b - a) * zoom;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [wide, high] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
      if (!wide || !high) return;
      if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
      // Drawn larger than it is shown, for clean edges on hair and piping.
      const px = Math.max(1.5, ratio * SHARP) * this.detail / ratio;
      const [w, h] = [Math.round(wide * px), Math.round(high * px)];
      GM.figure.stand(this.figure, this.still ? null : seconds);
      // The bust is framed by width, so the shoulders fit; the full body by height.
      const tall = near.tall * Math.max(1, h / w);
      const bust = [near.centre[0], near.centre[1] + (near.tall - tall) / 2, near.centre[2]];
      const shot = GM.figure.shoot(this.figure, w, h, {
        centre: bust.map((v, i) => mix(v, far.centre[i])),
        tall: mix(tall, far.tall),
        turn: this.turn
      });
      if (shot.lost) {
        this.dirty = true; // the graphics went away for a moment, so he is drawn again
        return;
      }
      this.pen.clearRect(0, 0, wide, high);
      this.pen.imageSmoothingQuality = 'high';
      this.pen.drawImage(shot.canvas, 0, shot.top, w, h, 0, 0, wide, high);
      this.box.classList.add('ready');
      this.drawn = this.size;
    }

    /** Gives up sharpness, then breathing, on a computer that cannot keep up. */
    pace(gap, moving) {
      this.slow = gap > (moving ? 55 : 90) ? this.slow + (gap > 250 ? 6 : 1) : Math.max(0, this.slow - 0.5);
      if (this.slow < 12) return;
      this.slow = 0;
      if (this.detail > 0.6) this.detail *= 0.75;
      else this.still = true;
    }

    stop() {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.nap);
      this.gone = true;
      if (this.figure) this.figure.dispose();
      live.delete(this);
    }
  }

  async function mount(box) {
    const model = await GM.figure.load();
    const p = GM.core.findPlayerById(box.dataset.figure);
    if (!p || !box.isConnected) return;
    if (!model) {
      box.closest('.hero')?.querySelector('.figure-tools')?.remove();
      return;
    }
    live.add(new Live(box, p, model));
  }

  let waiting = null; // a coach made ahead of time: { key, figure }
  const keyOf = (p, look) => JSON.stringify([p.id, p.teamId, look]);

  /** The coach made ahead of time, if this is him. He is handed over once. */
  function early(p, look) {
    if (!waiting) return null;
    const { key, figure } = waiting;
    waiting = null;
    if (key === keyOf(p, look)) return figure;
    figure.dispose();
    return null;
  }

  /** Makes a coach before he is shown, down to his first picture, so that the page he stands on opens with him there. */
  async function prepare(p) {
    const model = await GM.figure.load();
    if (!model || !(await GM.figure.openWardrobe(model))) return;
    const pause = () => new Promise(next => setTimeout(next, 0));
    const look = GM.core.appearanceOf(p, Math.floor(p.age));
    const kit = GM.figure.kitFor(p, look);
    await GM.figure.fitOutfit(model, kit.outfit.type, pause);
    const figure = GM.figure.create(model, look, kit, { full: true });
    await pause();
    await GM.figure.ready(figure);
    GM.figure.stand(figure, null);
    // The first picture sends his clothes and hair to the graphics card, which takes a moment.
    GM.figure.shoot(figure, 64, 64, GM.figure.framing(figure, 'full'));
    if (waiting) waiting.figure.dispose();
    waiting = { key: keyOf(p, look), figure };
  }

  /** The coach in the menus. `box` holds a canvas. Resolves to the model, or null on a computer without 3D. */
  async function stand(box, p, view) {
    const model = await GM.figure.load();
    if (!model || !box.isConnected || !(await GM.figure.openWardrobe(model))) return null;
    const man = new Live(box, p, model, view);
    live.add(man);
    return man;
  }

  /** Brings every stage that appears on the page to life. */
  function watchStages() {
    ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus', 'resize'].forEach(sign => window.addEventListener(sign, touch, { capture: true, passive: true }));
    window.addEventListener('blur', () => live.forEach(man => { man.grip = null; }));
    const look = node => {
      if (node.nodeType !== 1) return;
      const boxes = node.matches('[data-figure]') ? [node] : node.querySelectorAll('[data-figure]');
      boxes.forEach(box => mount(box).catch(err => console.warn('3D model failed:', err)));
    };
    new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(look))).observe(document.body, { childList: true, subtree: true });
  }

  Object.assign(GM.figure, { stage, controls, watchStages, standIn: stand, prepare, live });
})(window.GM = window.GM || {});
