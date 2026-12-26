(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  // Where the five stand in each set, guard to center, as percentages of the half court (hoop at the top).
  const SHAPES = {
    '5-Out Pace': [[50, 78], [15, 58], [85, 58], [9, 20], [91, 20]],
    'Motion 2K': [[34, 76], [68, 74], [10, 46], [90, 42], [60, 34]],
    'Horns Flare': [[50, 82], [9, 20], [91, 20], [32, 50], [68, 50]],
    'Triangle Split': [[9, 20], [15, 58], [58, 76], [80, 46], [32, 32]],
    'Pick & Roll Spread': [[60, 78], [9, 20], [91, 20], [87, 58], [42, 62]],
    'Drop Coverage': [[50, 70], [20, 50], [80, 50], [30, 28], [56, 32]],
    'Switch Everything': [[50, 74], [19, 58], [81, 58], [15, 24], [85, 24]],
    'Ice Side P&R': [[70, 66], [87, 44], [24, 50], [38, 26], [62, 30]],
    '2-3 Zone': [[33, 64], [67, 64], [13, 32], [87, 32], [50, 26]],
    'Full-Court Press': [[26, 84], [74, 84], [50, 64], [28, 40], [62, 28]]
  };

  /** Half court floor. Units are tenths of a foot: 500 wide, 430 deep. */
  function floor() {
    const planks = Array.from({ length: 24 }, (_, i) => `<path d="M${i * 21} 0V430"/>`).join('');
    return `<svg viewBox="0 0 500 430" class="floor" aria-hidden="true">
      <rect width="500" height="430" fill="#8a7966"/><g stroke="#7a6a58" stroke-width="1" opacity=".55">${planks}</g>
      <rect x="170" y="0" width="160" height="190" fill="color-mix(in oklab, var(--club) 45%, #4a4640)"/>
      <g fill="none" stroke="#e4e0d9" stroke-width="2.4"><path d="M2 0H498"/><rect x="170" y="0" width="160" height="190"/><circle cx="250" cy="190" r="60"/><path d="M30 0V140A237 237 0 0 0 470 140V0"/><path d="M210 40V52A40 40 0 0 0 290 52V40"/><path d="M190 430A60 60 0 0 1 310 430"/></g>
      <path d="M220 40H280" stroke="#e4e0d9" stroke-width="5"/><circle cx="250" cy="52" r="8" fill="none" stroke="#c98a63" stroke-width="4"/>
    </svg>`;
  }

  const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];

  function board(team, starters, side) {
    const { ovr, portrait } = GM.ui;
    const spots = SHAPES[team.tactics[side]] || SHAPES['5-Out Pace'];
    const five = [...starters].sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos));
    return `<div class="board">${floor()}${five.map((p, i) => `
      <button class="token" style="left:clamp(80px, ${spots[i][0]}%, calc(100% - 80px));top:${spots[i][1]}%" onclick="GM.actions.openPlayerModal('${p.id}')">
        <span class="token-face">${portrait(p)}</span><span class="token-name"><span>${p.name.split(' ').slice(1).join(' ') || p.name}</span> <small>${GM.core.formatHeight(p.heightCm).split(' ')[0]}</small> ${ovr(p.overall)}</span>
      </button>`).join('')}</div>`;
  }

  /** Average height of the likely five, ours against the next opponent's. */
  function heightLine(state, starters) {
    const { avg, formatHeight, getTeam } = GM.core;
    const mean = list => formatHeight(Math.round(avg(list.map(p => p.heightCm))));
    const next = GM.sim.nextUserMatch(state);
    const opp = next && getTeam(next.homeId === state.userTeamId ? next.awayId : next.homeId);
    return `Projected starting five. Average height ${mean(starters)}${opp ? `, against ${mean(startersOf(opp))} for ${opp.name}` : ''}.`;
  }

  function startersOf(team) {
    const { players, minutesById } = GM.sim.selectRotation(team);
    return [...players].sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0)).slice(0, 5);
  }

  /** A few choices as one strip, with the chosen one lit. */
  function choice(label, options, current, call) {
    return `<div class="choice"><span>${label}</span><div>${options.map(o => `<button class="${o === current ? 'on' : ''}" aria-pressed="${o === current}" onclick="${call(o)}">${o}</button>`).join('')}</div></div>`;
  }

  function planTab(state, team) {
    const { OFFENSE_SETS, DEF_SHELLS, CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    const { card, field, select, meter, tabBar, table, ovr, attr, playerCell } = GM.ui;
    const { formatHeight } = GM.core;
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const starters = startersOf(team);
    const plan = team.tactics.matchPlan || GM.core.defaultMatchPlan();
    const rotation = (team.tactics.rotation && team.tactics.rotation.length)
      ? team.tactics.rotation
      : roster.map((p, idx) => ({ playerId: p.id, minutes: idx < 5 ? 32 : idx < 9 ? 20 : 0 }));
    const total = rotation.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
    const side = state.ui.boardSide === 'defense' ? 'defense' : 'offense';
    // A set the squad has never run starts at 25%, the same as in training.
    const known = s => Math.round(team.tactics.familiarity?.[s]?.[team.tactics[s]] ?? 25);
    const setOf = (s, options, label) => `<div class="stack-s">${field(label, select(options.map(o => [o, o]), team.tactics[s], `GM.actions.setTactic('${s}', this.value)`))}<small>Squad knows it ${known(s)}%</small>${meter(known(s))}</div>`;
    const planChoice = (label, key, options) => choice(label, options, plan[key], o => `GM.actions.setMatchPlan('${key}', '${o}')`);

    return `
      <div class="tactics">
        <section class="card">
          <header class="card-head"><h3>${team.tactics[side]}</h3><div class="card-side">${tabBar(side, [['offense', 'With the ball'], ['defense', 'Without the ball']], id => `GM.actions.setTab('boardSide', '${id}')`)}</div></header>
          <div class="card-body"><p class="note">${heightLine(state, starters)}</p>${board(team, starters, side)}</div>
        </section>
        <div class="stack">
          ${card('Setup', `
            ${setOf('offense', OFFENSE_SETS, 'Freelance / Offense')}
            ${setOf('defense', DEF_SHELLS, 'Defensive Shell')}
            <label class="field"><span id="tactics-pace-label">Tempo / Pace (${team.tactics.pace})</span><input type="range" min="90" max="112" value="${team.tactics.pace}" oninput="GM.actions.setPace(this.value, false)" onchange="GM.actions.setPace(this.value, true)" /></label>`)}
          ${card('Match Plan', `
            ${planChoice('Crash Boards', 'crashBoards', CRASH_BOARDS)}
            ${planChoice('Three-Point Volume', 'threeVolume', THREE_VOLUME)}
            ${planChoice('Defensive Intensity', 'defIntensity', DEF_INTENSITY)}
            ${choice('Rest Stars', ['Full star minutes', 'Resting stars'], plan.restStars ? 'Resting stars' : 'Full star minutes', o => `GM.actions.setMatchPlan('restStars', ${o === 'Resting stars'})`)}`)}
        </div>
      </div>
      <div class="split wide-left top">
        ${card('Rotation Minutes', `
          <p class="empty">Team strength and box scores follow these minutes. Injured players sit out automatically.</p>
          ${table(['Rating', 'Player', 'Height', 'Fitness', 'Form', 'Minutes'], roster.map(p => {
            const minutes = (rotation.find(r => r.playerId === p.id) || { minutes: 0 }).minutes || 0;
            return [
              ovr(p.overall),
              playerCell(p, `${p.pos}, ${p.injury ? `<em class="bad">${p.injury.name}</em>` : p.archetype}`),
              `<span class="nowrap" data-sort="${p.heightCm}">${formatHeight(p.heightCm)}</span>`,
              attr(Math.round(p.fitness || 90)),
              attr(Math.round(p.form || 74)),
              `<div class="minutes" data-sort="${minutes}"><input type="range" min="0" max="42" value="${minutes}" aria-label="Minutes for ${p.name}" oninput="this.nextElementSibling.value = this.value" onchange="GM.actions.setRotationMinutes('${p.id}', this.value)" /><input type="number" class="control" min="0" max="42" value="${minutes}" aria-label="Minutes for ${p.name}" onchange="GM.actions.setRotationMinutes('${p.id}', this.value)" /></div>`
            ];
          }))}`, `<b class="${total === 240 ? 'text-emerald-300' : 'text-amber-300'}">${total} of 240 minutes</b>`)}
        ${card('Badges in this rotation', `
          <p class="note">Badges change how each player plays. Train them in Training, under Badges.</p>
          ${table(['Player', 'Badges'], rotation.filter(r => r.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, 8).map(r => roster.find(p => p.id === r.playerId)).filter(Boolean).map(p => [playerCell(p), GM.ui.badgeStrip(p, true)]))}`, '<button class="link" onclick="GM.actions.setTab(\'trainTab\', \'badges\', \'training\')">Badge guide</button>')}
      </div>
    `;
  }

  GM.views.tactics = function viewTactics() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.tacTab || 'plan';
    const tabBar = GM.ui.tabs('tacTab', tab, [['plan', 'Tactics & Rotation'], ['opponent', 'Next Opponent']]);
    return GM.ui.page('Tactics, Rotation & Match Plan', `${team.tactics.offense} with the ball, ${team.tactics.defense} without it.`, tabBar, tab === 'opponent' ? GM.tabs.nextOpponent(state) : planTab(state, team));
  };
})(window.GM = window.GM || {});
