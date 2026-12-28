(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Leading the film session. The Unity picture is the club's film room: each clip runs on the screen on its wall, or
   * fills the picture for whoever wants that. Then an assistant says what he sees, the coach says what to take from it,
   * players ask, and the coach can turn to anybody in the room or add a clip. Copies without
   * that picture run the same session with drawings on a flat page.
   * The model is src/sim/filmSim.js and filmTalk.js, the drawings are in src/data/filmData.js, and it wears
   * styles/practice.css.
   */

  const RUN = 2600;
  const FULL = 'bm-film-full';
  const AWAY = ['focus', 'blur'];
  let s = null;
  const el = id => document.getElementById(id);
  const button = (what, label, kind = 'plain', value = '') => `<button class="btn btn-${kind}" data-do="${what}" data-value="${value}"><span>${label}</span></button>`;

  function open() {
    if (s || document.getElementById('practice-view')) return;
    const bar = GM.sim.filmBar(GM.core.getState());
    if (bar) { GM.ui.showToast(bar); return; }
    s = { film: GM.sim.openFilm('led'), at: 0, stage: 'clip', back: '', heard: null, who: null, frame: 0, room: null, showing: null, loaded: 0, paused: false, slow: false, walls: false, full: localStorage.getItem(FULL) === '1', pace: 0, clipSeq: 0, watchTimer: 0 };
    listen();
    const host = document.createElement('div');
    host.id = 'practice-view';
    host.className = 'paper film';
    host.innerHTML = '<div id="pv-court"></div><header id="pv-top"></header><main id="film-room"></main><footer id="pv-bottom"></footer>';
    document.body.appendChild(host);
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-do]');
      if (b && COMMANDS[b.dataset.do]) COMMANDS[b.dataset.do](b.dataset.value);
    });
    window.addEventListener('keydown', onKey);
    AWAY.forEach(kind => window.addEventListener(kind, onAway));
    document.addEventListener('visibilitychange', onAway);
    const url = GM.match.filmUrl();
    if (url) startRoom(url);
    draw();
  }

  function close() {
    cancelAnimationFrame(s.frame);
    clearTimeout(s.watchTimer);
    if (s.room) s.room.dispose();
    window.removeEventListener('keydown', onKey);
    AWAY.forEach(kind => window.removeEventListener(kind, onAway));
    document.removeEventListener('visibilitychange', onAway);
    el('practice-view').remove();
    s = null;
    GM.ui.renderAll();
  }

  // ---- the cinema ------------------------------------------------------------------

  const clipNow = () => s.film.clips[s.at];
  const send = (...order) => { if (s.room) s.room.send(...order); };

  /** What the court has to know for a clip: who they are up against, and every clip on them. */
  function reelFor(clip) {
    const against = clip.oppId || s.film.rivalId;
    if (s.showing && s.showing.against === against) return s.showing;
    const others = GM.sim.allClips(GM.core.getState()).filter(c => !s.film.clips.some(x => x.key === c.key));
    const clips = against === s.film.rivalId ? [...s.film.clips.filter(c => !c.oppId || c.oppId === against), ...others] : [clip];
    return { against, keys: clips.map(c => c.key), spec: GM.match.createFilmSpec(against, clips), ready: false, opened: false };
  }

  function startRoom(url) {
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem('bm-match-view')) || {}; } catch { /* first run */ }
    s.stage = 'watch';
    s.showing = reelFor(clipNow());
    el('practice-view').classList.remove('paper');
    s.room = GM.match.createUnityStage({
      host: el('pv-court'),
      url,
      spec: s.showing.spec,
      handlers: {
        loading: news => { if (s.loaded < 1) { s.loaded = Math.min(0.99, news.progress); draw(); } },
        film(news) {
          if (news.clips) {
            s.loaded = 1;
            s.showing.ready = true;
            // Earlier builds have no screen in the room and always cut to the court.
            s.walls = !!news.room;
            if (s.walls) send('full', s.full ? 1 : 0);
            send('volume', prefs.sound === false ? 0 : 0.7);
            send('quality', !prefs.quality || prefs.quality === 'auto' ? 'medium' : prefs.quality);
            roll();
          } else if (!news.on && s.stage === 'watch') {
            clearTimeout(s.watchTimer);
            s.stage = 'clip';
            explain();
            draw();
          }
        },
        // An older court only knows matches, and says so by starting one.
        state: () => { if (s.loaded < 1) onPaper(); },
        failed(news) { console.warn('Film room:', news.message); onPaper(); },
        key: k => onKey({ ...k, target: document.body, preventDefault() {} })
      }
    });
    onAway();
  }

  /** No cinema to show: the same session with drawings. */
  function onPaper() {
    clearTimeout(s.watchTimer);
    if (s.room) s.room.dispose();
    s.room = null;
    s.loaded = 1;
    if (s.stage === 'watch') s.stage = 'clip';
    el('practice-view').classList.add('paper');
    draw();
  }

  /** An assistant looks at each clip first. In the room he steps up to the screen. */
  function listen() {
    const clip = clipNow();
    if (!('take' in clip)) clip.take = GM.sim.filmTake(clip);
  }
  function explain() {
    const { take } = clipNow();
    if (s.walls && take && take.index >= 0) send('helper', take.index);
  }

  /** Runs the clip that is on, after a look at the room the first time. */
  function roll() {
    clearTimeout(s.watchTimer);
    const seq = ++s.clipSeq;
    s.stage = 'watch';
    s.paused = s.slow = false;
    const reel = reelFor(clipNow());
    if (reel !== s.showing) { s.showing = reel; s.room.load(reel.spec); }
    if (reel.ready) {
      send('pause', 0);
      send('speed', 1);
      send('clip', reel.keys.indexOf(clipNow().key), reel.opened ? '' : 1);
      reel.opened = true;
    }
    // Safety release so a missed end event never traps the user in 'watch'.
    s.watchTimer = setTimeout(() => {
      if (s && s.clipSeq === seq && s.stage === 'watch' && !s.paused) { s.stage = 'clip'; explain(); draw(); }
    }, 18000);
    onAway();
    draw();
  }

  /** The same limits as the match, so the computer stays cool. */
  function onAway() {
    setTimeout(() => {
      if (!s || !s.room) return;
      const pace = document.hidden ? 1 : !document.hasFocus() ? 6 : s.paused ? 8 : 30;
      if (pace !== s.pace) s.room.pace(s.pace = pace);
    }, 50);
  }

  function onKey(e) {
    if (GM.ui.confirmOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); leave(); } else if (e.key === ' ' && s.stage === 'watch' && s.room && e.target?.tagName !== 'BUTTON') { e.preventDefault(); COMMANDS.pause(); }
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

  // ---- the session ---------------------------------------------------------------------

  const show = stage => { s.stage = stage; draw(); };

  const COMMANDS = {
    leave,
    close,
    again() { if (s.room) { s.stage = 'watch'; send('again'); draw(); } else play(); },
    pause() { s.paused = !s.paused; send('pause', s.paused ? 1 : 0); onAway(); draw(); },
    slow() { s.slow = !s.slow; send('speed', s.slow ? 0.4 : 1); draw(); },
    full() {
      s.full = !s.full;
      localStorage.setItem(FULL, s.full ? '1' : '0');
      send('full', s.full ? 1 : 0);
      draw();
    },
    back: () => send('back'),
    skip: () => { if (s.paused) COMMANDS.pause(); send('skip'); },
    say(id) {
      s.right = GM.sim.answerClip(s.film, id);
      send('speak', s.right ? 1 : 0);
      show('why');
    },
    next() {
      const q = s.stage === 'why' && GM.sim.questionNow(s.film);
      if (q) {
        s.q = q;
        send('ask', q.playerId);
        show('ask');
      } else if (s.film.marks.length < s.film.clips.length) {
        s.at = s.film.marks.length;
        listen();
        if (s.room) roll(); else show('clip');
      } else {
        GM.sim.finishFilm(s.film);
        send('watch');
        show('end');
      }
    },
    answer(id) {
      s.heard = GM.sim.answerQuestion(s.film, s.q, id);
      send('answer', s.heard.right ? 1 : 0, s.heard.helper ?? '');
      show('asked');
    },
    // Turning to somebody, or adding a clip, comes back to where the session was.
    people() { s.back = s.stage; show('people'); },
    add() { s.back = s.stage; show('add'); },
    cancel: () => show(s.back),
    who(id) { s.who = id; show('person'); },
    word(tone) {
      s.heard = GM.sim.speakTo(s.film, s.who, tone);
      send('single', s.heard.staff ? s.heard.index : s.who, `${tone}:${s.heard.well ? 1 : 0}`);
      show('took');
    },
    put(key) { GM.sim.addClip(s.film, key); show(s.back); }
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

  const factsHtml = facts => `<dl>${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const choices = (what, list) => `<div class="pv-options">${list.map(([id, label, note = '']) => `<button data-do="${what}" data-value="${id}"><b>${label}</b>${note ? `<span>${note}</span>` : ''}</button>`).join('')}</div>`;

  /** On to what comes next, with the two things the coach can do first. */
  function onward() {
    const left = GM.sim.filmPeople(s.film).left > 0;
    const more = GM.sim.questionNow(s.film) && s.stage === 'why' ? 'Next' : s.film.marks.length < s.film.clips.length ? 'Next clip' : 'Done';
    return `<footer>${left ? button('people', 'Speak to someone') : ''}${GM.sim.clipsToAdd(s.film).length ? button('add', 'Add a clip') : ''}${button('next', more, 'go')}</footer>`;
  }

  const stepBar = stage => {
    const idx = stage === 'watch' ? 0 : stage === 'clip' || stage === 'why' ? 1 : 2;
    const cls = i => (i < idx ? 'done' : i === idx ? 'on' : '');
    return `<div class="film-steps"><span class="${cls(0)}">1. Watch Tape</span><span class="${cls(1)}">2. Coaching Point</span><span class="${cls(2)}">3. Player Check</span></div>`;
  };

  const TALK = {
    watch: () => `${stepBar('watch')}<p class="muted" style="font-size:12.5px">Watching clip… pause, slow down, or jump straight to the coaching point.</p><footer>${button('skip', 'Coaching Point →', 'go')}</footer>`,
    clip() {
      const clip = clipNow();
      return `${stepBar('clip')}<h3>${clip.title}</h3>
        ${s.room || clip.board || clip.playerId ? factsHtml(clip.facts) : ''}
        ${choices('say', clip.options.map(o => (clip.take?.pick === o[0] ? [...o.slice(0, 2), clip.take.name] : o)))}
        <footer>${button('again', 'Replay Clip')}</footer>`;
    },
    why() {
      const clip = clipNow();
      const right = clip.options.find(o => o[0] === clip.right)[1].replace(/\.$/, '');
      return `${stepBar('why')}<h3>${clip.title}</h3>
        <p>${s.right ? '<b class="good">Right.</b>' : `<b class="warn">Better: ${right}.</b>`} ${clip.why}</p>
        <div class="film-bonus">${s.right ? '+Scouting · +Familiarity' : 'Reviewed on tape'}</div>
        ${onward().replace('<footer>', `<footer>${button('again', 'Replay Clip')}`)}`;
    },
    ask: () => `${stepBar('ask')}<h3>${s.q.name}</h3><p class="film-said">${s.q.text}</p>${factsHtml(s.q.facts)}${choices('answer', s.q.options)}`,
    asked: () => `${stepBar('asked')}<h3>${s.q.name}</h3><p class="${s.heard.right ? 'good' : 'warn'}">${s.heard.text}</p>${onward()}`,
    people() {
      const { players, crew } = GM.sim.filmPeople(s.film);
      const rows = list => choices('who', list.map(x => [x.id, x.name, x.facts[x.staff ? 0 : 1][1] && (x.staff ? x.facts[0][1] : `${x.facts[0][1]}, morale ${x.facts[1][1]}`)]));
      return `<h3>Speak to</h3><div class="film-list">${rows(players)}${crew.length ? `<h4>Staff</h4>${rows(crew)}` : ''}</div><footer>${button('cancel', 'Back')}</footer>`;
    },
    person() {
      const { players, crew } = GM.sim.filmPeople(s.film);
      const who = [...players, ...crew].find(x => x.id === s.who);
      return `<h3>${who.name}</h3>${factsHtml(who.facts)}${choices('word', [['praise', 'Praise'], ['criticize', 'Criticize']])}<footer>${button('people', 'Back')}</footer>`;
    },
    took: () => `<h3>${s.heard.name}</h3><p class="${s.heard.well ? 'good' : 'warn'}">${s.heard.text}</p>${onward()}`,
    add: () => `<h3>Add a clip</h3><div class="film-list">${choices('put', GM.sim.clipsToAdd(s.film).map(c => [c.key, c.title]))}</div><footer>${button('cancel', 'Back')}</footer>`
  };

  function endHtml() {
    const done = GM.core.getState().film;
    const f = GM.sim.filmSession(done);
    return `<section class="film-talk film-end">
      <div class="pv-mark"><b>${done.grade}</b><div><h3>Film session complete</h3><span class="film-bonus">+${f.famOff.toFixed(1)} Off / +${f.famDef.toFixed(1)} Def Familiarity · +IQ boost</span></div></div>
      ${filmMarks(done)}
      <footer>${button('close', 'Finish', 'go')}</footer></section>`;
  }

  function put(id, html) {
    const node = el(id);
    if (node.dataset.now === html) return false;
    node.dataset.now = html;
    node.innerHTML = html;
    return true;
  }

  function draw() {
    const { film } = s;
    const ended = s.stage === 'end';
    const steps = film.clips.map((c, i) => `<li class="${i === s.at ? 'on' : ''}"><b>Clip ${i + 1}</b><span>${film.marks[i] ? (film.marks[i].right ? 'Good' : 'Missed') : ''}</span></li>`).join('');
    put('pv-top', `<h2>Film room</h2><ol>${ended ? '' : steps}</ol><div>${button(ended ? 'close' : 'leave', ended ? 'Close' : 'Leave')}</div>`);
    const waiting = s.room && !s.showing.ready;
    const talk = waiting ? `<section class="film-talk"><h3>Opening the film room</h3>${s.loaded < 1 ? `<div class="loadbar-track"><i style="width:${Math.round(s.loaded * 100)}%"></i></div>` : ''}</section>`
      : ended ? endHtml() : TALK[s.stage]() && `<section class="film-talk">${TALK[s.stage]()}</section>`;
    const drawn = put('film-room', !s.room && !ended ? `<section class="film-side">${sideHtml(clipNow())}</section>${talk}` : talk);
    put('pv-bottom', s.room && s.stage === 'watch' && !waiting ? `<div>${button('pause', s.paused ? 'Play on' : 'Pause')}${button('slow', s.slow ? 'Full speed' : 'Slow motion')}${button('back', 'Back 3 seconds')}${button('again', 'Replay Clip')}</div><div>${s.walls ? button('full', s.full ? 'Back to the room' : 'Full screen') : ''}${button('skip', 'Skip to Point')}</div>` : '');
    if (!drawn) return;
    el('film-room').querySelector('.btn-go')?.focus({ preventScroll: true });
    if (!s.room && s.stage === 'clip') play();
  }

  const filmMarks = done => `<ul class="practice-marks film-marks">${done.marks.map(m => `<li><b class="${m.right ? 'good' : 'warn'}">${m.right ? 'Good' : 'Missed'}</b><span>${m.title}</span></li>`).join('')}</ul>`;

  function simulateFilm() {
    const result = GM.sim.simulateFilm();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  Object.assign(GM.ui, { filmView: { open, close: () => s && close(), stage: () => s && s.stage, command: (name, value) => COMMANDS[name](value) } });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { leadFilm: open, simulateFilm });
})(window.GM = window.GM || {});
