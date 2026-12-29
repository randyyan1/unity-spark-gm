(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // The day being processed, as in FM. The day itself is already played and saved when this opens,
  // so skipping it, or closing the game halfway, never loses or repeats anything.

  const TILE = 108;
  const BEFORE = 3;
  const AFTER = 6;

  /** What is on screen, or null: the timers still to run and what to do at the end. */
  let live = null;

  function root() {
    let el = document.getElementById('day-screen');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'day-screen';
    el.className = 'hidden';
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (live && (live.stop ? e.target.closest('button') : true)) close();
    });
    return el;
  }

  window.addEventListener('keydown', e => {
    if (!live) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    // The key that confirmed the day must not also skip it.
    if (e.repeat || Date.now() - live.since < 350 || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
    if (!live.stop || ['Escape', 'Enter', ' '].includes(e.key)) close();
  }, true);

  function show(html, done, stop) {
    if (live) close();
    const el = root();
    live = { timers: [], done, stop, since: Date.now() };
    el.innerHTML = html;
    el.classList.remove('hidden');
    document.activeElement?.blur();
    return el;
  }

  const later = (ms, fn) => live.timers.push(setTimeout(fn, ms));

  function close() {
    if (!live) return;
    const { timers, done, stop } = live;
    timers.forEach(clearTimeout);
    live = null;
    root().className = 'hidden';
    root().innerHTML = '';
    if (stop) stop();
    if (done) done();
  }

  // ---- parts ----------------------------------------------------------------

  /** Your games as a strip that moves on by one. Early in the season it starts at the first game and the mark moves instead. */
  function strip(state, moved) {
    const games = GM.sim.userGames(state);
    if (!games.length) return '';
    const next = games.findIndex(g => !g.played);
    const today = next < 0 ? games.length - 1 : moved ? Math.max(0, next - 1) : next;
    const first = Math.max(0, today - BEFORE);
    const tiles = games.slice(first, first + BEFORE + AFTER + 1).map((g, i) => {
      const home = g.homeId === state.userTeamId;
      const opp = GM.core.getTeam(home ? g.awayId : g.homeId);
      const [us, them] = home ? [g.hScore, g.aScore] : [g.aScore, g.hScore];
      // While a day is running, a click anywhere moves on instead.
      const open = g.book && !live;
      const mark = g.played ? `${us > them ? 'Won' : 'Lost'} ${us}-${them}` : home ? 'Home' : 'Away';
      return `<li class="${first + i === today ? 'today' : ''} ${g.played ? (us > them ? 'won' : 'lost') : ''}" style="${GM.ui.clubVars(opp.id)}">${open ? `<button onclick="GM.actions.openBoxScore(${g.day})" aria-label="Box score, game ${g.no}">` : ''}<small>Game ${g.no}</small><b>${home ? 'vs' : 'at'} ${opp.short}</b><span>${mark}</span>${open ? '</button>' : ''}</li>`;
    }).join('');
    return `<ol class="day-strip ${first ? 'rolling' : ''} ${first && moved ? 'moved' : ''}" style="--tile:${TILE}px">${tiles}</ol>`;
  }

  const teamRating = teamId => GM.core.avg([...GM.core.getTeamPlayers(teamId, 'NBA').map(p => p.overall), ...Array(8).fill(70)].sort((a, b) => b - a).slice(0, 8));

  function side(state, teamId, score, ahead, cls) {
    const team = GM.core.getTeam(teamId);
    const star = GM.core.getTeamPlayers(teamId, 'NBA').filter(p => !p.injury).sort((a, b) => b.overall - a.overall)[0];
    return `<div class="duel-side ${cls} ${ahead ? 'ahead' : ''}" style="${GM.ui.clubVars(teamId)}">
      <span class="duel-ghost" aria-hidden="true">${team.short}</span>
      ${star ? `<span class="duel-star">${GM.ui.portrait(star)}</span>` : ''}
      <div><h3>${team.name.split(' ').pop()}</h3><small>${team.name.split(' ').slice(0, -1).join(' ')}</small><div class="duel-rating" title="Team rating (top 8 rotation)"><span>OVR</span>${GM.ui.ovr(Math.round(teamRating(teamId)))}</div></div>
      <b class="duel-score">${score ?? ''}</b>
    </div>`;
  }

  /** Your game, with your club on the left as on the Home screen. */
  function duel(state, match) {
    if (!match) return '<div class="duel idle"><h3>You have no game today</h3><p>The rest of the league plays on.</p></div>';
    const home = match.homeId === state.userTeamId;
    const [us, them] = home ? [match.hScore, match.aScore] : [match.aScore, match.hScore];
    const series = match.series || (state.phaseIndex >= 4 && state.playoffs
      ? GM.sim.playoffRoundsSoFar(state.playoffs).flatMap(r => r.series).find(s => !s.playIn && [s.a, s.b].includes(match.homeId) && [s.a, s.b].includes(match.awayId))
      : null);
    const activeSeries = series && !series.playIn ? series : null;
    const ourWins = activeSeries ? (activeSeries.a === state.userTeamId ? activeSeries.aw : activeSeries.bw) : 0;
    const oppWins = activeSeries ? (activeSeries.a === state.userTeamId ? activeSeries.bw : activeSeries.aw) : 0;
    const badge = activeSeries
      ? `<div class="duel-series-badge" aria-label="Playoff series score"><small>Series</small><span><b>${ourWins}</b><i>–</i><b>${oppWins}</b></span></div>`
      : '';
    const games = activeSeries && match.hScore == null && (activeSeries.games || []).length
      ? `<div class="duel-series-games">${activeSeries.games.map((g, i) => {
        const [gUs, gThem] = g.homeId === state.userTeamId ? [g.hScore, g.aScore] : [g.aScore, g.hScore];
        const won = gUs > gThem;
        const text = `G${i + 1} ${won ? 'W' : 'L'} ${gUs}-${gThem}`;
        return g.book && g.day != null
          ? `<button class="mu-game ${won ? 'won' : 'lost'}" onclick="GM.actions.openBoxScore(${g.day})">${text}</button>`
          : `<span class="mu-game ${won ? 'won' : 'lost'}">${text}</span>`;
      }).join('')}</div>`
      : '';
    return `<div class="duel">${side(state, state.userTeamId, us, us > them, 'left')}${side(state, home ? match.awayId : match.homeId, them, them > us, 'right')}${badge}</div>${games}`;
  }

  function scores(results) {
    return `<ul class="day-scores ${results.length > 7 ? 'many' : ''}">${results.map(g => {
      const line = (id, pts, won) => `<span class="${won ? 'won' : ''}">${GM.ui.crest(id)}<b>${pts}</b></span>`;
      return `<li>${line(g.awayId, g.aScore, g.aScore > g.hScore)}<i>at</i>${line(g.homeId, g.hScore, g.hScore > g.aScore)}</li>`;
    }).join('')}</ul>`;
  }

  const facts = lines => `<dl class="day-lines">${lines.map(([label, text]) => `<div><dt>${label}</dt><dd>${text}</dd></div>`).join('')}</dl>`;

  function frame(title, note, stripHtml, left, right, below, bar) {
    return `<div class="day-in">
      <header class="day-head"><div class="day-title"><h2>${title}</h2><p>${note}</p></div>${stripHtml}</header>
      <div class="day-body"><section class="day-left">${left}</section><section class="day-right">${right}</section>${below ? `<section class="day-league">${below}</section>` : ''}</div>
      ${bar}
    </div>`;
  }

  const seasonNote = state => `${GM.core.seasonName()}, ${GM.data.PHASES[state.phaseIndex].toLowerCase()}`;

  // ---- one day --------------------------------------------------------------

  /** Shows one processed day in steps: the work in the morning, your game, the other games, then the evening. */
  function playDay(report, done) {
    const state = GM.core.getState();
    const { newSeason, match, results } = report;
    const el = show(frame(
      newSeason ? GM.core.seasonName() : `Day ${report.day}`,
      newSeason ? 'A new season' : seasonNote(state),
      strip(state, !!match),
      newSeason
        ? `${duel(state, GM.sim.nextUserMatch(state))}<p class="day-note">Contracts are settled, everyone is a year older and the schedule is out. This is your opening night.</p>`
        : `${duel(state, match)}${match && report.matchNote ? `<p class="day-note">${report.matchNote}</p>` : ''}`,
      facts(report.lines),
      results.length ? `<h4>Around the league</h4>${scores(results)}` : '',
      GM.ui.loadBar(newSeason ? 'Closing the books on last season' : 'Morning practice', 4)
    ), done);

    const reveal = (list, from, gap) => [...list].forEach((item, i) => later(from + i * gap, () => item.classList.add('in')));
    const step = (ms, text, percent, then) => later(ms, () => {
      GM.ui.setLoadBar(el, text, percent);
      if (then) then();
    });
    const lines = el.querySelectorAll('.day-lines > div');
    // Nothing on the screen gives the score away before the games are played.
    if (match) el.classList.add('waiting');

    if (newSeason) {
      reveal(lines, 350, 330);
      step(60, '', 22);
      step(900, 'Drawing up the new schedule', 62);
      step(1700, 'Opening the arenas', 92);
      step(2300, 'The new season is here', 100);
      later(2900, close);
      return;
    }
    reveal([...lines].slice(0, 3), 200, 230);
    step(60, '', 20);
    step(600, 'Scouts are sending in their notes', 36);
    step(1000, match || results.length ? 'Games are being played' : 'A quiet day around the league', 64);
    step(1500, 'Results are coming in', 82, () => {
      el.classList.remove('waiting');
    });
    reveal(el.querySelectorAll('.day-scores li'), 1620, results.length > 7 ? 45 : 110);
    reveal([...lines].slice(3), 2050, 180);
    step(2300, `Day ${report.day} is done`, 100);
    later(3000, close);
  }

  // ---- several days ---------------------------------------------------------

  /**
   * Plays a run of days (see GM.sim.startAdvance) while you watch them go by. You can stop at any day.
   * `done` runs once the run ends or is stopped.
   */
  let simPaceMs = 3500;

  function setSimPace(ms) {
    simPaceMs = Number(ms) || 3500;
    const state = GM.core.getState && GM.core.getState();
    if (state?.ui) state.ui.simPaceMs = simPaceMs;
  }

  function playDays(run, total, done) {
    const saved = GM.core.getState?.()?.ui?.simPaceMs;
    if (saved) simPaceMs = Number(saved);
    const getPace = () => (run.holiday ? Math.min(simPaceMs, 600) : simPaceMs);
    const form = [];
    const news = [];
    let latest = null;
    let stopped = false;
    const paceOpts = [[3500, '3.5s/day'], [5000, '5s/day'], [8000, '8s/day'], [350, 'Fast']]
      .map(([ms, lbl]) => `<option value="${ms}" ${simPaceMs === ms ? 'selected' : ''}>${lbl}</option>`).join('');
    const controls = `<div class="day-pace-bar"><label>Pace <select onchange="GM.ui.setSimPace(this.value)">${paceOpts}</select></label><button class="btn btn-plain" onclick="GM.ui.skipDay(); GM.actions.setNav('inbox')"><span>Open Inbox</span></button><button class="btn btn-plain"><span>Stop here</span></button></div>`;
    const el = show(frame('', '', '<div class="day-strip-box"></div>', '<div class="day-game"></div><div class="day-form"></div>', '<h4>Incoming Mail &amp; News</h4><ul class="day-news"></ul>', '',
      GM.ui.loadBar(run.holiday ? 'Your staff are in charge' : 'Days are passing', 0, controls)), done, () => { stopped = true; });
    el.style.setProperty('--slide', '380ms');
    const put = (sel, html) => { el.querySelector(sel).innerHTML = html; };

    const next = () => {
      if (stopped) return;
      const state = GM.core.getState();
      const began = performance.now();
      const before = GM.sim.dayBefore(state);
      GM.sim.advanceStep(run);
      const report = GM.sim.dayReport(state, before);
      if (report.match) {
        latest = report.match;
        form.push(report.won);
      }
      news.unshift(...report.news.map(n => ({ ...n, day: report.day })));
      news.length = Math.min(news.length, 9);
      const wins = form.filter(Boolean).length;
      put('.day-title', `<h2>Day ${report.day}</h2><p>${seasonNote(state)}</p>`);
      put('.day-strip-box', strip(state, !!report.match));
      put('.day-game', latest ? duel(state, latest) : duel(state, null));
      put('.day-form', form.length ? `<h4>Won ${wins}, lost ${form.length - wins} on this run</h4><div class="day-pips">${form.slice(-40).map(w => `<i class="${w ? 'won' : 'lost'}"></i>`).join('')}</div>` : '');
      put('.day-news', news.map(n => `<li class="in"><small>Day ${n.day}, ${n.kind.toLowerCase()}</small><span>${n.title}</span></li>`).join('') || '<li class="in"><span>Nothing to report yet.</span></li>');
      GM.ui.setLoadBar(el, run.done ? GM.sim.advanceNote(run) : '', run.done ? 100 : Math.min(97, (run.days / total) * 100));
      if (run.done) later(900, close);
      else later(Math.max(80, getPace() - (performance.now() - began)), next);
    };
    next();
  }

  Object.assign(GM.ui, { dayStrip: strip, dayDuel: duel, playDay, playDays, setSimPace, skipDay: close, dayScreenOpen: () => !!live });
})(window.GM = window.GM || {});
