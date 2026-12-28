(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * The Unity match, seen from the game. Unity runs the engine and draws it inside a frame;
   * this file starts it, passes orders in, and keeps an ordinary match object in step with
   * what the picture has reached, so ratings, advice, box scores and results work unchanged.
   */

  const BOX = ['min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'to', 'pf', 'pm'];
  // Orders reach the picture about a second late. Until then, what the coach just set wins over older news.
  const ORDER_LAG = 1500;

  const UNITY_CAMERAS = [
    ['broadcast', 'Broadcast'],
    ['coach', 'Behind the coach'],
    ['courtside', 'Courtside'],
    ['baseline', 'Baseline'],
    ['tactical', 'Overhead'],
    ['player', 'Follow the ball']
  ];

  /** Where the built Unity match is served, or null when this copy of the game has none. */
  function unityUrl() {
    const api = typeof window !== 'undefined' && window.desktopAPI;
    return (api && api.unityMatchUrl) || null;
  }

  /** The same page when the build in this copy has that scene, or null. Older ones only know matches. */
  function urlFor(scene) {
    const api = typeof window !== 'undefined' && window.desktopAPI;
    return api && api.unityMatchKnows && api.unityMatchKnows(scene) ? unityUrl() : null;
  }
  const practiceUrl = () => urlFor('PracticeScene');
  const filmUrl = () => urlFor('FilmScene');

  // ---- the frame ------------------------------------------------------------

  /**
   * Puts the Unity match in `host`. Handlers are keyed by message type (state, hud, break, ...),
   * plus `key` for keys pressed while the picture has the focus.
   */
  function createUnityStage({ host, url, spec, handlers }) {
    const frame = document.createElement('iframe');
    frame.id = 'mv-unity';
    frame.title = 'Match';
    frame.src = url;
    // Live moving arrival cutscene hides Unity startup until the first frame of the arena is ready.
    let cover = document.createElement('div');
    cover.className = 'unity-cover';
    const userIdx = spec && typeof spec.userSide === 'number' ? spec.userSide : 0;
    const userSpec = (spec && Array.isArray(spec.teams) && spec.teams[userIdx]) || null;
    const teamColors = userSpec && Array.isArray(userSpec.colors) ? userSpec.colors : null;
    let cutscene = null;
    if (GM.figure && GM.figure.arrivalCutscene && GM.figure.arrivalCutscene.mount) {
      cutscene = GM.figure.arrivalCutscene.mount(cover, {
        teamId: userSpec && userSpec.id,
        teamName: userSpec && userSpec.name,
        primary: teamColors && teamColors[0],
        secondary: teamColors && teamColors[1],
        players: userSpec && Array.isArray(userSpec.players) ? userSpec.players : undefined
      });
    }
    const uncover = () => {
      if (!cover) return;
      const old = cover;
      const oldCut = cutscene;
      cover = null;
      cutscene = null;
      old.classList.add('gone');
      setTimeout(() => {
        if (oldCut && oldCut.dispose) oldCut.dispose();
        old.remove();
      }, 500);
    };
    const replies = new Map();
    let asked = 0;

    const post = (bm, text = '') => { if (frame.contentWindow) frame.contentWindow.postMessage({ bm, text }, '*'); };

    function onMessage(e) {
      if (e.source !== frame.contentWindow || !e.data) return;
      if (e.data.bmKey) return handlers.key && handlers.key(e.data.bmKey);
      if (typeof e.data.bm !== 'string') return;
      const news = JSON.parse(e.data.bm);
      if (news.type === 'loading' && cutscene && cutscene.setProgress) {
        cutscene.setProgress(Math.round((news.progress || 0) * 100), 'Opening arena…');
      }
      if (!['loading', 'ready'].includes(news.type)) uncover();
      if (news.type === 'reply') {
        const done = replies.get(news.id);
        replies.delete(news.id);
        if (done) done(news);
        return;
      }
      if (handlers[news.type]) handlers[news.type](news);
    }

    window.addEventListener('message', onMessage);
    // The page inside holds these until Unity is ready for them.
    frame.addEventListener('load', () => post('Load', JSON.stringify(spec)), { once: true });
    host.innerHTML = '';
    host.append(frame, cover);

    const send = (name, a = '', b = '', c = '', id = '') => post('Do', JSON.stringify({ id, name, a: String(a ?? ''), b: String(b ?? ''), c: String(c ?? '') }));
    return {
      send,
      /** Starts over with something else to show. */
      load: next => post('Load', JSON.stringify(next)),
      /** The most pictures a second to draw. */
      pace: fps => post('Pace', String(fps)),
      /** Sends an order and resolves with what the players or the rules said to it. */
      ask(name, a, b, c) {
        const id = `o${++asked}`;
        return new Promise(resolve => {
          replies.set(id, resolve);
          send(name, a, b, c, id);
        });
      },
      dispose() {
        window.removeEventListener('message', onMessage);
        frame.remove();
        if (cutscene && cutscene.dispose) { cutscene.dispose(); cutscene = null; }
        if (cover) { cover.remove(); cover = null; }
      }
    };
  }

  // ---- the mirror -----------------------------------------------------------

  /** Copies one `state` message into the match. */
  function mirrorState(m, news, now = Date.now()) {
    m.q = news.q;
    m.clock = news.clock;
    m.offense = news.offense;
    m.over = news.phase === 'Over';
    m.phase = news.phase;
    news.sides.forEach((from, i) => {
      const side = m.sides[i];
      ['score', 'fouls', 'timeouts', 'run', 'momentum'].forEach(k => { side[k] = from[k]; });
      side.byQuarter = from.byQuarter;
      side.lineup = from.lineup;
      if (i !== m.userSide) Object.assign(side.tactics, from.tactics);
      else if (now - (m.orderedAt || 0) > ORDER_LAG) mirrorOrders(m, { ...from, timeoutAsked: news.timeoutAsked, autoSubs: news.autoSubs });
    });
    Object.entries(news.players).forEach(([id, from]) => {
      const p = m.sideOf(id).players[id];
      p.energy = from.energy;
      p.confidence = from.confidence;
      p.foulsOut = from.out;
      BOX.forEach((k, i) => { m.box[id][k] = from.box[i]; });
    });
    m.events.push(...news.events);
    m.shots.push(...news.shots);
    m.decisions.push(...news.decisions);
    Object.assign(m.moraleDelta, news.morale);
    if (news.moves) m.moves = news.moves;
  }

  /** Copies the standing orders of the coach's own side. */
  function mirrorOrders(m, from) {
    const side = m.sides[m.userSide];
    side.subQueue = from.queue;
    Object.assign(side.tactics, from.tactics);
    side.play = from.play;
    side.focusTarget = from.focus || null;
    side.doubleId = from.double || null;
    side.matchups = from.matchups;
    side.shoutReadyAt = from.shoutReadyAt;
    m.timeoutAsked = from.timeoutAsked;
    m.autoSubs = from.autoSubs;
  }

  /**
   * Points a match's commands at Unity. Commands that can be refused return a promise of
   * { ok, message, reactions }; the rest take effect when Unity confirms them.
   */
  function followUnity(m, stage) {
    const native = {};
    const swap = (name, fn) => { native[name] = m[name]; m[name] = fn; };
    // The match object starts with its own tip-off line; Unity sends the same one.
    m.events.length = 0;
    m.breakPending = null;
    swap('queueSub', (outId, inId) => stage.ask('sub', outId, inId));
    swap('cancelSub', outId => stage.send('unsub', outId));
    swap('callTimeout', () => stage.ask('timeout'));
    swap('setTactic', (field, value) => {
      // Unity reports sets, tempo and match plan back itself, but not how the players decide.
      if (field === 'philosophy' || GM.data.HABITS.some(h => h.id === field)) native.setTactic(field, value);
      stage.send('tactic', field, value);
    });
    swap('callPlay', (type, playerId, keep) => stage.send('play', type, playerId, keep ? 1 : 0));
    swap('setFocus', id => stage.send('focus', id));
    swap('setMatchup', (offId, defId) => stage.send('matchup', offId, defId));
    swap('setDouble', id => stage.send('double', id));
    swap('shout', type => stage.ask('shout', type));
    swap('teamTalk', type => stage.ask('talk', type));
    // Counted here as well, because nothing more is reported once the game is over.
    const lift = m.lift;
    swap('lift', (took, feel, toOne) => {
      lift(took, feel);
      stage.send('lift', took.map(([id, delta]) => `${id}:${delta}`).join(','), `${feel.effort}:${feel.calm}:${feel.seconds}`, toOne ? 1 : '');
    });
    const teach = m.brief;
    swap('brief', (playerId, kind, fits, gain) => {
      teach(playerId, kind, fits, gain);
      m.decisions.pop();
      stage.send('brief', playerId, kind, `${fits}:${gain}`);
    });
    return {
      state: news => mirrorState(m, news),
      orders: news => { m.orderedAt = Date.now(); mirrorOrders(m, news.state); },
      /** Gives the match its own engine back, to play on from here without Unity. */
      release() {
        Object.assign(m, native);
        m.startType = m.events.some(e => e.type !== 'tip') ? 'side' : 'tip';
        m.carrierId = null;
        m.carryShotClock = null;
        if (m.breakPending && m.breakPending.q === m.q) {
          m.q += 1;
          m.clock = m.q <= 4 ? GM.match.QUARTER : GM.match.OVERTIME;
        }
      }
    };
  }

  Object.assign(GM.match, { unityUrl, practiceUrl, filmUrl, createUnityStage, followUnity, UNITY_CAMERAS });
})(window.GM = window.GM || {});
