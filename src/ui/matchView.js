(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const SPEEDS = [1, 1.5, 2.5, 5];
  const SHOUT_KEYS = ['encourage', 'demand', 'calm', 'praise', 'focus', 'push', 'share', 'fire'];
  const QUALITY = [['auto', 'Auto (runs cool)'], ['high', 'High (runs hot)'], ['medium', 'Medium'], ['low', 'Low']];
  const DEFAULT_PLAYS = ['pnr', 'iso', 'post', 'three', 'cut'];
  const playInfo = id => (GM.data && GM.data.PLAYBOOK_PLAYS && GM.data.PLAYBOOK_PLAYS[id]) || (GM.match && GM.match.PLAYS && GM.match.PLAYS[id]) || { id, label: id, short: id, hint: '' };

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
    const userTeam = getUserTeam();
    const playbook = GM.core.matchPlaybook ? GM.core.matchPlaybook(userTeam, 6) : DEFAULT_PLAYS.slice();
    const match = GM.match.createMatch({ ...fixture, userTeamId: userTeam.id });
    match.autoSubs = true;
    const fallback = ['#475569', '#e2e8f0'];
    s = {
      match,
      fixture,
      playbook,
      speech: null,
      talked: false,
      playback: GM.match.createPlayback(match),
      colors: match.sides.map(side => GM.data.TEAM_COLORS[side.id] || fallback),
      court: null,
      want3d: true,
      camera: 'broadcast',
      speed: 1,
      viewing: 'full',
      paused: false,
      stage: 'live',
      overlay: null,
      modal: null,
      held: false,
      details: false,
      selected: null,
      keepPlay: false,
      timeoutAsked: false,
      talk: null,
      snap: null,
      html: {},
      last: 0,
      raf: 0,
      hudAt: 0,
      unity: null,
      link: null,
      loaded: 0,
      scene: null,
      replay: null,
      badgeCount: {},
      caption: null,
      ask: null,
      sound: true,
      announcers: false, // off until the voices are chosen
      pregame: true,
      metrics: false,
      trial: null,
      quality: 'auto',
      panels: true,
      drawTimer: 0
    };
    Object.assign(s, readPrefs());
    s.air = GM.match.createBroadcast(match, {
      night: GM.match.occasionFor(fixture),
      on: () => !!s && s.sound && s.announcers && !s.paused && !s.replay,
      speed: () => s.speed
    });
    takeSnapshot();
    const host = root();
    host.classList.remove('hidden');
    host.classList.toggle('bare', !s.panels);
    host.innerHTML = shellHtml();
    host.addEventListener('click', onClick);
    host.addEventListener('change', onChange);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    AWAY.forEach(kind => window.addEventListener(kind, onAway));
    document.addEventListener('visibilitychange', onAway);
    const url = GM.match.unityUrl();
    if (url && s.pregame) s.stage = 'pre';
    if (url) startUnity(url, { ...fixture, userTeamId: getUserTeam().id });
    else {
      startLocal();
      s.started = true;
      nextTrip();
      s.air.tip();
    }
    refresh();
    return true;
  }

  function close() {
    if (!s) return;
    GM.ui.broadcast.drop();
    s.air.close();
    cancelAnimationFrame(s.raf);
    clearTimeout(s.drawTimer);
    if (s.court) s.court.dispose();
    if (s.unity) s.unity.dispose();
    clearTimeout(s.askTimer);
    clearTimeout(s.staffTimer);
    hush();
    const host = root();
    host.classList.remove('unity', 'huddle', 'over', 'intro', 'room', 'panels');
    host.removeEventListener('click', onClick);
    host.removeEventListener('change', onChange);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    AWAY.forEach(kind => window.removeEventListener(kind, onAway));
    document.removeEventListener('visibilitychange', onAway);
    host.innerHTML = '';
    host.classList.add('hidden');
    s = null;
  }

  // ---- staying cool ---------------------------------------------------------

  const AWAY = ['focus', 'blur'];
  // Clicking the picture moves the focus into it, which also reads as leaving for a moment.
  const onAway = () => setTimeout(syncFramePace, 50);

  /** Pictures a second worth drawing now. Thirty is smooth enough to coach by and half the work of sixty. */
  function paceNow() {
    if (document.hidden) return 1;
    if (!document.hasFocus()) return 6;
    if (s.paused || s.overlay === 'leave' || s.modal || (s.stage === 'final' && !s.speech)) return 8;
    return s.quality === 'high' ? 60 : 30;
  }

  function syncFramePace() {
    if (!s) return;
    const pace = paceNow();
    if (pace === s.pace) return;
    s.pace = pace;
    s.pacedAt = performance.now();
    if (s.unity) s.unity.pace(pace);
  }

  /** Auto keeps to medium, and gives up more if this computer still falls behind. */
  const detail = () => (s.quality === 'auto' ? (s.strained ? 'low' : 'medium') : s.quality);

  function onSpeed({ fps }) {
    // Only a stretch played at full pace says anything about the computer.
    if (s.quality !== 'auto' || s.strained || s.pace !== 30 || performance.now() - s.pacedAt < 9000) return;
    s.slow = fps < 23 ? (s.slow || 0) + 1 : 0;
    if (s.slow < 2) return;
    s.strained = true;
    s.unity.send('quality', detail());
  }

  /** Runs the match on the built-in engine and court. */
  function startLocal() {
    if (!GM.match.CAMERAS.includes(s.camera)) s.camera = 'broadcast';
    startCourt();
    s.last = performance.now();
    s.raf = requestAnimationFrame(loop);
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

  // ---- the Unity match -------------------------------------------------------

  const PREFS = 'bm-match-view';

  function readPrefs() {
    try {
      const { camera = 'broadcast', sound = true, announcers = false, quality = 'auto', panels = true, details = false, pregame = true, metrics = false } = JSON.parse(localStorage.getItem(PREFS)) || {};
      return { camera, sound, announcers, quality, panels, details, pregame, metrics };
    } catch {
      return {};
    }
  }

  const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify({ camera: s.camera, sound: s.sound, announcers: s.announcers, quality: s.quality, panels: s.panels, details: s.details, pregame: s.pregame, metrics: s.metrics }));

  function startUnity(url, fixture) {
    root().classList.add('unity');
    if (!GM.match.UNITY_CAMERAS.some(([id]) => id === s.camera)) s.camera = 'broadcast';
    // Panels read the last frame Unity reported, in the shape the built-in playback uses.
    let hud = { q: 1, clock: s.match.clock, shotClock: 24, score: [0, 0], mode: 'idle', cues: [] };
    s.playback = { frame: () => hud, done: false, record: null };
    // The first state means the arena is up, with the teams warming up until the tip.
    const arrive = () => {
      if (s.loaded === 1) return;
      s.loaded = 1;
      s.unity.send('camera', s.camera);
      s.unity.send('speed', s.speed);
      s.unity.send('volume', s.sound ? 0.7 : 0);
      s.unity.send('quality', detail());
      if (s.metrics) s.unity.send('metrics', 1);
      // The stat targets they were given, in the words Unity's players understand.
      Object.values(user().players).filter(p => p.brief.kind).forEach(p => s.unity.send('brief', p.id, p.brief.kind, `${p.brief.fits}:0`));
      if (s.pregame) return commands.intro();
      s.started = true;
      s.unity.send('start');
      playThrough();
      s.air.tip();
      refresh();
    };
    s.unity = GM.match.createUnityStage({
      host: el('mv-stage'),
      url,
      spec: GM.match.createSpec(fixture),
      handlers: {
        loading: news => { if (s.loaded < 1) { s.loaded = Math.min(0.99, news.progress); refreshSoon(); } },
        metrics: drawMetrics,
        failed: news => { console.warn('Unity match:', news.message); leaveUnity(); },
        state(news) {
          arrive();
          s.link.state(news);
          takeSnapshot();
          refreshSoon();
        },
        orders(news) {
          s.link.orders(news);
          s.snap.advice = s.match.advice();
          refresh();
        },
        hud(news) {
          hud = { ...news, mode: news.phase === 'Live' ? 'live' : 'idle', cues: [] };
          s.air.watch(hud);
          drawScore(hud);
        },
        break(news) {
          // A skipped stretch has no picture, so the scoreboard catches up here.
          hud = { ...hud, q: s.match.q, clock: s.match.clock, score: s.match.sides.map(side => side.score), mode: 'idle' };
          onUnityBreak(news);
        },
        replay(news) {
          if (news.on) s.air.replay();
          s.replay = news.on ? news.text || 'Replay' : null;
          refresh();
        },
        speed: onSpeed,
        caption: news => showCaption(news),
        badge(news) {
          const seen = s.badgeCount[news.playerId] = s.badgeCount[news.playerId] || {};
          seen[news.id] = (seen[news.id] || 0) + 1;
        },
        room: news => (news.beat === 'talk' ? roomReady() : leftRoom()),
        pick: news => pick(news.playerId),
        key: k => onKey({ ...k, target: document.body, preventDefault() {} })
      }
    });
    s.link = GM.match.followUnity(s.match, s.unity);
  }

  function onUnityBreak({ kind, side }) {
    const m = s.match;
    s.talk = null;
    s.paused = s.held = false;
    s.modal = null;
    s.replay = null;
    s.started = true;
    s.breakSide = side;
    m.breakPending = kind === 'quarter' || kind === 'half' ? { q: m.q, half: kind === 'half' } : null;
    s.stage = kind === 'final' ? 'final' : 'break';
    s.scene = s.overlay = kind === 'timeout' ? 'timeout' : 'break';
    takeSnapshot();
    s.air.stop(kind, side);
    if (kind !== 'final') openQuestions();
    if (kind === 'final' || kind === 'half') toTalk(kind);
    refresh();
  }

  /**
   * The half and the end belong to the locker room, once the cameras are done with the coach. Nothing else is on the
   * screen until then, so no button or key can carry the game past the talk.
   */
  const LAST_WORD = 4500;
  function toTalk(kind) {
    s.scene = s.overlay = null;
    const mine = s;
    // The announcers get to say how it stands before the cameras move on.
    const go = () => {
      if (s !== mine) return;
      if (s.overlay === 'leave') return setTimeout(go, 300); // asked whether to leave: the answer comes first
      s.lastWord = false;
      interview(kind === 'half' ? 'tvHalf' : 'tvPost', () => toRoom(kind === 'half' ? 'half' : 'post'));
    };
    s.lastWord = true;
    setTimeout(go, !s.left && s.air.speaking() ? LAST_WORD : 0);
  }

  /** Unity could not run here, or stopped. The game carries on from the same score on the built-in engine. */
  function leaveUnity() {
    const before = !s.started;
    s.unity.dispose();
    s.link.release();
    s.unity = s.link = s.replay = null;
    if (s.speech) {
      if (s.stage === 'break') s.speech = null;
      else s.speech.ready = true;
    }
    s.speed = SPEEDS.includes(s.speed) ? s.speed : 1;
    root().classList.remove('unity', 'huddle');
    GM.ui.showToast('The Unity match could not run, so the simpler court has taken over.');
    s.playback = GM.match.createPlayback(s.match);
    if (s.stage === 'break') s.stage = 'live';
    if (s.stage === 'live') s.overlay = null;
    s.started = false;
    takeSnapshot();
    startLocal();
    // The simpler court has no show before the tip, so it starts with the game or with the talk that was under way.
    if (before && !s.speech && s.overlay !== 'leave') {
      GM.ui.broadcast.drop();
      s.started = true;
      resume();
    }
    refresh();
  }

  /** Unity sends news many times a second at high speed. The panels need a few redraws a second. */
  function refreshSoon() {
    if (s.drawTimer) return;
    s.drawTimer = setTimeout(() => {
      if (!s) return;
      s.drawTimer = 0;
      refresh();
    }, 200);
  }

  /** The built-in engine answers a command at once; Unity answers a moment later. */
  function after(result, then) {
    if (!result || !result.then) return then(result);
    result.then(r => {
      if (!s) return;
      then(r);
      refresh();
    });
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
    const shown = s.snap ? s.snap.events : m.events.length;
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
    s.air.hear(m.events.slice(shown));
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
    showBanner(s.viewing === 'key' ? record.highlight : record.called ? playInfo(record.play).label : null);
    refresh();
  }

  function tripFinished() {
    const record = s.playback.record;
    takeSnapshot();
    if (record && record.periodEnd) {
      s.timeoutAsked = false;
      s.talk = null;
      s.stage = s.overlay = record.periodEnd === 'final' ? 'final' : 'break';
      s.air.stop(record.periodEnd, -1);
      if (s.stage === 'break') openQuestions();
      if (s.stage === 'final' || s.match.breakPending?.half) toTalk(s.stage === 'final' ? 'final' : 'half');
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
        s.air.stop('timeout', s.match.userSide);
        openQuestions();
        refresh();
        return;
      }
    }
    nextTrip();
  }

  function loop(now) {
    if (!s) return;
    s.raf = requestAnimationFrame(loop);
    syncFramePace();
    if (now - s.last < 1000 / s.pace - 4) return;
    const real = Math.min(0.1, (now - s.last) / 1000);
    s.last = now;
    step(real, now);
  }

  function step(real, now) {
    const running = s.stage === 'live' && !s.paused && !s.overlay;
    if (running && s.playback.done) tripFinished();
    if (!s) return;
    const frame = s.playback.update(running && !s.overlay ? real * s.speed : 0);
    s.air.watch({ ...frame, holder: frame.ball.heldBy });
    s.court.render(frame, { dt: real, selected: s.selected, clockText: clockText(frame.clock) });
    if (frame.cues.length || now - s.hudAt > 120) {
      s.hudAt = now;
      drawScore(frame);
    }
  }

  const clockText = sec => (sec < 60 && s.started && sec > 0 ? sec.toFixed(1) : s.match.clockText(sec));

  /** Tip-off follows the coach's first option until the coach names someone else. */
  function playThrough() {
    if (!s || s.match.userSide < 0 || !GM.core.offenseOrder) return;
    const order = GM.core.offenseOrder(GM.core.getUserTeam());
    const id = order.first || (order.second === order.builtAround ? '' : order.builtAround);
    if (!id) return;
    const side = s.match.sides[s.match.userSide];
    if (side.focusTarget && side.focusTarget !== id) return;
    s.match.setFocus(id);
  }

  function resume() {
    if (s.unity && s.loaded < 1) return;
    const first = s.stage === 'pre' || s.stage === 'intro'; // skipping the show has to end it too
    s.overlay = s.scene = s.ask = s.speech = null;
    clearTimeout(s.askTimer);
    s.paused = false;
    s.stage = 'live';
    if (first) s.air.tip();
    else s.air.again();
    if (first) playThrough();
    if (s.unity) {
      s.started = true;
      if (first) { s.caption = null; stopVoice(); }
      s.unity.send(first ? 'start' : 'resume');
      refresh();
      return;
    }
    if (s.playback.done) nextTrip();
    refresh();
  }

  /** Runs the clock without showing it. The assistant handles subs and adjustments if asked to. */
  function skipTo(target) {
    s.left = target === 'end';
    s.speech = null;
    s.paused = false;
    if (s.unity) {
      s.overlay = s.scene = null;
      s.stage = 'live';
      s.unity.send('pause', 0);
      s.unity.send('skip', target);
      return;
    }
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
    s.air.stop(m.over ? 'final' : m.breakPending?.half ? 'half' : 'quarter', -1);
    if (m.over || m.breakPending?.half) toTalk(m.over ? 'final' : 'half');
    if (s.court.cut) s.court.cut();
    refresh();
  }

  /**
   * The television interview (broadcast.js): before the tip, at the half, and a moment after the buzzer while the
   * crowd is still up. Nobody waits for a coach who left the bench to the assistant.
   */
  function interview(slot, then) {
    const go = () => then && then();
    if (s.left || !GM.interviews.onAirDue(GM.core.getState(), slot)) return go();
    const mine = s;
    const show = () => {
      if (s !== mine) return;
      hush();
      try {
        GM.ui.broadcast.show(slot, { match: s.match, sound: s.sound, then: () => { if (s === mine) go(); } });
      } catch (e) {
        // A broken interview must not cost the coach the talk that follows it.
        console.warn('The television interview could not run.', e);
        GM.ui.broadcast.drop();
        go();
      }
    };
    if (slot === 'tvPre') show();
    else setTimeout(show, slot === 'tvPost' ? 1600 : 500);
  }

  // ---- the locker room --------------------------------------------------------

  /** Into the locker room to talk to them: 'pre', 'half' or 'post'. Short scenes play first in Unity. */
  function toRoom(moment) {
    if ((s.left && moment !== 'post') || s.speech) return;
    s.speech = {
      ...GM.match.openTalk(s.match, moment, { night: GM.match.occasionFor(s.fixture), heard: GM.core.getState().lastTalks }),
      ready: !s.unity,
      leaving: false,
      crew: GM.match.crewInRoom(GM.core.getUserTeam()).filter(p => p.role !== 'trainer'),
      by: -1
    };
    if (GM.core.getState().duties?.roomTalks && s.speech.crew.length) s.speech.by = 0;
    s.scene = s.overlay = 'speech';
    hush();
    if (s.unity) s.unity.send('room', moment, s.speech.won ? 1 : 0);
    if (s.speech.ready) staffTalk();
    refresh();
  }

  /** Whoever has the floor instead of you, or nothing. */
  const stands = () => s.speech && s.speech.crew[s.speech.by];

  /** Hands the talk to one of the staff, or takes it back with -1. */
  function giveFloor(who) {
    const talk = s.speech;
    talk.by = who;
    talk.choosing = false;
    clearTimeout(s.staffTimer);
    if (s.unity) s.unity.send('voice', who);
    staffTalk();
  }

  /** The one who stands in for you goes through the talk alone, with time for each line to land. */
  function staffTalk(wait = s.unity ? 2200 : 700) {
    clearTimeout(s.staffTimer);
    const talk = s.speech;
    if (!stands()) return;
    s.staffTimer = setTimeout(() => {
      if (!s || s.speech !== talk || !talk.ready || talk.leaving || !stands()) return;
      const by = stands();
      const q = !talk.step && talk.moment === 'half' && s.ask && s.ask.list[s.ask.at];
      if (talk.step) speak(GM.match.staffLine(s.match, talk, by).id, by);
      else if (q) commands.answer(GM.match.staffAnswer(s.match, q, by));
      else return;
      takeSnapshot();
      refresh();
      staffTalk(s.unity ? 4600 : 1200);
    }, wait);
  }

  /** One line of the talk: the coach in the picture acts it out while the players take it in. */
  function speak(id, by) {
    const talk = s.speech;
    const option = talk.step && talk.step.options.find(o => o.id === id);
    if (!option) return;
    if (s.unity && !option.single) s.unity.send('tone', option.tone);
    const said = GM.match.sayInTalk(s.match, talk, id, by);
    if (s.unity && said.single) s.unity.send('single', said.single.id, said.single.how);
    // Once the coach is done, the players get their turn.
    if (!talk.step && talk.moment === 'half') nextQuestion(2600, 0);
  }

  function roomReady() {
    if (!s.speech) return;
    s.speech.ready = true;
    if (stands()) giveFloor(s.speech.by);
    refresh();
  }

  /** The talk is over. In Unity they put their hands in and walk out first. */
  function leaveRoom() {
    if (!s.speech || s.speech.leaving) return;
    clearTimeout(s.askTimer);
    clearTimeout(s.staffTimer);
    if (!s.unity) return leftRoom();
    s.speech.leaving = true;
    s.unity.send('roomout');
    refresh();
  }

  function leftRoom() {
    if (!s.speech) return;
    const { moment } = s.speech;
    clearTimeout(s.staffTimer);
    s.speech = null;
    s.panels = false;
    if (moment === 'post') {
      s.scene = s.overlay = 'final';
      s.talked = true;
      s.air.farewell();
    } else if (moment === 'half') {
      resume();
    } else {
      if (!s.unity || s.loaded < 1) return resume();
      s.scene = null;
      s.stage = s.overlay = 'intro';
      s.unity.send('intro');
    }
    refresh();
  }

  function finish() {
    const live = s.match.toResult();
    close();
    GM.actions.finishCoachedMatch(live);
  }

  // ---- players speaking up ----------------------------------------------------

  /** Who has something to say at this stop. What they already know is done without a word. */
  function openQuestions() {
    const { asked, known } = GM.match.questions(s.match);
    known.forEach(q => GM.match.answerQuestion(s.match, q, q.answer.id, true));
    s.ask = { list: asked, known, at: 0, replies: [], big: GM.match.crucialMoment(s.match) };
    if (s.unity && asked[0]) s.unity.send('ask', asked[0].playerId);
  }

  /** The camera stays on the answer for a moment before the next player speaks. */
  function nextQuestion(wait, step = 1) {
    if (!s.ask) return;
    s.ask.at += step;
    const next = s.ask.list[s.ask.at];
    clearTimeout(s.askTimer);
    if (s.unity && next) s.askTimer = setTimeout(() => { if (s && s.ask && s.unity) s.unity.send('ask', next.playerId); }, wait);
  }

  // ---- the pregame show ---------------------------------------------------------

  function showCaption(news) {
    if (news.kind === 'end') {
      hush();
      s.caption = null;
      s.stage = 'live';
      s.overlay = null;
      s.started = true;
      playThrough();
      s.air.tip();
      return refresh();
    }
    s.caption = news;
    announce(news.say);
    refresh();
  }

  /** The arena announcer, with whatever voice this computer has. Silent where there is none. */
  let lastSpoken = { text: '', at: 0 };
  function announce(text) {
    if (!text) { stopVoice(); return; }
    const now = Date.now();
    if (text === lastSpoken.text && now - lastSpoken.at < 450) return;
    lastSpoken = { text, at: now };
    stopVoice();
    s.air.hush();
    if (!s.sound || typeof speechSynthesis === 'undefined') return;
    const line = new SpeechSynthesisUtterance(text);
    line.lang = 'en-US';
    line.rate = 0.92;
    line.pitch = 0.75;
    const voices = speechSynthesis.getVoices().filter(v => v.lang.startsWith('en'));
    line.voice = voices.find(v => /^(Alex|Daniel|Fred|Aaron|Microsoft (David|Guy|Mark))/.test(v.name)) || voices[0] || null;
    speechSynthesis.speak(line);
  }
  const stopVoice = () => { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
  /** Everybody with a microphone stops talking. */
  const hush = () => {
    stopVoice();
    s.air.hush();
  };

  function captionHtml() {
    const c = s.caption;
    if (!c) return '';
    const kit = s.colors[c.kind === 'five' ? 1 : 0];
    const bits = c.text.split('|');
    const body = c.kind === 'five' ? `<ul>${bits.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`
      : c.kind === 'player' ? `<p><b>#${esc(bits[0])}</b>${bits.slice(1).map(b => `<span>${esc(b)}</span>`).join('')}</p>`
        : `<p>${esc(c.text)}</p>`;
    return `<div class="mv-caption ${c.kind}" style="--kit:${kit[0]};--trim:${kit[1]}"><h2>${esc(c.title)}</h2>${body}</div>`;
  }

  // ---- commands -------------------------------------------------------------

  const commands = {
    tip() { if (s.stage === 'live' && s.started && !s.overlay) return; resume(); },
    /** The night before the tip: the reporter by the court while they warm up, the locker room, then the show. */
    intro() {
      s.scene = s.overlay = null;
      interview('tvPre', () => toRoom('pre'));
    },
    room() { toRoom('post'); },
    say(id) {
      const talk = s.speech;
      if (!talk || !talk.ready || talk.leaving) return;
      speak(id);
      takeSnapshot();
    },
    voices() { if (s.speech) s.speech.choosing = !s.speech.choosing; },
    voice(who) { if (s.speech && s.speech.ready && !s.speech.leaving) giveFloor(Number(who)); },
    /** A sheet over the game holds the clock, and closing it starts the clock again unless it was stopped before. */
    modal(kind) {
      s.modal = !kind || s.modal === kind ? null : kind;
      if (s.stage !== 'live' || s.overlay) return;
      if (s.modal && !s.paused) {
        commands.pause();
        s.held = true;
      } else if (!s.modal && s.held) {
        if (s.paused) commands.pause();
        s.held = false;
      }
    },
    syncplan() {
      const { tactics } = GM.core.getUserTeam();
      const { offense, defense, pace, philosophy, threeVolume, defIntensity, crashBoards, ...rest } = user().tactics;
      // A plan for a few games ends here: what is saved is the usual one.
      delete tactics.short;
      Object.assign(tactics, {
        offense, defense, philosophy,
        pace: Number(pace),
        habits: GM.core.habitsOf({ habits: rest }),
        matchPlan: { ...GM.core.defaultMatchPlan(), ...tactics.matchPlan, threeVolume, defIntensity, crashBoards }
      });
      GM.core.saveState();
      GM.ui.showToast('Saved match tactics to your team plan.');
    },
    nextscene() { if (s.speech && !s.speech.ready) s.unity.send('roomnext'); },
    roomout() { leaveRoom(); },
    roommore() {
      if (s.speech && GM.match.cycleSpeechOptions) {
        GM.match.cycleSpeechOptions(s.speech);
        refresh();
      }
    },
    /** Straight on, without waiting for them to walk out. */
    roomskip() {
      if (!s.speech) return;
      if (s.unity) s.unity.send('roomskip');
      else leftRoom();
    },
    nextintro() { if (s.stage === 'intro') s.unity.send('nextintro'); },
    answer(id) {
      const q = s.ask && s.ask.list[s.ask.at];
      if (!q) return;
      const reply = GM.match.answerQuestion(s.match, q, id);
      if (!reply) return;
      const p = user().players[q.playerId];
      s.ask.replies.push({ ...reply, vision: Math.round(p.vision) });
      nextQuestion(s.unity ? 2200 : 0);
    },
    letplay() {
      if (!s.ask || !s.ask.list[s.ask.at]) return;
      nextQuestion(0);
    },
    player(id) {
      if (s.stage === 'live' && !s.paused && !s.overlay) commands.pause();
      GM.actions.openPlayerModal(id);
    },
    details() {
      s.details = !s.details;
      savePrefs();
    },
    style(id) {
      const p = GM.data.PHILOSOPHIES.find(x => x.id === id);
      s.match.setTactic('philosophy', id);
      Object.entries(p.habits).forEach(([k, v]) => s.match.setTactic(k, v));
    },
    resume() { resume(); },
    pause() {
      if (s.overlay || s.stage !== 'live') return;
      s.held = false;
      s.paused = !s.paused;
      if (s.paused) s.air.hush();
      if (s.unity) s.unity.send('pause', s.paused ? 1 : 0);
    },
    speed(v) {
      s.speed = Number(v);
      if (s.unity) s.unity.send('speed', s.speed);
    },
    viewing(v) {
      s.viewing = v;
      if (s.unity) s.unity.send('viewing', v);
    },
    camera(v) {
      s.camera = v;
      savePrefs();
      if (s.unity) s.unity.send('camera', v);
      else s.court.setCamera(v);
    },
    menu() { s.menu = !s.menu; },
    panels() {
      s.panels = !s.panels;
      savePrefs();
      root().classList.toggle('bare', !s.panels);
    },
    sound() {
      s.sound = !s.sound;
      if (!s.sound) s.air.hush();
      savePrefs();
      s.unity.send('volume', s.sound ? 0.7 : 0);
    },
    pregame() {
      s.pregame = !s.pregame;
      savePrefs();
    },
    metrics() {
      s.metrics = !s.metrics;
      s.trial = null;
      savePrefs();
      s.unity.send('metrics', s.metrics ? 1 : 0);
      drawMetrics();
    },
    trial() {
      s.trial = { share: 0 };
      s.unity.send('trial', 120);
      drawMetrics();
    },
    announcers() {
      s.announcers = !s.announcers;
      if (!s.announcers) s.air.hush();
      savePrefs();
    },
    quality(v) {
      s.quality = v;
      savePrefs();
      s.strained = false;
      s.unity.send('quality', detail());
    },
    skipreplay() { s.unity.send('skipreplay'); },
    render(v) {
      s.want3d = v === '3d';
      startCourt();
    },
    pick(id) { pick(id); },
    timeout() {
      const record = s.playback.record;
      if (s.stage !== 'live' || s.overlay) return;
      if (s.unity) return after(s.match.callTimeout(), r => GM.ui.showToast(r.message));
      if (s.snap.sides[s.match.userSide].timeouts <= 0) return GM.ui.showToast('No timeouts left.');
      if (record && record.periodEnd) return GM.ui.showToast('The period is about to end. Talk to them at the break.');
      s.timeoutAsked = !s.timeoutAsked;
    },
    play(type) {
      if (!type) return;
      const target = onUserFloor(s.selected) ? s.selected : null;
      s.match.callPlay(type, type === 'auto' ? null : target, s.keepPlay && type !== 'auto');
      if (type !== 'auto') {
        if (GM.core.recordPlayUsage) GM.core.recordPlayUsage(GM.core.getUserTeam(), type);
        signal();
      }
    },
    keep() {
      s.keepPlay = !s.keepPlay;
      const play = user().play;
      if (play.type !== 'auto') s.match.callPlay(play.type, play.playerId, s.keepPlay);
    },
    shout(type) {
      after(s.match.shout(type), result => {
        GM.ui.showToast(result.message);
        if (result.ok) signal();
      });
    },
    talk(type) {
      if (s.talk) return;
      s.talk = { type, reactions: [] };
      after(s.match.teamTalk(type), result => {
        s.talk = { type, reactions: result.reactions || [] };
        takeSnapshot();
      });
    },
    subin(id) {
      if (!onUserFloor(s.selected)) return GM.ui.showToast('Pick who comes off first, from the five on the left.');
      after(s.match.queueSub(s.selected, id), result => {
        GM.ui.showToast(result.message);
        if (result.ok) s.selected = null;
      });
    },
    unsub(id) { s.match.cancelSub(id); },
    autosubs() {
      s.match.autoSubs = !s.match.autoSubs;
      if (s.unity) s.unity.send('autosubs', s.match.autoSubs ? 1 : 0);
    },
    focus(id) { s.match.setFocus(user().focusTarget === id ? null : id); },
    double(id) { s.match.setDouble(user().doubleId === id ? null : id); },
    advice(i) {
      const note = s.snap.advice[Number(i)];
      if (!note) return;
      const a = note.action;
      if (a.type === 'sub') after(s.match.queueSub(a.outId, a.inId), result => GM.ui.showToast(result.message));
      if (a.type === 'timeout') commands.timeout();
      if (a.type === 'tactic') s.match.setTactic(a.field, a.value);
      if (a.type === 'double') s.match.setDouble(a.playerId);
      if (a.type === 'play') s.match.callPlay(a.play, a.playerId, false);
      s.snap.advice = s.snap.advice.filter(n => n !== note);
    },
    /** Coaching calls act at once, because the clock is running. Skipping a quarter gives it away, so it asks first. */
    skip(target) {
      if (target === 'end' || GM.ui.confirmLevel() !== 'all') return skipTo(target);
      const running = s.stage === 'live' && !s.paused && !s.overlay;
      if (running) commands.pause();
      const atBreak = s.stage === 'break';
      GM.ui.confirm({
        title: atBreak ? 'Skip the next quarter?' : 'Skip the rest of this quarter?',
        note: 'Your assistant coaches until the next break.',
        yes: 'Skip it',
        no: 'Keep coaching',
        onYes: () => {
          if (!s) return;
          skipTo(target);
          refresh();
        },
        onNo: () => {
          if (s && running && s.paused) commands.pause();
          if (s) refresh();
        }
      });
    },
    leave() {
      if (s.modal) return commands.modal('');
      if (s.stage === 'pre' || s.stage === 'intro') return close();
      if (s.stage === 'final') return finish();
      s.overlay = s.overlay === 'leave' ? (s.scene || (s.stage === 'break' && !s.lastWord ? 'break' : null)) : 'leave';
      if (s.overlay === 'leave') s.air.hush();
      if (s.unity && s.stage === 'live') s.unity.send('pause', s.overlay || s.paused ? 1 : 0);
    },
    finish() { finish(); }
  };

  function run(command) {
    if (!s) return;
    const [name, ...rest] = command.split(':');
    if (!commands[name] || (s.stage === 'final' && !['finish', 'leave', 'camera', 'sound', 'announcers', 'quality', 'menu', 'room', 'say', 'voices', 'voice', 'panels', 'nextscene', 'roomout', 'roommore', 'roomskip', 'modal', 'syncplan', 'pregame'].includes(name))) return;
    commands[name](rest.join(':'));
    refresh();
  }

  const signal = () => { if (s.court && s.court.signal) s.court.signal(); };
  const user = () => s.match.sides[s.match.userSide];
  const onUserFloor = id => !!id && s.snap.sides[s.match.userSide].lineup.includes(id);

  const onUserBench = id => !!user().players[id] && !onUserFloor(id);

  /** One man on the floor and one on the bench, in either order, make a substitution. */
  function pick(id) {
    if (onUserFloor(id) && s.selected && onUserBench(s.selected)) {
      const inId = s.selected;
      s.selected = id;
      commands.subin(inId);
      return refresh();
    }
    s.selected = s.selected === id ? null : id;
    refresh();
  }

  function onClick(e) {
    const target = e.target.closest('[data-do]');
    if (s.menu && !e.target.closest('.mv-more')) {
      s.menu = false;
      if (!target) return refresh();
    }
    if (!target) {
      // Clicking the screen during non-live segments skips the current segment immediately.
      if (!e.target.closest('.mv-panel, .mv-sheet, .mv-huddle, #mv-top, #mv-bottom, select, button')) {
        if (s.stage === 'intro') return run('nextintro');
        if (s.replay) return run('skipreplay');
        if (s.overlay === 'speech' && (!s.speech?.ready || s.speech?.leaving)) return run(!s.speech.ready ? 'nextscene' : 'roomskip');
      }
      return;
    }
    if (target.disabled) return;
    run(target.dataset.do);
    // Keep Space for pausing rather than re-pressing the last button.
    target.blur();
  }

  function onChange(e) {
    const { matchup, camera, quality } = e.target.dataset;
    if (camera) commands.camera(e.target.value);
    if (quality) commands.quality(e.target.value);
    if (matchup) s.match.setMatchup(matchup, e.target.value || null);
    e.target.blur();
    refresh();
  }

  function onKey(e) {
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ') {
      e.preventDefault();
      if (s.modal) run('modal:');
      else if (s.stage === 'intro') run('nextintro');
      else if (s.overlay === 'speech') run(!s.speech.ready ? 'nextscene' : s.speech.leaving ? 'roomskip' : s.speech.step ? '' : 'roomout');
      else if (s.overlay === 'break' || s.overlay === 'timeout') run('resume');
      else run('pause');
    } else if (k === 't') run('timeout');
    else if (k === 'c') {
      const views = s.unity ? GM.match.UNITY_CAMERAS.map(([id]) => id) : GM.match.CAMERAS;
      run(`camera:${views[(views.indexOf(s.camera) + 1) % views.length]}`);
    }
    else if (k === 'h') run('panels');
    else if (k === '0') run('play:auto');
    else if (k >= '1' && k <= '6' && s.playbook[Number(k) - 1]) run(`play:${s.playbook[Number(k) - 1]}`);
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
      <div id="mv-replay" aria-live="polite"></div>
      <div id="mv-line" aria-live="polite"></div>
      <div id="mv-metrics"></div>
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
    syncFramePace();
    put('mv-top', topHtml());
    put('mv-left', leftHtml());
    put('mv-right', rightHtml());
    put('mv-bottom', bottomHtml());
    put('mv-overlay', overlayHtml());
    put('mv-replay', s.replay ? `<b>Replay</b><span>${esc(s.replay)}</span><button class="mv-btn" data-do="skipreplay">Skip</button>` : '');
    el('mv-overlay').classList.toggle('open', !!(s.overlay || s.modal || (s.unity && s.loaded < 1)));
    root().classList.toggle('huddle', inHuddle() && !s.modal);
    root().classList.toggle('intro', s.stage === 'intro' || watching());
    root().classList.toggle('room', !!s.unity && s.overlay === 'speech' && !watching());
    root().classList.toggle('panels', !!s.panels);
    root().classList.toggle('over', s.stage === 'final');
    root().classList.toggle('before', s.stage === 'pre');
    root().classList.toggle('between', !s.overlay && !s.modal && (s.stage === 'break' || s.stage === 'final'));
    const line = s.match.events.slice(0, s.snap.events).filter(e => e.type !== 'sub').pop();
    put('mv-line', line && s.stage === 'live' && !s.replay ? `<span>${line.clock}</span>${esc(line.text)}` : '');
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

  /** What is set once and left alone. It hangs under one button, so the bar stays a single row on any window. */
  function optionsHtml() {
    return `
      <div class="mv-menu">
        <span>Watch</span>${seg([['full', 'Full match'], ['key', 'Key moments', 'Skip to highlights and clutch plays']], s.viewing, 'viewing')}
        ${s.unity ? `<span>Graphics</span><select data-quality="1" aria-label="Graphics quality" title="Auto keeps your computer cool: 30 pictures a second, and less detail if it falls behind">${QUALITY.map(([id, label]) => `<option value="${id}" ${s.quality === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <span>Sound</span><button class="mv-btn" data-do="sound">${s.sound ? 'On' : 'Off'}</button>` : `<span>Court</span>${seg([['3d', '3D'], ['2d', '2D']], s.want3d ? '3d' : '2d', 'render')}`}
        ${s.sound ? `<span>Announcers</span><button class="mv-btn" data-do="announcers">${s.announcers ? 'On' : 'Off'}</button>` : ''}
        ${s.unity ? `<span>Pregame show</span><button class="mv-btn" data-do="pregame" title="Interview, locker room and introductions before the tip">${s.pregame ? 'On' : 'Off'}</button>
        <span>Metrics</span><button class="mv-btn" data-do="metrics" title="Frame rate and how clean the movement is">${s.metrics ? 'On' : 'Off'}</button>` : ''}
        <span>Side panels</span><button class="mv-btn" data-do="panels" title="H">${s.panels ? 'Hide' : 'Show'}</button>
      </div>`;
  }

  /** What Unity measured in the match itself: on screen now, and in an even test run that builds can be compared by. */
  function drawMetrics(news) {
    const box = el('mv-metrics');
    if (!box) return;
    if (!s.metrics || !s.unity) return put('mv-metrics', '');
    if (news) {
      s.measured = news;
      if (news.trial) s.trial = news.trial;
    }
    const { fps = 0, slowest = 0, live } = s.measured || {};
    const test = s.trial;
    const rows = [
      ['Jerks a minute', 'jerks', 0, ''], ['Feet slide', 'slide', 1, ' cm/s'], ['Bodies overlap', 'overlap', 1, '%'],
      ['Ball off the hand', 'ballAway', 1, '%'], ['Ball leaps', 'leaps', 0, '']
    ];
    const cell = (from, key, digits, unit) => (from && from.seconds > 0 ? from[key].toFixed(digits) + unit : '–');
    const busy = test && test.share < 1;
    put('mv-metrics', `
      <table>
        <tr><th>${Math.round(fps)} fps</th><th>Live</th><th>Test</th></tr>
        ${rows.map(([label, key, digits, unit]) => `<tr><td>${label}</td><td>${cell(live, key, digits, unit)}</td><td>${cell(test, key, digits, unit)}</td></tr>`).join('')}
        <tr><td>Slowest picture</td><td>${Math.round(slowest)} ms</td><td></td></tr>
      </table>
      <button class="mv-btn" data-do="trial" ${busy ? 'disabled' : ''} title="Plays two minutes behind the scenes, always in the same small steps">${busy ? `Testing ${Math.round(test.share * 100)}%` : 'Run test'}</button>`);
  }

  function topHtml() {
    const [h, a] = s.match.sides;
    const series = s.fixture?.series && !s.fixture.series.playIn ? s.fixture.series : null;
    const hw = series ? (series.a === h.id ? series.aw : series.bw) : 0;
    const aw = series ? (series.a === a.id ? series.aw : series.bw) : 0;
    const seriesTag = series ? `<em class="mv-series" title="${esc(GM.sim.seriesLine(series))}">Series ${hw}–${aw}</em>` : '';
    const team = (side, i) => `
      <div class="mv-team" style="--kit:${s.colors[i][0]};--trim:${s.colors[i][1]}">
        <b>${side.short}</b><span id="mv-score${i}">0</span>
        <small id="mv-meta${i}"></small>
      </div>`;
    return `
      <div class="mv-tools">
        <button class="mv-btn" data-do="leave">${s.stage === 'pre' ? 'Back' : 'Leave'}</button>
        ${s.unity ? `<select data-camera="1" aria-label="Camera" title="C">${GM.match.UNITY_CAMERAS.map(([id, label]) => `<option value="${id}" ${s.camera === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
        ` : s.want3d ? seg(GM.match.CAMERAS.map(c => [c, GM.match.CAMERA_LABELS[c]]), s.camera, 'camera') : ''}
        <div class="mv-more">
          <button class="mv-btn ${s.menu ? 'open' : ''}" data-do="menu" aria-expanded="${!!s.menu}">Options</button>
          ${s.menu ? optionsHtml() : ''}
        </div>
      </div>
      <div class="mv-bug">
        ${team(h, 0)}
        <div class="mv-clock"><b id="mv-q"></b><span id="mv-time"></span><i id="mv-shot"></i>${seriesTag}</div>
        ${team(a, 1)}
        <div class="mv-mom" title="Momentum"><i id="mv-mom"></i></div>
      </div>
      <div class="mv-tools end">
        ${seg(SPEEDS.map(v => [v, `${v}x`]), s.speed, 'speed')}
        ${s.stage === 'live' ? '<button class="mv-btn" data-do="skip:quarter" title="The assistant sees out the quarter">Skip quarter</button>' : ''}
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
      set(`mv-meta${i}`, `Fouls ${snap[i].fouls} · TO ${snap[i].timeouts}`);
      const meta = el(`mv-meta${i}`);
      if (meta) {
        meta.classList.toggle('bonus', snap[i].fouls >= 5);
        meta.title = snap[i].fouls >= 5 ? 'In the penalty: every foul sends the other team to the line' : '';
      }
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

  const mood = (c, box) => (c >= 66 && box && box.fgm >= 3 && box.fgm * 2 >= box.fga ? ['Hot', 'good'] : c >= 54 ? ['Confident', 'good'] : c >= 42 ? ['Steady', ''] : c >= 30 ? ['Unsure', 'warn'] : ['Rattled', 'bad']);

  /** A name that opens the player's page. */
  const nameLink = p => `<button class="mv-name" data-do="player:${p.id}">${esc(p.last)}</button>`;

  /** The shirt number, filled like a tank: it empties as the player tires. */
  function shirt(p, energy = 100) {
    const left = Math.max(0, Math.min(100, Math.round(energy / 5) * 5));
    return `<span class="mv-shirt ${left >= 72 ? '' : left >= 55 ? 'warn' : 'bad'}" title="Energy ${left}%"><i style="height:${left}%"></i><b>${p.number}</b></span>`;
  }

  /** The one thing worth knowing about a player now, or his position when all is well. */
  function word(p, box, c, queued) {
    if (queued) return ['Off soon', 'warn'];
    if (c.out) return ['Fouled out', 'bad'];
    if (box.pf >= 4) return [`${box.pf} fouls`, box.pf >= 5 ? 'bad' : 'warn'];
    if (c.energy < 55) return ['Tired', 'bad'];
    const [feel, tone] = mood(c.confidence, box);
    return ['Hot', 'Unsure', 'Rattled'].includes(feel) ? [feel, tone] : [p.posLabel || p.pos, ''];
  }

  /** One line per player. Picking him, or Details, opens the rest. */
  function playerRow(id) {
    const p = user().players[id];
    const b = s.snap.box[id];
    const c = s.snap.sides[s.match.userSide].cond[id];
    const rating = s.snap.ratings[id];
    const queued = user().subQueue.find(q => q.outId === id);
    const [note, tone] = word(p, b, c, queued);
    const [feel, feelTone] = mood(c.confidence, b);
    const on = s.selected === id;
    return `
      <button class="mv-man ${on ? 'on' : ''}" data-do="pick:${id}" aria-pressed="${on}">
        ${shirt(p, c.energy)}
        <b>${esc(p.last)}</b><em class="${tone}">${note}</em><strong title="Points">${b.pts}</strong>
        ${queued ? `<span class="more">${esc(user().players[queued.inId].last)} comes on at the next stoppage</span>` : ''}
        ${on || s.details ? `<span class="more"><span>${p.posLabel || p.pos}, ${Math.round(p.overall)}. <em class="${feelTone}">${feel}</em>${rating == null ? '' : `, form ${rating.toFixed(1)}`}</span><span>${b.oreb + b.dreb} reb, ${b.ast} ast, ${b.pf} ${b.pf === 1 ? 'foul' : 'fouls'}</span></span>` : ''}
      </button>`;
  }

  function leftHtml() {
    const { lineup } = s.snap.sides[s.match.userSide];
    const notes = s.stage === 'live' ? s.snap.advice : [];
    return `
      <header><h3>On the floor</h3><button class="mv-link" data-do="details" aria-pressed="${s.details}">${s.details ? 'Less' : 'Details'}</button></header>
      <div class="mv-scroll">
        ${lineup.map(playerRow).join('')}
        ${notes.map((n, i) => `<p class="mv-tip">${esc(n.text)} <button class="mv-link" data-do="advice:${i}">${esc(n.label)}</button></p>`).join('')}
      </div>`;
  }

  /** The numbers you asked for and how far along they are. Those on the floor come first. */
  function targetsHtml() {
    const all = Object.entries(GM.core.targetsOf(GM.core.getUserTeam())).filter(([id]) => user().players[id]);
    if (!all.length) return '';
    const on = s.snap.sides[s.match.userSide].lineup;
    const row = ([id, { want }]) => {
      const b = s.snap.box[id];
      const now = { ...b, reb: b.oreb + b.dreb };
      const cell = ([key, w]) => {
        const there = GM.core.targetReached(w, now[key]);
        const tone = w.most ? (there ? '' : 'over') : there ? 'met' : '';
        return `<span class="${tone}" title="${esc(GM.core.targetText({ [key]: w }))}">${now[key]}/${w.n} ${key === 'tpm' ? '3PM' : key.toUpperCase()}</span>`;
      };
      return `<p><b>${esc(user().players[id].last)}</b>${Object.entries(want).map(cell).join('')}</p>`;
    };
    return `
        <div class="mv-desk-box">
          <h5>Stat targets</h5>
          <div class="mv-desk-targets">${all.sort(([a], [b]) => on.includes(b) - on.includes(a)).slice(0, 4).map(row).join('')}</div>
        </div>`;
  }

  function rightHtml() {
    const u = s.match.userSide;
    const us = user();
    const them = s.match.sides[1 - u];
    const mine = s.snap.sides[u];
    const [h, a] = s.snap.stats;
    const t = us.tactics;
    const pace = GM.core.tempoOf(t.pace).pace;
    const bench = Object.values(us.players).filter(p => !mine.lineup.includes(p.id)).sort((x, y) => (mine.cond[y.id].out ? -1 : 1) - (mine.cond[x.id].out ? -1 : 1) || y.overall - x.overall).slice(0, 5);
    const out = onUserFloor(s.selected) ? us.players[s.selected] : null;
    const feed = s.match.events.slice(0, s.snap.events).filter(e => e.type !== 'sub').slice(-4).reverse();
    const topOpp = s.snap.sides[1 - u].lineup.map(id => ({ p: them.players[id], pts: s.snap.box[id].pts })).sort((x, y) => y.pts - x.pts)[0];
    const usS = u === 0 ? h : a;
    const thS = u === 0 ? a : h;
    return `
      <header><h3>Match Desk</h3><button class="mv-link" data-do="autosubs" aria-pressed="${s.match.autoSubs}">${s.match.autoSubs ? 'Auto-Subs ON' : 'Manual Subs'}</button></header>
      <div class="mv-desk">
        <div class="mv-desk-actions">
          <button class="mv-btn primary" data-do="modal:tactics">Tactics Menu</button>
          <button class="mv-btn" data-do="modal:rotation">Player Rotation</button>
        </div>
        <div class="mv-desk-box">
          <h5>Quick Calls <span>${esc(t.offense)} · ${esc(t.defense)}</span></h5>
          <div class="mv-desk-chips">
            ${GM.data.TEMPOS.map(x => `<button data-do="tactic:pace:${x.pace}" class="${x.pace === pace ? 'on' : ''}">${x.label}</button>`).join('')}
            ${topOpp ? `<button data-do="double:${topOpp.p.id}" class="${us.doubleId === topOpp.p.id ? 'on' : ''}" title="Double team ${esc(topOpp.p.last)}">Dbl ${esc(topOpp.p.last)}</button>` : ''}
          </div>
        </div>
        <div class="mv-desk-box">
          <h5>${out ? `Sub for ${esc(out.last)}` : 'Quick Bench'}</h5>
          <div class="mv-desk-bench">
            ${bench.map(p => {
              const c = mine.cond[p.id];
              const queued = us.subQueue.find(q => q.inId === p.id);
              const call = queued ? `unsub:${queued.outId}` : `${out ? 'subin' : 'pick'}:${p.id}`;
              return `<button class="mv-man ${s.selected === p.id ? 'on' : ''}" data-do="${call}" ${c.out ? 'disabled' : ''}>${shirt(p, c.energy)}<b>${esc(p.last)}</b><em>${p.posLabel || p.pos}</em><small>${queued ? 'Cancel' : Math.round(c.energy) + '%'}</small></button>`;
            }).join('')}
          </div>
        </div>
        ${targetsHtml()}
        <div class="mv-desk-box">
          <h5>Box Snapshot <button class="mv-link" data-do="modal:stats">Box score</button></h5>
          <div class="mv-desk-stats">
            <div><small>FG%</small><b>${pct(usS.fgm, usS.fga)} / ${pct(thS.fgm, thS.fga)}</b></div>
            <div><small>3PT</small><b>${usS.tpm}/${usS.tpa} – ${thS.tpm}/${thS.tpa}</b></div>
            <div><small>REB</small><b>${usS.oreb + usS.dreb} – ${thS.oreb + thS.dreb}</b></div>
            <div><small>AST</small><b>${usS.ast} – ${thS.ast}</b></div>
            <div><small>TO</small><b>${usS.to} – ${thS.to}</b></div>
            <div><small>PF</small><b>${usS.pf} – ${thS.pf}</b></div>
          </div>
        </div>
        <div class="mv-desk-box">
          <h5>Play-by-Play <button class="mv-link" data-do="modal:feed">All</button></h5>
          <div class="mv-desk-feed">
            ${feed.map(e => `<p><b>${e.clock}</b>${esc(e.text)}</p>`).join('') || '<p>Tip-off underway…</p>'}
          </div>
        </div>
      </div>`;
  }

  commands.tactic = arg => {
    const i = arg.indexOf(':');
    const field = arg.slice(0, i);
    s.match.setTactic(field, field === 'pace' ? Number(arg.slice(i + 1)) : arg.slice(i + 1));
  };

  commands.pdir = arg => {
    const [playerId, key, val] = arg.split(':');
    const team = GM.core.getUserTeam();
    if (!team || !playerId || !key) return;
    team.tactics.playerInstructions = team.tactics.playerInstructions || {};
    team.tactics.playerInstructions[playerId] = team.tactics.playerInstructions[playerId] || {};
    const cur = team.tactics.playerInstructions[playerId][key];
    const before = GM.core.firstOption ? GM.core.firstOption(GM.core.offenseOrder(team)) : '';
    team.tactics.playerInstructions[playerId][key] = cur === val ? 'balanced' : val;
    if (GM.core.orderFromDirective) GM.core.orderFromDirective(team, playerId, key, team.tactics.playerInstructions[playerId][key]);
    if (s.match && s.match.sides && s.match.sides[s.match.userSide]) {
      s.match.sides[s.match.userSide].tactics.playerInstructions = team.tactics.playerInstructions;
    }
    const after = GM.core.firstOption ? GM.core.firstOption(GM.core.offenseOrder(team)) : '';
    if (after && after !== before && s.match) s.match.setFocus(after);
    GM.core.saveState();
    paint();
  };

  /** What a player's badges look like on the floor, and how often each has decided a play tonight. */
  function badgesHtml(p) {
    const seen = s.badgeCount[p.id] || {};
    const list = Object.entries(p.badges)
      .map(([id, tier]) => ({ id, tier, ...GM.data.BADGE_CATALOG.find(b => b.id === id) }))
      .filter(b => b.label)
      .sort((a, b) => (seen[b.id] || 0) - (seen[a.id] || 0) || b.tier - a.tier);
    if (!list.length) return '';
    return `<div class="mv-badges">${list.map(b => `
      <div class="${b.flaw ? 'flaw' : ''}"><b>${esc(b.label)}</b><em>${b.flaw ? 'Flaw' : GM.data.BADGE_TIERS[b.tier]}${seen[b.id] ? `, ${seen[b.id]}x tonight` : ''}</em>${b.watch ? `<small>${esc(b.watch)}</small>` : ''}</div>`).join('')}</div>`;
  }

  function benchHtml() {
    const mine = s.snap.sides[s.match.userSide];
    const out = onUserFloor(s.selected) ? user().players[s.selected] : null;
    const big = p => p.pos === 'PF' || p.pos === 'C';
    // Who suits the place first, then who is best with the legs he has left.
    const worth = p => (mine.cond[p.id].out ? -1000 : 0) + (out ? (p.pos === out.pos ? 14 : big(p) === big(out) ? 8 : 0) : 0) + p.overall - Math.max(0, 74 - mine.cond[p.id].energy) * 0.5;
    const bench = Object.values(user().players)
      .filter(p => !mine.lineup.includes(p.id))
      .sort((a, b) => worth(b) - worth(a));
    const coming = !out && user().players[s.selected];
    return `
      <p class="mv-say">${s.match.autoSubs ? 'The assistant' : 'Only you'} <button class="mv-word" data-do="autosubs" aria-pressed="${s.match.autoSubs}" title="Your own subs are left alone for five minutes">${s.match.autoSubs ? 'handles the rotation' : 'make the subs'}</button>.</p>
      <h4>${out ? `Replace ${esc(out.last)} with` : coming ? `${esc(coming.last)} comes on for` : 'Bench'}</h4>
      ${out ? '' : `<p class="mv-hint">${coming ? 'Press the man on the left who comes off.' : 'Press a man here and one on the left to swap them.'}</p>`}
      ${bench.map(p => {
        const c = mine.cond[p.id];
        const b = s.snap.box[p.id];
        const queued = user().subQueue.find(q => q.inId === p.id);
        const call = queued ? `unsub:${queued.outId}` : `${out ? 'subin' : 'pick'}:${p.id}`;
        const played = `${Math.round(b.min)}${p.targetMin ? ` of ${Math.round(p.targetMin)}` : ''} min`;
        return `
          <button class="mv-man mv-sub ${p === coming ? 'on' : ''}" data-do="${call}" ${c.out ? 'disabled' : ''} title="${b.pts} points, ${b.pf} fouls">
            ${shirt(p, c.energy)}
            <b>${esc(p.last)}</b><em>${p.posLabel || p.pos}, ${Math.round(p.overall)}</em>
            ${c.out ? '<small class="bad">Fouled out</small>' : `<small ${queued || out ? 'class="mv-go"' : ''}>${queued ? 'Cancel' : out ? 'Bring on' : played}</small>`}
            ${out && !queued && !c.out ? `<span class="more">Played ${played}, energy ${Math.round(c.energy)}%</span>` : ''}
          </button>`;
      }).join('')}
      ${out ? `<p class="mv-say">${esc(out.name)} is <button class="mv-word" data-do="focus:${out.id}" aria-pressed="${user().focusTarget === out.id}" title="The first option gets the ball most">${user().focusTarget === out.id ? 'our first option' : 'one of five options'}</button>.</p>${badgesHtml(out)}` : ''}`;
  }

  function matchupsHtml() {
    const u = s.match.userSide;
    const them = s.match.sides[1 - u];
    const mine = s.snap.sides[u].lineup;
    const map = s.match.matchupsFor({ ...user(), lineup: mine }, { ...them, lineup: s.snap.sides[1 - u].lineup });
    return `
      <p class="mv-hint">Pick who guards each man. A double sends a second defender at him.</p>
      ${s.snap.sides[1 - u].lineup.map(id => {
        const p = them.players[id];
        const b = s.snap.box[id];
        const doubled = user().doubleId === id;
        return `
          <div class="mv-opp ${s.selected === id ? 'on' : ''}">
            <p><select data-matchup="${id}" aria-label="Who guards ${esc(p.last)}">${mine.map(d => `<option value="${d}" ${map[id] === d ? 'selected' : ''}>${esc(user().players[d].last)}</option>`).join('')}</select> guards <b>${esc(p.last)}</b></p>
            <small>No. ${p.number}, ${p.posLabel || p.pos}, ${Math.round(p.heightCm)} cm. ${b.pts} pts on ${b.fgm}/${b.fga}</small>
            <button class="mv-link ${doubled ? 'warn' : ''}" data-do="double:${id}" aria-pressed="${doubled}">${doubled ? 'Doubling' : 'Double'}</button>
            ${s.selected === id ? badgesHtml(p) : ''}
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

  function boxHtml(i, compact) {
    const side = s.match.sides[i];
    const ids = Object.keys(side.players).filter(id => s.snap.box[id].min > 0).sort((a, b) => s.snap.box[b].min - s.snap.box[a].min);
    const cols = compact
      ? [['MIN', b => Math.round(b.min)], ['PTS', b => b.pts], ['REB', b => b.oreb + b.dreb], ['AST', b => b.ast], ['+/-', b => (b.pm > 0 ? `+${b.pm}` : b.pm)]]
      : [['MIN', b => Math.round(b.min)], ['PTS', b => b.pts], ['REB', b => b.oreb + b.dreb], ['AST', b => b.ast], ['STL', b => b.stl], ['BLK', b => b.blk], ['TO', b => b.to], ['FG', b => `${b.fgm}/${b.fga}`], ['3P', b => `${b.tpm}/${b.tpa}`], ['FT', b => `${b.ftm}/${b.fta}`], ['PF', b => b.pf], ['+/-', b => (b.pm > 0 ? `+${b.pm}` : b.pm)], ['RAT', (b, id) => (s.snap.ratings[id] == null ? '–' : s.snap.ratings[id].toFixed(1))]];
    if (!ids.length) return '<p class="mv-hint">No minutes played yet.</p>';
    return `<table class="mv-table box"><thead><tr><th>Player</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${ids.map(id => `<tr><th>${nameLink(side.players[id])}</th>${cols.map(c => `<td>${c[1](s.snap.box[id], id)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function feedHtml() {
    const list = s.match.events.slice(0, s.snap.events).slice(-60).reverse();
    return list.map(e => `<div class="mv-event ${e.type}"><span>${GM.match.periodName(e.q)} ${e.clock}</span><p>${esc(e.text)}</p></div>`).join('');
  }

  function bottomHtml() {
    const asked = s.unity ? s.match.timeoutAsked : s.timeoutAsked;
    const { SHOUTS } = GM.match;
    const call = user().play;
    const target = onUserFloor(s.selected) ? user().players[s.selected] : null;
    const activeInfo = playInfo(call.type);
    const called = call.type !== 'auto' ? `${esc(activeInfo.label)}${call.playerId ? ` for ${esc(user().players[call.playerId].last)}` : ''} is on ${call.keep ? 'until you change it' : 'next time you have the ball'}` : target ? `The next call goes to ${esc(target.last)}` : 'Pick a player to run a play for them';
    const bookButtons = s.playbook.map((k, i) => {
      const p = playInfo(k);
      return `<button data-do="play:${k}" class="${call.type === k ? 'on' : ''}" title="${esc(p.label)}${p.hint ? ` — ${esc(p.hint)}` : ''}"><kbd>${i + 1}</kbd>${esc(p.short || p.label)}</button>`;
    }).join('');
    return `
      <div class="mv-group">
        <h4>Call a play <small>${called}</small></h4>
        <div class="mv-plays"><button data-do="play:auto" class="${call.type === 'auto' ? 'on' : ''}" title="Run your playbook automatically (0)"><kbd>0</kbd>Auto</button>${bookButtons}
          <button class="mv-keep ${s.keepPlay ? 'on' : ''}" data-do="keep" title="Run the call every time instead of once">Repeat</button></div>
      </div>
      <div class="mv-group">
        <h4>From the sideline</h4>
        <div class="mv-plays">${SHOUT_KEYS.map(k => `<button data-do="shout:${k}" title="${SHOUTS[k].hint}">${SHOUTS[k].label}</button>`).join('')}</div>
      </div>
      <button class="mv-timeout ${asked ? 'on' : ''}" data-do="timeout" title="T">${asked ? 'Timeout coming' : 'Timeout'}<small>${s.snap.sides[s.match.userSide].timeouts} left</small></button>`;
  }

  const inHuddle = () => !!s.unity && s.stage === 'break' && s.overlay === s.scene;
  const watching = () => !!s.speech && s.overlay === 'speech' && (!s.speech.ready || s.speech.leaving);

  /** The locker room. In Unity a card along the bottom leaves the room in view; on the simpler court it is a sheet. */
  function speechHtml() {
    const talk = s.speech;
    if (!talk.ready) return `<div class="mv-skip"><button class="mv-btn" data-do="nextscene" title="Space">Next</button>${talk.moment === 'pre' ? '<button class="mv-btn go" data-do="tip">Skip to tip-off</button>' : ''}</div>`;
    if (talk.leaving) return '<div class="mv-skip"><button class="mv-btn" data-do="roomskip" title="Space">Skip</button></div>';
    const { step, said, moment } = talk;
    const by = stands();
    const go = { pre: s.unity ? 'Take the floor' : 'Tip off', half: 'Start the second half', post: 'Leave the room' }[moment];
    const asking = !step && moment === 'half' ? askHtml(true) : '';
    const title = talk.choosing ? 'Who talks to them?' : by && step ? `${esc(by.name)} has the floor` : step ? esc(step.title) : asking ? 'Their turn' : 'That is all';
    const choices = talk.choosing
      ? talk.crew.map((p, i) => `<button data-do="voice:${i}"><b>${esc(p.name)}</b><span>${esc(GM.data.STAFF_POSTS[p.role].label)}</span></button>`).join('')
      : step && !by ? step.options.map(o => `<button data-do="say:${o.id}" title="${esc(o.hint)}">${esc(o.label)}</button>`).join('') + (step.id === 'open' && GM.match.cycleSpeechOptions ? '<button class="mv-more" data-do="roommore">More options ↻</button>' : '') : '';
    const landed = said && !talk.choosing ? `<p class="mv-said ${said.tone}">${by ? `“${esc(said.label)}” ` : ''}<b>${esc(said.verdict)}</b></p>` : '';
    const hand = talk.choosing ? '<button class="mv-link" data-do="voices">Never mind</button>'
      : by ? (!step && !asking ? '' : '<button class="mv-link" data-do="voice:-1">Take over</button>')
        : step && talk.crew.length ? '<button class="mv-link" data-do="voices">Let someone else talk</button>' : '';
    return `
      <div class="${s.unity ? 'mv-huddle' : 'mv-sheet'} mv-room">
        <header><h2>${title}</h2>${landed}</header>
        ${choices ? `<div class="mv-talks">${choices}</div>` : ''}
        ${talk.choosing ? '' : asking}
        <footer>
          <div class="mv-side">${hand}${moment === 'half' && s.unity ? `<button class="mv-link" data-do="panels" aria-pressed="${!!s.panels}">${s.panels ? 'Hide subs and tactics' : 'Subs and tactics'}</button>` : ''}${moment === 'pre' && s.unity ? '<button class="mv-link" data-do="tip">Straight to tip-off</button>' : ''}</div>
          <button class="mv-btn ${step ? '' : 'go'}" data-do="roomout">${step ? 'End the talk' : go}</button>
        </footer>
      </div>`;
  }

  /** Timeouts and breaks in Unity happen inside the huddle, so the controls sit under it and leave the players in view. */
  function huddleHtml() {
    const m = s.match;
    const [h, a] = m.sides;
    const done = m.breakPending;
    const title = done ? (done.half ? 'Halftime' : `End of ${GM.match.periodName(done.q)}`) : `${esc(m.sides[s.breakSide].name)} timeout, ${GM.match.periodName(m.q)} ${m.clockText()}`;
    return `
      <div class="mv-huddle">
        <header><p class="mv-kicker">${title}</p><h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2></header>
        ${askHtml() || talkHtml('Talk to them')}
        <footer>
          <div class="mv-side"></div>
          ${done ? '<button class="mv-btn" data-do="skip:quarter">Skip next quarter</button>' : ''}
          <button class="mv-btn go" data-do="resume">${done ? `Start ${GM.match.periodName(done.q + 1)}` : 'Back to the game'}</button>
        </footer>
      </div>`;
  }

  /** One question at a time, with the last answer's reply above it. Empty when nobody has anything left to say. */
  function askHtml(alone = false) {
    const a = s.ask;
    if (!a) return '';
    const q = a.list[a.at];
    const said = a.replies[a.replies.length - 1];
    const known = !alone && a.at === 0 && a.known.length ? `<p class="mv-known">${a.known.map(k => `<b>${esc(k.last)}</b>`).join(', ')} already know${a.known.length > 1 ? '' : 's'} what you want.</p>` : '';
    const reply = said ? `<p class="mv-reply ${said.right ? 'good' : ''}" title="Reads your plan ${said.vision}%"><b>${esc(said.last)}:</b> “${esc(said.line)}”</p>` : '';
    if (!q) return reply || known ? `<div class="mv-ask">${known}${reply}</div>${alone ? '' : talkHtml('Talk to them')}` : '';
    const p = user().players[q.playerId];
    return `
      <div class="mv-ask">
        ${known}${reply}
        <p class="mv-says" title="${p.posLabel || p.pos}, ${esc(p.archetype)}. ${GM.ui.visionWord(p.vision)}, ${Math.round(p.vision)}%."><b>${esc(p.last)}:</b> “${esc(q.text)}”</p>
        ${alone && stands() ? '' : `<div class="mv-talks">${q.options.map(o => `<button data-do="answer:${o.id}" title="${esc(o.hint)}">${esc(o.label)}</button>`).join('')}
          <button class="quiet" data-do="letplay" title="They play their own game">You decide</button></div>`}
      </div>`;
  }

  function talkHtml(title) {
    if (s.talk) {
      const by = {};
      s.talk.reactions.forEach(r => { (by[r.mood] = by[r.mood] || []).push(r.name.split(' ').slice(1).join(' ')); });
      return `<h4>${GM.match.TALKS[s.talk.type].label}</h4><div class="mv-moods">${Object.entries(by).map(([k, names]) => `<div class="${k.replace(' ', '-').toLowerCase()}"><b>${k}</b><span>${names.map(esc).join(', ')}</span></div>`).join('')}</div>`;
    }
    return `<h4>${title}</h4><div class="mv-talks">${Object.entries(GM.match.TALKS).map(([k, t]) => `<button data-do="talk:${k}" title="${esc(s.stage === 'pre' ? t.pre : t.text)}">${t.label}</button>`).join('')}</div>`;
  }

  function quarterTable() {
    const n = Math.max(4, ...s.snap.sides.map(x => x.byQuarter.length));
    const heads = Array.from({ length: n }, (_, i) => `<th>${GM.match.periodName(i + 1)}</th>`).join('');
    return `<table class="mv-table quarters"><thead><tr><th></th>${heads}<th>T</th></tr></thead><tbody>${s.match.sides.map((side, i) => `<tr><th>${side.short}</th>${Array.from({ length: n }, (_, q) => `<td>${s.snap.sides[i].byQuarter[q] ?? '–'}</td>`).join('')}<td><b>${s.snap.sides[i].score}</b></td></tr>`).join('')}</tbody></table>`;
  }

  function tacticsModalHtml() {
    const { CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY, TEMPOS } = GM.data;
    const us = user();
    const them = s.match.sides[1 - s.match.userSide];
    const t = us.tactics;
    const pace = GM.core.tempoOf(t.pace).pace;
    const press = field => v => `data-do="tactic:${field}:${v}"`;
    const list = (field, now, items) => `<div class="mv-desk-chips">${items.map(([v, label]) => `<button ${press(field)(v)} class="${String(v) === String(now) ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    return `
      <div class="mv-sheet mv-modal-full">
        <p class="mv-kicker">Tactics Menu (Live Import)</p>
        <h2>${esc(us.name)} vs ${esc(them.name)}</h2>
        <p class="mv-hint">They run ${esc(them.tactics.offense)} and defend with ${esc(them.tactics.defense)}. Changes start on the next possession.</p>
        <div class="mv-modal-grid">
          <div>
            <h4>Philosophy</h4>
            ${GM.ui.planStyles(t, id => `data-do="style:${id}"`, press)}
            <h4>Tempo</h4>
            ${list('pace', pace, TEMPOS.map(x => [x.pace, x.label]))}
            <h4>Three-Point Volume</h4>
            ${list('threeVolume', t.threeVolume, THREE_VOLUME.map(x => [x, x]))}
            <h4>Defensive Intensity</h4>
            ${list('defIntensity', t.defIntensity, DEF_INTENSITY.map(x => [x, x]))}
            <h4>Rebounding / Glass</h4>
            ${list('crashBoards', t.crashBoards, CRASH_BOARDS.map(x => [x, x]))}
            <h4>Live Player Directives (On Court)</h4>
            <div class="mv-live-dirs">
              ${s.snap.sides[s.match.userSide].lineup.map(pid => {
                const pl = us.players[pid];
                if (!pl) return '';
                const d = (GM.core.getUserTeam()?.tactics?.playerInstructions?.[pid]) || {};
                const chip = (k, v, lbl) => `<button data-do="pdir:${pid}:${k}:${v}" class="${d[k] === v ? 'on' : ''}">${lbl}</button>`;
                return `<div class="mv-live-dir-row">
                  <span><b>${esc(pl.pos)}</b> ${esc(pl.name.split(' ').slice(-1)[0])}</span>
                  <div class="mv-desk-chips">
                    ${chip('shotVolume', 'green_light', 'Green Light')}
                    ${chip('attackStyle', 'spot_up', 'Spot Up')}
                    ${chip('onBall', 'pressure', 'Full Pressure')}
                    ${chip('helpDef', 'roam', 'Protect Rim')}
                  </div>
                </div>`;
              }).join('')}
            </div>
          </div>
          <div>
            <h4>Offense Set</h4>
            ${GM.ui.planSets({ side: 'offense', current: t.offense, five: s.snap.sides[s.match.userSide].lineup.map(id => us.players[id].ratings), theirs: them.tactics.defense, known: us.known.offense, press: press('offense'), even: s.match.even })}
            <h4>Defense Coverage</h4>
            ${GM.ui.planSets({ side: 'defense', current: t.defense, five: s.snap.sides[s.match.userSide].lineup.map(id => us.players[id].ratings), theirs: them.tactics.offense, known: us.known.defense, press: press('defense'), even: s.match.even })}
          </div>
        </div>
        <footer>
          <button class="mv-btn" data-do="syncplan">Save to Team Plan</button>
          <button class="mv-btn go" data-do="modal:">Back to Game</button>
        </footer>
      </div>`;
  }

  function rotationModalHtml() {
    return `
      <div class="mv-sheet mv-modal-full">
        <p class="mv-kicker">Player Rotation &amp; Matchups</p>
        <h2>${esc(user().name)} Rotation</h2>
        <div class="mv-modal-grid">
          <div>${benchHtml()}</div>
          <div><h4>Defensive Matchups</h4>${matchupsHtml()}<h4>Stats Snapshot</h4>${teamTable()}</div>
        </div>
        <footer>
          <button class="mv-btn" data-do="autosubs">${s.match.autoSubs ? 'Auto-Subs: ON' : 'Auto-Subs: OFF'}</button>
          <button class="mv-btn go" data-do="modal:">Back to Game</button>
        </footer>
      </div>`;
  }

  function statsModalHtml() {
    const { userSide, sides } = s.match;
    return `
      <div class="mv-sheet mv-modal-full">
        <p class="mv-kicker">Box score</p>
        <div class="mv-scroll">
          <div class="mv-cols"><div>${quarterTable()}</div><div>${teamTable()}</div></div>
          ${[userSide, 1 - userSide].map(i => `<h4>${esc(sides[i].name)}</h4>${boxHtml(i)}`).join('')}
        </div>
        <footer><button class="mv-btn go" data-do="modal:">Back to Game</button></footer>
      </div>`;
  }

  function feedModalHtml() {
    return `
      <div class="mv-sheet">
        <p class="mv-kicker">Play-by-Play</p>
        <div class="mv-scroll">${feedHtml()}</div>
        <footer><button class="mv-btn go" data-do="modal:">Back to Game</button></footer>
      </div>`;
  }

  function overlayHtml() {
    if (s.modal === 'tactics') return tacticsModalHtml();
    if (s.modal === 'rotation') return rotationModalHtml();
    if (s.modal === 'stats') return statsModalHtml();
    if (s.modal === 'feed') return feedModalHtml();
    if (s.unity && s.loaded < 1 && !s.overlay) {
      if (GM.figure && GM.figure.arrivalCutscene) return '';
      return `<div class="mv-loading-pill">Opening arena ${Math.round(s.loaded * 100)}%…</div>`;
    }
    if (!s.overlay) return '';
    if (s.overlay === 'speech') return speechHtml();
    if (inHuddle()) return huddleHtml();
    if (s.overlay === 'intro') return `${captionHtml()}<div class="mv-skip"><button class="mv-btn" data-do="nextintro" title="Space">Next</button><button class="mv-btn go" data-do="tip">Skip to tip-off</button></div>`;
    const m = s.match;
    const [h, a] = m.sides;
    if (s.overlay === 'pre') return '';
    if (s.overlay === 'break') {
      const done = m.breakPending;
      return `
        <div class="mv-sheet">
          <p class="mv-kicker">${done.half ? 'Halftime' : `End of ${GM.match.periodName(done.q)}`}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          <div class="mv-cols"><div>${quarterTable()}${teamTable()}</div><div>${askHtml() || talkHtml(done.half ? 'Halftime talk' : 'Team talk')}</div></div>
          <footer><button class="mv-btn" data-do="skip:quarter">Skip next quarter</button><button class="mv-btn go" data-do="resume">Start ${GM.match.periodName(m.q)}</button></footer>
        </div>`;
    }
    if (s.overlay === 'timeout') {
      return `
        <div class="mv-sheet small">
          <p class="mv-kicker">Timeout, ${GM.match.periodName(m.q)} ${m.clockText()}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          ${s.ask && (s.ask.list.length || s.ask.known.length) ? askHtml() : '<p>Everyone gets a breather and their run is cooled off. Make subs and change tactics in the side panels, then send them back out.</p>'}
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
    return `
      <div class="mv-sheet wide">
        <p class="mv-kicker ${won ? 'good' : 'bad'}">${won ? 'Win' : 'Loss'}</p>
        <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
        <p>${esc(m.toResult().summary)}</p>
        <div class="mv-scroll">
          <div class="mv-cols"><div>${quarterTable()}</div><div>${teamTable()}</div></div>
          <h4>${esc(h.name)}</h4>${boxHtml(0)}
          <h4>${esc(a.name)}</h4>${boxHtml(1)}
        </div>
        <footer>${s.talked ? '' : '<button class="mv-btn" data-do="room">Talk to the team</button>'}<button class="mv-btn go" data-do="finish">Continue</button></footer>
      </div>`;
  }

  GM.ui.matchView = { open, close, run, step: dt => step(dt, performance.now()), get session() { return s; } };
})(window.GM = window.GM || {});
