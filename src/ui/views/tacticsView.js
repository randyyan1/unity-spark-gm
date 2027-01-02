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

  // Individual player directive definitions (On Offense & On Defense)
  const PLAYER_DIRECTIVES = {
    offense: [
      {
        key: 'shotVolume',
        label: 'Shot Volume',
        hint: 'Controls how aggressively this player hunts their own shot.',
        options: [
          ['green_light', 'Green Light', 'High usage & shot hunting'],
          ['balanced', 'Balanced', 'Plays within flow of offense'],
          ['selective', 'Selective', 'Prioritizes high-% looks']
        ]
      },
      {
        key: 'attackStyle',
        label: 'Attack Focus',
        hint: 'Guides whether they attack downhill or space the perimeter.',
        options: [
          ['rim', 'Attack Rim', 'More drives & paint finishes'],
          ['balanced', 'Balanced', 'Reads the defender'],
          ['spot_up', 'Spot Up', 'Spaces out for catch-and-shoot 3s']
        ]
      },
      {
        key: 'playmaking',
        label: 'Ball Handling & Playmaking',
        hint: 'Primary Creator takes the shots. Secondary is the next option. Play Finisher scores off the play.',
        options: [
          ['creator', 'Primary Creator', 'First option: the shots and the creation'],
          ['balanced', 'Secondary', 'Second option, keeps the ball moving'],
          ['finisher', 'Play Finisher', 'Cuts, spots up, finishes plays']
        ]
      },
      {
        key: 'postScreen',
        label: 'Post & Screen Action',
        hint: 'How they operate off ball screens and in the half court.',
        options: [
          ['standard', 'Standard', 'Reads the coverage'],
          ['post', 'Post Touches', 'Seals mismatches in the paint'],
          ['roll', 'Roll Hard', 'Dives to the rim off screens'],
          ['pop', 'Pick & Pop', 'Flares to the arc after screening']
        ]
      },
      {
        key: 'offBoards',
        label: 'Offensive Glass',
        hint: 'Balance second-chance boards against transition defense.',
        options: [
          ['crash', 'Crash Glass', 'Hunts offensive rebounds'],
          ['balanced', 'Balanced', 'Crashes when close to rim'],
          ['get_back', 'Get Back', 'Sprints back to stop fast breaks']
        ]
      }
    ],
    defense: [
      {
        key: 'onBall',
        label: 'On-Ball Pressure',
        hint: 'Sets how tightly they guard the ball handler.',
        options: [
          ['pressure', 'Full Pressure', 'Aggressive ball pressure & steals'],
          ['balanced', 'Standard', 'Contains drives & contests shots'],
          ['cushion', 'Give Cushion', 'Protects against blow-bys']
        ]
      },
      {
        key: 'screenNav',
        label: 'Screen Navigation',
        hint: 'How they handle ball screens.',
        options: [
          ['standard', 'Team Default', 'Follows team defensive scheme'],
          ['switch', 'Switch', 'Switches onto the screener'],
          ['over', 'Fight Over', 'Chases shooters over screens'],
          ['under', 'Go Under', 'Ducks under to cut off drives']
        ]
      },
      {
        key: 'helpDef',
        label: 'Help & Rim Protection',
        hint: 'Whether they roam into passing lanes/paint or stay attached.',
        options: [
          ['roam', 'Roam & Protect', 'Helps into the paint for blocks'],
          ['balanced', 'Balanced', 'Standard help-and-recover'],
          ['stay_home', 'Stay Home', 'Denies kick-out 3-point shooters']
        ]
      },
      {
        key: 'defBoards',
        label: 'Defensive Glass',
        hint: 'Prioritize securing rebounds or leaking out in transition.',
        options: [
          ['box_out', 'Box Out Hard', 'Locks down defensive rebounds'],
          ['balanced', 'Balanced', 'Standard rebounding duty'],
          ['leak_out', 'Leak Out', 'Sprints ahead for transition buckets']
        ]
      }
    ]
  };

  const OPP_COVERAGES = [
    ['standard', 'Standard'],
    ['lockdown', 'Lockdown / Deny'],
    ['double', 'Double on Catch'],
    ['force_weak', 'Force Weak Hand'],
    ['under', 'Go Under / Dare 3s']
  ];

  // Active drag state & left-click popover state
  let dragInfo = null; // { id, role: 'starter'|'bench' }
  let activeMenu = null; // { id, role: 'starter'|'bench' }
  let schemeOpen = false;
  let schemeTab = 'philosophy'; // 'philosophy' | 'offense' | 'defense'
  let directivesOpen = false;
  let directivesPlayerId = '';
  let directivesSide = 'offense'; // 'offense' | 'defense' | 'targets'
  let targetDraft = null; // { id, want: { pts: 27 } }, what is on screen but not said yet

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

  const lastName = p => p.name.split(' ').slice(1).join(' ') || p.name;
  const toneOf = by => (by > 0 ? 'good' : by < 0 ? 'bad' : '');

  function directiveCount(team, playerId) {
    const d = team?.tactics?.playerInstructions?.[playerId];
    if (!d) return 0;
    return Object.values(d).filter(v => v && v !== 'balanced' && v !== 'standard').length;
  }

  function totalDirectives(team) {
    const all = team?.tactics?.playerInstructions || {};
    return Object.keys(all).reduce((n, id) => n + directiveCount(team, id), 0);
  }

  function applied() {
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function startersOf(team) {
    return GM.core.startingFive(team, GM.sim.selectRotation(team));
  }

  /** Starters-only half-court with clean 1-to-1 PG..C slots, drag-and-drop, and left-click menus. */
  function startersBoard(team, slots, side) {
    const { ovr, portrait } = GM.ui;
    const { placeEffect, ratingAt, formatHeight } = GM.core;
    const coords = SHAPES[team.tactics[side]] || SHAPES['5-Out Pace'];
    return `<div class="board tac-court">${floor()}${slots.map(({ pos, p }, i) => {
      const by = placeEffect(p, pos);
      const dirs = directiveCount(team, p.id);
      const isOpen = activeMenu && activeMenu.id === p.id;
      return `
      <button class="token tac-drop-target ${isOpen ? 'on' : ''}"
        draggable="true"
        data-player-id="${p.id}"
        data-role="starter"
        data-ctx-player="${p.id}"
        ondragstart="GM.actions.tacDragStart(event, '${p.id}', 'starter')"
        ondragover="GM.actions.tacDragOver(event)"
        ondragleave="GM.actions.tacDragLeave(event)"
        ondrop="GM.actions.tacDropOnStarter(event, '${p.id}')"
        onclick="GM.actions.tacOpenMenu(event, '${p.id}', 'starter')"
        style="left:clamp(86px, ${coords[i][0]}%, calc(100% - 86px));top:${coords[i][1]}%">
        <span class="token-face">${portrait(p)}${dirs ? `<i class="tac-dir-dot" title="${dirs} custom directive(s)">${dirs}</i>` : ''}</span>
        <span class="token-name"><b>${pos}</b><span>${lastName(p)}</span> ${by ? `<small class="${toneOf(by)}">${by > 0 ? '+' : '&minus;'}${Math.abs(by)}</small>` : `<small>${formatHeight(p.heightCm).split(' ')[0]}</small>`} ${ovr(ratingAt(p, pos))}</span>
      </button>`;
    }).join('')}</div>`;
  }

  /** Dedicated Bench & Reserves panel right beside the court. */
  function benchPanel(team, slots, benchList, rotation) {
    const { ovr, portrait } = GM.ui;
    const esc = GM.core.escapeHtml;
    const mins = rotation?.minutesById || {};
    return `
      <section class="card tac-bench-card">
        <header class="card-head">
          <h3>Bench & Reserves <small class="tac-count">${benchList.length}</small></h3>
          <div class="card-side"><span class="tac-hint-mini">Drag onto starter or click</span></div>
        </header>
        <div class="card-body tac-bench-body">
          ${benchList.length ? benchList.map(p => {
            const min = Math.round(mins[p.id] || 0);
            const dirs = directiveCount(team, p.id);
            const isOpen = activeMenu && activeMenu.id === p.id;
            const roleTag = min >= 20 ? '6th / Key' : min > 0 ? 'Rotation' : 'Reserve';
            return `
              <button class="tac-bench-row ${isOpen ? 'on' : ''}"
                draggable="true"
                data-player-id="${p.id}"
                data-role="bench"
                data-ctx-player="${p.id}"
                ondragstart="GM.actions.tacDragStart(event, '${p.id}', 'bench')"
                onclick="GM.actions.tacOpenMenu(event, '${p.id}', 'bench')">
                <span class="tac-drag-grip" aria-hidden="true">⋮⋮</span>
                <span class="tac-bench-face">${portrait(p)}</span>
                <span class="tac-bench-info">
                  <b>${esc(p.name)}</b>
                  <small>${GM.core.posLabel(p)} · ${roleTag}${min > 0 ? ` · ${min}m` : ''}</small>
                </span>
                ${dirs ? `<span class="tac-dir-pill" title="${dirs} custom directive(s)">${dirs} dir</span>` : ''}
                ${ovr(Math.round(p.overall))}
              </button>`;
          }).join('') : '<p class="note">No healthy bench players available.</p>'}
        </div>
      </section>`;
  }

  /** Inline left-click action popover for whichever starter or bench player was clicked. */
  function leftClickActionBar(team, slots, benchList) {
    if (!activeMenu) return '';
    const p = GM.core.findPlayerById(activeMenu.id);
    if (!p || p.teamId !== team.id) { activeMenu = null; return ''; }
    const esc = GM.core.escapeHtml;
    const { POSITIONS, placeEffect, ratingAt } = GM.core;
    const isStarter = activeMenu.role === 'starter';
    const curSlot = slots.find(s => s.p.id === p.id)?.pos || p.pos;

    if (isStarter) {
      const topSubs = benchList.slice(0, 6);
      return `
        <div class="tac-action-pop">
          <div class="tac-pop-head">
            <div>
              <b>${esc(p.name)}</b>
              <small>Starting ${curSlot} · ${GM.core.posLabel(p)} · ${Math.round(p.overall)} OVR</small>
            </div>
            <div class="tac-pop-links">
              <button class="btn small primary" onclick="GM.actions.openDirectivesModal('${p.id}')">Player Directives</button>
              <button class="btn small plain" onclick="GM.actions.openStatTargets('${p.id}')">Stat Targets</button>
              <button class="btn small plain" onclick="GM.actions.openPlayerModal('${p.id}')">Player Profile</button>
              <button class="btn small plain" onclick="GM.actions.tacCloseMenu()">Close</button>
            </div>
          </div>
          <div class="tac-pop-row">
            <span class="tac-pop-label">Move / Swap Slot</span>
            <div class="tac-pos-pills">
              ${POSITIONS.map(pos => {
                const eff = placeEffect(p, pos);
                return `<button class="${pos === curSlot ? 'on' : ''}" onclick="GM.actions.tacMoveStarter('${p.id}', '${pos}')"><span>${pos}</span><b class="${toneOf(eff)}">${ratingAt(p, pos)}</b></button>`;
              }).join('')}
            </div>
          </div>
          ${topSubs.length ? `
          <div class="tac-pop-row">
            <span class="tac-pop-label">Sub in from Bench</span>
            <div class="tac-sub-pills">
              ${topSubs.map(sub => `<button onclick="GM.actions.tacSubBench('${p.id}', '${sub.id}')"><b>${GM.core.posLabel(sub)}</b> ${esc(lastName(sub))} <em>${ratingAt(sub, curSlot)}</em></button>`).join('')}
            </div>
          </div>` : ''}
        </div>`;
    }

    // Bench player left-click menu
    return `
      <div class="tac-action-pop">
        <div class="tac-pop-head">
          <div>
            <b>${esc(p.name)}</b>
            <small>Bench · ${GM.core.posLabel(p)} · ${Math.round(p.overall)} OVR</small>
          </div>
          <div class="tac-pop-links">
            <button class="btn small primary" onclick="GM.actions.openDirectivesModal('${p.id}')">Player Directives</button>
            <button class="btn small plain" onclick="GM.actions.openStatTargets('${p.id}')">Stat Targets</button>
            <button class="btn small plain" onclick="GM.actions.openPlayerModal('${p.id}')">Player Profile</button>
            <button class="btn small plain" onclick="GM.actions.tacCloseMenu()">Close</button>
          </div>
        </div>
        <div class="tac-pop-row">
          <span class="tac-pop-label">Start in place of</span>
          <div class="tac-sub-pills">
            ${slots.map(s => `<button onclick="GM.actions.tacSubBench('${s.p.id}', '${p.id}')"><b>${s.pos}</b> ${esc(lastName(s.p))} <em>→ ${ratingAt(p, s.pos)}</em></button>`).join('')}
          </div>
        </div>
      </div>`;
  }

  /** Average height of the likely five, ours against the next opponent's. */
  function heightLine(state, starters) {
    const { avg, formatHeight, getTeam } = GM.core;
    const mean = list => formatHeight(Math.round(avg(list.map(p => p.heightCm))));
    const next = GM.sim.nextUserMatch(state);
    const opp = next && getTeam(next.homeId === state.userTeamId ? next.awayId : next.homeId);
    return `Average height ${mean(starters)}${opp ? `, against ${mean(startersOf(opp))} for ${opp.name}` : ''}.`;
  }

  function choice(label, options, current, call) {
    return `<div class="choice"><span>${label}</span><div>${options.map(o => `<button class="${o === current ? 'on' : ''}" aria-pressed="${o === current}" onclick="${call(o)}">${o}</button>`).join('')}</div></div>`;
  }

  function worthCard(team, rival) {
    if (!rival) return '';
    const [ours, theirs] = GM.core.planPoints(team, rival);
    const total = Math.round((ours - theirs) * 10) / 10;
    const missing = GM.core.squadBalance(GM.core.planOf(team).ratings).short.slice(0, 2).map(j => j.label).join(' and ');
    const how = v => (Math.abs(v) < 0.75 ? 'about even' : `${Math.abs(v).toFixed(1)} pts ${v > 0 ? 'edge' : 'deficit'}`);
    return GM.ui.card('Matchup Projection', `
      <p class="plan-worth ${total >= 0.75 ? 'good' : total <= -0.75 ? 'bad' : ''}">${total >= 0.75 ? `+${total.toFixed(1)} pts projected edge` : total <= -0.75 ? `${total.toFixed(1)} pts projected deficit` : 'Even matchup'}</p>
      <p class="note">With the ball: ${how(ours)}. Without the ball: ${how(-theirs)}. ${missing ? `Lineup is light on ${missing}.` : 'Lineup covers every role cleanly.'}</p>`, `vs ${rival.name}`);
  }

  /** Space-saving Team Scheme & Instructions modal (Philosophy, Tempo, With the Ball, Without the Ball). */
  function schemeModal(state, team, rival) {
    if (!schemeOpen) return '';
    const { CRASH_BOARDS, THREE_VOLUME, DEF_INTENSITY } = GM.data;
    const plan = team.tactics.matchPlan || GM.core.defaultMatchPlan();
    const known = team.tactics.familiarity || {};
    const { ratings } = GM.core.planOf(team);
    const even = rival ? GM.core.evenness(GM.core.levelOf(team), GM.core.levelOf(rival)) : 1;
    const press = field => v => `onclick="GM.actions.${field === 'pace' ? `setPace(${v})` : `setTactic('${field}', '${v}')`}"`;
    const setsFor = s => GM.ui.planSets({ side: s, current: team.tactics[s], five: ratings, theirs: rival?.tactics[s === 'offense' ? 'defense' : 'offense'], known: known[s], press: press(s), even });
    const planChoice = (label, key, options) => choice(label, options, plan[key], o => `GM.actions.setMatchPlan('${key}', '${o}')`);

    const tileCard = (title, hint, options, current, onPick) => `
      <div class="tac-inst-tile">
        <h5>${title}</h5>
        <small>${hint}</small>
        <div class="tac-inst-opts">
          ${options.map(([val, lbl]) => `<button class="${current === val ? 'on' : ''}" onclick="${onPick(val)}">${lbl}</button>`).join('')}
        </div>
      </div>`;

    let body = '';
    if (schemeTab === 'philosophy') {
      body = `
        <div class="tac-modal-grid2">
          <div class="tac-modal-block">
            <h4>Team Philosophy & Habits</h4>
            ${GM.ui.planStyles({ philosophy: team.tactics.philosophy, habits: team.tactics.habits || {} }, id => `onclick="GM.actions.setPhilosophy('${id}')"`, id => v => `onclick="GM.actions.setHabit('${id}', ${v})"`)}
          </div>
          <div class="tac-modal-block">
            <h4>Tempo & Game Pace</h4>
            ${GM.ui.planTempos(team.tactics.pace, press('pace'))}
            <div class="tac-inst-grid" style="margin-top:14px">
              ${tileCard('Star Load Management', 'Control heavy minutes for your top players.', [[false, 'Full Star Minutes'], [true, 'Rest Stars']], !!plan.restStars, v => `GM.actions.setMatchPlan('restStars', ${v})`)}
            </div>
          </div>
        </div>`;
    } else if (schemeTab === 'offense') {
      body = `
        <div class="tac-modal-grid2">
          <div class="tac-modal-block">
            <h4>Offensive System (With the Ball)</h4>
            ${setsFor('offense')}
          </div>
          <div class="tac-modal-block">
            <h4>Offensive Instructions</h4>
            <div class="tac-inst-grid">
              ${tileCard('3-Point Volume', 'How often your offense looks for perimeter threes.', THREE_VOLUME.map(v => [v, v]), plan.threeVolume, v => `GM.actions.setMatchPlan('threeVolume', '${v}')`)}
              ${tileCard('Offensive Rebounding', 'Crash the offensive glass or sprint back in transition.', CRASH_BOARDS.map(v => [v, v]), plan.crashBoards, v => `GM.actions.setMatchPlan('crashBoards', '${v}')`)}
              ${tileCard('Ball Movement', 'Encourage extra passes or empower star isolation.', [['share', 'Share the Ball'], ['balanced', 'Balanced'], ['iso', 'Star Isolation']], plan.ballMovement || 'balanced', v => `GM.actions.setMatchPlan('ballMovement', '${v}')`)}
              ${tileCard('Shot Focus', 'Where your half-court offense hunts high-value shots.', [['paint', 'Attack the Paint'], ['balanced', 'Balanced'], ['perimeter', 'Spread & Shoot']], plan.attackFocus || 'balanced', v => `GM.actions.setMatchPlan('attackFocus', '${v}')`)}
            </div>
          </div>
        </div>`;
    } else if (schemeTab === 'matchups') {
      const oppStarters = rival ? startersOf(rival) : [];
      const myRoster = [...startersOf(team), ...GM.core.unitsOf(team).second];
      const map = team.tactics.oppMatchups || {};
      const esc = GM.core.escapeHtml;
      body = rival ? `
        <div class="tac-opp-wrap">
          <p class="note" style="margin-bottom:12px">Assign defensive stoppers and coverages against <b>${esc(rival.name)}</b>'s starting five. Top threats are highlighted.</p>
          <div class="tac-opp-list">
            ${oppStarters.map((op, idx) => {
              const cur = map[op.id] || { defenderId: '', coverage: 'standard' };
              const threat = op.overall >= 84 || idx < 2;
              return `
                <div class="tac-opp-row">
                  <div class="tac-opp-who">
                    ${GM.ui.portrait(op)}
                    <div>
                      <b>${esc(op.name)} ${threat ? '<span class="tac-threat">Key Threat</span>' : ''}</b>
                      <small>${GM.core.posLabel(op)} · ${Math.round(op.overall)} OVR · ${esc(op.archetype || 'Scorer')}</small>
                    </div>
                  </div>
                  <div class="tac-opp-ctrl">
                    <label><span>Primary Defender</span>
                      <select onchange="GM.actions.setOppMatchup('${op.id}', 'defenderId', this.value)">
                        <option value="">Auto (By Position)</option>
                        ${myRoster.map(mp => `<option value="${mp.id}" ${cur.defenderId === mp.id ? 'selected' : ''}>${esc(mp.name)} (${mp.pos}, ${Math.round(mp.overall)})</option>`).join('')}
                      </select>
                    </label>
                    <label><span>Coverage</span>
                      <select onchange="GM.actions.setOppMatchup('${op.id}', 'coverage', this.value)">
                        ${OPP_COVERAGES.map(([v, lbl]) => `<option value="${v}" ${(cur.coverage || 'standard') === v ? 'selected' : ''}>${lbl}</option>`).join('')}
                      </select>
                    </label>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>` : '<p class="note">No upcoming opponent scheduled yet.</p>';
    } else {
      body = `
        <div class="tac-modal-grid2">
          <div class="tac-modal-block">
            <h4>Defensive System (Without the Ball)</h4>
            ${setsFor('defense')}
          </div>
          <div class="tac-modal-block">
            <h4>Defensive Instructions</h4>
            <div class="tac-inst-grid">
              ${tileCard('Defensive Pressure', 'Balance disruption and steals against foul trouble & fatigue.', DEF_INTENSITY.map(v => [v, v]), plan.defIntensity, v => `GM.actions.setMatchPlan('defIntensity', '${v}')`)}
              ${tileCard('Pick & Roll Coverage', 'Default screen defense across your rotation.', [['drop', 'Drop Coverage'], ['switch', 'Switch Screens'], ['hedge', 'Hedge & Recover']], plan.pnrCoverage || 'drop', v => `GM.actions.setMatchPlan('pnrCoverage', '${v}')`)}
              ${tileCard('Help & Rotations', 'Protect the paint or stay glued to corner shooters.', [['paint', 'Pack the Paint'], ['balanced', 'Balanced'], ['shooters', 'Stay Home on 3s']], plan.helpStyle || 'balanced', v => `GM.actions.setMatchPlan('helpStyle', '${v}')`)}
              ${tileCard('Transition Defense', 'Prioritize stopping fast breaks after missed shots.', [['safe', 'Prevent Fast Breaks'], ['balanced', 'Balanced'], ['push', 'Leak Out & Run']], plan.transDef || 'balanced', v => `GM.actions.setMatchPlan('transDef', '${v}')`)}
            </div>
          </div>
        </div>`;
    }

    return `
      <div class="tac-overlay" onclick="if(event.target===this)GM.actions.closeSchemeModal()">
        <div class="tac-modal tac-scheme-modal" role="dialog" aria-label="Scheme & Instructions">
          <header class="tac-modal-head">
            <div>
              <h3>Scheme & Team Instructions</h3>
              <small>${GM.core.escapeHtml(team.tactics.offense)} · ${GM.core.escapeHtml(team.tactics.defense)} · ${GM.core.tempoOf(team.tactics.pace).label}</small>
            </div>
            <button class="btn small plain" onclick="GM.actions.closeSchemeModal()">Done</button>
          </header>
          <div class="tac-modal-tabs">
            <button class="${schemeTab === 'philosophy' ? 'on' : ''}" onclick="GM.actions.setSchemeTab('philosophy')">Philosophy & Tempo</button>
            <button class="${schemeTab === 'offense' ? 'on' : ''}" onclick="GM.actions.setSchemeTab('offense')">With the Ball</button>
            <button class="${schemeTab === 'defense' ? 'on' : ''}" onclick="GM.actions.setSchemeTab('defense')">Without the Ball</button>
            <button class="${schemeTab === 'matchups' ? 'on' : ''}" onclick="GM.actions.setSchemeTab('matchups')">Opp Matchups${rival ? ` (${GM.core.escapeHtml(rival.short)})` : ''}</button>
          </div>
          <div class="tac-modal-body">${body}</div>
        </div>
      </div>`;
  }

  /** Individual Player Directives modal (On Offense & On Defense per-player overrides). */
  function directivesModal(team, slots, benchList) {
    if (!directivesOpen) return '';
    const roster = [...slots.map(s => ({ p: s.p, label: s.pos, starter: true })), ...benchList.map(p => ({ p, label: p.pos, starter: false }))];
    const selected = roster.find(r => r.p.id === directivesPlayerId) || roster[0];
    if (!selected) return '';
    directivesPlayerId = selected.p.id;
    const p = selected.p;
    const esc = GM.core.escapeHtml;
    const cur = (team.tactics.playerInstructions && team.tactics.playerInstructions[p.id]) || {};
    const list = PLAYER_DIRECTIVES[directivesSide] || PLAYER_DIRECTIVES.offense;
    const customN = directiveCount(team, p.id);

    return `
      <div class="tac-overlay" onclick="if(event.target===this)GM.actions.closeDirectivesModal()">
        <div class="tac-modal tac-dir-modal" role="dialog" aria-label="Player Directives">
          <header class="tac-modal-head">
            <div>
              <h3>Player Directives</h3>
              <small>Tailor individual on-court tendencies beyond your team scheme.</small>
            </div>
            <div class="tac-pop-links">
              ${customN ? `<button class="btn small plain" onclick="GM.actions.resetPlayerDirectives('${p.id}')">Reset ${esc(lastName(p))}</button>` : ''}
              <button class="btn small primary" onclick="GM.actions.closeDirectivesModal()">Done</button>
            </div>
          </header>
          <div class="tac-dir-layout">
            <aside class="tac-dir-roster">
              <div class="tac-dir-group">Starting Five</div>
              ${roster.filter(r => r.starter).map(r => {
                const n = directiveCount(team, r.p.id);
                return `<button class="tac-dir-player ${r.p.id === p.id ? 'on' : ''}" onclick="GM.actions.selectDirectivesPlayer('${r.p.id}')">
                  <b>${r.label}</b><span>${esc(r.p.name)}</span>${n ? `<em>${n}</em>` : ''}
                </button>`;
              }).join('')}
              <div class="tac-dir-group">Bench</div>
              ${roster.filter(r => !r.starter).map(r => {
                const n = directiveCount(team, r.p.id);
                return `<button class="tac-dir-player ${r.p.id === p.id ? 'on' : ''}" onclick="GM.actions.selectDirectivesPlayer('${r.p.id}')">
                  <b>${r.label}</b><span>${esc(r.p.name)}</span>${n ? `<em>${n}</em>` : ''}
                </button>`;
              }).join('')}
            </aside>
            <div class="tac-dir-main">
              <div class="tac-dir-hero">
                ${GM.ui.portrait(p)}
                <div>
                  <h4>${esc(p.name)}</h4>
                  <small>${selected.starter ? `Starting ${selected.label}` : 'Bench'} · ${GM.core.posLabel(p)} · ${esc(p.archetype || 'All-Around')} · ${Math.round(p.overall)} OVR</small>
                </div>
                <div class="tac-modal-tabs compact">
                  <button class="${directivesSide === 'offense' ? 'on' : ''}" onclick="GM.actions.setDirectivesSide('offense')">On Offense</button>
                  <button class="${directivesSide === 'defense' ? 'on' : ''}" onclick="GM.actions.setDirectivesSide('defense')">On Defense</button>
                  <button class="${directivesSide === 'targets' ? 'on' : ''}" onclick="GM.actions.setDirectivesSide('targets')">Stat Targets</button>
                </div>
              </div>
              ${directivesSide === 'targets' ? targetsPanel(team, p) : `<div class="tac-inst-grid">
                ${list.map(d => {
                  const activeVal = cur[d.key] || (d.options.find(o => o[0] === 'standard' || o[0] === 'balanced') || d.options[0])[0];
                  return `
                    <div class="tac-inst-tile">
                      <h5>${d.label}</h5>
                      <small>${d.hint}</small>
                      <div class="tac-inst-opts">
                        ${d.options.map(([val, lbl, tip]) => `<button class="${activeVal === val ? 'on' : ''}" title="${esc(tip)}" onclick="GM.actions.setPlayerDirective('${p.id}', '${d.key}', '${val}')">${lbl}</button>`).join('')}
                      </div>
                    </div>`;
                }).join('')}
              </div>`}
            </div>
          </div>
        </div>
      </div>`;
  }

  function planTab(state, team) {
    const { tabBar } = GM.ui;
    const rotation = GM.sim.selectRotation(team);
    const starters = startersOf(team);
    const slots = GM.core.starterSlots(team, starters);
    const units = GM.core.unitsOf(team, rotation);
    const benchList = [...units.second, ...units.rest];
    const side = state.ui.boardSide === 'defense' ? 'defense' : 'offense';
    const next = GM.sim.nextUserMatch(state);
    const rival = next && GM.core.getTeam(next.homeId === state.userTeamId ? next.awayId : next.homeId);
    const short = team.tactics.short;
    const spans = [[0, 'Every game'], [1, 'Next game'], [3, 'Next 3'], [5, 'Next 5']];
    const span = !short ? 0 : (spans.find(([n]) => n >= short.left) || spans[3])[0];
    const moved = Object.keys(team.tactics.spots || {}).length;
    const philObj = (GM.data.PHILOSOPHIES || []).find(ph => ph.id === team.tactics.philosophy);
    const dirCount = totalDirectives(team);
    const targetCount = Object.keys(GM.core.targetsOf(team)).length;

    return `
      <div class="tac-top-bar">
        <div class="plan-span">
          <div class="choice"><span>Apply for</span><div>${spans.map(([n, label]) => `<button class="${n === span ? 'on' : ''}" aria-pressed="${n === span}" onclick="GM.actions.planFor(${n})">${label}</button>`).join('')}</div></div>
          ${short ? `<p class="note">${short.left === 1 ? '1 game' : `${short.left} games`} left. <button class="link" onclick="GM.actions.keepPlan()">Make permanent</button></p>` : ''}
        </div>
        <div class="tac-primary-actions">
          <button class="btn primary" onclick="GM.actions.openSchemeModal('philosophy')">Scheme & Instructions</button>
          <button class="btn plain" onclick="GM.actions.openDirectivesModal()">Player Directives${dirCount ? ` (${dirCount})` : ''}</button>
          <button class="btn plain" onclick="GM.actions.openStatTargets()">Stat Targets${targetCount ? ` (${targetCount})` : ''}</button>
          <button class="btn plain" onclick="GM.actions.openSchemeModal('matchups')">Opp Matchups</button>
          <button class="btn plain" onclick="GM.actions.setNav('rotation')">Rotation</button>
        </div>
      </div>

      ${orderCard(team, rotation)}

      <div class="tac-summary-strip">
        <button class="tac-sum-pill" onclick="GM.actions.openSchemeModal('philosophy')"><small>Philosophy</small><b>${GM.core.escapeHtml(philObj?.label || 'Balanced')}</b></button>
        <button class="tac-sum-pill" onclick="GM.actions.openSchemeModal('philosophy')"><small>Tempo</small><b>${GM.core.escapeHtml(GM.core.tempoOf(team.tactics.pace).label)}</b></button>
        <button class="tac-sum-pill" onclick="GM.actions.openSchemeModal('offense')"><small>With the Ball</small><b>${GM.core.escapeHtml(team.tactics.offense)}</b></button>
        <button class="tac-sum-pill" onclick="GM.actions.openSchemeModal('defense')"><small>Without the Ball</small><b>${GM.core.escapeHtml(team.tactics.defense)}</b></button>
        <button class="tac-sum-pill" onclick="GM.actions.openDirectivesModal()"><small>Player Directives</small><b>${dirCount ? `${dirCount} Active` : 'Team Default'}</b></button>
      </div>

      ${leftClickActionBar(team, slots, benchList)}

      <div class="tac-workspace">
        <section class="card tac-board-card">
          <header class="card-head">
            <h3>Starting Five · ${GM.core.escapeHtml(team.tactics[side])}</h3>
            <div class="card-side">
              ${moved ? '<button class="link" style="margin-right:10px" onclick="GM.actions.resetSpots()">Reset positions</button>' : ''}
              ${tabBar(side, [['offense', 'Offense'], ['defense', 'Defense']], id => `GM.actions.setTab('boardSide', '${id}')`)}
            </div>
          </header>
          <div class="card-body">
            <p class="note spot-hint">Drag players to swap court slots or sub in from the bench. Left-click any player for quick swaps and directives.</p>
            ${startersBoard(team, slots, side)}
            <p class="note tac-height">${heightLine(state, starters)}</p>
          </div>
        </section>

        <div class="tac-side-col">
          ${benchPanel(team, slots, benchList, rotation)}
          ${worthCard(team, rival)}
        </div>
      </div>

      ${schemeModal(state, team, rival)}
      ${directivesModal(team, slots, benchList)}
    `;
  }

  // ---- Drag & Drop + Left-Click Actions -------------------------------------

  function tacDragStart(ev, id, role) {
    dragInfo = { id, role };
    if (ev && ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', JSON.stringify(dragInfo));
    }
  }

  function tacDragOver(ev) {
    if (!ev) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    const el = ev.currentTarget;
    if (el && el.classList) el.classList.add('drag-over');
  }

  function tacDragLeave(ev) {
    const el = ev && ev.currentTarget;
    if (el && el.classList) el.classList.remove('drag-over');
  }

  function tacDropOnStarter(ev, targetStarterId) {
    if (ev) {
      ev.preventDefault();
      if (ev.currentTarget && ev.currentTarget.classList) ev.currentTarget.classList.remove('drag-over');
    }
    let info = dragInfo;
    if (!info && ev?.dataTransfer) {
      try { info = JSON.parse(ev.dataTransfer.getData('text/plain')); } catch (_) {}
    }
    dragInfo = null;
    if (!info || !info.id || info.id === targetStarterId) return;
    const team = GM.core.getUserTeam();
    activeMenu = null;
    if (info.role === 'starter') {
      if (GM.core.swapStarterSpots(team, info.id, targetStarterId)) applied();
    } else {
      if (GM.core.bringIn(team, targetStarterId, info.id)) {
        GM.actions.takeOverDuty('rotation');
        applied();
      }
    }
  }

  function tacOpenMenu(ev, id, role) {
    if (ev) ev.stopPropagation();
    if (activeMenu && activeMenu.id === id) {
      activeMenu = null;
    } else {
      activeMenu = { id, role };
    }
    GM.ui.renderAll();
  }

  function tacCloseMenu() {
    activeMenu = null;
    GM.ui.renderAll();
  }

  function tacMoveStarter(id, pos) {
    const team = GM.core.getUserTeam();
    if (GM.core.setSpot(team, id, pos)) {
      activeMenu = null;
      applied();
    }
  }

  function tacSubBench(starterId, benchId) {
    const team = GM.core.getUserTeam();
    if (GM.core.bringIn(team, starterId, benchId)) {
      activeMenu = null;
      GM.actions.takeOverDuty('rotation');
      applied();
    }
  }

  function openSchemeModal(tab) {
    activeMenu = null;
    directivesOpen = false;
    schemeTab = tab || schemeTab || 'philosophy';
    schemeOpen = true;
    GM.ui.renderAll();
  }

  function closeSchemeModal() {
    schemeOpen = false;
    GM.ui.renderAll();
  }

  function setSchemeTab(tab) {
    schemeTab = tab;
    GM.ui.renderAll();
  }

  function openDirectivesModal(playerId) {
    activeMenu = null;
    schemeOpen = false;
    if (playerId) directivesPlayerId = playerId;
    if (directivesSide === 'targets') directivesSide = 'offense';
    directivesOpen = true;
    GM.ui.renderAll();
  }

  function closeDirectivesModal() {
    directivesOpen = false;
    targetDraft = null;
    GM.ui.renderAll();
  }

  function selectDirectivesPlayer(playerId) {
    directivesPlayerId = playerId;
    GM.ui.renderAll();
  }

  function setDirectivesSide(side) {
    directivesSide = ['defense', 'targets'].includes(side) ? side : 'offense';
    GM.ui.renderAll();
  }

  // ---- Stat targets ----------------------------------------------------------

  function openStatTargets(playerId) {
    openDirectivesModal(playerId);
    setDirectivesSide('targets');
  }

  /** The numbers on screen: what is being put together, or what he was told last. */
  function draftFor(team, id) {
    if (targetDraft?.id !== id) {
      const rec = GM.core.targetsOf(team)[id];
      targetDraft = { id, want: Object.fromEntries(Object.entries(rec?.want || {}).map(([k, w]) => [k, w.n])) };
    }
    return targetDraft.want;
  }

  /** The numbers you ask one player for, what he normally gives, and what he said to it. */
  function targetsPanel(team, p) {
    const esc = GM.core.escapeHtml;
    const usual = GM.core.usualLines(team)[p.id];
    if (!usual) return `<p class="note">${esc(p.name)} is not in the rotation. Give him minutes first.</p>`;
    const want = draftFor(team, p.id);
    const rec = GM.core.targetsOf(team)[p.id];
    const told = Object.fromEntries(Object.entries(rec?.want || {}).map(([k, w]) => [k, w.n]));
    const changed = Object.keys(GM.core.TARGET_STATS).some(k => want[k] !== told[k]);
    const full = Object.keys(want).length >= GM.core.MOST_TARGETS;
    const rows = Object.entries(GM.core.TARGET_STATS).map(([key, stat]) => {
      const n = want[key];
      const set = n != null;
      const word = set ? GM.core.reachWord(key, n, usual[key]) : null;
      const most = changed ? word?.label === 'Less than usual' : Boolean(rec?.want[key]?.most);
      const press = by => `onclick="GM.actions.nudgeStatTarget('${p.id}', '${key}', ${by})"`;
      return `<div class="tac-target ${set ? 'on' : ''}">
        <b>${stat.label}</b><small>Usually ${usual[key].toFixed(1)}</small>
        <div class="tac-target-step">
          <button ${press(-1)} ${(set ? n <= (stat.less ? 0 : 1) : full || !stat.less) ? 'disabled' : ''} aria-label="Fewer ${stat.unit}">&minus;</button>
          <output>${set ? `${most ? '<i>max</i> ' : ''}${n}` : '&ndash;'}</output>
          <button ${press(1)} ${(set ? n >= stat.max : full) ? 'disabled' : ''} aria-label="More ${stat.unit}">+</button>
        </div>
        <span class="${word ? word.tone : ''}">${word ? word.label : ''}</span>
        ${set ? `<button class="link" onclick="GM.actions.dropStatTarget('${p.id}', '${key}')">Remove</button>` : '<span></span>'}
      </div>`;
    }).join('');
    const record = rec?.games ? `<small>Did it in ${rec.met} of ${GM.core.plural(rec.games, 'game')}</small>` : '';
    return `
      <p class="note">Pick up to three numbers a game and tell him. Shots he takes are shots others give up.</p>
      <div class="tac-targets">${rows}</div>
      <div class="tac-target-tell">
        <button class="btn primary" ${changed ? '' : 'disabled'} onclick="GM.actions.tellStatTargets('${p.id}')">${Object.keys(want).length || !rec ? `Tell ${esc(lastName(p))}` : 'Take his targets away'}</button>
        ${rec && !changed ? `<blockquote>&ldquo;${esc(rec.reply)}&rdquo;${record}</blockquote>` : ''}
      </div>`;
  }

  function nudgeStatTarget(playerId, key, way) {
    const team = GM.core.getUserTeam();
    const stat = GM.core.TARGET_STATS[key];
    const usual = GM.core.usualLines(team)[playerId];
    if (!stat || !usual) return;
    const want = draftFor(team, playerId);
    if (want[key] == null && Object.keys(want).length >= GM.core.MOST_TARGETS) return;
    const from = want[key] ?? Math.round(usual[key]);
    want[key] = GM.core.clamp(from + way * stat.step, stat.less ? 0 : 1, stat.max);
    GM.ui.renderAll();
  }

  function dropStatTarget(playerId, key) {
    delete draftFor(GM.core.getUserTeam(), playerId)[key];
    GM.ui.renderAll();
  }

  function tellStatTargets(playerId) {
    const team = GM.core.getUserTeam();
    const said = GM.core.tellTargets(team, playerId, draftFor(team, playerId));
    targetDraft = null;
    if (!said.ok) GM.ui.showToast(said.message);
    applied();
  }

  function setPlayerDirective(playerId, key, val) {
    const team = GM.core.getUserTeam();
    team.tactics.playerInstructions = team.tactics.playerInstructions || {};
    team.tactics.playerInstructions[playerId] = team.tactics.playerInstructions[playerId] || {};
    team.tactics.playerInstructions[playerId][key] = val;
    if (GM.core.orderFromDirective) GM.core.orderFromDirective(team, playerId, key, val);
    applied();
  }

  function setOffenseOrder(field, playerId) {
    GM.core.setOffenseOrder(GM.core.getUserTeam(), field, playerId || '');
    applied();
  }

  /** Who the offense is built around, and who takes the shots. */
  function orderCard(team, rotation) {
    const order = GM.core.offenseOrder(team);
    const esc = GM.core.escapeHtml;
    const men = (rotation.players || []).filter(p => (rotation.minutesById[p.id] || 0) > 0);
    const pick = (field, chosen, blank) => `
      <div class="tac-order-pick">
        <span>${field === 'builtAround' ? 'Built around' : field === 'first' ? 'Takes the shots' : 'Second option'}</span>
        <div class="tac-order-names">
          <button class="${chosen ? '' : 'on'}" onclick="GM.actions.setOffenseOrder('${field}', '')">${blank}</button>
          ${men.map(p => `<button class="${chosen === p.id ? 'on' : ''}" onclick="GM.actions.setOffenseOrder('${field}', '${p.id}')">${esc(p.name.split(' ').slice(-1)[0])} <em>${Math.round(p.overall)}</em></button>`).join('')}
        </div>
      </div>`;
    const name = id => men.find(p => p.id === id)?.name || GM.core.findPlayerById(id)?.name;
    const shooter = order.first || (order.second === order.builtAround ? '' : order.builtAround);
    const note = order.set
      ? `${name(order.builtAround) || name(shooter)} is who this team is built around. ${name(shooter) || 'Nobody yet'} takes the shots${order.second ? `, and ${name(order.second)} is the second option` : ''}. The rest of the rotation still scores and sets up plays from their minutes, builds and the tactics.`
      : 'Until you choose, the better players still take more of the shots. Pick who this team is built around and who takes the shots.';
    return `
      <section class="card tac-order-card">
        <header class="card-head"><h3>Who we play through</h3></header>
        <div class="card-body">
          <p class="note">${esc(note)}</p>
          <div class="tac-order-grid">
            ${pick('builtAround', order.builtAround, 'Not chosen')}
            ${pick('first', order.first || (order.second === order.builtAround ? '' : order.builtAround), 'Same as built around')}
            ${pick('second', order.second, 'No second option')}
          </div>
        </div>
      </section>`;
  }

  function setOppMatchup(oppPlayerId, field, value) {
    const team = GM.core.getUserTeam();
    team.tactics.oppMatchups = team.tactics.oppMatchups || {};
    team.tactics.oppMatchups[oppPlayerId] = team.tactics.oppMatchups[oppPlayerId] || { defenderId: '', coverage: 'standard' };
    team.tactics.oppMatchups[oppPlayerId][field] = value;
    applied();
  }

  function resetPlayerDirectives(playerId) {
    const team = GM.core.getUserTeam();
    if (team.tactics.playerInstructions) {
      delete team.tactics.playerInstructions[playerId];
      applied();
    }
  }

  function resetSpots() {
    GM.core.getUserTeam().tactics.spots = {};
    activeMenu = null;
    applied();
  }

  // Legacy aliases kept for compatibility
  function pickSpot(id) { tacOpenMenu(null, id, 'starter'); }
  function setSpot(id, pos) { tacMoveStarter(id, pos); }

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
      : inBook ? `<span class="pb-slot">Reserve</span>` : '';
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
  Object.assign(GM.actions, {
    pickSpot, setSpot, resetSpots,
    tacDragStart, tacDragOver, tacDragLeave, tacDropOnStarter,
    tacOpenMenu, tacCloseMenu, tacMoveStarter, tacSubBench,
    openSchemeModal, closeSchemeModal, setSchemeTab,
    openDirectivesModal, closeDirectivesModal, selectDirectivesPlayer,
    setDirectivesSide, openStatTargets, nudgeStatTarget, dropStatTarget, tellStatTargets, setPlayerDirective, setOffenseOrder, setOppMatchup, resetPlayerDirectives,
    togglePlaybook, movePlaybook, resetPlaybook, resetPlaybookUsage
  });

  GM.views.tactics = function viewTactics() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.tacTab || 'plan';
    const tabBar = GM.ui.tabs('tacTab', tab, [['plan', 'Game Plan'], ['playbook', 'Playbook'], ['opponent', 'Scouting Report'], ['badges', 'Rotation Badges']]);
    const body = tab === 'playbook' ? playbookTab(state, team) : tab === 'opponent' ? GM.tabs.nextOpponent(state) : tab === 'badges' ? badgesTab(team) : planTab(state, team);
    return GM.ui.page('Game Plan', `${team.tactics.offense} / ${team.tactics.defense}`, tabBar, body);
  };
})(window.GM = window.GM || {});
