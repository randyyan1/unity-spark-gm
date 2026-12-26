(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * The film room. A board draws what is on the clip, and the coach says what to take from it.
   * The model is src/sim/filmSim.js, the drawings are in src/data/filmData.js, and it wears styles/practice.css.
   */

  const RUN = 2600;
  let s = null;
  const el = id => document.getElementById(id);
  const button = (what, label, kind = 'plain') => `<button class="btn btn-${kind}" data-do="${what}"><span>${label}</span></button>`;

  function open() {
    if (s || document.getElementById('practice-view')) return;
    const bar = GM.sim.filmBar(GM.core.getState());
    if (bar) { GM.ui.showToast(bar); return; }
    s = { film: GM.sim.openFilm('led'), at: 0, said: null, stage: 'clip', frame: 0 };
    const host = document.createElement('div');
    host.id = 'practice-view';
    host.className = 'paper film';
    host.innerHTML = '<header id="pv-top"></header><main id="film-room"></main>';
    document.body.appendChild(host);
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-do]');
      if (b) COMMANDS[b.dataset.do](b.dataset.value);
    });
    window.addEventListener('keydown', onKey);
    draw();
  }

  function close() {
    cancelAnimationFrame(s.frame);
    window.removeEventListener('keydown', onKey);
    el('practice-view').remove();
    s = null;
    GM.ui.renderAll();
  }

  function onKey(e) {
    if (e.key !== 'Escape' || GM.ui.confirmOpen()) return;
    e.preventDefault();
    leave();
  }

  function leave() {
    if (s.stage === 'end') { close(); return; }
    const done = s.film.marks.length;
    const left = s.film.clips.length - done;
    GM.ui.confirm(done && left ? {
      title: 'Leave the film room?',
      note: `Your staff show the last ${GM.core.plural(left, 'clip')}.`,
      yes: 'Leave it to them',
      no: 'Stay',
      onYes() { const r = GM.sim.finishFilm(s.film); close(); GM.ui.showToast(r.message); }
    } : done ? { title: 'Leave the film room?', note: 'The session counts.', yes: 'Leave', no: 'Stay', onYes() { GM.sim.finishFilm(s.film); close(); } }
      : { title: 'Leave the film room?', note: 'You can still lead or simulate this session later today.', yes: 'Leave', no: 'Stay', onYes: close });
  }

  const COMMANDS = {
    leave,
    close,
    again: play,
    say(id) { s.said = id; s.right = GM.sim.answerClip(s.film, id); s.stage = 'why'; draw(); },
    next() {
      if (s.at + 1 < s.film.clips.length) { s.at += 1; s.stage = 'clip'; } else { GM.sim.finishFilm(s.film); s.stage = 'end'; }
      draw();
    }
  };

  // ---- the board -----------------------------------------------------------------

  const W = 50, H = 38;
  const COURT = `
    <path d="M0 0H${W}V${H}H0Z M17 0V19H33V0 M19 19a6 6 0 0 0 12 0 M3 0V14.2A23.75 23.75 0 0 0 47 14.2V0 M22 4H28"/>
    <circle cx="25" cy="5.25" r="0.75"/>`;
  const y = v => Math.min(H - 1.6, v);

  function boardHtml(name) {
    const b = GM.data.BOARDS[name];
    const arrow = (points, cls) => `<polyline class="${cls}" points="${points.map(([px, py]) => `${px},${y(py)}`).join(' ')}" marker-end="url(#film-tip)"/>`;
    const end = i => b.run[i]?.[b.run[i].length - 1] || b.at[i];
    return `<svg class="film-board" viewBox="-0.3 -0.3 ${W + 0.6} ${H + 0.6}" role="img" aria-label="${name}, drawn on the board">
      <defs><marker id="film-tip" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0 6 3 0 6Z"/></marker></defs>
      <g class="lines">${COURT}</g>
      ${(b.against || []).map(([px, py], i) => `<g class="other" transform="translate(${px} ${y(py)})"><circle r="1.35"/><text dy="0.55">${i + 1}</text></g>`).join('')}
      ${Object.entries(b.run).map(([i, path]) => arrow([b.at[i], ...path], 'run')).join('')}
      ${b.pass ? arrow([end(b.pass[0]), end(b.pass[1])], 'pass') : ''}
      ${b.at.map(([px, py], i) => `<g class="man" data-man="${i}" transform="translate(${px} ${y(py)})">${b.against ? '<path d="M-1 -1 1 1M1 -1-1 1"/>' : `<circle r="1.5"/><text dy="0.6">${i + 1}</text>`}</g>`).join('')}
      ${b.pass ? '<circle class="ball" r="0.7"/>' : ''}
    </svg>`;
  }

  /** Where somebody is, `t` of the way along his run. */
  function along(points, t) {
    const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    let go = t * legs.reduce((a, b) => a + b, 0);
    for (let i = 0; i < legs.length; i += 1) {
      if (go <= legs[i] || i === legs.length - 1) {
        const k = legs[i] ? Math.min(1, go / legs[i]) : 1;
        return points[i].map((v, n) => v + (points[i + 1][n] - v) * k);
      }
      go -= legs[i];
    }
    return points[0];
  }

  /** Runs the play on the board once. */
  function play() {
    const clip = s.film.clips[s.at];
    const svg = document.querySelector('.film-board');
    if (!svg || !clip.board) return;
    const b = GM.data.BOARDS[clip.board];
    const path = i => [b.at[i], ...(b.run[i] || [])];
    const set = (node, [px, py], off = 0) => node.setAttribute('transform', `translate(${px + off} ${y(py) + off})`);
    const place = t => {
      const ease = t * t * (3 - 2 * t);
      const spot = i => (b.run[i] ? along(path(i), ease) : b.at[i]);
      b.at.forEach((_, i) => set(svg.querySelector(`[data-man="${i}"]`), spot(i)));
    };
    const ballAt = t => {
      if (!b.pass) return;
      const [from, to] = b.pass;
      const a = b.run[from] ? along(path(from), Math.min(1, t / 0.65)) : b.at[from];
      const z = b.run[to] ? path(to)[path(to).length - 1] : b.at[to];
      const k = Math.max(0, (t - 0.65) / 0.35);
      set(svg.querySelector('.ball'), a.map((v, n) => v + (z[n] - v) * k), 1.3);
    };
    cancelAnimationFrame(s.frame);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { place(0); ballAt(0); return; }
    let from = 0;
    const step = now => {
      if (!s || !svg.isConnected) return;
      from = from || now;
      const t = Math.min(1, (now - from) / RUN);
      place(Math.min(1, t / 0.65));
      ballAt(t);
      if (t < 1) s.frame = requestAnimationFrame(step);
    };
    s.frame = requestAnimationFrame(step);
  }

  // ---- drawing ------------------------------------------------------------------------

  function sideHtml(clip) {
    if (clip.board) return `${boardHtml(clip.board)}<footer>${button('again', 'Run it again')}</footer>`;
    const man = clip.playerId && GM.core.findPlayerById(clip.playerId);
    if (man) return `<div class="film-man" style="${GM.ui.clubVars(man.teamId)}">${GM.figure.stage(man)}</div>`;
    return `<dl class="film-facts">${clip.facts.map(([label, value]) => `<div><dd>${value}</dd><dt>${label}</dt></div>`).join('')}</dl>`;
  }

  function clipHtml() {
    const clip = s.film.clips[s.at];
    const asked = s.stage === 'clip';
    const facts = clip.board || clip.playerId ? `<dl>${clip.facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>` : '';
    const right = clip.options.find(o => o[0] === clip.right)[1].replace(/\.$/, '');
    return `
      <section class="film-side">${sideHtml(clip)}</section>
      <section class="film-talk">
        <h3>${clip.title}</h3>
        ${facts}
        <h4>${clip.text}</h4>
        ${asked ? `<div class="pv-options">${clip.options.map(([id, label, hint]) => `<button data-do="say" data-value="${id}"><b>${label}</b><span>${hint}</span></button>`).join('')}</div>`
    : `<p>${s.right ? '<b class="good">That is the one.</b>' : `<b class="warn">Not this time.</b> Better: ${right}.`} ${clip.why}</p>
        <footer>${button('next', s.at + 1 < s.film.clips.length ? 'Next clip' : 'Lights on', 'go')}</footer>`}
      </section>`;
  }

  function endHtml() {
    const done = GM.core.getState().film;
    return `<section class="film-talk film-end">
      <div class="pv-mark"><b>${done.grade}</b><div><h3>Film session over</h3><p>Your team knows your plan better on your next day. The better the grade, the more sticks.</p></div></div>
      ${filmMarks(done)}
      <footer>${button('close', 'Finish', 'go')}</footer></section>`;
  }

  function draw() {
    const { film } = s;
    el('pv-top').innerHTML = `<h2>Film room</h2><ol>${film.clips.map((c, i) => `<li class="${i === s.at && s.stage !== 'end' ? 'on' : ''}"><b>Clip ${i + 1}</b><span>${film.marks[i] ? (film.marks[i].right ? 'Good' : 'Missed') : ''}</span></li>`).join('')}</ol><div>${button(s.stage === 'end' ? 'close' : 'leave', s.stage === 'end' ? 'Close' : 'Leave')}</div>`;
    el('film-room').innerHTML = s.stage === 'end' ? endHtml() : clipHtml();
    el('film-room').querySelector('.btn-go')?.focus({ preventScroll: true });
    play();
  }

  // ---- on other screens -------------------------------------------------------------------

  const filmMarks = done => `<ul class="practice-marks film-marks">${done.marks.map(m => `<li><b class="${m.right ? 'good' : 'warn'}">${m.right ? 'Good' : 'Missed'}</b><span>${m.title}${m.staff ? ' <small>Shown by your staff.</small>' : ''}</span></li>`).join('')}</ul>`;

  function filmCard(state) {
    const { card, button: kitButton } = GM.ui;
    const done = GM.sim.filmDone(state);
    if (done) return card('Film session', `<p>${done.how === 'led' ? 'You led the film session' : 'Your staff ran the film session'} on the ${GM.core.nickname(GM.core.getTeam(done.rivalId))}.</p>${filmMarks(done)}`, `<span>Grade <b>${done.grade}</b></span>`);
    const bar = GM.sim.filmBar(state);
    if (bar) return '';
    const rival = GM.sim.nextRival(state);
    return card('Film session', `<div class="film-row"><p>Three clips before you play the ${GM.core.nickname(rival)}. There is one every day, and it helps the team know your plan.</p>
      <div class="tools">${kitButton('Lead film session', 'GM.actions.leadFilm()', 'primary')}${kitButton('Simulate film session', 'GM.actions.simulateFilm()')}</div></div>`);
  }

  function simulateFilm() {
    const result = GM.sim.simulateFilm();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  Object.assign(GM.ui, { filmCard, filmView: { open, close: () => s && close(), stage: () => s && s.stage } });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { leadFilm: open, simulateFilm });
})(window.GM = window.GM || {});
