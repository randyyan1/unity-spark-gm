(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewCalendar() {
    const { PHASES, CBA } = GM.data;
    const { getState, getTeam } = GM.core;
    const state = getState();
    GM.sim.ensureSchedule(state);
    const next = GM.sim.nextUserFixture(state);
    const start = Math.max(1, (state.gamesPlayed || 0) + 1);
    const span = state.ui.calendarSpan || 14;
    const rounds = (state.schedule || []).slice(start - 1, start - 1 + span);
    const recent = (state.schedule || []).filter(r => r.games.some(g => g.played)).slice(-5).reverse();

    return `
      <div class="space-y-5">
        <div class="p-5 rounded-2xl bg-obs-panel border border-obs-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">${PHASES[state.phaseIndex]} • Day ${state.dayOfYear}</div>
            <h2 class="text-xl font-lexend font-bold text-white">Season Calendar</h2>
            <p class="text-xs text-slate-400 mt-1">Advance the existing day clock to play the next scheduled slate. Regular season is ${CBA.REG_GAMES} games.</p>
          </div>
          <div class="flex gap-2">
          ${GM.sim.nextUserMatch(state) ? '<button onclick="GM.actions.openMatch()" class="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs">Coach Next Match</button>' : ''}
          <button onclick="GM.actions.advanceDay()" class="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs">
            ${state.phaseIndex === 6 ? GM.data.DRAFT_STAGES[state.draft.stage].next : 'Advance 1 Day'}
          </button>
          </div>
        </div>

        <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border">
          <h3 class="font-lexend font-bold text-sm text-white mb-2">Next Fixture</h3>
          ${next ? `
            <div class="text-sm text-slate-200">Round ${next.round}: ${getTeam(next.awayId).name} at ${getTeam(next.homeId).name}</div>
            <div class="text-xs text-slate-400 mt-1">${next.homeId === state.userTeamId ? 'Home date' : 'Road date'} • Game ${state.gamesPlayed + 1} of ${CBA.REG_GAMES}</div>
          ` : `<div class="text-xs text-slate-400">${state.phaseIndex === 5 ? 'Coach your playoff game, or advance the day to sim it.' : state.phaseIndex === 6 ? 'Offseason. The draft, contracts and board review are open.' : 'No upcoming regular-season game on the book.'}</div>`}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-lexend font-bold text-sm text-white">Upcoming Slate</h3>
            ${rounds.map(round => {
              const game = round.games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
              if (!game) return '';
              const oppId = game.homeId === state.userTeamId ? game.awayId : game.homeId;
              return `
                <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
                  <span class="text-white font-semibold">Gm ${round.round} • ${game.homeId === state.userTeamId ? 'vs' : '@'} ${getTeam(oppId).short}</span>
                  <span class="text-slate-400">${game.played ? `${game.hScore}-${game.aScore}` : 'Scheduled'}</span>
                </div>
              `;
            }).join('') || '<div class="text-xs text-slate-400">No remaining regular-season games.</div>'}
          </div>
          <div class="p-4 rounded-2xl bg-obs-panel border border-obs-border space-y-2">
            <h3 class="font-lexend font-bold text-sm text-white">Recent Results</h3>
            ${recent.map(round => {
              const game = round.games.find(g => g.homeId === state.userTeamId || g.awayId === state.userTeamId);
              if (!game) return '';
              return `
                <div class="p-3 rounded-xl bg-obs-card border border-obs-border flex items-center justify-between text-xs">
                  <span class="text-white font-semibold">${getTeam(game.homeId).short} vs ${getTeam(game.awayId).short}</span>
                  <span class="text-emerald-300 font-bold">${game.hScore}-${game.aScore}</span>
                </div>
              `;
            }).join('') || '<div class="text-xs text-slate-400">No results logged yet. Advance a day to tip off.</div>'}
          </div>
        </div>
      </div>
    `;
  }

  GM.views.calendar = viewCalendar;
})(window.GM = window.GM || {});
