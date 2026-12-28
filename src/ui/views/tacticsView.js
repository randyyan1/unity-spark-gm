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

  // The player whose position is being changed.
  let picked = '';

  const lastName = p => p.name.split(' ').slice(1).join(' ') || p.name;

  /** Up, down or nothing, for what a position does to a rating. */
  const toneOf = by => (by > 0 ? 'good' : by < 0 ? 'bad' : '');

  function board(team, unit, side) {
    const { ovr, portrait } = GM.ui;
    const { placeOf, placeEffect, ratingAt, formatHeight } = GM.core;
    const spots = SHAPES[team.tactics[side]] || SHAPES['5-Out Pace'];
    return `<div class="board">${floor()}${unit.map((p, i) => {
      const pos = placeOf(team, p);
      const by = placeEffect(p, pos);
      return `
      <button class="token ${p.id === picked ? 'on' : ''}" aria-pressed="${p.id === picked}" style="left:clamp(86px, ${spots[i][0]}%, calc(100% - 86px));top:${spots[i][1]}%" onclick="GM.actions.pickSpot('${p.id}')">
        <span class="token-face">${portrait(p)}</span><span class="token-name"><b>${pos}</b><span>${lastName(p)}</span> ${by ? `<small class="${toneOf(by)}">${by > 0 ? '+' : '&minus;'}${Math.abs(by)}</small>` : `<small>${formatHeight(p.heightCm).split(' ')[0]}</small>`} ${ovr(ratingAt(p, pos))}</span>
      </button>`;
    }).join('')}</div>`;
  }

  /** What the chosen player would be worth at each position, or how to choose one. */
  function spotBar(team, onBench, starters) {
    const { placeOf, placeEffect, ratingAt, findPlayerById, POSITIONS } = GM.core;
    const p = picked && findPlayerById(picked);
    if (!p) {
      const moved = Object.keys(team.tactics.spots || {}).length;
      return `<p class="note spot-hint">Press a player to change his position. ${moved ? '<button class="link" onclick="GM.actions.resetSpots()">Everyone back to his own</button>' : ''}</p>`;
    }
    if (onBench && starters.includes(p)) return `<p class="note spot-hint">Press who comes in for ${p.name} at ${placeOf(team, p)}. <button class="link" onclick="GM.actions.pickSpot('${p.id}')">Cancel</button></p>`;
    const now = placeOf(team, p);
    return `<div class="spot-bar">
      <p class="note"><b>${p.name}</b> <small>${GM.core.posLabel(p)}</small> <button class="link" onclick="GM.actions.openPlayerModal('${p.id}')">Player page</button> <button class="link" onclick="GM.actions.pickSpot('${p.id}')">Done</button></p>
      <div>${POSITIONS.map(pos => `<button class="${pos === now ? 'on' : ''}" aria-pressed="${pos === now}" title="${pos === p.pos ? 'His own position' : ''}" onclick="GM.actions.setSpot('${p.id}', '${pos}')"><span>${pos}</span><b class="${toneOf(placeEffect(p, pos))}">${ratingAt(p, pos)}</b></button>`).join('')}</div>
    </div>`;
  }

  function applied() {
    GM.core.saveState();
    GM.ui.renderAll();
  }

  /** First press chooses a player. A second one trades positions with him, or brings a substitute in for a starter. */
  function pickSpot(id) {
    const team = GM.core.getUserTeam();
    const { starters, second } = GM.core.unitsOf(team);
    const [a, b] = [picked, id].map(GM.core.findPlayerById);
    const starts = p => starters.includes(p);
    if (a && a !== b && starts(a) !== starts(b)) {
      const [starter, sub] = starts(a) ? [a, b] : [b, a];
      picked = '';
      GM.core.bringIn(team, starter.id, sub.id);
      GM.actions.takeOverDuty('rotation');
      return applied();
    }
    if (a && a !== b && [starters, second].some(u => u.includes(a) && u.includes(b)) && GM.core.setSpot(team, a.id, GM.core.placeOf(team, b))) {
      picked = '';
      return applied();
    }
    picked = picked === id ? '' : id;
    GM.ui.renderAll();
  }

  function setSpot(id, pos) {
    if (GM.core.setSpot(GM.core.getUserTeam(), id, pos)) applied();
  }

  function resetSpots() {
    GM.core.getUserTeam().tactics.spots = {};
    applied();
  }

  /** Average height of the likely five, ours against the next opponent's. */
  function heightLine(state, starters) {
    const { avg, formatHeight, getTeam } = GM.core;
    const mean = list => formatHeight(Math.round(avg(list.map(p => p.heightCm))));
    const next = GM.sim.nextUserMatch(state);
    const opp = next && getTeam(next.homeId === state.userTeamId ? next.awayId : next.homeId);
    return `Average height ${mean(starters)}${opp ? `, against ${mean(startersOf(opp))} for ${opp.name}` : ''}.`;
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
    const onBench = state.ui.boardUnit === 'bench';
    const units = GM.core.unitsOf(team);
    if (picked && ![...units.starters, ...units.second, ...units.rest].some(p => p.id === picked)) picked = '';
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
            <div class="tac-unit">${tabBar(onBench ? 'bench' : 'starters', [['starters', 'Starting five'], ['bench', 'Bench']], id => `GM.actions.setTab('boardUnit', '${id}')`)}<button class="link" onclick="GM.actions.setNav('rotation')">Rotation</button></div>
            ${spotBar(team, onBench, starters)}
            ${board(team, onBench ? units.second : starters, side)}
            ${onBench && units.rest.length ? `<div class="spot-rest">${units.rest.map(p => `<button class="${p.id === picked ? 'on' : ''}" aria-pressed="${p.id === picked}" onclick="GM.actions.pickSpot('${p.id}')"><b>${GM.core.placeOf(team, p)}</b> ${lastName(p)} ${GM.core.ratingAt(p, GM.core.placeOf(team, p))}</button>`).join('')}</div>` : ''}
            ${onBench ? '' : `<p class="note tac-height">${heightLine(state, starters)}</p>`}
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

  // ---- Playbook tab ---------------------------------------------------------

  function arrowHead(x1, y1, x2, y2, size = 12) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const p1x = x2 - Math.cos(a - 0.52) * size;
    const p1y = y2 - Math.sin(a - 0.52) * size;
    const p2x = x2 - Math.cos(a + 0.52) * size;
    const p2y = y2 - Math.sin(a + 0.52) * size;
    return `${p1x.toFixed(1)},${p1y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
  }

  function screenBar(x1, y1, x2, y2, half = 11) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const px = (-dy / len) * half;
    const py = (dx / len) * half;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fde047" stroke-width="5" stroke-linecap="round"/><line x1="${(x2 + px).toFixed(1)}" y1="${(y2 + py).toFixed(1)}" x2="${(x2 - px).toFixed(1)}" y2="${(y2 - py).toFixed(1)}" stroke="#fde047" stroke-width="6" stroke-linecap="round"/>`;
  }

  /** Half-court mini diagram for a single play (500x430 space, rim at 250, 52). */
  function playDiagram(play) {
    const d = play.diagram || { at: [], screens: [], cuts: [], passes: [] };
    const cuts = (d.cuts || []).map(([[x1, y1], [x2, y2]]) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f8fafc" stroke-width="5.5" stroke-linecap="round"/><polyline points="${arrowHead(x1, y1, x2, y2, 16)}" fill="none" stroke="#f8fafc" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
    ).join('');
    const passes = (d.passes || []).map(([[x1, y1], [x2, y2]]) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#5eead4" stroke-width="4.5" stroke-dasharray="10 9" stroke-linecap="round"/><polyline points="${arrowHead(x1, y1, x2, y2, 14)}" fill="none" stroke="#5eead4" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`
    ).join('');
    const screens = (d.screens || []).map(([[x1, y1], [x2, y2]]) => screenBar(x1, y1, x2, y2, 13)).join('');
    const dots = (d.at || []).map(([x, y], i) =>
      `<g><circle cx="${x}" cy="${y}" r="18" fill="${i === 0 ? 'var(--club, #2563eb)' : '#1e293b'}" stroke="#f8fafc" stroke-width="3.5"/><text x="${x}" y="${y + 7}" text-anchor="middle" fill="#fff" font-size="20" font-weight="800" font-family="system-ui, sans-serif">${i + 1}</text></g>`
    ).join('');
    return `<svg viewBox="0 0 500 430" class="pb-diagram" aria-hidden="true">
      <rect width="500" height="430" rx="18" fill="#5e5144"/>
      <rect x="170" y="0" width="160" height="190" fill="color-mix(in oklab, var(--club, #2563eb) 36%, #3f3b36)"/>
      <g fill="none" stroke="#e4e0d9" stroke-width="3" opacity="0.65"><path d="M2 0H498"/><rect x="170" y="0" width="160" height="190"/><circle cx="250" cy="190" r="60"/><path d="M30 0V140A237 237 0 0 0 470 140V0"/><path d="M210 40V52A40 40 0 0 0 290 52V40"/></g>
      <path d="M220 40H280" stroke="#e4e0d9" stroke-width="6"/><circle cx="250" cy="52" r="9" fill="none" stroke="#f59e0b" stroke-width="4.5"/>
      ${passes}${cuts}${screens}${dots}
    </svg>`;
  }

  function playCard(play, { inBook, slot, uses, idx, total }) {
    const esc = GM.core.escapeHtml;
    const beats = (play.bestAgainst || []).length ? `<span class="pb-tag good">Beats ${esc(play.bestAgainst.join(', '))}</span>` : '';
    const slotBadge = slot >= 0
      ? `<span class="pb-slot on">In-Game #${slot + 1}</span>`
      : inBook
        ? `<span class="pb-slot">Reserve</span>`
        : '';
    const controls = inBook
      ? `<button class="btn small plain" onclick="GM.actions.movePlaybook('${play.id}', -1)" ${idx <= 0 ? 'disabled' : ''} aria-label="Move ${esc(play.label)} earlier">←</button>
         <button class="btn small plain" onclick="GM.actions.movePlaybook('${play.id}', 1)" ${idx >= total - 1 ? 'disabled' : ''} aria-label="Move ${esc(play.label)} later">→</button>
         <button class="btn small plain" onclick="GM.actions.togglePlaybook('${play.id}')">Remove</button>`
      : `<button class="btn small primary" onclick="GM.actions.togglePlaybook('${play.id}')">+ Add to Playbook</button>`;
    return `<article class="pb-card ${slot >= 0 ? 'active' : ''}">
      ${playDiagram(play)}
      <div class="pb-info">
        <div class="pb-head-row">
          <h4>${esc(play.label)}</h4>
          ${slotBadge}
        </div>
        <div class="pb-meta">
          <span class="pb-tag">${esc(play.category)}</span>
          ${inBook ? `<span class="pb-tag">Used ${uses}x</span>` : ''}
          ${beats}
        </div>
        <p class="pb-hint">${esc(play.hint)}</p>
        <p class="pb-wants">Needs: ${esc(play.wants)}</p>
        <div class="pb-actions">${controls}</div>
      </div>
    </article>`;
  }

  function playbookTab(state, team) {
    const { card } = GM.ui;
    const book = GM.core.ensurePlaybook(team);
    const active = GM.core.matchPlaybook(team, GM.core.IN_GAME_PLAYS || 6);
    const usage = team.tactics.playUsage || {};
    const max = GM.core.MAX_PLAYBOOK || 12;
    const cats = ['All', ...(GM.data.PLAYBOOK_CATEGORIES || [])];
    const cat = cats.includes(state.ui.playbookCat) ? state.ui.playbookCat : 'All';
    const allPlays = Object.values(GM.data.PLAYBOOK_PLAYS || {});
    const library = cat === 'All' ? allPlays : allPlays.filter(p => p.category === cat);
    const bookSet = new Set(book);

    const yourCards = book.map((id, idx) => {
      const play = GM.core.playById(id);
      return play ? playCard(play, { inBook: true, slot: active.indexOf(id), uses: Number(usage[id]) || 0, idx, total: book.length }) : '';
    }).join('');

    const libCards = library.map(play =>
      playCard(play, { inBook: bookSet.has(play.id), slot: active.indexOf(play.id), uses: Number(usage[play.id]) || 0, idx: book.indexOf(play.id), total: book.length })
    ).join('');

    const bookActions = `<div class="pb-top-actions"><button class="btn small plain" onclick="GM.actions.resetPlaybook()">Load ${GM.core.escapeHtml(team.tactics.offense)} defaults</button><button class="btn small plain" onclick="GM.actions.resetPlaybookUsage()">Reset counts</button></div>`;
    const filterBar = `<div class="pb-filters" role="group" aria-label="Filter plays by category">${cats.map(c => `<button class="${c === cat ? 'on' : ''}" aria-pressed="${c === cat}" onclick="GM.actions.setTab('playbookCat', '${c.replace(/'/g, "\\'")}')">${c}</button>`).join('')}</div>`;

    return `
      ${card(`Your Playbook — ${book.length}/${max} plays`, `
        <p class="note pb-intro">The <b>6 most-used plays</b> in your playbook replace the default in-game calls (keys <b>1–6</b>). Ties follow your playbook order below. In auto mode, your team mixes these plays into its offense.</p>
        <div class="pb-legend"><span><i class="cut"></i>Cut / drive</span><span><i class="pass"></i>Pass</span><span><i class="screen"></i>Screen</span></div>
        <div class="pb-grid">${yourCards}</div>
      `, bookActions)}
      ${card(`Play Library — ${allPlays.length} Plays`, `
        ${filterBar}
        <div class="pb-grid">${libCards}</div>
      `)}
    `;
  }

  function togglePlaybook(playId) {
    const res = GM.core.togglePlaybookPlay(GM.core.getUserTeam(), playId);
    if (!res.ok) {
      if (GM.ui.showToast && res.reason) GM.ui.showToast(res.reason);
      return;
    }
    const play = GM.core.playById(playId);
    if (GM.ui.showToast && play) GM.ui.showToast(res.added ? `Added ${play.label} to your playbook.` : `Removed ${play.label} from your playbook.`);
    applied();
  }

  function movePlaybook(playId, delta) {
    if (GM.core.movePlaybookPlay(GM.core.getUserTeam(), playId, Number(delta))) applied();
  }

  function resetPlaybook() {
    const team = GM.core.getUserTeam();
    GM.core.resetPlaybook(team);
    if (GM.ui.showToast) GM.ui.showToast(`Loaded ${team.tactics.offense} default playbook.`);
    applied();
  }

  function resetPlaybookUsage() {
    GM.core.resetPlaybookUsage(GM.core.getUserTeam());
    if (GM.ui.showToast) GM.ui.showToast('Play usage counts reset.');
    applied();
  }

  GM.actions = GM.actions || {};
  Object.assign(GM.actions, { pickSpot, setSpot, resetSpots, togglePlaybook, movePlaybook, resetPlaybook, resetPlaybookUsage });

  GM.views.tactics = function viewTactics() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.tacTab || 'plan';
    const tabBar = GM.ui.tabs('tacTab', tab, [['plan', 'Tactics'], ['playbook', 'Playbook'], ['opponent', 'Next Opponent'], ['badges', 'Rotation Badges']]);
    const body = tab === 'playbook' ? playbookTab(state, team) : tab === 'opponent' ? GM.tabs.nextOpponent(state) : tab === 'badges' ? badgesTab(team) : planTab(state, team);
    return GM.ui.page('Tactics', `${team.tactics.offense} / ${team.tactics.defense}`, tabBar, body);
  };
})(window.GM = window.GM || {});
