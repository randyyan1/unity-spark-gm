(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Leading a practice. The Unity court runs each drill and reports what happened; between drills the players come in
   * and the coach says one thing. While a drill runs the coach takes part: calls plays and coverages, tells a defender
   * how to guard, stands beside one shooter, takes somebody aside. Copies without a court that knows practice run the same drills on paper.
   * The model is src/sim/practiceSim.js. Looks: styles/practice.css.
   */

  const SPEEDS = [1, 2, 4];
  const SHOUTS = [['encourage', 'Encourage'], ['demand', 'Demand more'], ['calm', 'Calm down'], ['praise', 'Praise']];
  const AWAY = ['focus', 'blur'];

  let s = null;

  const el = id => document.getElementById(id);
  const drillOf = i => GM.data.DRILLS[s.practice.drills[i]];
  const last = p => p.name.split(' ').slice(1).join(' ') || p.name;

  // ---- opening and closing -----------------------------------------------------------

  function open() {
    if (s) return;
    const bar = GM.sim.practiceBar(GM.core.getState());
    if (bar) { GM.ui.showToast(bar); return; }
    const practice = GM.sim.openPractice('led');
    s = {
      practice, stage: 'plan', index: 0, news: null, result: null, point: null, said: null, entry: null,
      court: null, loaded: 0, camera: 'coach', calls: false, call: '', trips: 0, advice: null, slip: null, slipped: [], speed: 1, paused: false, heard: '', pace: 0, timer: 0,
      onesLeft: 900, drillTick: 0
    };
    s.squad = Object.fromEntries(practice.groups.flat().map(p => [p.id, p]));
    const host = document.createElement('div');
    host.id = 'practice-view';
    host.innerHTML = '<div id="pv-court"></div><header id="pv-top"></header><aside id="pv-side"></aside><aside id="pv-slip"></aside><div id="pv-talk"></div><footer id="pv-bottom"></footer>';
    document.body.appendChild(host);
    host.addEventListener('click', onClick);
    host.addEventListener('change', onChange);
    window.addEventListener('keydown', onKey);
    AWAY.forEach(kind => window.addEventListener(kind, onAway));
    document.addEventListener('visibilitychange', onAway);
    const url = GM.match.practiceUrl();
    if (url) startCourt(url); else onPaper();
    draw();
  }

  function close() {
    if (!s) return;
    if (s.court) s.court.dispose();
    clearTimeout(s.timer);
    window.removeEventListener('keydown', onKey);
    AWAY.forEach(kind => window.removeEventListener(kind, onAway));
    document.removeEventListener('visibilitychange', onAway);
    el('practice-view').remove();
    s = null;
    GM.ui.renderAll();
  }

  // ---- the court ------------------------------------------------------------------------

  function startCourt(url) {
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem('bm-match-view')) || {}; } catch { /* first run */ }
    s.court = GM.match.createUnityStage({
      host: el('pv-court'),
      url,
      spec: GM.match.createPracticeSpec(s.practice),
      handlers: {
        loading: news => { if (s.loaded < 1) { s.loaded = Math.min(0.99, news.progress); soon(); } },
        practice(news) {
          s.loaded = 1;
          // Builds from before the coach could step in run the drills by themselves.
          s.calls = !!news.calls;
          s.court.send('volume', prefs.sound === false ? 0 : 0.7);
          s.court.send('quality', !prefs.quality || prefs.quality === 'auto' ? 'medium' : prefs.quality);
          s.court.send('camera', s.camera);
          draw();
        },
        // An older court only knows matches, and says so by starting one.
        state: () => { if (s.loaded < 1) onPaper(); },
        failed(news) { console.warn('Practice court:', news.message); onPaper(); },
        drill(news) {
          if (s.stage !== 'drill' || news.index !== s.index) return;
          const before = s.news;
          s.news = news;
          if (s.calls) follow(before, news);
          if (news.done) afterDrill(news); else soon();
        },
        key: k => onKey({ ...k, target: document.body, preventDefault() {} })
      }
    });
    onAway();
  }

  /** No court to show: the drills are worked out instead of played. */
  function onPaper() {
    if (s.court) s.court.dispose();
    s.court = null;
    s.loaded = 1;
    el('practice-view').classList.add('paper');
    if (s.stage === 'drill') onPaperDrill();
    draw();
  }

  /** Without a court the coach makes one call before the drill, where there is one to make. */
  function onPaperDrill(call) {
    const id = s.practice.drills[s.index];
    const { kind } = GM.data.DRILLS[id];
    if (call == null && (kind === 'offense' || kind === 'defense')) { s.stage = 'call'; s.advice = GM.sim.drillAdvice(id, s.practice.groups); return; }
    afterDrill(GM.sim.simulateDrill(id, s.practice.groups, Math.random, call));
  }

  /** Between trips: what the assistant would call next, and who might need a word. */
  function follow(before, news) {
    const id = s.practice.drills[s.index];
    if (!news.reps || news.kind === 'scrimmage' || before && before.reps.length === news.reps.length) return;
    const same = news.reps.slice().reverse().findIndex(r => r.call !== news.told);
    s.trips = same < 0 ? news.reps.length : same;
    if (news.kind !== 'ones') s.advice = GM.sim.drillAdvice(id, s.practice.groups, s.trips > 2 ? news.told : '');
    const slip = news.done ? null : GM.sim.drillSlip(id, news.reps, s.practice.groups);
    s.slip = slip && !s.slipped.includes(slip.playerId) ? slip : null;
  }

  /** The same limits as the match, so the computer stays cool. */
  function onAway() {
    setTimeout(() => {
      if (!s || !s.court) return;
      const pace = document.hidden ? 1 : !document.hasFocus() ? 6 : s.paused ? 8 : 30;
      if (pace !== s.pace) s.court.pace(s.pace = pace);
    }, 50);
  }

  // ---- the practice ------------------------------------------------------------------------

  function fmtClock(sec) {
    const v = Math.max(0, Math.round(sec));
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  }

  function planCallFor(offense) {
    if (/5-Out/i.test(offense)) return 'three';
    if (/Horns/i.test(offense)) return 'post';
    if (/Triangle/i.test(offense)) return 'iso';
    return 'pnr';
  }

  function startDrill() {
    const drill = drillOf(s.index);
    s.stage = 'drill';
    s.news = s.result = s.point = s.said = s.entry = null;
    s.heard = '';
    s.paused = false;
    s.slip = null;
    s.slipped = [];
    s.onesLeft = drill.seconds || 900;
    s.drillTick = Date.now();
    s.advice = s.calls ? GM.sim.drillAdvice(s.practice.drills[s.index], s.practice.groups) : null;
    if (s.court) {
      s.court.send('pause', 0);
      s.court.send('speed', s.speed);
      s.court.send('drill', s.index);
    } else onPaperDrill();
    onAway();
    draw();
  }

  function afterDrill(result) {
    s.result = result;
    s.point = GM.sim.coachingPoint(s.practice.drills[s.index], result, s.practice.groups);
    s.stage = 'talk';
    if (!s.point) mark(null);
    draw();
  }

  function mark(said) {
    s.said = said;
    s.entry = GM.sim.closeDrill(s.practice, s.practice.drills[s.index], s.result, s.point, said);
    s.stage = 'mark';
    if (s.court && s.point) s.court.send('speak', s.point.playerId || '', s.entry.right ? 1 : 0);
    // Kept at once, so closing the game now loses nothing.
    if (s.practice.marks.length === s.practice.drills.length) GM.sim.finishPractice(s.practice);
  }

  function next() {
    if (s.index + 1 < s.practice.drills.length) { s.index += 1; startDrill(); } else { s.stage = 'end'; draw(); }
  }

  function leave() {
    if (s.stage === 'end' || s.practice.marks.length === s.practice.drills.length) { close(); return; }
    const left = s.practice.drills.length - s.practice.marks.length;
    if (!s.practice.marks.length) {
      GM.ui.confirm({ title: 'Leave practice?', note: 'Nothing has been marked yet, so you can still lead or simulate it later today.', yes: 'Leave', no: 'Stay', onYes: close });
      return;
    }
    GM.ui.confirm({
      title: 'Leave practice early?',
      note: `Your staff run the ${left === 1 ? 'last drill' : `last ${left} drills`}. What you have done so far counts.`,
      yes: 'Leave it to them',
      no: 'Stay',
      onYes() { const done = GM.sim.finishPractice(s.practice); close(); GM.ui.showToast(done.message); }
    });
  }

  function shout(kind) {
    const label = SHOUTS.find(x => x[0] === kind)[1];
    s.court.ask('shout', kind).then(r => { if (s) { s.heard = r.message ? `${label}: ${r.message}` : label; draw(); } });
  }

  const COMMANDS = {
    start: startDrill,
    next,
    leave,
    close,
    say: id => { mark(id); draw(); },
    whistle: () => s.court?.send('whistle'),
    skip: () => s.court?.send('skip'),
    pause() { s.paused = !s.paused; s.court?.send('pause', s.paused ? 1 : 0); onAway(); draw(); },
    speed(n) { s.speed = Number(n); s.court?.send('speed', s.speed); draw(); },
    shout,
    // What is called now is said with the next picture of the drill, so the button follows the court.
    tell(what) { if (s.court) s.court.send('tell', what); else { onPaperDrill(what); draw(); } },
    work: id => s.court?.send('work', s.news?.with === id ? '' : id),
    push: how => s.court?.send('push', how),
    slip(how) {
      const right = GM.sim.answerSlip(s.practice, s.slip, how);
      const p = s.squad[s.slip.playerId];
      s.court?.send('teach', p.id, right ? 1 : 0, how);
      s.heard = right ? `${last(p)} got the message.` : how === 'hard' ? `${last(p)} hangs his head.` : `${last(p)} needed it louder.`;
      s.slipped.push(p.id);
      s.slip = null;
      draw();
    }
  };

  function onClick(e) {
    const b = e.target.closest('[data-do]');
    if (b && !b.disabled) COMMANDS[b.dataset.do](b.dataset.value);
  }

  function onChange(e) {
    if (e.target.id !== 'pv-camera') return;
    s.camera = e.target.value;
    s.court.send('camera', s.camera);
  }

  function onKey(e) {
    if (!s || GM.ui.confirmOpen() || /^(SELECT|INPUT)$/.test(e.target?.tagName || '')) return;
    if (e.key === 'Escape') { e.preventDefault(); leave(); } else if (e.key === ' ' && s.stage === 'drill' && s.court && e.target?.tagName !== 'BUTTON') { e.preventDefault(); COMMANDS.pause(); }
  }

  // ---- drawing -------------------------------------------------------------------------------

  function soon() {
    if (s.timer) return;
    s.timer = setTimeout(() => {
      if (!s) return;
      s.timer = 0;
      if (s.stage === 'drill' && !s.paused && drillOf(s.index).kind === 'ones') {
        const now = Date.now();
        const elapsed = s.drillTick ? (now - s.drillTick) / 1000 : 0.2;
        s.drillTick = now;
        s.onesLeft = Math.max(0, s.onesLeft - elapsed * s.speed);
      } else {
        s.drillTick = Date.now();
      }
      draw();
    }, 200);
  }

  const button = (what, label, value = '', kind = 'plain') => `<button class="btn btn-${kind}" data-do="${what}" data-value="${value}"><span>${label}</span></button>`;

  /** Only what changed is replaced, so a button never vanishes under the pointer. */
  function put(id, html) {
    const node = el(id);
    if (node.dataset.now === html) return;
    node.dataset.now = html;
    const next = node.cloneNode(false);
    next.innerHTML = html;
    if (!sync(node, next)) node.innerHTML = html;
  }

  const alike = (a, b) => a.nodeName === b.nodeName && a.childNodes.length === b.childNodes.length && [...a.childNodes].every((child, i) => alike(child, b.childNodes[i]));

  /** New numbers in the same list are written into it: a list built afresh at every shot would lose the click it is under. */
  function sync(node, next) {
    if (!alike(node, next)) return false;
    [...node.childNodes].forEach((child, i) => write(child, next.childNodes[i]));
    return true;
  }

  function write(node, next) {
    if (node.nodeType !== 1) { if (node.data !== next.data) node.data = next.data; return; }
    [...node.attributes].forEach(a => { if (!next.hasAttribute(a.name)) node.removeAttribute(a.name); });
    [...next.attributes].forEach(a => { if (node.getAttribute(a.name) !== a.value) node.setAttribute(a.name, a.value); });
    [...node.childNodes].forEach((child, i) => write(child, next.childNodes[i]));
  }

  function topHtml() {
    const steps = s.practice.drills.map((id, i) => {
      const done = s.practice.marks[i];
      const on = i === s.index && s.stage !== 'plan';
      return `<li class="${on ? 'on' : ''}" ${on ? 'aria-current="step"' : ''}><b>${GM.data.DRILLS[id].label}</b><span>${done ? done.grade : ''}</span></li>`;
    }).join('');
    const cameras = s.court && s.loaded === 1 ? `<select id="pv-camera" class="control" aria-label="Camera">${GM.match.UNITY_CAMERAS.map(([id, label]) => `<option value="${id}" ${id === s.camera ? 'selected' : ''}>${label}</option>`).join('')}</select>` : '';
    return `<h2>Practice</h2><ol>${s.stage === 'end' ? '' : steps}</ol><div>${cameras}${button(s.stage === 'end' ? 'close' : 'leave', s.stage === 'end' ? 'Close' : 'Leave')}</div>`;
  }

  /** The drill as it stands: a headline, split scoreboard for scrimmages, 15:00 clock for 1v1, and coach impact readout. */
  function sideHtml() {
    if (s.stage !== 'drill' || !s.court) return '';
    const n = s.news;
    const coachNote = `<p class="pv-coach-note">Coach impact: <b>+Form, +Vision, +Familiarity</b> when you call plays, coach a player, or teach a slip.</p>`;
    if (!n) return drillOf(s.index).kind === 'ones' ? `<span class="pv-clock-pill">1v1 Clock ${fmtClock(s.onesLeft)}</span>${coachNote}` : coachNote;
    let line = '';
    let rows = [];
    if (n.kind === 'shooting') {
      const shot = Object.entries(n.players);
      const sum = i => shot.reduce((t, [, r]) => t + r[i], 0);
      line = `${sum(0)} of ${sum(1)}`;
      if (s.calls) return `${shootersHtml(line, n)}${coachNote}`;
      rows = shot.map(([id, [made, tried]]) => [id, `${made} of ${tried}`, tried ? made / tried : 0]);
    } else if (n.kind === 'sprints') {
      line = `Run ${Math.min(n.rep, n.of)} of ${n.of}`;
      rows = Object.entries(n.players).map(([id, [good, , best]]) => [id, best < 90 ? `${best.toFixed(1)} s` : '', good * 100 - best]);
    } else if (n.kind === 'ones' && s.calls && s.squad[n.one] && s.squad[n.other]) {
      // Who has the ball next, and what he is good at: what the defender has to be told follows from it.
      const r = GM.core.attributesFor(s.squad[n.one]);
      return `<span class="pv-clock-pill">1v1 Clock ${fmtClock(s.onesLeft)}</span><strong>${last(s.squad[n.one])}</strong><p>${last(s.squad[n.other])} guards him</p><p class="muted" style="font-size:11.5px;margin:2px 0 6px">Pairs hold their side — no full-squad swap</p><ul>${[['Three-point', r.three], ['Speed with ball', r.speedBall], ...(['PF', 'C'].includes(s.squad[n.one].pos) ? [['Post game', r.post]] : [])].map(([label, v]) => `<li><span>${label}</span><b>${Math.round(v)}</b></li>`).join('')}</ul>${coachNote}`;
    } else if (n.kind === 'scrimmage') {
      const unitRows = g => g.filter(p => n.box[p.id]).map(p => `<li><span>${last(p)}</span><b>${n.box[p.id][0]}</b></li>`).join('') || '<li><span>–</span><b>0</b></li>';
      const dark = s.practice.groups[0] || [];
      const white = s.practice.groups[1] || [];
      return `<div class="pv-scrim-board"><div><small>1st Unit (Dark)</small><b>${n.score[0]}</b></div><span>–</span><div><small>2nd Unit (White)</small><b>${n.score[1]}</b></div></div>
        <div class="pv-scrim-cols"><div><h4>Dark</h4><ul>${unitRows(dark)}</ul></div><div><h4>White</h4><ul>${unitRows(white)}</ul></div></div>${coachNote}`;
    } else {
      line = `Trip ${Math.min(n.rep + 1, n.of)} of ${n.of}`;
      rows = (n.floor || []).filter(id => n.box[id]).map(id => [id, `${n.box[id][0]} pts`, n.box[id][0] + n.box[id][4] * 0.1]);
    }
    rows.sort((a, b) => b[2] - a[2]);
    return `<strong>${line}</strong><ul>${rows.slice(0, 8).filter(([id]) => s.squad[id]).map(([id, text]) => `<li><span>${last(s.squad[id])}</span><b>${text}</b></li>`).join('')}</ul>${coachNote}`;
  }

  /** Everybody who shoots. The coach goes to whoever is clicked; the assistants have picked theirs. */
  function shootersHtml(line, n) {
    const by = Object.fromEntries(Object.entries(n.helped || {}).map(([name, id]) => [id, name.split(' ').slice(1).join(' ') || name]));
    const rows = s.practice.groups.flatMap(g => g.slice(0, 6)).map(p => {
      const [made, tried] = n.players[p.id] || [0, 0];
      const on = n.with === p.id;
      return `<li><button class="${on ? 'on' : ''}" aria-pressed="${on}" data-do="work" data-value="${p.id}"><span>${last(p)}</span><i>${on ? 'You' : by[p.id] || ' '}</i><b>${made} of ${tried}</b></button></li>`;
    }).join('');
    return `<strong>${line}</strong><p>Work with (+shot% &amp; +Vision)</p><ul class="pv-shooters">${rows}</ul>`;
  }

  /** Somebody just made a mistake. The next trip takes the chance away. */
  function slipHtml() {
    if (s.stage !== 'drill' || !s.slip) return '';
    const x = s.slip;
    return `<h3>${x.text}</h3><dl>${x.facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl><div>${button('slip', 'Teach him (+Vision)', 'teach')}${button('slip', 'Demand more', 'hard')}</div>`;
  }

  /** The calls for the drill that is on. An assistant's name stands on the one they would make. */
  function callsHtml(kind) {
    if (!s.calls) return '';
    const { DRILL_CALLS } = GM.data;
    const t = GM.core.getUserTeam().tactics;
    const own = t.defense;
    const list = kind === 'defense' ? Object.keys(GM.data.DEFENSE_NEEDS).map(name => [name, name]) : DRILL_CALLS[kind === 'scrimmage' ? 'offense' : kind] || [];
    const now = kind === 'sprints' ? s.news?.push || '' : s.news?.told === 'auto' && kind === 'defense' ? own : s.news?.told;
    const rehearse = ['offense', 'defense', 'scrimmage'].includes(kind)
      ? `<button class="btn btn-plain" data-do="tell" data-value="${kind === 'defense' ? own : planCallFor(t.offense)}" title="Run your active game plan (${kind === 'defense' ? t.defense : t.offense})"><span>Rehearse Plan: ${kind === 'defense' ? t.defense : t.offense}</span></button>`
      : '';
    return rehearse + list.map(([id, label]) => `<button class="btn btn-plain ${id === now ? 'on' : ''}" aria-pressed="${id === now}" data-do="${kind === 'sprints' ? 'push' : 'tell'}" data-value="${id}"><span>${label}</span>${s.advice?.call === id ? `<small>${s.advice.name}</small>` : ''}</button>`).join('');
  }

  function callHtml() {
    const list = GM.sim.drillCalls(s.practice.drills[s.index], s.practice.groups).sort((a, b) => a[1].localeCompare(b[1]));
    return `<h3>What do you call?</h3><div class="pv-options">${list.map(([id, label]) => `<button data-do="tell" data-value="${id}"><b>${label}</b>${s.advice?.call === id ? `<span>${s.advice.name}</span>` : ''}</button>`).join('')}</div>`;
  }

  function planHtml() {
    const { groups } = s.practice;
    const names = g => g.map(last).join(', ');
    const team = GM.core.getUserTeam();
    const t = team.tactics;
    const fam = Math.round(GM.sim.familiarityOf ? GM.sim.familiarityOf(team) : 65);
    const tempo = GM.core.tempoOf ? GM.core.tempoOf(t.pace).label : `${t.pace}`;
    return `
      <p style="font-size:12.5px;color:var(--dim);margin:0 0 8px">Active team plan: <b>${t.offense}</b> / <b>${t.defense}</b> · <b>${tempo}</b> · Familiarity <b>${fam}%</b></p>
      <dl><div><dt>1st Unit (Dark)</dt><dd>${names(groups[0])}</dd></div><div><dt>2nd Unit (White)</dt><dd>${names(groups[1])}</dd></div></dl>
      ${s.court ? '' : '<p>No 3D court in this version yet.</p>'}
      <footer>${button('start', 'Start Practice', '', 'go')}</footer>`;
  }

  function talkHtml() {
    const p = s.point;
    return `
      <h3>${p.text}</h3>
      ${p.facts.length ? `<dl class="pv-facts">${p.facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>` : ''}
      <div class="pv-options">${p.options.map(([id, label]) => `<button data-do="say" data-value="${id}"><b>${label}</b></button>`).join('')}</div>`;
  }

  function markHtml() {
    const m = s.entry;
    const right = s.point?.options.find(o => o[0] === s.point.right);
    const more = s.index + 1 < s.practice.drills.length;
    return `
      <div class="pv-mark"><b>${m.grade}</b><p>${!s.point ? m.line : m.right ? `<b class="good">Right.</b> ${s.point.why}` : `<b class="warn">Better: ${right[1].replace(/\.$/, '')}.</b> ${s.point.why}`}${m.calls ? `<br>${m.calls}` : ''}</p></div>
      <footer>${button('next', more ? 'Next drill' : 'Done', '', 'go')}</footer>`;
  }

  function endHtml() {
    const done = GM.core.getState().practice;
    return `
      <div class="pv-mark"><b>${done.grade}</b><h3>${GM.sim.effectText(done)}</h3></div>
      ${done.applied ? `<p class="pv-coach-note">Applied on court: <b>+${done.applied.fam} Familiarity</b> · <b>${done.applied.formCount} players boosted in Form/Vision</b></p>` : ''}
      ${GM.ui.practiceMarks(done)}
      <footer>${button('close', 'Finish', '', 'go')}</footer>`;
  }

  /** Whether anything has been counted yet. Before that there is nothing to stop, and nothing to grade. */
  function begun() {
    const n = s.news;
    if (!n) return false;
    return !!(n.reps?.length || Object.values(n.players || {}).some(r => r[1]) || Object.values(n.box || {}).some(b => b[2]));
  }

  function bottomHtml() {
    if (s.stage !== 'drill' || !s.court) return '';
    const live = !['shooting', 'sprints'].includes(drillOf(s.index).kind);
    return `
      <div>${begun() ? button('whistle', 'Blow the whistle') : ''}${button('skip', 'Skip to the end')}</div>
      <div class="pv-calls">${callsHtml(drillOf(s.index).kind)}</div>
      <div>${live && (!s.calls || drillOf(s.index).kind === 'scrimmage') ? SHOUTS.map(([id, label]) => button('shout', label, id)).join('') : ''}</div>
      <div>${button('pause', s.paused ? 'Play on' : 'Pause')}${SPEEDS.map(n => `<button class="btn btn-plain ${n === s.speed ? 'on' : ''}" aria-pressed="${n === s.speed}" data-do="speed" data-value="${n}"><span>${n}x</span></button>`).join('')}</div>
      <p role="status">${s.heard}</p>`;
  }

  function draw() {
    if (!s) return;
    const waiting = s.loaded < 1;
    const talk = waiting ? `<h3>Opening the practice court</h3><div class="loadbar-track"><i style="width:${Math.round(s.loaded * 100)}%"></i></div>`
      : { plan: planHtml, call: callHtml, talk: talkHtml, mark: markHtml, end: endHtml }[s.stage]?.() || '';
    put('pv-top', topHtml());
    put('pv-side', sideHtml());
    put('pv-slip', slipHtml());
    put('pv-bottom', bottomHtml());
    if (el('pv-talk').dataset.now === talk) return;
    put('pv-talk', talk);
    if (!waiting) el('pv-talk').querySelector('footer .btn-go')?.focus({ preventScroll: true });
  }

  // ---- on the training screen -----------------------------------------------------------------------

  /** The drills of a practice that has been held, with their marks. */
  function practiceMarks(done) {
    return `<ul class="practice-marks">${done.marks.map(m => `<li><b>${m.grade}</b><span>${GM.data.DRILLS[m.id].label}</span></li>`).join('')}</ul>`;
  }

  /** Today's work, at the top of Training: practice and film, each one led or simulated. */
  function todayCard(state) {
    const { card, select, button: kitButton } = GM.ui;
    if (state.phaseIndex === 6 || state.job?.status === 'fired') return card('Today', GM.ui.empty(GM.sim.practiceBar(state)));
    const row = (name, what, end) => `<div class="today-row"><b>${name}</b><div>${what}</div>${end}</div>`;
    const buttons = (lead, simulate, off) => `<div class="tools">${kitButton('Lead', lead, 'primary', off)}${kitButton('Simulate', simulate, 'plain', off)}</div>`;
    const grade = x => `<strong>${x.grade}</strong>`;

    const plan = GM.sim.practicePlan(state);
    const done = GM.sim.practiceDone(state);
    const sessions = plan.sessions.map((id, slot) => GM.ui.sessionButton(id, `GM.actions.pickDaySession(${state.dayOfYear + 1}, ${slot})`, `Session ${slot + 1} of the next practice`)).join('');
    const paces = select(Object.entries(GM.data.PRACTICE_PACE).map(([id, x]) => [id, `${x.label} pace`]), plan.pace, 'GM.actions.setPracticePace(this.value)', 'aria-label="Pace"');
    const film = GM.sim.filmDone(state);
    const rival = GM.sim.nextRival(state);
    return card('Today', `
      ${done ? row('Practice', GM.sim.effectText(done), grade(done)) : row('Practice', `<div class="today-pick">${sessions}${paces}</div>`, buttons('GM.actions.leadPractice()', 'GM.actions.simulatePractice()', !!GM.sim.practiceBar(state)))}
      ${film ? row('Film', GM.core.nickname(GM.core.getTeam(film.rivalId)), grade(film)) : rival ? row('Film', GM.core.nickname(rival), buttons('GM.actions.leadFilm()', 'GM.actions.simulateFilm()')) : ''}`);
  }

  // ---- buttons ----------------------------------------------------------------------------------------

  function setPracticePace(pace) {
    if (!GM.data.PRACTICE_PACE[pace]) return;
    GM.sim.setPracticePlan({ pace });
    GM.ui.renderAll();
  }

  function simulatePractice() {
    const result = GM.sim.simulatePractice();
    GM.ui.renderAll();
    GM.ui.showToast(result.message);
    return result;
  }

  Object.assign(GM.ui, { todayCard, practiceMarks, practiceView: { open, close, command: (name, value) => COMMANDS[name](value), stage: () => s && s.stage } });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { leadPractice: open, simulatePractice, setPracticePace });
})(window.GM = window.GM || {});
