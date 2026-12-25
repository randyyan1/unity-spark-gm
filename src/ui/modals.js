(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  function showModal(html) {
    const modal = document.getElementById('generic-modal');
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (!modal || !backdrop) return;
    modal.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    GM.match.stopMatchLoop();
    const backdrop = document.getElementById('generic-modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
  }

  function handleModalBackdropClick(e) {
    if (e.target && e.target.id === 'generic-modal-backdrop') {
      closeModal();
    }
  }

  function openTeamPage(teamId) {
    const { OWNER_ARCHETYPES } = GM.data;
    const { getTeam, getUserTeam, getTeamPlayers, getTeamPayroll, formatHeight } = GM.core;
    const t = getTeam(teamId) || getUserTeam();
    const nba = getTeamPlayers(t.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const gl = getTeamPlayers(t.id, 'GLEAGUE').sort((a, b) => b.overall - a.overall);
    const owner = OWNER_ARCHETYPES[t.ownerType] || OWNER_ARCHETYPES.balanced;

    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-xl bg-obs-card border border-obs-border flex items-center justify-center font-lexend font-extrabold text-emerald-400">${t.short}</div>
          <div>
            <h3 class="text-xl font-lexend font-bold text-white">${t.name} <span class="text-slate-400 text-sm font-normal">(${t.w}-${t.l})</span></h3>
            <div class="text-xs text-slate-400">${owner.label} • GM: ${t.gm.name} (${t.gm.competency}) • Affiliate: ${t.gName} (${t.gw}-${t.gl})</div>
          </div>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-lg font-bold text-white">${t.prestige}</div><div class="text-[11px] text-slate-400">Prestige</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-lg font-bold text-emerald-400">$${getTeamPayroll(t.id)}M</div><div class="text-[11px] text-slate-400">Payroll</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-lg font-bold text-sky-300">${t.windowState}</div><div class="text-[11px] text-slate-400">Window</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-sm font-bold text-white truncate">${t.staff.headCoach.name}</div><div class="text-[11px] text-slate-400">Head Coach</div></div>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-2">
          <h4 class="text-xs uppercase tracking-wider text-slate-400 font-bold">NBA Roster (Height Everywhere)</h4>
          ${nba.map(p => `
            <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-obs-card/70 border border-obs-border text-xs">
              <div><span class="font-semibold text-white">${p.name}</span> <span class="text-slate-400">• ${p.pos} • ${formatHeight(p.heightCm)}</span></div>
              <span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">${Math.round(p.overall)}</span>
            </div>
          `).join('')}
        </div>
        <div class="space-y-2">
          <h4 class="text-xs uppercase tracking-wider text-slate-400 font-bold">G League Affiliate — ${t.gName}</h4>
          ${gl.map(p => `
            <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-obs-card/70 border border-obs-border text-xs">
              <div><span class="font-semibold text-white">${p.name}</span> <span class="text-slate-400">• ${p.pos} • ${formatHeight(p.heightCm)}</span></div>
              <span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-bold">${Math.round(p.overall)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `);
  }

  function buildConferenceMatrix() {
    const { getState, getUserTeam, getTeamPlayers, computeTeamChemistry } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const chem = computeTeamChemistry(ut, getTeamPlayers(ut.id));
    const injCount = getTeamPlayers(ut.id).filter(p => p.injury).length;
    const activePr = state.promises.filter(p => p.status === 'Active').length;
    const candidates = [];

    if (injCount > 0) {
      candidates.push({
        weight: 90 + injCount * 5,
        reporter: 'Medical Desk',
        q: `${injCount} player(s) are currently on the injury report. Are you adjusting workload or leaning on ${ut.gName}?`
      });
    }
    if (activePr > 0) {
      candidates.push({
        weight: 82,
        reporter: 'Board Beat',
        q: `You still have ${activePr} active promise(s) open. Will you deliver on schedule?`
      });
    }
    candidates.push({
      weight: 75,
      reporter: 'Tactics Desk',
      q: `Sitting at ${ut.w}-${ut.l} with ${chem.chemistry}% chemistry in ${ut.tactics.offense}, how is the locker room responding?`
    });
    if (GM.neural && typeof GM.neural.pickInterview === 'function') {
      return GM.neural.pickInterview(candidates);
    }
    return candidates.sort((a, b) => b.weight - a.weight)[0];
  }

  function openPressConference() {
    const ut = GM.core.getUserTeam();
    const item = buildConferenceMatrix();

    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-sky-400 font-semibold">Data-Driven Conference Matrix • ${item.reporter}</div>
          <h3 class="text-xl font-lexend font-bold text-white">${ut.name} Press Conference</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <p class="p-4 rounded-xl bg-obs-card border border-obs-border text-slate-100 italic">"${item.q}"</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${(GM.neural && GM.neural.interviewChoices ? GM.neural.interviewChoices() : [
          { id: 'passionate', label: '[Passionate]', text: 'We are building a powerhouse from top to bottom!' },
          { id: 'calm', label: '[Calm]', text: 'Steady development, strong coaching trust, and smart cap management.' }
        ]).map(choice => `
          <button onclick="GM.actions.answerPress('${choice.id}')" class="p-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-left transition">
            <div class="text-xs font-bold text-emerald-300">${choice.label}</div>
            <div class="text-sm text-white mt-1">${choice.text}</div>
          </button>
        `).join('')}
      </div>
    `);
  }

  function openQuickSimModal() {
    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Single-Clock Engine</div>
          <h3 class="text-xl font-lexend font-bold text-white">Day-by-Day Clock</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <p class="text-sm text-slate-300">Continue stops when a player wants to talk or a trade offer arrives. On holiday, your staff handle everything until the date you pick.</p>
      <div class="flex flex-wrap gap-3">
        <button onclick="GM.actions.closeModal(); GM.actions.openLiveMatchModal();" class="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm">Play Live 2D Match</button>
        <button onclick="GM.actions.closeModal(); GM.actions.advanceDay();" class="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Advance 1 Day</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        ${[[false, 'Continue until'], [true, 'Go on holiday until']].map(([holiday, title]) => `
          <div class="p-3 rounded-xl bg-obs-card border border-obs-border space-y-2">
            <div class="text-xs font-bold text-white">${title}</div>
            <div class="flex flex-wrap gap-2">${Object.entries(GM.sim.STOPS).map(([id, stop]) => GM.ui.button(stop.label, `GM.actions.advanceUntil('${id}', ${holiday})`)).join('')}</div>
          </div>
        `).join('')}
      </div>
    `);
  }

  function openFibaResultsModal({ tournament, isU19, gold, silver, bronze, mvp }) {
    const { chipPlayer } = GM.ui;
    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Isolated ${isU19 ? 'U19' : 'Senior'} Bracket • ${tournament.host}</div>
          <h3 class="text-xl font-lexend font-bold text-white">${tournament.name}</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center">
          <div class="text-2xl">🥇</div>
          <div class="font-bold text-white mt-1">${gold.flag} ${gold.name}</div>
          <div class="text-xs text-amber-300">GOLD (+2 Rating)</div>
        </div>
        <div class="p-4 rounded-xl bg-slate-500/10 border border-slate-400/30 text-center">
          <div class="text-2xl">🥈</div>
          <div class="font-bold text-white mt-1">${silver.flag} ${silver.name}</div>
          <div class="text-xs text-slate-300">SILVER (+1 Rating)</div>
        </div>
        <div class="p-4 rounded-xl bg-orange-500/10 border border-orange-500/30 text-center">
          <div class="text-2xl">🥉</div>
          <div class="font-bold text-white mt-1">${bronze.flag} ${bronze.name}</div>
          <div class="text-xs text-orange-300">BRONZE</div>
        </div>
      </div>
      <div class="p-4 rounded-xl bg-obs-card border border-obs-border flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs text-slate-400">Isolated Tournament MVP (${isU19 ? 'Age ≤ 19' : 'Senior'})</div>
        <div class="font-semibold text-white">${mvp ? chipPlayer(mvp) : 'National Star'}</div>
      </div>
      <div class="flex justify-end">
        <button onclick="GM.actions.closeModal()" class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Close Results</button>
      </div>
    `);
  }

  function openContractTalks(playerId) {
    const p = GM.core.findPlayerById(playerId);
    if (!p) return;
    const { SQUAD_ROLES } = GM.data;
    const { field, input, select, button } = GM.ui;
    const ask = GM.sim.contractDemand(p);
    const extras = [ask.playerOption ? 'would like a player option' : '', ask.noTrade ? 'wants a no-trade clause' : ''].filter(Boolean).join(' and ');
    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Contract Talks</div>
          <h3 class="text-xl font-lexend font-bold text-white">${p.name}</h3>
          <div class="text-xs text-slate-400">${GM.core.personalityLabel(p)} • ${p.talkRounds == null ? 3 : p.talkRounds} round(s) of talks left • Wage room $${GM.sim.getWageRoom(GM.core.getState().userTeamId)}M</div>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300" aria-label="Close">✕</button>
      </div>
      <p class="p-3 rounded-xl bg-obs-card border border-obs-border text-xs text-slate-200">The agent asks for about <span class="font-bold text-white">$${ask.salary}M over ${ask.years} year(s)</span> as a ${SQUAD_ROLES[ask.squadRole].label.toLowerCase()}${extras ? `, and ${extras}` : ''}. Market value is about $${GM.sim.marketSalary(p)}M.</p>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        ${field('Years', input('contract-years', ask.years, 'type="number" min="1" max="4"'))}
        ${field('Yearly wage ($M)', input('contract-salary', ask.salary, 'type="number" min="1" step="0.1"'))}
        ${field('Signing bonus ($M)', input('contract-bonus', 0, 'type="number" min="0" step="0.5"'))}
        ${field('Squad role', select(Object.entries(SQUAD_ROLES).map(([id, r]) => [id, `${r.label} (${r.minutes} min)`]), ask.squadRole, '', 'id="contract-role"'))}
        ${field('Option year', select([['none', 'None'], ['player', 'Player option'], ['team', 'Team option']], 'none', '', 'id="contract-option"'))}
        ${field('No-trade clause', select([['no', 'No'], ['yes', 'Yes']], 'no', '', 'id="contract-ntc"'))}
      </div>
      <div class="flex justify-end">${button('Submit offer', `GM.actions.submitContractOffer('${p.id}')`, 'primary')}</div>
    `);
  }

  function openLiveMatchModal() {
    const { getState, getUserTeam } = GM.core;
    const state = getState();
    const ut = getUserTeam();
    const fixture = GM.sim.nextUserFixture ? GM.sim.nextUserFixture(state) : null;
    const oppId = fixture ? (fixture.homeId === ut.id ? fixture.awayId : fixture.homeId) : null;
    const opp = state.teams.find(t => t.id === oppId) || state.teams.find(t => t.id !== ut.id) || state.teams[1];
    const homeId = fixture ? fixture.homeId : ut.id;
    const awayId = fixture ? fixture.awayId : opp.id;

    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Live 2D Court Simulation</div>
          <h3 class="text-xl font-lexend font-bold text-white">${GM.core.getTeam(homeId).name} vs ${GM.core.getTeam(awayId).name}</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <div class="flex items-center justify-between px-4 py-2 rounded-xl bg-obs-card border border-obs-border font-lexend">
        <span class="font-bold text-emerald-300">${GM.core.getTeam(homeId).short} <span id="live-home-score" class="text-xl text-white ml-2">0</span></span>
        <span id="live-clock" class="text-xs text-amber-300 font-semibold">Q1 • 12:00</span>
        <span class="font-bold text-sky-300"><span id="live-away-score" class="text-xl text-white mr-2">0</span> ${GM.core.getTeam(awayId).short}</span>
      </div>
      <canvas id="match-canvas" width="960" height="540"></canvas>
      <div class="flex justify-end gap-2">
        <button onclick="GM.actions.finishLiveMatch('${homeId}', '${awayId}')" class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Sim Final & Log Result</button>
      </div>
    `);

    GM.match.startLiveMatchCanvas({
      canvas: document.getElementById('match-canvas'),
      homeScoreEl: document.getElementById('live-home-score'),
      awayScoreEl: document.getElementById('live-away-score'),
      clockEl: document.getElementById('live-clock')
    });
  }

  Object.assign(GM.ui, {
    showModal,
    closeModal,
    handleModalBackdropClick,
    openTeamPage,
    openPressConference,
    openQuickSimModal,
    openFibaResultsModal,
    openLiveMatchModal,
    openContractTalks
  });
})(window.GM = window.GM || {});
