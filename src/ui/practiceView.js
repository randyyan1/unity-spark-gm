(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Leading a practice. The Unity court runs each drill and reports what happened; between drills the players come in
   * and the coach says one thing. Copies without a court that knows practice run the same drills on paper.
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
      court: null, loaded: 0, camera: 'coach', speed: 1, paused: false, heard: '', pace: 0, timer: 0
    };
    s.squad = Object.fromEntries(practice.groups.flat().map(p => [p.id, p]));
    const host = document.createElement('div');
    host.id = 'practice-view';
    host.innerHTML = '<div id="pv-court"></div><header id="pv-top"></header><aside id="pv-side"></aside><div id="pv-talk"></div><footer id="pv-bottom"></footer>';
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
        practice() {
          s.loaded = 1;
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
          s.news = news;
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
    if (s.stage === 'drill') afterDrill(GM.sim.simulateDrill(s.practice.drills[s.index], s.practice.groups));
    draw();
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

  function startDrill() {
    s.stage = 'drill';
    s.news = s.result = s.point = s.said = s.entry = null;
    s.heard = '';
    s.paused = false;
    if (s.court) {
      s.court.send('pause', 0);
      s.court.send('speed', s.speed);
      s.court.send('drill', s.index);
    } else afterDrill(GM.sim.simulateDrill(s.practice.drills[s.index], s.practice.groups));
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
    shout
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
    s.timer = setTimeout(() => { if (s) { s.timer = 0; draw(); } }, 200);
  }

  const button = (what, label, value = '', kind = 'plain') => `<button class="btn btn-${kind}" data-do="${what}" data-value="${value}"><span>${label}</span></button>`;

  /** Only what changed is replaced, so a button never vanishes under the pointer. */
  function put(id, html) {
    const node = el(id);
    if (node.dataset.now === html) return;
    node.dataset.now = html;
    node.innerHTML = html;
  }

  function topHtml() {
    const steps = s.practice.drills.map((id, i) => {
      const done = s.practice.marks[i];
      const on = i === s.index && s.stage !== 'plan' && s.stage !== 'end';
      return `<li class="${on ? 'on' : ''}" ${on ? 'aria-current="step"' : ''}><b>${GM.data.DRILLS[id].label}</b><span>${done ? done.grade : on ? 'Now' : ''}</span></li>`;
    }).join('');
    const cameras = s.court && s.loaded === 1 ? `<select id="pv-camera" class="control" aria-label="Camera">${GM.match.UNITY_CAMERAS.map(([id, label]) => `<option value="${id}" ${id === s.camera ? 'selected' : ''}>${label}</option>`).join('')}</select>` : '';
    return `<h2>Practice</h2><ol>${steps}</ol><div>${cameras}${button(s.stage === 'end' ? 'close' : 'leave', s.stage === 'end' ? 'Close' : 'Leave')}</div>`;
  }

  /** The drill as it stands: a headline and who is doing what. */
  function sideHtml() {
    if (s.stage !== 'drill' || !s.court) return '';
    const n = s.news;
    const drill = drillOf(s.index);
    if (!n) return `<h3>${drill.label}</h3><p>${drill.note}</p>`;
    let line = '';
    let rows = [];
    if (n.kind === 'shooting') {
      const shot = Object.entries(n.players);
      const sum = i => shot.reduce((t, [, r]) => t + r[i], 0);
      line = `${sum(0)} of ${sum(1)}`;
      rows = shot.map(([id, [made, tried]]) => [id, `${made} of ${tried}`, tried ? made / tried : 0]);
    } else if (n.kind === 'sprints') {
      line = `Run ${Math.min(n.rep, n.of)} of ${n.of}`;
      rows = Object.entries(n.players).map(([id, [good, , best]]) => [id, best < 90 ? `${best.toFixed(1)} s` : '', good * 100 - best]);
    } else {
      line = n.kind === 'scrimmage' ? `${n.score[0]}-${n.score[1]}` : `Trip ${Math.min(n.rep + 1, n.of)} of ${n.of}`;
      rows = (n.floor || []).filter(id => n.box[id]).map(id => [id, `${n.box[id][0]} pts`, n.box[id][0] + n.box[id][4] * 0.1]);
    }
    rows.sort((a, b) => b[2] - a[2]);
    return `<h3>${drill.label}</h3><strong>${line}</strong><ul>${rows.slice(0, 8).filter(([id]) => s.squad[id]).map(([id, text]) => `<li><span>${last(s.squad[id])}</span><b>${text}</b></li>`).join('')}</ul>`;
  }

  function planHtml() {
    const { drills, groups, pace } = s.practice;
    const names = g => g.map(last).join(', ');
    return `
      <h3>Today: ${drills.length === 1 ? 'one drill' : `${drills.length} drills`}</h3>
      <ol class="pv-plan">${drills.map(id => `<li><b>${GM.data.DRILLS[id].label}</b><span>${GM.data.DRILLS[id].note}</span></li>`).join('')}</ol>
      <dl><div><dt>First group</dt><dd>${names(groups[0])}</dd></div><div><dt>Second group</dt><dd>${names(groups[1])}</dd></div><div><dt>Pace</dt><dd>${GM.data.PRACTICE_PACE[pace].label}</dd></div></dl>
      ${s.court ? '' : '<p>This copy of the game has no practice court yet, so the drills are worked out without a picture.</p>'}
      <footer>${button('start', `Start with ${drillOf(0).label.toLowerCase()}`, '', 'go')}</footer>`;
  }

  function talkHtml() {
    const p = s.point;
    return `
      <p>${drillOf(s.index).label}: ${GM.sim.judgeDrill(s.practice.drills[s.index], s.result, s.practice.groups).line}</p>
      <h3>${p.text}</h3>
      <dl class="pv-facts">${p.facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      <div class="pv-options">${p.options.map(([id, label, hint]) => `<button data-do="say" data-value="${id}"><b>${label}</b><span>${hint}</span></button>`).join('')}</div>`;
  }

  function markHtml() {
    const m = s.entry;
    const right = s.point?.options.find(o => o[0] === s.point.right);
    const more = s.index + 1 < s.practice.drills.length;
    return `
      <div class="pv-mark"><b>${m.grade}</b><div><h3>${drillOf(s.index).label}</h3><p>${m.line}</p></div></div>
      ${s.point ? `<p>${m.right ? '<b class="good">That was the right word.</b>' : `<b class="warn">Not what they needed.</b> Better: ${right[1].replace(/\.$/, '')}.`} ${s.point.why}</p>` : ''}
      ${m.top.length ? `<p>Best: ${GM.core.listOf(m.top.map(id => s.squad[id].name))}.</p>` : ''}
      <footer>${button('next', more ? `Next: ${drillOf(s.index + 1).label.toLowerCase()}` : 'See how it went', '', 'go')}</footer>`;
  }

  function endHtml() {
    const done = GM.core.getState().practice;
    return `
      <div class="pv-mark"><b>${done.grade}</b><div><h3>Practice over</h3><p>Training on your next day counts ${GM.sim.effectText(done)}.</p></div></div>
      ${GM.ui.practiceMarks(done)}
      <footer>${button('close', 'Finish', '', 'go')}</footer>`;
  }

  function bottomHtml() {
    if (s.stage !== 'drill' || !s.court) return '';
    const live = !['shooting', 'sprints'].includes(drillOf(s.index).kind);
    return `
      <div>${button('whistle', 'Blow the whistle')}${button('skip', 'Skip to the end')}</div>
      <div>${live ? SHOUTS.map(([id, label]) => button('shout', label, id)).join('') : ''}</div>
      <div>${button('pause', s.paused ? 'Play on' : 'Pause')}${SPEEDS.map(n => `<button class="btn btn-plain ${n === s.speed ? 'on' : ''}" aria-pressed="${n === s.speed}" data-do="speed" data-value="${n}"><span>${n}x</span></button>`).join('')}</div>
      <p role="status">${s.heard}</p>`;
  }

  function draw() {
    if (!s) return;
    const waiting = s.loaded < 1;
    const talk = waiting ? `<h3>Opening the practice court</h3><div class="loadbar-track"><i style="width:${Math.round(s.loaded * 100)}%"></i></div>`
      : { plan: planHtml, talk: talkHtml, mark: markHtml, end: endHtml }[s.stage]?.() || '';
    put('pv-top', topHtml());
    put('pv-side', sideHtml());
    put('pv-bottom', bottomHtml());
    if (el('pv-talk').dataset.now === talk) return;
    put('pv-talk', talk);
    if (!waiting) el('pv-talk').querySelector('footer .btn-go')?.focus({ preventScroll: true });
  }

  // ---- on the training screen -----------------------------------------------------------------------

  /** The drills of a practice that has been held, with their marks. */
  function practiceMarks(done) {
    return `<ul class="practice-marks">${done.marks.map(m => `<li><b>${m.grade}</b><span>${GM.data.DRILLS[m.id].label}</span><small>${m.line}${m.staff ? ' Taken by your staff.' : ''}</small></li>`).join('')}</ul>`;
  }

  /** Next practice, at the top of Training: what it works on, and whether you lead it or simulate it. */
  function practiceCard(state) {
    const { card, select, tabBar, button: kitButton } = GM.ui;
    const done = GM.sim.practiceDone(state);
    if (done) {
      return card('Practice', `
        <p>${done.how === 'led' ? 'You led practice' : 'Your staff ran practice'}. Training on your next day counts <b>${GM.sim.effectText(done)}</b>.</p>
        ${practiceMarks(done)}`, `<span>Grade <b>${done.grade}</b></span>`);
    }
    const { TRAINING_SESSIONS, PRACTICE_PACE, DRILLS } = GM.data;
    const plan = GM.sim.practicePlan(state);
    const bar = GM.sim.practiceBar(state);
    const options = Object.entries(TRAINING_SESSIONS).map(([id, x]) => [id, x.label]);
    const off = state.phaseIndex === 6 || state.job?.status === 'fired';
    if (off) return card('Practice', GM.ui.empty(bar));
    return card('Next practice', `
      <div class="practice">
        <div class="practice-plan">
          <div class="practice-sessions">${plan.sessions.map((id, slot) => select(options, id, `GM.actions.setPracticeSession(${slot}, this.value)`, `aria-label="Session ${slot + 1} of the next practice"`)).join('')}</div>
          ${tabBar(plan.pace, Object.entries(PRACTICE_PACE).map(([id, x]) => [id, x.label]), id => `GM.actions.setPracticePace('${id}')`)}
          <p class="note">${PRACTICE_PACE[plan.pace].note}. Changes here are for this practice only.</p>
        </div>
        ${plan.drills.length ? `<ol class="practice-drills">${plan.drills.map(id => `<li><b>${DRILLS[id].label}</b><span>${DRILLS[id].note}</span></li>`).join('')}</ol>` : `<p class="note">${bar}</p>`}
        <div class="practice-go">${kitButton('Lead practice', 'GM.actions.leadPractice()', 'primary', !!bar)}${kitButton('Simulate practice', 'GM.actions.simulatePractice()', 'plain', !!bar)}
          <p class="note">Do neither, and your staff follow the weekly schedule.</p></div>
      </div>`);
  }

  // ---- buttons ----------------------------------------------------------------------------------------

  function setPracticeSession(slot, id) {
    if (!GM.data.TRAINING_SESSIONS[id]) return;
    const { sessions } = GM.sim.practicePlan(GM.core.getState());
    GM.sim.setPracticePlan({ sessions: sessions.map((x, i) => (i === Number(slot) ? id : x)) });
    GM.ui.renderAll();
  }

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

  Object.assign(GM.ui, { practiceCard, practiceMarks, practiceView: { open, close, command: (name, value) => COMMANDS[name](value), stage: () => s && s.stage } });
  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { leadPractice: open, simulatePractice, setPracticeSession, setPracticePace });
})(window.GM = window.GM || {});
