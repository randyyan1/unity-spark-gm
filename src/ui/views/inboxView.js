(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function viewInbox() {
    const state = GM.core.getState();
    const filter = state.ui.inboxFilter || 'all';
    const items = (state.inbox || []).filter(item => filter === 'all' || item.category === filter);
    const cats = [
      ['all', 'All'],
      ['result', 'Results'],
      ['squad', 'Players'],
      ['injury', 'Injuries'],
      ['board', 'Board'],
      ['offer', 'Offers'],
      ['scout', 'Scouting'],
      ['contract', 'Contracts'],
      ['finance', 'Finance'],
      ['awards', 'Awards'],
      ['draft', 'Draft']
    ];

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-xl font-lexend font-bold text-white">Front Office Inbox</h2>
            <p class="text-xs text-slate-400">Results, injuries, board notes, scout filings, and trade offers.</p>
          </div>
          <button onclick="GM.actions.markAllInboxRead()" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-obs-card border border-obs-border text-slate-200">Mark All Read</button>
        </div>
        <div class="flex flex-wrap gap-2">
          ${cats.map(([k, lbl]) => `
            <button onclick="GM.actions.setInboxFilter('${k}')" class="px-3 py-1.5 rounded-xl text-xs font-bold ${filter === k ? 'bg-emerald-500 text-slate-950' : 'bg-obs-panel text-slate-300 border border-obs-border'}">${lbl}</button>
          `).join('')}
        </div>
        <div class="space-y-2.5">
          ${items.map(item => `
            <div class="p-4 rounded-2xl bg-obs-panel border ${item.unread ? 'border-emerald-500/40' : 'border-obs-border'} space-y-2">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-white">${item.title || 'Update'}</span>
                <span class="px-2 py-0.5 rounded bg-obs-card text-amber-300 font-bold uppercase">${item.category || 'board'}</span>
              </div>
              <p class="text-xs text-slate-300">${item.body || ''}</p>
              <div class="text-[11px] text-slate-500">Season ${item.season || state.season} • Day ${item.day || state.dayOfYear}${item.status ? ` • ${item.status}` : ''}</div>
              ${item.category === 'squad' ? `<button onclick="GM.actions.setTab('staffTab', 'room', 'staff')" class="px-3 py-1.5 rounded-xl bg-obs-card border border-obs-border text-xs font-semibold text-slate-200">Open Dressing Room</button>` : ''}
              ${item.category === 'offer' && item.status === 'open' && item.offerId ? `
                <div class="flex gap-2">
                  <button onclick="GM.actions.respondToOffer('${item.offerId}', true)" class="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold">Accept Offer</button>
                  <button onclick="GM.actions.respondToOffer('${item.offerId}', false)" class="px-3 py-1.5 rounded-xl bg-obs-card border border-obs-border text-xs font-semibold text-slate-200">Decline</button>
                  <button onclick="GM.actions.negotiateOffer('${item.offerId}')" class="px-3 py-1.5 rounded-xl bg-obs-card border border-obs-border text-xs font-semibold text-slate-200">Negotiate</button>
                </div>
              ` : ''}
            </div>
          `).join('') || '<div class="text-xs text-slate-400">No inbox items in this filter.</div>'}
        </div>
      </div>
    `;
  }

  GM.views.inbox = viewInbox;
})(window.GM = window.GM || {});
