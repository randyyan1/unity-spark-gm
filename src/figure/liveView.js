(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // The moving 3D model in a player's profile: it breathes, turns when dragged, and can be shown at any age.
  // One at a time, drawn by the same studio as the pictures and copied into its own canvas.

  const YOUNGEST = 18;
  const OLDEST = 40;
  let live = null;

  /** Markup for the model and its controls. Give `stage` a fixed size; the picture fills in until the model is ready. */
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
    return age === now ? `Age ${age}, today. ${weight}` : `Age ${age}, ${age < now ? 'back then' : 'years from now'}. ${weight}`;
  }

  class Live {
    constructor(box, p, model) {
      Object.assign(this, { box, p, model, age: Math.floor(p.age), view: 'bust', turn: 0.16, spin: 0, detail: 1, slow: 0, still: matchMedia('(prefers-reduced-motion: reduce)').matches });
      this.canvas = box.querySelector('canvas');
      this.pen = this.canvas.getContext('2d');
      this.tools = box.closest('.hero')?.querySelector('.figure-tools');
      this.dress();
      this.listen();
      this.zoom = 0;
      this.last = 0;
      this.dirty = true;
      this.frame = requestAnimationFrame(t => this.tick(t));
    }

    /** Builds him again, at the age on the slider. */
    dress() {
      const old = this.figure;
      const look = GM.core.lookOf(this.p, this.age);
      this.figure = GM.figure.create(this.model, look, GM.figure.kitFor(this.p, look), { full: true });
      this.near = GM.figure.framing(this.figure, 'bust');
      this.far = GM.figure.framing(this.figure, 'full');
      if (old) old.dispose();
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
        this.view = b.dataset.view;
        this.tools.querySelectorAll('[data-view]').forEach(o => {
          o.classList.toggle('on', o === b);
          o.setAttribute('aria-pressed', o === b);
        });
        if (this.still) this.zoom = this.view === 'full' ? 1 : 0;
        this.dirty = true;
      }));
      this.tools.querySelector('input').addEventListener('input', e => {
        this.next = Number(e.target.value);
        this.tools.querySelector('.figure-note').textContent = note(this.p, this.next);
      });
    }

    tick(time) {
      if (!this.canvas.isConnected || !this.canvas.offsetParent) return this.stop();
      this.frame = requestAnimationFrame(t => this.tick(t));
      const goal = this.view === 'full' ? 1 : 0;
      const moving = this.grip || Math.abs(this.spin) > 0.0005 || Math.abs(goal - this.zoom) > 0.002 || this.dirty || this.next != null;
      // Breathing does not need every frame; a hand on the model does.
      const gap = time - this.last;
      if (gap < (moving ? 15 : 40) || (!moving && this.still) || document.hidden) return undefined;
      this.last = time;
      if (this.next != null) {
        if (this.next !== this.age) {
          this.age = this.next;
          this.dress();
        }
        this.next = null;
      }
      const step = Math.min(gap, 60) / 1000;
      this.zoom += (goal - this.zoom) * Math.min(1, step * 7);
      if (!this.grip) {
        this.turn += this.spin;
        this.spin *= Math.pow(0.004, step);
      }
      this.dirty = false;
      this.draw(time / 1000);
      this.pace(gap, moving);
      return undefined;
    }

    draw(seconds) {
      const { canvas, near, far, zoom } = this;
      const mix = (a, b) => a + (b - a) * zoom;
      const px = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)) * this.detail;
      const [w, h] = [Math.round(canvas.clientWidth * px), Math.round(canvas.clientHeight * px)];
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      GM.figure.stand(this.figure, this.still ? null : seconds);
      // The bust is framed by width, so the shoulders fit; the full body by height.
      const tall = near.tall * Math.max(1, h / w);
      const bust = [near.centre[0], near.centre[1] + (near.tall - tall) / 2, near.centre[2]];
      const shot = GM.figure.shoot(this.figure, w, h, {
        centre: bust.map((v, i) => mix(v, far.centre[i])),
        tall: mix(tall, far.tall),
        turn: this.turn
      });
      this.pen.clearRect(0, 0, w, h);
      this.pen.drawImage(shot.canvas, 0, shot.top, w, h, 0, 0, w, h);
      this.box.classList.add('ready');
    }

    /** Gives up sharpness, then breathing, on a computer that cannot keep up. */
    pace(gap, moving) {
      this.slow = gap > (moving ? 55 : 90) ? this.slow + 1 : Math.max(0, this.slow - 0.5);
      if (this.slow < 12) return;
      this.slow = 0;
      if (this.detail > 0.6) this.detail *= 0.75;
      else this.still = true;
    }

    stop() {
      cancelAnimationFrame(this.frame);
      this.figure.dispose();
      if (live === this) {
        live = null;
        GM.figure.live = null;
      }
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
    if (live) live.stop();
    live = new Live(box, p, model);
    GM.figure.live = live;
  }

  /** Brings every stage that appears on the page to life. */
  function watchStages() {
    const look = node => {
      if (node.nodeType !== 1) return;
      const box = node.matches('[data-figure]') ? node : node.querySelector('[data-figure]');
      if (box) mount(box).catch(err => console.warn('3D model failed:', err));
    };
    new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(look))).observe(document.body, { childList: true, subtree: true });
  }

  Object.assign(GM.figure, { stage, controls, watchStages, live: null });
})(window.GM = window.GM || {});
