(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const SPEEDS = [1, 2, 4, 8];
  const PLAY_KEYS = ['auto', 'pnr', 'iso', 'post', 'three', 'cut'];
  const SHOUT_KEYS = ['encourage', 'demand', 'calm', 'praise'];
  const TABS = [['tactics', 'Tactics'], ['bench', 'Bench'], ['matchups', 'Matchups'], ['stats', 'Stats'], ['feed', 'Feed']];

  /** The match in progress, or null. Everything on screen is drawn from this. */
  let s = null;

  const root = () => document.getElementById('match-view');
  const el = id => document.getElementById(id);
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');

  // ---- opening and closing -------------------------------------------------

  function open() {
    const { getState, getUserTeam } = GM.core;
    if (s) return true;
    const state = getState();
    GM.sim.fillRosters(state, { includeUser: true });
    const fixture = GM.sim.nextUserMatch(state);
    if (!fixture) {
      GM.ui.showToast(state.phaseIndex === 6 ? 'It is the offseason. Start the next season to play again.' : 'No game for your team today. Advance the day to continue.');
      return false;
    }
    const match = GM.match.createMatch({ ...fixture, userTeamId: getUserTeam().id });
    match.autoSubs = true;
    const fallback = ['#475569', '#e2e8f0'];
    s = {
      match,
      playback: GM.match.createPlayback(match),
      colors: match.sides.map(side => GM.data.TEAM_COLORS[side.id] || fallback),
      court: null,
      want3d: true,
      camera: 'broadcast',
      speed: 2,
      viewing: 'full',
      paused: false,
      stage: 'pre',
      overlay: 'pre',
      tab: 'tactics',
      selected: null,
      keepPlay: false,
      timeoutAsked: false,
      talk: null,
      snap: null,
      html: {},
      last: 0,
      raf: 0,
      hudAt: 0
    };
    takeSnapshot();
    const host = root();
    host.classList.remove('hidden');
    host.innerHTML = shellHtml();
    host.addEventListener('click', onClick);
    host.addEventListener('change', onChange);
    host.addEventListener('input', onInput);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    startCourt();
    refresh();
    s.last = performance.now();
    s.raf = requestAnimationFrame(loop);
    return true;
  }

  function close() {
    if (!s) return;
    cancelAnimationFrame(s.raf);
    if (s.court) s.court.dispose();
    const host = root();
    host.removeEventListener('click', onClick);
    host.removeEventListener('change', onChange);
    host.removeEventListener('input', onInput);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    host.innerHTML = '';
    host.classList.add('hidden');
    s = null;
  }

  function startCourt() {
    if (s.court) s.court.dispose();
    // A canvas keeps its first context type for life, so each renderer gets a fresh one.
    el('mv-stage').innerHTML = '<canvas id="mv-canvas"></canvas>';
    const options = { canvas: el('mv-canvas'), match: s.match, colors: s.colors, onPick: pick };
    s.court = s.want3d ? GM.match.createCourt3D(options) : null;
    if (s.want3d && !s.court) {
      s.want3d = false;
      GM.ui.showToast('3D graphics are not available on this machine. Showing the 2D board.');
      el('mv-stage').innerHTML = '<canvas id="mv-canvas"></canvas>';
      options.canvas = el('mv-canvas');
    }
    if (!s.court) s.court = GM.match.createCourt2D(options);
    s.court.setCamera(s.camera);
    onResize();
  }

  function onResize() {
    if (!s || !s.court) return;
    s.court.resize({ left: 272, right: 312, top: 84, bottom: 150 });
  }

  // ---- match flow -----------------------------------------------------------

  /**
   * The engine resolves a possession before it is shown. The panels read this
   * copy, taken beforehand, so they never give away a shot that is still in the air.
   */
  function takeSnapshot() {
    const m = s.match;
    s.snap = {
      box: JSON.parse(JSON.stringify(m.box)),
      sides: m.sides.map(side => ({
        fouls: side.fouls,
        timeouts: side.timeouts,
        momentum: side.momentum,
        score: side.score,
        byQuarter: side.byQuarter.slice(),
        lineup: side.lineup.slice(),
        cond: Object.fromEntries(Object.values(side.players).map(p => [p.id, { energy: p.energy, confidence: p.confidence, out: p.foulsOut }]))
      })),
      ratings: Object.fromEntries(Object.keys(m.box).map(id => [id, m.rating(id)])),
      stats: [m.teamStats(0), m.teamStats(1)],
      zones: [m.zoneTotals(0), m.zoneTotals(1)],
      events: m.events.length,
      advice: m.advice(),
      q: m.q,
      clock: m.clock
    };
  }

  function nextTrip() {
    const m = s.match;
    let record = m.nextPossession();
    let skipped = false;
    if (s.viewing === 'key') {
      while (record && !record.highlight && !record.periodEnd) {
        takeSnapshot();
        record = m.nextPossession();
        skipped = true;
      }
    }
    if (!record) return;
    s.snap.sides.forEach((side, i) => { side.lineup = record.lineups[i].slice(); });
    s.playback.load(record, { cut: skipped || s.viewing === 'key' || !s.started });
    if ((skipped || !s.started) && s.court.cut) s.court.cut();
    s.started = true;
    showBanner(s.viewing === 'key' ? record.highlight : record.called ? GM.match.PLAYS[record.play].label : null);
    refresh();
  }

  function tripFinished() {
    const record = s.playback.record;
    takeSnapshot();
    if (record && record.periodEnd) {
      s.timeoutAsked = false;
      s.talk = null;
      s.stage = s.overlay = record.periodEnd === 'final' ? 'final' : 'break';
      refresh();
      return;
    }
    if (s.timeoutAsked) {
      s.timeoutAsked = false;
      const result = s.match.callTimeout();
      takeSnapshot();
      GM.ui.showToast(result.message);
      if (result.ok) {
        s.overlay = 'timeout';
        refresh();
        return;
      }
    }
    nextTrip();
  }

  function loop(now) {
    if (!s) return;
    s.raf = requestAnimationFrame(loop);
    const real = Math.min(0.1, (now - s.last) / 1000);
    s.last = now;
    step(real, now);
  }

  function step(real, now) {
    const running = s.stage === 'live' && !s.paused && !s.overlay;
    if (running && s.playback.done) tripFinished();
    if (!s) return;
    const frame = s.playback.update(running && !s.overlay ? real * s.speed : 0);
    s.court.render(frame, { dt: real, selected: s.selected, clockText: clockText(frame.clock) });
    if (frame.cues.length || now - s.hudAt > 120) {
      s.hudAt = now;
      drawScore(frame);
    }
  }

  const clockText = sec => (sec < 60 && s.started && sec > 0 ? sec.toFixed(1) : s.match.clockText(sec));

  function resume() {
    s.overlay = null;
    s.paused = false;
    s.stage = 'live';
    if (s.playback.done) nextTrip();
    refresh();
  }

  /** Runs the clock without showing it. The assistant handles subs and adjustments if asked to. */
  function skipTo(target) {
    const m = s.match;
    const q = m.q;
    const auto = m.autoCoach;
    const midPeriodEnd = s.playback.record && s.playback.record.periodEnd && !s.playback.done;
    if (target === 'end') m.autoCoach = true;
    let record = null;
    let guard = 0;
    while (!m.over && guard++ < 900 && !(target === 'quarter' && (m.q !== q || midPeriodEnd))) record = m.nextPossession();
    m.autoCoach = auto;
    if (record) s.playback.load(record, { cut: true });
    s.playback.update(999);
    s.started = true;
    takeSnapshot();
    s.timeoutAsked = false;
    s.talk = null;
    s.stage = s.overlay = m.over ? 'final' : 'break';
    if (s.court.cut) s.court.cut();
    refresh();
  }

  function finish() {
    const live = s.match.toResult();
    close();
    GM.actions.finishCoachedMatch(live);
  }

  // ---- commands -------------------------------------------------------------

  const commands = {
    tip() { resume(); },
    resume() { resume(); },
    pause() {
      if (s.overlay || s.stage !== 'live') return;
      s.paused = !s.paused;
    },
    speed(v) { s.speed = Number(v); },
    viewing(v) { s.viewing = v; },
    camera(v) {
      s.camera = v;
      s.court.setCamera(v);
    },
    render(v) {
      s.want3d = v === '3d';
      startCourt();
    },
    tab(v) { s.tab = v; },
    pick(id) { pick(id); },
    timeout() {
      const record = s.playback.record;
      if (s.stage !== 'live' || s.overlay) return;
      if (s.snap.sides[s.match.userSide].timeouts <= 0) return GM.ui.showToast('No timeouts left.');
      if (record && record.periodEnd) return GM.ui.showToast('The period is about to end. Talk to them at the break.');
      s.timeoutAsked = !s.timeoutAsked;
    },
    play(type) {
      const target = onUserFloor(s.selected) ? s.selected : null;
      s.match.callPlay(type, type === 'auto' ? null : target, s.keepPlay && type !== 'auto');
      if (type !== 'auto' && s.court.signal) s.court.signal();
    },
    keep() {
      s.keepPlay = !s.keepPlay;
      const play = user().play;
      if (play.type !== 'auto') s.match.callPlay(play.type, play.playerId, s.keepPlay);
    },
    shout(type) {
      const result = s.match.shout(type);
      GM.ui.showToast(result.message);
      if (result.ok && s.court.signal) s.court.signal();
    },
    talk(type) {
      if (s.talk) return;
      s.talk = { type, ...s.match.teamTalk(type) };
      takeSnapshot();
    },
    subin(id) {
      if (!onUserFloor(s.selected)) return GM.ui.showToast('Pick who comes off first, from the five on the left.');
      const result = s.match.queueSub(s.selected, id);
      GM.ui.showToast(result.message);
      if (result.ok) s.selected = null;
    },
    unsub(id) { s.match.cancelSub(id); },
    autosubs() { s.match.autoSubs = !s.match.autoSubs; },
    focus(id) { s.match.setFocus(user().focusTarget === id ? null : id); },
    double(id) { s.match.setDouble(user().doubleId === id ? null : id); },
    advice(i) {
      const note = s.snap.advice[Number(i)];
      if (!note) return;
      const a = note.action;
      if (a.type === 'sub') GM.ui.showToast(s.match.queueSub(a.outId, a.inId).message);
      if (a.type === 'timeout') commands.timeout();
      if (a.type === 'tactic') s.match.setTactic(a.field, a.value);
      if (a.type === 'double') s.match.setDouble(a.playerId);
      if (a.type === 'play') s.match.callPlay(a.play, a.playerId, false);
      s.snap.advice = s.snap.advice.filter(n => n !== note);
    },
    skip(target) { skipTo(target); },
    leave() {
      if (s.stage === 'pre') return close();
      if (s.stage === 'final') return finish();
      s.overlay = s.overlay === 'leave' ? (s.stage === 'break' ? 'break' : null) : 'leave';
    },
    finish() { finish(); }
  };

  function run(command) {
    if (!s) return;
    const [name, ...rest] = command.split(':');
    if (!commands[name]) return;
    commands[name](rest.join(':'));
    refresh();
  }

  const user = () => s.match.sides[s.match.userSide];
  const onUserFloor = id => !!id && s.snap.sides[s.match.userSide].lineup.includes(id);

  function pick(id) {
    s.selected = s.selected === id ? null : id;
    if (s.selected && onUserFloor(id)) s.tab = 'bench';
    else if (s.selected && !user().players[id]) s.tab = 'matchups';
    refresh();
  }

  function onClick(e) {
    const target = e.target.closest('[data-do]');
    if (!target || target.disabled) return;
    run(target.dataset.do);
    // Keep Space for pausing rather than re-pressing the last button.
    target.blur();
  }

  function onChange(e) {
    const { set, matchup } = e.target.dataset;
    if (set) s.match.setTactic(set, e.target.value);
    if (matchup) s.match.setMatchup(matchup, e.target.value || null);
    e.target.blur();
    refresh();
  }

  function onInput(e) {
    if (e.target.dataset.set === 'pace') el('mv-pace').textContent = e.target.value;
  }

  function onKey(e) {
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ') {
      e.preventDefault();
      if (s.overlay === 'pre' || s.overlay === 'break' || s.overlay === 'timeout') run('resume');
      else run('pause');
    } else if (k === 't') run('timeout');
    else if (k === 'c') run(`camera:${GM.match.CAMERAS[(GM.match.CAMERAS.indexOf(s.camera) + 1) % GM.match.CAMERAS.length]}`);
    else if (k >= '1' && k <= '6') run(`play:${PLAY_KEYS[Number(k) - 1]}`);
    else if (k === '+' || k === '=') run(`speed:${SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(s.speed) + 1)]}`);
    else if (k === '-') run(`speed:${SPEEDS[Math.max(0, SPEEDS.indexOf(s.speed) - 1)]}`);
    else if (k === 'escape') run('leave');
  }

  // ---- drawing --------------------------------------------------------------

  function shellHtml() {
    return `
      <div id="mv-stage"></div>
      <div id="mv-top"></div>
      <section id="mv-left" class="mv-panel" aria-label="On the floor"></section>
      <section id="mv-right" class="mv-panel" aria-label="Coaching"></section>
      <div id="mv-banner" aria-live="polite"></div>
      <div id="mv-line" aria-live="polite"></div>
      <div id="mv-bottom"></div>
      <div id="mv-overlay"></div>`;
  }

  /** Writes a panel only when its content changed, so open menus and hover states survive. */
  function put(id, html) {
    const node = el(id);
    if (!node || s.html[id] === html) return;
    if (node.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    s.html[id] = html;
    const scroll = node.querySelector('.mv-scroll');
    const top = scroll ? scroll.scrollTop : 0;
    node.innerHTML = html;
    const again = node.querySelector('.mv-scroll');
    if (again) again.scrollTop = top;
  }

  function refresh() {
    if (!s) return;
    put('mv-top', topHtml());
    put('mv-left', leftHtml());
    put('mv-right', rightHtml());
    put('mv-bottom', bottomHtml());
    put('mv-overlay', overlayHtml());
    el('mv-overlay').classList.toggle('open', !!s.overlay);
    const line = s.match.events.slice(0, s.snap.events).filter(e => e.type !== 'sub').pop();
    put('mv-line', line && s.stage === 'live' ? `<span>${line.clock}</span>${esc(line.text)}` : '');
    drawScore(s.playback.frame());
  }

  function showBanner(text) {
    const node = el('mv-banner');
    if (!text) return;
    node.textContent = text;
    node.classList.remove('show');
    void node.offsetWidth;
    node.classList.add('show');
  }

  const seg = (items, current, command) => `<div class="mv-seg">${items.map(([v, label, title]) => `<button data-do="${command}:${v}" class="${String(current) === String(v) ? 'on' : ''}"${title ? ` title="${title}"` : ''}>${label}</button>`).join('')}</div>`;

  function topHtml() {
    const [h, a] = s.match.sides;
    const team = (side, i) => `
      <div class="mv-team" style="--kit:${s.colors[i][0]};--trim:${s.colors[i][1]}">
        <b>${side.short}</b><span id="mv-score${i}">0</span>
        <small id="mv-meta${i}"></small>
      </div>`;
    return `
      <div class="mv-tools">
        <button class="mv-btn" data-do="leave">${s.stage === 'pre' ? 'Back' : 'Leave'}</button>
        ${s.want3d ? seg(GM.match.CAMERAS.map(c => [c, GM.match.CAMERA_LABELS[c]]), s.camera, 'camera') : ''}
      </div>
      <div class="mv-bug">
        ${team(h, 0)}
        <div class="mv-clock"><b id="mv-q"></b><span id="mv-time"></span><i id="mv-shot"></i></div>
        ${team(a, 1)}
        <div class="mv-mom" title="Momentum"><i id="mv-mom"></i></div>
      </div>
      <div class="mv-tools end">
        ${seg([['3d', '3D'], ['2d', '2D']], s.want3d ? '3d' : '2d', 'render')}
        ${seg([['full', 'Full match'], ['key', 'Key moments', 'Skip to highlights and clutch plays']], s.viewing, 'viewing')}
        ${seg(SPEEDS.map(v => [v, `${v}x`]), s.speed, 'speed')}
        <button class="mv-btn ${s.paused ? 'warn' : ''}" data-do="pause" title="Space">${s.paused ? 'Resume' : 'Pause'}</button>
      </div>`;
  }

  function drawScore(frame) {
    const m = s.match;
    if (!el('mv-q')) return;
    const snap = s.snap.sides;
    const live = s.started;
    const set = (id, text) => {
      const node = el(id);
      if (node && node.textContent !== String(text)) node.textContent = text;
    };
    [0, 1].forEach(i => {
      set(`mv-score${i}`, live ? frame.score[i] : 0);
      set(`mv-meta${i}`, `${snap[i].fouls >= 5 ? 'Bonus against' : `Fouls ${snap[i].fouls}`} · TO ${snap[i].timeouts}`);
    });
    set('mv-q', GM.match.periodName(live ? frame.q : 1));
    set('mv-time', clockText(live ? frame.clock : m.clock));
    set('mv-shot', live && frame.mode === 'live' ? Math.ceil(frame.shotClock) : '');
    const swing = Math.max(-50, Math.min(50, (snap[0].momentum - snap[1].momentum) / 3));
    const bar = el('mv-mom');
    bar.style.left = `${swing >= 0 ? 50 - swing : 50}%`;
    bar.style.width = `${Math.abs(swing)}%`;
    bar.style.background = s.colors[swing >= 0 ? 0 : 1][0];
  }

  const mood = c => (c >= 66 ? ['Hot', 'good'] : c >= 54 ? ['Confident', 'good'] : c >= 42 ? ['Steady', ''] : c >= 30 ? ['Unsure', 'warn'] : ['Rattled', 'bad']);
  const energyClass = e => (e >= 72 ? 'good' : e >= 55 ? 'warn' : 'bad');

  function playerCard(id, command) {
    const p = user().players[id];
    const b = s.snap.box[id];
    const c = s.snap.sides[s.match.userSide].cond[id];
    const [word, tone] = mood(c.confidence);
    const rating = s.snap.ratings[id];
    const queued = user().subQueue.find(q => q.outId === id);
    return `
      <button class="mv-card ${s.selected === id ? 'on' : ''}" data-do="${command}:${id}">
        <span class="num">${p.number}</span>
        <span class="who"><b>${esc(p.last)}</b><small>${p.pos} · ${Math.round(p.overall)} · <em class="${tone}">${word}</em></small></span>
        <span class="rate">${rating == null ? '–' : rating.toFixed(1)}</span>
        <span class="bar" title="Energy ${Math.round(c.energy)}%"><i class="${energyClass(c.energy)}" style="width:${Math.round(c.energy)}%"></i></span>
        <span class="line"><span>${b.pts} pts</span><span>${b.oreb + b.dreb} reb</span><span>${b.ast} ast</span><span class="${b.pf >= 5 ? 'bad' : b.pf >= 4 ? 'warn' : ''}">${b.pf} PF</span></span>
        ${queued ? `<span class="queued">Off for ${esc(user().players[queued.inId].last)} at the next stoppage</span>` : ''}
      </button>`;
  }

  function leftHtml() {
    const lineup = s.snap.sides[s.match.userSide].lineup;
    const notes = s.stage === 'live' ? s.snap.advice : [];
    return `
      <header><h3>On the floor</h3><small>${esc(user().short)}</small></header>
      <div class="mv-scroll">
        ${lineup.map(id => playerCard(id, 'pick')).join('')}
        ${notes.length ? `<h4>Assistant coach</h4>${notes.map((n, i) => `<div class="mv-note"><p>${esc(n.text)}</p><button data-do="advice:${i}">${esc(n.label)}</button></div>`).join('')}` : ''}
      </div>`;
  }

  function rightHtml() {
    const body = { tactics: tacticsHtml, bench: benchHtml, matchups: matchupsHtml, stats: statsHtml, feed: feedHtml }[s.tab]();
    return `
      <nav class="mv-tabs">${TABS.map(([id, label]) => `<button data-do="tab:${id}" class="${s.tab === id ? 'on' : ''}">${label}</button>`).join('')}</nav>
      <div class="mv-scroll">${body}</div>`;
  }

  function tacticsHtml() {
    const { OFFENSE_SETS, DEF_SHELLS, CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    const t = user().tactics;
    const pickOne = (label, field, options) => `<label>${label}<select data-set="${field}">${options.map(o => `<option ${t[field] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
    const choose = (label, field, options) => `<div class="mv-field"><span>${label}</span><div class="mv-seg wide">${options.map(o => `<button data-do="tactic:${field}:${o}" class="${t[field] === o ? 'on' : ''}">${o}</button>`).join('')}</div></div>`;
    return `
      ${pickOne('Offence', 'offense', OFFENSE_SETS)}
      ${pickOne('Defence', 'defense', DEF_SHELLS)}
      <label>Tempo <b id="mv-pace">${t.pace}</b><input type="range" min="90" max="112" value="${t.pace}" data-set="pace"></label>
      ${choose('Three-point volume', 'threeVolume', THREE_VOLUME)}
      ${choose('Defensive intensity', 'defIntensity', DEF_INTENSITY)}
      ${choose('Rebounding', 'crashBoards', CRASH_BOARDS)}
      <p class="mv-hint">Changes start on the next possession and last for this game only. Pressing and aggressive defence force turnovers but tire players and draw fouls.</p>`;
  }
  commands.tactic = arg => {
    const i = arg.indexOf(':');
    s.match.setTactic(arg.slice(0, i), arg.slice(i + 1));
  };

  function benchHtml() {
    const mine = s.snap.sides[s.match.userSide];
    const out = onUserFloor(s.selected) ? user().players[s.selected] : null;
    const bench = Object.values(user().players)
      .filter(p => !mine.lineup.includes(p.id))
      .sort((a, b) => (out ? (b.pos === out.pos) - (a.pos === out.pos) : 0) || b.overall - a.overall);
    return `
      <button class="mv-toggle ${s.match.autoSubs ? 'on' : ''}" data-do="autosubs"><i></i><span>Assistant handles the rotation<small>Your own subs are left alone for five minutes</small></span></button>
      ${out ? `<div class="mv-pick"><b>${esc(out.name)}</b><button data-do="focus:${out.id}" class="${user().focusTarget === out.id ? 'on' : ''}">${user().focusTarget === out.id ? 'First option on offence' : 'Make first option'}</button></div>` : ''}
      <h4>${out ? `Replace ${esc(out.last)} with` : 'Bench'}</h4>
      ${out ? '' : '<p class="mv-hint">Pick a player on the left, then choose who replaces them.</p>'}
      ${bench.map(p => {
        const c = mine.cond[p.id];
        const b = s.snap.box[p.id];
        const queued = user().subQueue.find(q => q.inId === p.id);
        return `
          <div class="mv-row">
            <span class="num">${p.number}</span>
            <span class="who"><b>${esc(p.last)}</b><small>${p.pos} · ${Math.round(p.overall)} · ${Math.round(c.energy)}% · ${b.pts} pts · ${b.pf} PF</small></span>
            ${c.out ? '<small class="bad">Fouled out</small>' : queued ? `<button data-do="unsub:${queued.outId}">Cancel</button>` : `<button data-do="subin:${p.id}" ${out ? '' : 'disabled'}>Sub in</button>`}
          </div>`;
      }).join('')}`;
  }

  function matchupsHtml() {
    const u = s.match.userSide;
    const them = s.match.sides[1 - u];
    const mine = s.snap.sides[u].lineup;
    const map = s.match.matchupsFor({ ...user(), lineup: mine }, { ...them, lineup: s.snap.sides[1 - u].lineup });
    return `
      <p class="mv-hint">Choose who guards each opponent, or send a second defender to take the ball out of someone's hands.</p>
      ${s.snap.sides[1 - u].lineup.map(id => {
        const p = them.players[id];
        const b = s.snap.box[id];
        const doubled = user().doubleId === id;
        return `
          <div class="mv-opp ${s.selected === id ? 'on' : ''}">
            <span class="num">${p.number}</span>
            <span class="who"><b>${esc(p.last)}</b><small>${p.pos} · ${Math.round(p.heightCm)} cm · ${b.pts} pts · ${b.fgm}/${b.fga} FG</small></span>
            <button data-do="double:${id}" class="${doubled ? 'on' : ''}">${doubled ? 'Doubling' : 'Double'}</button>
            <label>Guarded by<select data-matchup="${id}">${mine.map(d => `<option value="${d}" ${map[id] === d ? 'selected' : ''}>${esc(user().players[d].last)} (${user().players[d].pos})</option>`).join('')}</select></label>
          </div>`;
      }).join('')}`;
  }

  function teamTable() {
    const [h, a] = s.snap.stats;
    const [zh, za] = s.snap.zones;
    const rows = [
      ['Field goals', `${h.fgm}/${h.fga}`, `${a.fgm}/${a.fga}`],
      ['Shooting', pct(h.fgm, h.fga), pct(a.fgm, a.fga)],
      ['Threes', `${h.tpm}/${h.tpa}`, `${a.tpm}/${a.tpa}`],
      ['At the rim', `${zh.rim.fgm}/${zh.rim.fga}`, `${za.rim.fgm}/${za.rim.fga}`],
      ['Mid-range', `${zh.mid.fgm}/${zh.mid.fga}`, `${za.mid.fgm}/${za.mid.fga}`],
      ['Free throws', `${h.ftm}/${h.fta}`, `${a.ftm}/${a.fta}`],
      ['Rebounds', h.oreb + h.dreb, a.oreb + a.dreb],
      ['Offensive boards', h.oreb, a.oreb],
      ['Assists', h.ast, a.ast],
      ['Turnovers', h.to, a.to],
      ['Steals', h.stl, a.stl],
      ['Blocks', h.blk, a.blk],
      ['Fouls', h.pf, a.pf]
    ];
    return `<table class="mv-table"><thead><tr><th>${s.match.sides[0].short}</th><th></th><th>${s.match.sides[1].short}</th></tr></thead><tbody>${rows.map(([k, x, y]) => `<tr><td>${x}</td><th>${k}</th><td>${y}</td></tr>`).join('')}</tbody></table>`;
  }

  function statsHtml() {
    return `${teamTable()}<h4>${esc(user().name)}</h4>${boxHtml(s.match.userSide, true)}`;
  }

  function boxHtml(i, compact) {
    const side = s.match.sides[i];
    const ids = Object.keys(side.players).filter(id => s.snap.box[id].min > 0).sort((a, b) => s.snap.box[b].min - s.snap.box[a].min);
    const cols = compact
      ? [['MIN', b => Math.round(b.min)], ['PTS', b => b.pts], ['REB', b => b.oreb + b.dreb], ['AST', b => b.ast], ['+/-', b => (b.pm > 0 ? `+${b.pm}` : b.pm)]]
      : [['MIN', b => Math.round(b.min)], ['PTS', b => b.pts], ['REB', b => b.oreb + b.dreb], ['AST', b => b.ast], ['STL', b => b.stl], ['BLK', b => b.blk], ['TO', b => b.to], ['FG', b => `${b.fgm}/${b.fga}`], ['3P', b => `${b.tpm}/${b.tpa}`], ['FT', b => `${b.ftm}/${b.fta}`], ['PF', b => b.pf], ['+/-', b => (b.pm > 0 ? `+${b.pm}` : b.pm)], ['RAT', (b, id) => (s.snap.ratings[id] == null ? '–' : s.snap.ratings[id].toFixed(1))]];
    if (!ids.length) return '<p class="mv-hint">No minutes played yet.</p>';
    return `<table class="mv-table box"><thead><tr><th>Player</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${ids.map(id => `<tr><th>${esc(side.players[id].last)}</th>${cols.map(c => `<td>${c[1](s.snap.box[id], id)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function feedHtml() {
    const list = s.match.events.slice(0, s.snap.events).slice(-60).reverse();
    return list.map(e => `<div class="mv-event ${e.type}"><span>${GM.match.periodName(e.q)} ${e.clock}</span><p>${esc(e.text)}</p></div>`).join('');
  }

  function bottomHtml() {
    const { PLAYS, SHOUTS } = GM.match;
    const call = user().play;
    const target = onUserFloor(s.selected) ? user().players[s.selected] : null;
    const called = call.type !== 'auto' ? `${PLAYS[call.type].label}${call.playerId ? ` for ${esc(user().players[call.playerId].last)}` : ''} is on ${call.keep ? 'until you change it' : 'next time you have the ball'}` : target ? `The next call goes to ${esc(target.last)}` : 'Pick a player to run a play for them';
    return `
      <div class="mv-group">
        <h4>Call a play <small>${called}</small></h4>
        <div class="mv-plays">${PLAY_KEYS.map((k, i) => `<button data-do="play:${k}" class="${call.type === k ? 'on' : ''}" title="${PLAYS[k].hint}"><kbd>${i + 1}</kbd>${PLAYS[k].label}</button>`).join('')}
          <button class="mv-keep ${s.keepPlay ? 'on' : ''}" data-do="keep" title="Run the call every time instead of once">Repeat</button></div>
      </div>
      <div class="mv-group">
        <h4>From the sideline</h4>
        <div class="mv-plays">${SHOUT_KEYS.map(k => `<button data-do="shout:${k}" title="${SHOUTS[k].hint}">${SHOUTS[k].label}</button>`).join('')}</div>
      </div>
      <button class="mv-timeout ${s.timeoutAsked ? 'on' : ''}" data-do="timeout" title="T">${s.timeoutAsked ? 'Timeout coming' : 'Timeout'}<small>${s.snap.sides[s.match.userSide].timeouts} left</small></button>`;
  }

  function talkHtml(title) {
    if (s.talk) {
      const by = {};
      s.talk.reactions.forEach(r => { (by[r.mood] = by[r.mood] || []).push(r.name.split(' ').slice(1).join(' ')); });
      return `<h4>${GM.match.TALKS[s.talk.type].label}</h4><div class="mv-moods">${Object.entries(by).map(([k, names]) => `<div class="${k.replace(' ', '-').toLowerCase()}"><b>${k}</b><span>${names.map(esc).join(', ')}</span></div>`).join('')}</div>`;
    }
    return `<h4>${title}</h4><div class="mv-talks">${Object.entries(GM.match.TALKS).map(([k, t]) => `<button data-do="talk:${k}"><b>${t.label}</b><span>${t.text}</span></button>`).join('')}</div>`;
  }

  function quarterTable() {
    const n = Math.max(4, ...s.snap.sides.map(x => x.byQuarter.length));
    const heads = Array.from({ length: n }, (_, i) => `<th>${GM.match.periodName(i + 1)}</th>`).join('');
    return `<table class="mv-table quarters"><thead><tr><th></th>${heads}<th>T</th></tr></thead><tbody>${s.match.sides.map((side, i) => `<tr><th>${side.short}</th>${Array.from({ length: n }, (_, q) => `<td>${s.snap.sides[i].byQuarter[q] ?? '–'}</td>`).join('')}<td><b>${s.snap.sides[i].score}</b></td></tr>`).join('')}</tbody></table>`;
  }

  function overlayHtml() {
    if (!s.overlay) return '';
    const m = s.match;
    const [h, a] = m.sides;
    if (s.overlay === 'pre') {
      const five = i => m.sides[i].lineup.map(id => m.sides[i].players[id]);
      const [mine, theirs] = [five(m.userSide), five(1 - m.userSide)];
      return `
        <div class="mv-sheet">
          <p class="mv-kicker">${esc(m.label)}</p>
          <h2>${esc(a.name)} at ${esc(h.name)}</h2>
          <div class="mv-cols">
            <div><h4>Starting matchups</h4>
              ${mine.map((p, i) => {
                const o = theirs[i];
                const edge = Math.round(p.overall - o.overall);
                return `<div class="mv-vs"><span>${esc(p.name)} <b>${Math.round(p.overall)}</b></span><em class="${edge > 2 ? 'good' : edge < -2 ? 'bad' : ''}">${p.pos}</em><span><b>${Math.round(o.overall)}</b> ${esc(o.name)}</span></div>`;
              }).join('')}
              <p class="mv-hint">They run ${esc(m.sides[1 - m.userSide].tactics.offense)} with ${esc(m.sides[1 - m.userSide].tactics.defense)}. You run ${esc(user().tactics.offense)} with ${esc(user().tactics.defense)}. Change yours any time in the panel on the right.</p>
            </div>
            <div>${talkHtml('Pre-game talk')}</div>
          </div>
          <footer><button class="mv-btn" data-do="leave">Not now</button><button class="mv-btn go" data-do="tip">Tip off</button></footer>
        </div>`;
    }
    if (s.overlay === 'break') {
      const done = m.breakPending;
      return `
        <div class="mv-sheet">
          <p class="mv-kicker">${done.half ? 'Halftime' : `End of ${GM.match.periodName(done.q)}`}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          <div class="mv-cols"><div>${quarterTable()}${teamTable()}</div><div>${talkHtml(done.half ? 'Halftime talk' : 'Team talk')}</div></div>
          <footer><button class="mv-btn" data-do="skip:quarter">Skip next quarter</button><button class="mv-btn go" data-do="resume">Start ${GM.match.periodName(m.q)}</button></footer>
        </div>`;
    }
    if (s.overlay === 'timeout') {
      return `
        <div class="mv-sheet small">
          <p class="mv-kicker">Timeout, ${GM.match.periodName(m.q)} ${m.clockText()}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          <p>Everyone gets a breather and their run is cooled off. Make subs and change tactics in the side panels, then send them back out.</p>
          <footer><button class="mv-btn go" data-do="resume">Back to the game</button></footer>
        </div>`;
    }
    if (s.overlay === 'leave') {
      return `
        <div class="mv-sheet small">
          <h2>Leave the bench?</h2>
          <p>Your assistant can coach the rest of this game and the result will count.</p>
          <footer><button class="mv-btn" data-do="leave">Keep coaching</button><button class="mv-btn go" data-do="skip:end">Let the assistant finish</button></footer>
        </div>`;
    }
    const won = m.margin(m.userSide) > 0;
    const best = Object.keys(s.snap.ratings).filter(id => s.snap.ratings[id] != null).sort((x, y) => s.snap.ratings[y] - s.snap.ratings[x])[0];
    const star = m.sideOf(best).players[best];
    const b = s.snap.box[best];
    return `
      <div class="mv-sheet wide">
        <p class="mv-kicker ${won ? 'good' : 'bad'}">${won ? 'Win' : 'Loss'}</p>
        <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
        <p>Player of the game: <b>${esc(star.name)}</b>, ${b.pts} pts, ${b.oreb + b.dreb} reb, ${b.ast} ast, rated ${s.snap.ratings[best].toFixed(1)}.</p>
        <div class="mv-scroll">
          <div class="mv-cols"><div>${quarterTable()}</div><div>${teamTable()}</div></div>
          <h4>${esc(h.name)}</h4>${boxHtml(0)}
          <h4>${esc(a.name)}</h4>${boxHtml(1)}
        </div>
        <footer><button class="mv-btn go" data-do="finish">Save result and continue</button></footer>
      </div>`;
  }

  GM.ui.matchView = { open, close, run, step: dt => step(dt, performance.now()), get session() { return s; } };
})(window.GM = window.GM || {});
