(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const SPEEDS = [1, 2, 4, 8];
  const PLAY_KEYS = ['auto', 'pnr', 'iso', 'post', 'three', 'cut'];
  const SHOUT_KEYS = ['encourage', 'demand', 'calm', 'praise'];
  const QUALITY = [['auto', 'Graphics: auto'], ['high', 'Graphics: high'], ['medium', 'Graphics: medium'], ['low', 'Graphics: low']];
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
      overlay: 'intro',
      intro: null,
      fanCam: null,
      fanAt: 0,
      seenScore: null,
      tab: 'tactics',
      selected: null,
      keepPlay: false,
      timeoutAsked: false,
      talk: null,
      questions: null,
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
      sound: true,
      quality: 'auto',
      panels: true,
      drawTimer: 0
    };
    Object.assign(s, readPrefs());
    takeSnapshot();
    const host = root();
    host.classList.remove('hidden');
    host.classList.toggle('bare', !s.panels);
    host.innerHTML = shellHtml();
    host.addEventListener('click', onClick);
    host.addEventListener('change', onChange);
    host.addEventListener('input', onInput);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    const url = GM.match.unityUrl();
    if (url) startUnity(url, { ...fixture, userTeamId: getUserTeam().id });
    else startLocal();
    startIntro();
    refresh();
    return true;
  }

  function close() {
    if (!s) return;
    cancelAnimationFrame(s.raf);
    clearTimeout(s.drawTimer);
    clearTimeout(s.introTimer);
    clearTimeout(s.fanTimer);
    if (s.court) s.court.dispose();
    if (s.unity) s.unity.dispose();
    const host = root();
    host.classList.remove('unity', 'huddle', 'over', 'intro', 'fancam');
    host.removeEventListener('click', onClick);
    host.removeEventListener('change', onChange);
    host.removeEventListener('input', onInput);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    host.innerHTML = '';
    host.classList.add('hidden');
    s = null;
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
      const { camera = 'broadcast', sound = true, quality = 'auto', panels = true } = JSON.parse(localStorage.getItem(PREFS)) || {};
      return { camera, sound, quality, panels };
    } catch {
      return {};
    }
  }

  const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify({ camera: s.camera, sound: s.sound, quality: s.quality, panels: s.panels }));

  function startUnity(url, fixture) {
    root().classList.add('unity');
    if (!GM.match.UNITY_CAMERAS.some(([id]) => id === s.camera)) s.camera = 'broadcast';
    // Panels read the last frame Unity reported, in the shape the built-in playback uses.
    let hud = { q: 1, clock: s.match.clock, shotClock: 24, score: [0, 0], mode: 'idle', cues: [] };
    s.playback = { frame: () => hud, done: false, record: null };
    s.unity = GM.match.createUnityStage({
      host: el('mv-stage'),
      url,
      spec: GM.match.createSpec(fixture),
      handlers: {
        loading: news => { s.loaded = Math.min(0.99, news.progress); refreshSoon(); },
        failed: news => { console.warn('Unity match:', news.message); leaveUnity(); },
        state(news) {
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
          // The first of these means the arena is up and waiting for the tip.
          if (s.loaded < 1) {
            s.loaded = 1;
            s.unity.send('camera', s.camera);
            s.unity.send('speed', s.speed);
            s.unity.send('volume', s.sound ? 0.7 : 0);
            s.unity.send('quality', s.quality);
            refresh();
          }
          drawScore(hud);
        },
        break(news) {
          // A skipped stretch has no picture, so the scoreboard catches up here.
          hud = { ...hud, q: s.match.q, clock: s.match.clock, score: s.match.sides.map(side => side.score), mode: 'idle' };
          onUnityBreak(news);
        },
        replay(news) { s.replay = news.on ? news.text || 'Replay' : null; refresh(); },
        badge(news) {
          const seen = s.badgeCount[news.playerId] = s.badgeCount[news.playerId] || {};
          seen[news.id] = (seen[news.id] || 0) + 1;
        },
        pick: news => pick(news.playerId),
        key: k => onKey({ ...k, target: document.body, preventDefault() {} })
      }
    });
    s.link = GM.match.followUnity(s.match, s.unity);
  }

  function onUnityBreak({ kind, side }) {
    const m = s.match;
    s.talk = null;
    s.paused = false;
    s.replay = null;
    s.started = true;
    s.breakSide = side;
    m.breakPending = kind === 'quarter' || kind === 'half' ? { q: m.q, half: kind === 'half' } : null;
    s.stage = kind === 'final' ? 'final' : 'break';
    s.scene = s.overlay = kind === 'final' ? 'final' : kind === 'timeout' ? 'timeout' : 'break';
    if (kind !== 'final') askQuestions();
    takeSnapshot();
    refresh();
  }

  /** Unity could not run here, or stopped. The game carries on from the same score on the built-in engine. */
  function leaveUnity() {
    s.unity.dispose();
    s.link.release();
    s.unity = s.link = s.replay = null;
    s.speed = SPEEDS.includes(s.speed) ? s.speed : 2;
    root().classList.remove('unity', 'huddle');
    GM.ui.showToast('The Unity match could not run, so the simpler court has taken over.');
    s.playback = GM.match.createPlayback(s.match);
    if (s.stage === 'break') s.stage = 'live';
    if (s.overlay === 'timeout' || s.overlay === 'break') s.overlay = null;
    s.started = false;
    takeSnapshot();
    startLocal();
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
      if (s.stage !== 'final') askQuestions();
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
        askQuestions();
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
    if (s.unity && s.loaded < 1) return;
    const first = s.stage === 'pre';
    s.overlay = s.scene = null;
    s.paused = false;
    s.stage = 'live';
    if (s.unity) {
      s.started = true;
      s.unity.send(first ? 'start' : 'resume');
      refresh();
      return;
    }
    if (s.playback.done) nextTrip();
    refresh();
  }

  /** Runs the clock without showing it. The assistant handles subs and adjustments if asked to. */
  function skipTo(target) {
    if (s.unity) {
      s.paused = false;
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
    panels() {
      s.panels = !s.panels;
      savePrefs();
      root().classList.toggle('bare', !s.panels);
    },
    sound() {
      s.sound = !s.sound;
      savePrefs();
      s.unity.send('volume', s.sound ? 0.7 : 0);
    },
    quality(v) {
      s.quality = v;
      savePrefs();
      s.unity.send('quality', v);
    },
    skipreplay() { s.unity.send('skipreplay'); },
    render(v) {
      s.want3d = v === '3d';
      startCourt();
    },
    tab(v) { s.tab = v; },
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
      const target = onUserFloor(s.selected) ? s.selected : null;
      s.match.callPlay(type, type === 'auto' ? null : target, s.keepPlay && type !== 'auto');
      if (type !== 'auto') signal();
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
    ask(arg) { answerAsked(arg); },
    intro(v) { if (v === 'skip') endIntro(); else nextIntro(); },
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
      if (s.stage === 'pre') return close();
      if (s.stage === 'final') return finish();
      s.overlay = s.overlay === 'leave' ? (s.scene || (s.stage === 'break' ? 'break' : null)) : 'leave';
      if (s.unity && s.stage === 'live') s.unity.send('pause', s.overlay || s.paused ? 1 : 0);
    },
    finish() { finish(); }
  };

  // ---- the show: pregame intro and fan cam -------------------------------------

  /** Welcome, anthem, lineups and rituals before the matchups and the tip. */
  function startIntro() {
    // Photos are made in the background; asking for everyone now has the faces ready for the intro and the signs.
    s.match.sides.forEach(side => Object.keys(side.players).forEach(id => { const p = GM.core.findPlayerById(id); if (p) GM.ui.portrait(p); }));
    s.intro = { steps: GM.ui.matchShow.introSteps(s.match), index: -1 };
    nextIntro();
  }

  function nextIntro() {
    if (!s || s.overlay !== 'intro') return;
    clearTimeout(s.introTimer);
    s.intro.index += 1;
    const step = s.intro.steps[s.intro.index];
    if (!step) return endIntro();
    if (s.unity && s.loaded >= 1) {
      s.unity.send('camera', GM.ui.matchShow.CAMERA_FOR[step.kind] || s.camera);
      // The players and the camera play the part out on the floor (Show/Pregame.cs); it takes over from the camera above.
      s.unity.send('pregame', step.kind, step.index == null ? '' : String(step.index));
      // The crowd's pregame moments (PR 18): standing for the anthem, booing the visitors, lights out for the starters.
      s.unity.send('crowd', step.kind);
      // Builds without either ignore the commands.
    }
    s.introTimer = setTimeout(() => { nextIntro(); refresh(); }, step.ms);
    refresh();
  }

  function endIntro() {
    clearTimeout(s.introTimer);
    if (s.overlay === 'intro') s.overlay = 'pre';
    s.intro = null;
    if (s.unity && s.loaded >= 1) {
      s.unity.send('pregame', 'end');
      s.unity.send('camera', s.camera);
    }
    refresh();
  }

  /** After a basket, now and then, the broadcast cuts to a fan's sign in the crowd for a few seconds. */
  function watchBaskets(frame) {
    const now = performance.now();
    const before = s.seenScore;
    s.seenScore = frame.score.slice();
    if (!before || s.stage !== 'live' || s.overlay || s.fanCam || s.replay) return;
    const side = [0, 1].find(i => frame.score[i] > before[i]);
    if (side == null || frame.score[side] - before[side] < 2) return;
    // The home crowd celebrates its own team; visiting fans get the odd moment.
    const chance = side === 0 ? (s.fanAt ? 0.3 : 0.9) : 0.08;
    if (now - s.fanAt < 30000 || Math.random() > chance) return;
    const m = s.match;
    const scored = m.events.filter(e => e.type === 'score' && e.playerId && m.sides[side].players[e.playerId]).pop();
    const player = scored ? m.sides[side].players[scored.playerId] : m.sides[side].players[m.sides[side].lineup[0]];
    if (!player) return;
    const team = GM.core.getTeam(m.sides[side].id) || {};
    s.fanAt = now;
    const live = !!s.unity && s.loaded >= 1;
    s.fanCam = GM.ui.matchShow.fanCamHtml({ player, box: m.box[player.id], colors: s.colors[side], teamName: m.sides[side].name, city: team.city || m.sides[side].name, seed: GM.ui.matchShow.hash(player.id + now), live });
    // In Unity the camera turns to the stands, so the real crowd is behind the fan.
    if (live) s.unity.send('camera', 'courtside');
    s.fanTimer = setTimeout(() => {
      if (!s) return;
      s.fanCam = null;
      if (s.unity && s.loaded >= 1) s.unity.send('camera', s.camera);
      refresh();
    }, 3400);
    refresh();
  }

  function showHtml() {
    if (s.overlay === 'intro' && s.intro) return GM.ui.matchShow.introHtml(s.match, s.intro.steps, Math.max(0, s.intro.index), s.colors);
    return s.fanCam || '';
  }

  // ---- questions in the huddle ----------------------------------------------

  /** The players' questions for this stop in play. The team keeps a record of past answers between games. */
  function askQuestions() {
    const team = GM.core.getUserTeam();
    team.tactics.vision = team.tactics.vision || { level: 0, answers: {} };
    s.questions = GM.match.timeoutQuestions(s.match, s.match.userSide, team.tactics.vision);
    s.questions.replies = {};
  }

  /** An answer becomes orders the match already understands, so it works in Unity and on the built-in court. */
  function runOrder([cmd, a, b, c]) {
    const m = s.match;
    if (cmd === 'tactic') m.setTactic(a, b);
    if (cmd === 'play') m.callPlay(a, b, c);
    if (cmd === 'focus') m.setFocus(a);
    if (cmd === 'matchup') m.setMatchup(a, b);
    if (cmd === 'double') m.setDouble(a);
  }

  function answerAsked(arg) {
    const [index, answerId] = arg.split(':');
    const q = s.questions && s.questions.questions[Number(index)];
    if (!q || s.questions.replies[q.id]) return;
    const answer = q.answers.find(a => a.id === answerId);
    if (!answer) return;
    answer.orders.forEach(runOrder);
    const team = GM.core.getUserTeam();
    const result = GM.match.answerQuestion(team.tactics.vision, q, answerId);
    team.tactics.vision = result.vision;
    s.questions.replies[q.id] = { answer, ...result };
    // On the built-in court a player who hears what he wanted plays with more belief, and one overruled with a little less.
    const p = !s.unity && user().players[q.from.id];
    if (p) p.confidence = Math.max(10, Math.min(95, p.confidence + ({ agree: 6, again: 4, changed: -2, overruled: -3 }[result.mood] || 0)));
    GM.core.saveState();
  }

  function questionsHtml() {
    const qs = s.questions;
    if (!qs || (!qs.questions.length && !qs.learned.length)) return '';
    const face = id => GM.ui.portrait(GM.core.findPlayerById(id));
    const asked = qs.questions.map((q, i) => {
      const reply = qs.replies[q.id];
      return `
        <div class="mv-ask ${reply ? 'done' : ''}">
          <div class="mv-ask-who"><span class="mv-ask-face">${face(q.from.id)}</span><b>${esc(q.from.last)}</b><small>${esc(q.from.archetype)}</small></div>
          <div class="mv-ask-body">
            <p class="mv-ask-q">“${esc(q.text)}”</p>
            ${reply
              ? `<p class="mv-ask-a"><b>You:</b> ${esc(reply.answer.say)}</p><p class="mv-ask-r ${reply.mood}"><b>${esc(q.from.last)}:</b> ${esc(reply.quote)}</p>`
              : `<div class="mv-ask-opts">${q.answers.map(a => `<button data-do="ask:${i}:${a.id}" class="${q.past === a.id ? 'past' : ''}" title="${esc(a.say)}">${esc(a.label)}${q.past === a.id ? '<small>Last time</small>' : ''}</button>`).join('')}</div>`}
          </div>
        </div>`;
    }).join('');
    const learned = qs.learned.length ? `<p class="mv-hint mv-learned">Already learned, no need to ask: ${qs.learned.map(l => `${esc(l.from.last)}, “${esc(l.answer || l.key)}”`).join('; ')}.</p>` : '';
    const level = Math.round(GM.core.getUserTeam().tactics.vision?.level || 0);
    return `<h4>${qs.clutch ? 'Crunch time: they want it clear' : 'The players ask'} <small>Grasp of your plan ${level}%</small></h4>${asked}${learned}`;
  }

  function run(command) {
    if (!s) return;
    const [name, ...rest] = command.split(':');
    if (!commands[name] || (s.stage === 'final' && !['finish', 'leave', 'camera', 'sound', 'quality'].includes(name))) return;
    commands[name](rest.join(':'));
    refresh();
  }

  const signal = () => { if (s.court && s.court.signal) s.court.signal(); };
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
    const { set, matchup, camera, quality } = e.target.dataset;
    if (camera) commands.camera(e.target.value);
    if (quality) commands.quality(e.target.value);
    if (set) s.match.setTactic(set, e.target.value);
    if (matchup) s.match.setMatchup(matchup, e.target.value || null);
    e.target.blur();
    refresh();
  }

  function onInput(e) {
  }

  function onKey(e) {
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ') {
      e.preventDefault();
      if (s.overlay === 'intro') run('intro:next');
      else if (s.overlay === 'pre' || s.overlay === 'break' || s.overlay === 'timeout') run('resume');
      else run('pause');
    } else if (k === 't') run('timeout');
    else if (k === 'c') {
      const views = s.unity ? GM.match.UNITY_CAMERAS.map(([id]) => id) : GM.match.CAMERAS;
      run(`camera:${views[(views.indexOf(s.camera) + 1) % views.length]}`);
    }
    else if (k === 'h') run('panels');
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
      <div id="mv-replay" aria-live="polite"></div>
      <div id="mv-line" aria-live="polite"></div>
      <div id="mv-bottom"></div>
      <div id="mv-overlay"></div>
      <div id="mv-show"></div>`;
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
    put('mv-show', showHtml());
    put('mv-replay', s.replay ? `<b>Replay</b><span>${esc(s.replay)}</span><button class="mv-btn" data-do="skipreplay">Skip</button>` : '');
    el('mv-overlay').classList.toggle('open', !!s.overlay && s.overlay !== 'intro');
    root().classList.toggle('huddle', inHuddle());
    root().classList.toggle('intro', s.overlay === 'intro');
    root().classList.toggle('fancam', !!s.fanCam);
    root().classList.toggle('over', s.stage === 'final');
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
        ${s.unity ? `<select data-camera="1" aria-label="Camera" title="C">${GM.match.UNITY_CAMERAS.map(([id, label]) => `<option value="${id}" ${s.camera === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <select data-quality="1" aria-label="Graphics quality" title="Auto lowers the detail by itself when the picture slows down">${QUALITY.map(([id, label]) => `<option value="${id}" ${s.quality === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <button class="mv-btn" data-do="sound">${s.sound ? 'Sound on' : 'Sound off'}</button>` : s.want3d ? seg(GM.match.CAMERAS.map(c => [c, GM.match.CAMERA_LABELS[c]]), s.camera, 'camera') : ''}
        <button class="mv-btn" data-do="panels" title="H">${s.panels ? 'Hide' : 'Show'} panels</button>
      </div>
      <div class="mv-bug">
        ${team(h, 0)}
        <div class="mv-clock"><b id="mv-q"></b><span id="mv-time"></span><i id="mv-shot"></i></div>
        ${team(a, 1)}
        <div class="mv-mom" title="Momentum"><i id="mv-mom"></i></div>
      </div>
      <div class="mv-tools end">
        ${s.unity ? '' : seg([['3d', '3D'], ['2d', '2D']], s.want3d ? '3d' : '2d', 'render')}
        ${seg([['full', 'Full match'], ['key', 'Key moments', 'Skip to highlights and clutch plays']], s.viewing, 'viewing')}
        ${seg(SPEEDS.map(v => [v, `${v}x`]), s.speed, 'speed')}
        ${s.stage === 'live' ? '<button class="mv-btn" data-do="skip:quarter" title="The assistant sees out the quarter">Skip quarter</button>' : ''}
        <button class="mv-btn ${s.paused ? 'warn' : ''}" data-do="pause" title="Space">${s.paused ? 'Resume' : 'Pause'}</button>
      </div>`;
  }

  function drawScore(frame) {
    const m = s.match;
    if (!el('mv-q')) return;
    if (s.started) watchBaskets(frame);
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
      ${pickOne('Offense', 'offense', OFFENSE_SETS)}
      ${pickOne('Defense', 'defense', DEF_SHELLS)}
      <div class="mv-field"><span>Tempo</span><div class="mv-seg wide tempo">${GM.sim.TEMPOS.map(o => `<button data-do="tactic:pace:${o.pace}" title="${o.hint}" class="${GM.sim.tempoOf(t.pace).id === o.id ? 'on' : ''}">${o.label}</button>`).join('')}</div></div>
      ${choose('Three-point volume', 'threeVolume', THREE_VOLUME)}
      ${choose('Defensive intensity', 'defIntensity', DEF_INTENSITY)}
      ${choose('Rebounding', 'crashBoards', CRASH_BOARDS)}
      <p class="mv-hint">Changes start on the next possession and last for this game only. Pressing and aggressive defense force turnovers but tire players and draw fouls.</p>`;
  }
  commands.tactic = arg => {
    const i = arg.indexOf(':');
    s.match.setTactic(arg.slice(0, i), arg.slice(i + 1));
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
    const bench = Object.values(user().players)
      .filter(p => !mine.lineup.includes(p.id))
      .sort((a, b) => (out ? (b.pos === out.pos) - (a.pos === out.pos) : 0) || b.overall - a.overall);
    return `
      <button class="mv-toggle ${s.match.autoSubs ? 'on' : ''}" data-do="autosubs"><i></i><span>Assistant handles the rotation<small>Your own subs are left alone for five minutes</small></span></button>
      ${out ? `<div class="mv-pick"><b>${esc(out.name)}</b><button data-do="focus:${out.id}" class="${user().focusTarget === out.id ? 'on' : ''}">${user().focusTarget === out.id ? 'First option on offense' : 'Make first option'}</button></div>${badgesHtml(out)}` : ''}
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

  function statsHtml() {
    return `${s.started ? quarterTable() : ''}${teamTable()}<h4>${esc(user().name)}</h4>${boxHtml(s.match.userSide, true)}`;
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
    const asked = s.unity ? s.match.timeoutAsked : s.timeoutAsked;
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
      <button class="mv-timeout ${asked ? 'on' : ''}" data-do="timeout" title="T">${asked ? 'Timeout coming' : 'Timeout'}<small>${s.snap.sides[s.match.userSide].timeouts} left</small></button>`;
  }

  const inHuddle = () => !!s.unity && s.stage === 'break' && s.overlay === s.scene;

  /** Timeouts and breaks in Unity happen inside the huddle, so the controls sit under it and leave the players in view. */
  function huddleHtml() {
    const m = s.match;
    const [h, a] = m.sides;
    const done = m.breakPending;
    const title = done ? (done.half ? 'Halftime' : `End of ${GM.match.periodName(done.q)}`) : `${esc(m.sides[s.breakSide].name)} timeout, ${GM.match.periodName(m.q)} ${m.clockText()}`;
    return `
      <div class="mv-huddle">
        <header><p class="mv-kicker">${title}</p><h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2></header>
        <div class="mv-asks">${questionsHtml()}</div>
        ${talkHtml('Talk to them')}
        <footer>
          <p class="mv-hint">Subs, tactics and matchups in the side panels start as soon as they go back out.</p>
          ${done ? '<button class="mv-btn" data-do="skip:quarter">Skip next quarter</button>' : ''}
          <button class="mv-btn go" data-do="resume">${done ? `Start ${GM.match.periodName(done.q + 1)}` : 'Back to the game'}</button>
        </footer>
      </div>`;
  }

  function talkHtml(title) {
    if (s.talk) {
      const by = {};
      s.talk.reactions.forEach(r => { (by[r.mood] = by[r.mood] || []).push(r.name.split(' ').slice(1).join(' ')); });
      return `<h4>${GM.match.TALKS[s.talk.type].label}</h4><div class="mv-moods">${Object.entries(by).map(([k, names]) => `<div class="${k.replace(' ', '-').toLowerCase()}"><b>${k}</b><span>${names.map(esc).join(', ')}</span></div>`).join('')}</div>`;
    }
    return `<h4>${title}</h4><div class="mv-talks">${Object.entries(GM.match.TALKS).map(([k, t]) => `<button data-do="talk:${k}" title="${esc(s.stage === 'pre' ? t.pre : t.text)}"><b>${t.label}</b><span>${s.stage === 'pre' ? t.pre : t.text}</span></button>`).join('')}</div>`;
  }

  function quarterTable() {
    const n = Math.max(4, ...s.snap.sides.map(x => x.byQuarter.length));
    const heads = Array.from({ length: n }, (_, i) => `<th>${GM.match.periodName(i + 1)}</th>`).join('');
    return `<table class="mv-table quarters"><thead><tr><th></th>${heads}<th>T</th></tr></thead><tbody>${s.match.sides.map((side, i) => `<tr><th>${side.short}</th>${Array.from({ length: n }, (_, q) => `<td>${s.snap.sides[i].byQuarter[q] ?? '–'}</td>`).join('')}<td><b>${s.snap.sides[i].score}</b></td></tr>`).join('')}</tbody></table>`;
  }

  function overlayHtml() {
    if (!s.overlay || s.overlay === 'intro') return '';
    if (inHuddle()) return huddleHtml();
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
          <footer><button class="mv-btn" data-do="leave">Not now</button><button class="mv-btn go" data-do="tip" ${s.unity && s.loaded < 1 ? 'disabled' : ''}>${s.unity && s.loaded < 1 ? `Opening the arena ${Math.round(s.loaded * 100)}%` : 'Tip off'}</button></footer>
        </div>`;
    }
    if (s.overlay === 'break') {
      const done = m.breakPending;
      return `
        <div class="mv-sheet">
          <p class="mv-kicker">${done.half ? 'Halftime' : `End of ${GM.match.periodName(done.q)}`}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          <div class="mv-cols"><div>${quarterTable()}${teamTable()}</div><div>${questionsHtml()}${talkHtml(done.half ? 'Halftime talk' : 'Team talk')}</div></div>
          <footer><button class="mv-btn" data-do="skip:quarter">Skip next quarter</button><button class="mv-btn go" data-do="resume">Start ${GM.match.periodName(m.q)}</button></footer>
        </div>`;
    }
    if (s.overlay === 'timeout') {
      return `
        <div class="mv-sheet ${s.questions && s.questions.questions.length ? '' : 'small'}">
          <p class="mv-kicker">Timeout, ${GM.match.periodName(m.q)} ${m.clockText()}</p>
          <h2>${h.short} ${h.score}, ${a.short} ${a.score}</h2>
          <p>Everyone gets a breather and their run is cooled off. Make subs and change tactics in the side panels, then send them back out.</p>
          <div class="mv-asks">${questionsHtml()}</div>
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
        <footer><button class="mv-btn go" data-do="finish">Save result and continue</button></footer>
      </div>`;
  }

  GM.ui.matchView = { open, close, run, step: dt => step(dt, performance.now()), get session() { return s; } };
})(window.GM = window.GM || {});
