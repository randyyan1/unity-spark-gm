(function (GM) {
  'use strict';

  GM.views = GM.views || {};
  GM.actions = GM.actions || {};

  // The rotation: press two players, or drag one onto the other, and they trade places.
  // Minutes are flexible targets (auto-balanced in game based on stamina, hot/cold form, agreed role and multi-position coverage).

  let picked = '';
  let history = [];
  let historyOf = '';

  const club = () => GM.core.getUserTeam();
  const duties = () => GM.core.getState().duties;

  /** Undo only reaches back over today's changes. After a day the staff, injuries or trades may have moved things. */
  function past() {
    const { userTeamId, season, dayOfYear, players } = GM.core.getState();
    const squad = players.filter(p => p.teamId === userTeamId).map(p => p.id).join();
    const now = [userTeamId, season, dayOfYear, squad].join('|');
    if (historyOf !== now) {
      history = [];
      historyOf = now;
    }
    return history;
  }

  /** Runs a change. The assistant stops setting the rotation once you touch it. */
  function change(run, quiet = false) {
    const { rotation, starters } = club().tactics;
    const before = JSON.stringify({ rotation: rotation || [], starters: starters || [], duty: duties().rotation, target: GM.core.getTeamPlayers(club().id).map(p => [p.id, p.targetMpg]) });
    if (run(club()) === false) return;
    past().push(before);
    GM.actions.takeOverDuty('rotation');
    GM.core.saveState();
    if (!quiet) GM.ui.renderAll();
  }

  function undoRotation() {
    const last = past().pop();
    if (!last) return;
    const { rotation, starters, duty, target } = JSON.parse(last);
    Object.assign(club().tactics, { rotation, starters });
    duties().rotation = duty;
    target.forEach(([id, minutes]) => { GM.core.findPlayerById(id).targetMpg = minutes; });
    picked = '';
    GM.core.saveState();
    GM.ui.renderAll();
  }

  const isStarter = id => GM.core.depthOf(club()).five.some(r => r.p.id === id);
  /** Two starters have nothing to trade. */
  const canSwap = (a, b) => a && a !== b && !(isStarter(a) && isStarter(b));

  function swapRotation(a, b) {
    picked = '';
    if (canSwap(a, b)) change(team => GM.core.swapPlaces(team, a, b));
    else GM.ui.renderAll();
  }

  function pickRotation(id) {
    if (canSwap(picked, id)) return swapRotation(picked, id);
    picked = picked === id ? '' : id;
    GM.ui.renderAll();
    document.querySelector(`[data-man="${id}"] .rot-who`)?.focus({ preventScroll: true });
  }

  function stepRotation(id, by) {
    const { five, bench } = GM.core.depthOf(club());
    const now = [...five, ...bench].find(r => r.p.id === id).minutes;
    change(team => GM.core.setMinutes(team, id, now + by));
    document.querySelector(`[data-man="${id}"] [data-step="${by}"]`)?.focus({ preventScroll: true });
  }

  /** A typed number. The screen is drawn a moment later, so a press on a button that ends the typing still lands. */
  function typeRotation(id, minutes) {
    change(team => GM.core.setMinutes(team, id, minutes === '' ? NaN : Number(minutes)), true);
    setTimeout(() => { if (GM.core.getState().ui.view === 'rotation') GM.ui.renderAll(); }, 250);
  }

  function toggleRotationPos(id, pos) {
    if (!GM.core.toggleEligiblePos(club(), id, pos)) return;
    GM.core.saveState();
    GM.ui.renderAll();
  }

  function setRotationRole(id, role) {
    const result = GM.sim.setSquadRole(id, role);
    GM.ui.renderAll();
    if (result?.message) GM.ui.showToast(result.message);
  }

  const shareRotation = () => change(team => GM.core.evenOut(team));
  const staffRotation = () => change(team => GM.sim.autoRotation(team));

  // ---- dragging ---------------------------------------------------------------------

  const manAt = e => e.target.closest?.('.rot-man');
  const drag = {
    start(e) {
      picked = '';
      e.dataTransfer.setData('text/plain', manAt(e).dataset.man);
      e.dataTransfer.effectAllowed = 'move';
      drag.id = manAt(e).dataset.man;
    },
    over(e) {
      const man = manAt(e);
      if (!man || !canSwap(drag.id, man.dataset.man)) return;
      e.preventDefault();
      man.classList.add('over');
    },
    leave(e) {
      const man = manAt(e);
      if (man && !man.contains(e.relatedTarget)) man.classList.remove('over');
    },
    drop(e) {
      e.preventDefault();
      swapRotation(drag.id, manAt(e)?.dataset.man);
    }
  };

  // ---- the screen ---------------------------------------------------------------------

  function posPills(p) {
    const allowed = GM.core.eligiblePositions(p);
    const all = GM.core.POSITIONS || ['PG', 'SG', 'SF', 'PF', 'C'];
    return `<span class="rot-pos-pills" title="Positions this player can cover in auto-subs (not 1-for-1)">${all.map(pos => {
      const on = allowed.includes(pos);
      const nat = pos === p.pos;
      return `<button type="button" class="rot-pos-pill ${on ? 'on' : ''} ${nat ? 'nat' : ''}" onclick="event.stopPropagation(); GM.actions.toggleRotationPos('${p.id}', '${pos}')" aria-pressed="${on}">${pos}</button>`;
    }).join('')}</span>`;
  }

  function roleSelect(p) {
    const opts = Object.entries(GM.data.SQUAD_ROLES || {}).map(([id, r]) =>
      `<option value="${id}" ${(p.squadRole || 'rotation') === id ? 'selected' : ''}>${r.label}</option>`
    ).join('');
    return `<select class="rot-role" aria-label="Agreed role for ${p.name}" onchange="GM.actions.setRotationRole('${p.id}', this.value)">${opts}</select>`;
  }

  function man({ p, minutes }, standIn) {
    const { face, attr } = GM.ui;
    const vision = Math.round(GM.core.visionOf(p));
    const out = p.injury ? `<em class="bad">Out ${GM.core.plural(p.injury.daysLeft, 'day')}${standIn ? `, ${standIn.name.split(' ').slice(1).join(' ') || standIn.name} starts` : ''}</em>` : '';
    const swap = canSwap(picked, p.id);
    const step = (by, label) => `<button data-step="${by}" aria-label="${label} target minutes for ${p.name}" onclick="GM.actions.stepRotation('${p.id}', ${by})">${by > 0 ? '+' : '&minus;'}</button>`;
    return `
      <li class="rot-man rot-man-flex ${p.id === picked ? 'on' : ''} ${swap ? 'can-swap' : ''} ${minutes ? '' : 'idle'}" data-man="${p.id}" data-ctx-player="${p.id}" draggable="true">
        <div class="rot-who-col">
          <button class="rot-who" aria-pressed="${p.id === picked}" onclick="GM.actions.pickRotation('${p.id}')">
            ${face(p)}<span><b>${p.name}</b><small>${GM.core.placeOf(club(), p) !== p.pos ? `${GM.core.placeOf(club(), p)} (${GM.core.posLabel(p)})` : GM.core.posLabel(p)}, ${GM.core.ratingAt(p, GM.core.placeOf(club(), p))}${out ? `. ${out}` : ''}</small></span>${swap ? '<i>Swap</i>' : ''}
          </button>
          ${posPills(p)}
        </div>
        <span class="rot-role-wrap">${roleSelect(p)}</span>
        <span class="rot-figs">${attr(Math.round(p.fitness || 90))}${attr(vision)}</span>
        <span class="rot-min">${step(-2, 'Fewer')}<input type="number" min="0" max="42" value="${minutes}" aria-label="Target minutes for ${p.name}" onchange="GM.actions.typeRotation('${p.id}', this.value)" />${step(2, 'More')}</span>
      </li>`;
  }

  const list = rows => `
    <div class="rot-heads rot-heads-flex" aria-hidden="true"><span>Agreed role</span><span>Fit</span><span>Plan</span><span>Target min</span></div>
    <ul class="rot-list" ondragstart="GM.ui.rotationDrag.start(event)" ondragover="GM.ui.rotationDrag.over(event)" ondragleave="GM.ui.rotationDrag.leave(event)" ondrop="GM.ui.rotationDrag.drop(event)">${rows.join('')}</ul>`;

  /** Who starts for each starter who is out, in the order of `five`. */
  function standIns(team, five) {
    const tonight = GM.core.startingFive(team, GM.sim.selectRotation(team));
    const extra = tonight.filter(p => !five.some(r => r.p === p));
    const outs = five.filter(r => r.p.injury);
    const pairs = new Map();
    outs.forEach(r => {
      const at = Math.max(0, extra.findIndex(p => GM.core.placeOf(team, p) === GM.core.placeOf(team, r.p)));
      pairs.set(r.p.id, extra.splice(at, 1)[0]);
    });
    return pairs;
  }

  GM.views.rotation = function viewRotation() {
    const { button, card } = GM.ui;
    const team = club();
    const { five, bench } = GM.core.depthOf(team);
    const rows = [...five, ...bench];
    if (picked && !rows.some(r => r.p.id === picked)) picked = '';
    const total = rows.reduce((s, r) => s + r.minutes, 0);
    const subs = standIns(team, five);
    const assistant = GM.staff.voice(team, GM.data.DUTIES.rotation.by).name;
    const chosen = picked && GM.core.findPlayerById(picked);
    const hint = chosen
      ? `<b>${chosen.name}</b> trades places with whoever you press next. <button class="link" onclick="GM.actions.openPlayerModal('${picked}')">Player page</button> <button class="link" onclick="GM.actions.pickRotation('${picked}')">Cancel</button>`
      : 'Set target minutes, agreed roles, and multi-position coverage. Auto-subs adjust live for hot/cold play, stamina, and role.';
    return GM.ui.page('Rotation', '', `<div class="tools">
        ${button('Undo', 'GM.actions.undoRotation()', 'plain', !past().length)}
        ${button("Use the staff's pick", 'GM.actions.staffRotation()')}
      </div>`, `
      <div class="rot-bar">
        <p class="no-links">${hint}</p>
        <p class="rot-total"><span>Target total: <b>${total} min</b> <small class="pf-muted">(auto-balanced to 240 in game)</small></span></p>
      </div>
      <div class="split top">
        ${card('Starting five', list(five.map(r => man(r, subs.get(r.p.id)))))}
        ${card('Bench', list(bench.map(r => man(r))))}
      </div>
      <p class="note no-links">${team.tactics.matchPlan?.restStars ? 'Your two busiest players are being rested, so they play 26 minutes at most. ' : ''}${duties().rotation
        ? `${assistant} sets this every day until you change something.`
        : `You set this. <button class="link" onclick="GM.actions.toggleDuty('rotation')">Leave it to ${assistant}</button>`}</p>`);
  };

  GM.ui.rotationDrag = drag;
  Object.assign(GM.actions, { pickRotation, swapRotation, stepRotation, typeRotation, shareRotation, staffRotation, undoRotation, toggleRotationPos, setRotationRole });
})(window.GM = window.GM || {});
