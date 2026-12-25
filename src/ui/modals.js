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

  function openPlayerModal(playerId) {
    const { BADGE_TIERS } = GM.data;
    const { findPlayerById, getTeam, formatHeight } = GM.core;
    const p = findPlayerById(playerId);
    if (!p) return;
    const team = p.teamId ? getTeam(p.teamId) : null;

    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs text-emerald-400 font-semibold">${p.pos} • ${formatHeight(p.heightCm)} • Age ${Math.floor(p.age)} • ${p.archetype} • ${p.league}</div>
          <h3 class="text-2xl font-lexend font-bold text-white">${p.name}</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-2xl font-extrabold text-emerald-400">${GM.sim.scoutingViewLabel && p.teamId !== GM.core.getState().userTeamId ? GM.sim.scoutingViewLabel(p).split(' / ')[0].replace('OVR ', '') : Math.round(p.overall)}</div><div class="text-xs text-slate-400">Overall</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-2xl font-extrabold text-sky-300">${p.teamId === GM.core.getState().userTeamId || p.scouted ? p.pa : '??'}</div><div class="text-xs text-slate-400">Potential</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-2xl font-extrabold text-amber-300">$${p.salary}M</div><div class="text-xs text-slate-400">Salary • ${p.contractYears || 0}y</div></div>
        <div class="p-3 rounded-xl bg-obs-card border border-obs-border"><div class="text-sm font-bold text-white mt-1">${team ? team.name : 'Free / Global'}</div><div class="text-xs text-slate-400">Affiliation</div></div>
      </div>
      <div class="grid grid-cols-3 gap-2 text-xs">
        <div class="p-3 rounded-xl bg-obs-bg border border-obs-border">Morale ${Math.round(p.morale || 75)}</div>
        <div class="p-3 rounded-xl bg-obs-bg border border-obs-border">Form ${Math.round(p.form || 74)}</div>
        <div class="p-3 rounded-xl bg-obs-bg border border-obs-border">Fitness ${Math.round(p.fitness || 90)}</div>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        ${Object.entries(p.buckets).map(([k, v]) => `<div class="p-3 rounded-xl bg-obs-bg border border-obs-border flex justify-between"><span class="capitalize text-slate-400">${k}</span><span class="font-bold text-white">${v}</span></div>`).join('')}
      </div>
      <div class="flex flex-wrap gap-2">
        ${(p.badges || []).map(b => `<span class="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">${b.id.replace('_', ' ')} • ${BADGE_TIERS[b.tier] || 'Bronze'}</span>`).join('')}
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
      <p class="text-sm text-slate-300">Every button press advances exactly 1 day. Rivals simulate in the background alongside injury healing and scouting.</p>
      <div class="flex flex-wrap gap-3">
        <button onclick="GM.actions.closeModal(); GM.actions.openLiveMatchModal();" class="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm">Play Live 2D Match</button>
        <button onclick="GM.actions.closeModal(); GM.actions.advanceDay();" class="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Advance 1 Day (Rivals Sim Insidiously)</button>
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
    const market = GM.sim.marketSalary ? GM.sim.marketSalary(p) : p.salary;
    showModal(`
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Contract Talks</div>
          <h3 class="text-xl font-lexend font-bold text-white">${p.name}</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300">✕</button>
      </div>
      <p class="text-xs text-slate-400">Market estimate $${market}M. Offer must fit the wage budget. Morale ${Math.round(p.morale || 75)} affects the reply.</p>
      <div class="grid grid-cols-2 gap-3">
        <label class="text-xs space-y-1"><span class="text-slate-400">Years</span><input id="contract-years" type="number" min="1" max="4" value="2" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white" /></label>
        <label class="text-xs space-y-1"><span class="text-slate-400">Wage ($M)</span><input id="contract-salary" type="number" min="1" step="0.1" value="${market}" class="w-full p-2.5 rounded-xl bg-obs-card border border-obs-border text-white" /></label>
      </div>
      <div class="flex justify-end">
        <button onclick="GM.actions.submitContractOffer('${p.id}')" class="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-sm">Submit Offer</button>
      </div>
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
    openPlayerModal,
    openPressConference,
    openQuickSimModal,
    openFibaResultsModal,
    openLiveMatchModal,
    openContractTalks
  });
})(window.GM = window.GM || {});
