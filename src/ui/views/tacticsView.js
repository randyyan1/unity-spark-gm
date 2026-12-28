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
    return `Your starting five. Average height ${mean(starters)}${opp ? `, against ${mean(startersOf(opp))} for ${opp.name}` : ''}.`;
  }

  function startersOf(team) {
    return GM.core.startingFive(team, GM.sim.selectRotation(team));
  }

  /** A few choices as one strip, with the chosen one lit. */
  function choice(label, options, current, call) {
    return `<div class="choice"><span>${label}</span><div>${options.map(o => `<button class="${o === current ? 'on' : ''}" aria-pressed="${o === current}" onclick="${call(o)}">${o}</button>`).join('')}</div></div>`;
  }

  /** What the plan is worth on the scoreboard against the next opponent, in points. */
  function worthCard(team, rival) {
    if (!rival) return '';
    const [ours, theirs] = GM.core.planPoints(team, rival);
    const total = Math.round((ours - theirs) * 10) / 10;
    const missing = GM.core.squadBalance(GM.core.planOf(team).ratings).short.slice(0, 2).map(j => j.label).join(' and ');
    const how = v => (Math.abs(v) < 0.75 ? 'about even' : `${Math.abs(v).toFixed(1)} points ${v > 0 ? 'to you' : 'to them'}`);
    return GM.ui.card('What your plan is worth', `
      <p class="plan-worth ${total >= 0.75 ? 'good' : total <= -0.75 ? 'bad' : ''}">${total >= 0.75 ? `${total.toFixed(1)} points better` : total <= -0.75 ? `${Math.abs(total).toFixed(1)} points worse` : 'Even'}</p>
      <p class="note">With the ball: ${how(ours)}. Without it: ${how(-theirs)}. ${missing ? `Your five are short of ${missing}.` : 'Your five cover every job.'}</p>`, `Against ${rival.name}`);
  }

  function planTab(state, team) {
    const { CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    const { card, tabBar } = GM.ui;
    const starters = startersOf(team);
    const plan = team.tactics.matchPlan || GM.core.defaultMatchPlan();
    const side = state.ui.boardSide === 'defense' ? 'defense' : 'offense';
    const setSide = state.ui.tacSetSide === 'defense' ? 'defense' : 'offense';
    const known = team.tactics.familiarity || {};
    // A set fits the five who play the most, whoever starts.
    const { ratings } = GM.core.planOf(team);
    const next = GM.sim.nextUserMatch(state);
    const rival = next && GM.core.getTeam(next.homeId === state.userTeamId ? next.awayId : next.homeId);
    const even = rival ? GM.core.evenness(GM.core.levelOf(team), GM.core.levelOf(rival)) : 1;
    const press = field => v => `onclick="GM.actions.${field === 'pace' ? `setPace(${v})` : `setTactic('${field}', '${v}')`}"`;
    const setsFor = s => GM.ui.planSets({ side: s, current: team.tactics[s], five: ratings, theirs: rival?.tactics[s === 'offense' ? 'defense' : 'offense'], known: known[s], press: press(s), even });
    const short = team.tactics.short;
    const spans = [[0, 'Every game'], [1, 'Next game'], [3, 'Next 3'], [5, 'Next 5']];
    // Three games asked for stay lit as three while they count down.
    const span = !short ? 0 : (spans.find(([n]) => n >= short.left) || spans[3])[0];
    const planChoice = (label, key, options) => choice(label, options, plan[key], o => `GM.actions.setMatchPlan('${key}', '${o}')`);

    return `
      <div class="plan-span">
        <div class="choice"><span>Use these tactics for</span><div>${spans.map(([n, label]) => `<button class="${n === span ? 'on' : ''}" aria-pressed="${n === span}" onclick="GM.actions.planFor(${n})">${label}</button>`).join('')}</div></div>
        ${short ? `<p class="note">${short.left === 1 ? 'One game' : `${short.left} games`}, then your usual plan is back. <button class="link" onclick="GM.actions.keepPlan()">Keep for every game</button></p>` : ''}
      </div>
      <div class="tactics-fm">
        <section class="card tac-board-card">
          <header class="card-head"><h3>${team.tactics[side]}</h3><div class="card-side">${tabBar(side, [['offense', 'Attack'], ['defense', 'Defense']], id => `GM.actions.setTab('boardSide', '${id}')`)}</div></header>
          <div class="card-body">
            <p class="note tac-height">${heightLine(state, starters)} <button class="link" onclick="GM.actions.setNav('rotation')">Rotation</button></p>
            ${board(team, starters, side)}
            ${worthCard(team, rival)}
          </div>
        </section>
        <div class="tac-mid">
          ${card('Philosophy', GM.ui.planStyles({ philosophy: team.tactics.philosophy, habits: team.tactics.habits || {} }, id => `onclick="GM.actions.setPhilosophy('${id}')"`, id => v => `onclick="GM.actions.setHabit('${id}', ${v})"`))}
          ${card('Tempo', GM.ui.planTempos(team.tactics.pace, press('pace')))}
          ${card('Match Plan', `<div class="plan-row-fm">
            ${planChoice('Crash Boards', 'crashBoards', CRASH_BOARDS)}
            ${planChoice('3PT Volume', 'threeVolume', THREE_VOLUME)}
            ${planChoice('Defense', 'defIntensity', DEF_INTENSITY)}
            ${choice('Rest Stars', ['Full star minutes', 'Resting stars'], plan.restStars ? 'Resting stars' : 'Full star minutes', o => `GM.actions.setMatchPlan('restStars', ${o === 'Resting stars'})`)}</div>`)}
        </div>
        <section class="card tac-sets-card">
          <header class="card-head"><h3>${setSide === 'offense' ? 'With the ball' : 'Without the ball'}</h3><div class="card-side">${tabBar(setSide, [['offense', 'Offense'], ['defense', 'Defense']], id => `GM.actions.setTab('tacSetSide', '${id}')`)}</div></header>
          <div class="card-body">
            ${setsFor(setSide)}
          </div>
        </section>
      </div>
    `;
  }

  function badgesTab(team) {
    const { card, table, playerCell } = GM.ui;
    const { five, bench } = GM.core.depthOf(team);
    const busiest = [...five, ...bench].filter(r => r.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, 10).map(r => r.p);
    return card('Badges in this rotation', table(['Player', 'Badges'], busiest.map(p => [playerCell(p), GM.ui.badgeStrip(p, true)])), '<button class="link" onclick="GM.actions.setTab(\'trainTab\', \'badges\', \'training\')">Badge guide</button>');
  }

  GM.views.tactics = function viewTactics() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.tacTab || 'plan';
    const tabBar = GM.ui.tabs('tacTab', tab, [['plan', 'Tactics'], ['opponent', 'Next Opponent'], ['badges', 'Rotation Badges']]);
    const body = tab === 'opponent' ? GM.tabs.nextOpponent(state) : tab === 'badges' ? badgesTab(team) : planTab(state, team);
    return GM.ui.page('Tactics', `${team.tactics.offense} / ${team.tactics.defense}`, tabBar, body);
  };
})(window.GM = window.GM || {});
