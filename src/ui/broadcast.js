(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * The interview on the arena floor, as it looks on television: the live arena behind, two people and a microphone,
   * camera cuts, a score bug, name straps and captions. Answers go out live, so they act at once (keys 1 to 3).
   */

  let live = null;

  const esc = text => GM.core.escapeHtml(String(text));
  const root = () => {
    let el = document.getElementById('broadcast');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'broadcast';
    el.className = 'hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Television interview');
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (!live) return;
      const answer = e.target.closest('[data-answer]');
      if (e.target.closest('[data-leave]')) finish();
      else if (e.target.closest('[data-more]')) {
        const qObj = live.conf.questions[live.conf.index];
        if (GM.interviews.cycleAnswers) {
          GM.interviews.cycleAnswers(qObj, (qObj.page || 0) + 1, true);
          ask();
        }
      } else if (answer) say(answer.dataset.answer);
      else if (!live.asking) next();
    });
    return el;
  };

  window.addEventListener('keydown', e => {
    if (!live || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^([1-6]|Enter| |Escape)$/.test(e.key)) return;
    e.stopImmediatePropagation();
    // A focused button answers Enter and Space by itself.
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('#broadcast button')) return;
    e.preventDefault();
    if (e.key === 'Escape') finish();
    else if (live.asking) {
      const a = live.conf.questions[live.conf.index].answers[Number(e.key) - 1];
      if (a) say(a.id);
    } else if (Date.now() - live.since > 300) next();
  }, true);

  const q = sel => root().querySelector(sel);

  /** The reporter's voice, when the match sound is on and this computer has one. */
  function voice(text) {
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    if (!live.sound || !text) return;
    const line = new SpeechSynthesisUtterance(text);
    line.lang = 'en-US';
    line.rate = 1.05;
    speechSynthesis.speak(line);
  }

  function strap(name, line, club) {
    q('.tv-strap').innerHTML = `<b>${esc(name)}</b><span>${esc(line)}</span>`;
    q('.tv-strap').classList.toggle('club', !!club);
  }

  function shoot(id, view) {
    if (live.set) live.set.cut(id, view);
    const box = q('.tv-shot');
    if (box.dataset.view !== `${view}`) {
      box.dataset.view = view;
      box.classList.remove('cut');
      void box.offsetWidth;
      box.classList.add('cut');
    }
  }

  /** One line on screen. It moves on by itself after a time to read it, or at a click. */
  function caption(who, text, then, extra = '') {
    clearTimeout(live.timer);
    live.asking = false;
    live.then = then;
    live.since = Date.now();
    q('.tv-words').innerHTML = `<p class="tv-line ${who}">${esc(text)}</p>${extra}<small>Press Enter to go on</small>`;
    live.timer = setTimeout(next, 1700 + text.length * 48);
  }

  function next() {
    if (!live) return;
    clearTimeout(live.timer);
    const { then } = live;
    live.then = null;
    if (then) then();
  }

  const reporter = () => strap(live.conf.reporter.name, `${GM.data.INTERVIEWS.NETWORK}, courtside`, false);

  function guest(id) {
    const p = id === 'coach' ? null : GM.core.findPlayerById(id);
    const team = GM.core.getUserTeam();
    const coach = GM.core.coachPerson();
    if (p) strap(p.name, live.slot === 'tvPre' ? team.name : `Player of the game, ${team.name}`, true);
    else strap(...(coach.name && coach.name !== 'You' ? [coach.name, `Head coach, ${team.name}`] : ['Head coach', team.name]), true);
  }

  function ask() {
    const { conf } = live;
    if (conf.done) return bye();
    const question = conf.questions[conf.index];
    voice(question.text);
    reporter();
    if (question.player) {
      shoot('reporter', 'two');
      return caption('asks', question.text, () => {
        const entry = GM.interviews.answerTv(conf);
        voice('');
        guest(question.playerId);
        shoot(question.playerId, question.playerId);
        caption('guest', entry.answer, () => seat('coach', ask), `<em>${esc(entry.player.label)}</em>`);
      });
    }
    shoot('reporter', conf.index ? 'reporter' : 'two');
    clearTimeout(live.timer);
    Object.assign(live, { asking: true, then: null });
    q('.tv-words').innerHTML = `
      <p class="tv-line asks">${esc(question.text)}</p>
      <div class="tv-answers">${question.answers.map((a, i) => `<button data-answer="${a.id}"><kbd>${i + 1}</kbd><b>${a.label}</b><span>${esc(a.text)}</span></button>`).join('')}${GM.interviews.cycleAnswers ? '<button class="tv-more" data-more="1">More options ↻</button>' : ''}</div>`;
    return undefined;
  }

  const NAMES = { fan: 'Fans', media: 'Media', board: 'Owner', squad: 'Squad' };
  const moved = effect => Object.keys(NAMES).filter(k => effect[k]).map(k => `<em class="${effect[k] > 0 ? 'up' : 'down'}">${NAMES[k]} ${effect[k] > 0 ? '+' : ''}${effect[k]}</em>`).join('');

  function say(id) {
    if (!live.asking) return;
    const entry = GM.interviews.answerTv(live.conf, id);
    if (!entry) return;
    voice('');
    guest('coach');
    shoot('coach', 'coach');
    caption('guest', entry.answer, ask, moved(entry.effect));
  }

  function bye() {
    voice(live.conf.close);
    reporter();
    shoot('reporter', 'two');
    caption('asks', live.conf.close, finish);
  }

  /** Someone else steps up to the microphone. */
  function seat(id, then) {
    if (live.guest === id) return then();
    const run = live;
    run.guest = id;
    if (run.set) run.set.stop();
    const { conf } = run;
    const p = id === 'coach' ? GM.core.coachPerson() : GM.core.findPlayerById(id);
    const old = q('.tv-shot canvas');
    const canvas = document.createElement('canvas');
    old.replaceWith(canvas);
    const crew = { isCoach: true, id: 'reporter', name: conf.reporter.name, look: conf.reporter.look, age: conf.reporter.age, teamId: null };
    const kit = !p.isCoach && GM.figure && GM.figure.pregameKit ? GM.figure.pregameKit(p, p.teamId) : undefined;
    run.set = GM.figure.interviewSet(canvas, [{ p: crew, id: 'reporter' }, { p, id, home: run.home, kit }], run.colours);
    run.set.cut('reporter', 'two');
    return then();
  }

  /** The bug in the corner: before the tip the two records, after that the score. */
  function bug(slot, match) {
    const [h, a] = match.sides;
    const cell = (side, i) => {
      const t = GM.core.getTeam(side.id);
      return `<span style="--kit:${(GM.data.TEAM_COLORS[side.id] || ['#475569'])[0]}"><b>${t.short}</b><i>${slot === 'tvPre' ? `${t.w}-${t.l}` : match.sides[i].score}</i></span>`;
    };
    const when = { tvPre: 'Pregame', tvHalf: 'Halftime', tvPost: 'Final' }[slot];
    return `${cell(a, 1)}${cell(h, 0)}<em>${when}</em>`;
  }

  /** Last scores from round the league, along the bottom of the picture. */
  function ticker(state) {
    const rounds = (state.schedule || []).filter(r => r.games.some(g => g.played));
    const last = rounds[rounds.length - 1];
    if (!last) return '';
    const items = last.games.filter(g => g.played).slice(0, 14).map(g => {
      const [x, y] = [GM.core.getTeam(g.awayId), GM.core.getTeam(g.homeId)];
      return `<li><b>${x.short}</b> ${g.aScore} <b>${y.short}</b> ${g.hScore}</li>`;
    }).join('');
    return `<div class="tv-ticker"><strong>Around the league</strong><div><ul>${items}</ul></div></div>`;
  }

  /** Goes on air. `then` runs when the interview is over, whether you talked or walked past. */
  function show(slot, { match, sound = false, then }) {
    if (live) finish();
    const state = GM.core.getState();
    const conf = GM.interviews.startTv(slot, match);
    const team = GM.core.getUserTeam();
    const el = root();
    live = { slot, conf, sound, home: match.sides[0].id === team.id, then: null, after: then, asking: false, since: Date.now(), guest: null, set: null, timer: 0, colours: GM.data.TEAM_COLORS[team.id] || ['#1f5fae', '#ffffff'] };
    el.style.cssText = GM.ui.clubVars(team.id);
    el.innerHTML = `
      <div class="tv-shot" data-view=""><canvas></canvas></div>
      <div class="tv-shade"></div>
      <div class="tv-bug">${bug(slot, match)}</div>
      <div class="tv-live"><i></i><b>${GM.data.INTERVIEWS.NETWORK}</b><span>Live</span></div>
      <button class="tv-leave" data-leave>Walk past the camera</button>
      <div class="tv-low"><div class="tv-strap"></div><div class="tv-words" aria-live="polite"></div>${ticker(state)}</div>
      <div class="tv-sting"><b>${GM.data.INTERVIEWS.NETWORK}</b><span>${conf.label}</span></div>`;
    el.classList.remove('hidden');
    document.activeElement?.blur();
    window.focus();
    seat(conf.star || 'coach', () => {
      reporter();
      caption('asks', conf.open, ask);
      clearTimeout(live.timer);
      live.timer = setTimeout(() => { if (live && live.conf === conf) { voice(conf.open); live.timer = setTimeout(next, 1200 + conf.open.length * 45); } }, 1100);
    });
  }

  function finish() {
    if (!live) return;
    const { conf, slot, after, set, timer } = live;
    clearTimeout(timer);
    voice('');
    if (set) set.stop();
    live = null;
    GM.interviews.markAired(GM.core.getState(), slot, conf.log.length > 0);
    GM.core.saveState();
    root().classList.add('hidden');
    root().innerHTML = '';
    if (after) after(conf);
  }

  /** Off the air because the match itself was closed. */
  function drop() {
    if (live) live.after = null;
    finish();
  }

  GM.ui.broadcast = { show, skip: finish, drop, get on() { return live; } };
})(window.GM = window.GM || {});
