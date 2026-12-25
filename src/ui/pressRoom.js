(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  let conference = null;

  const esc = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function header(kicker, title) {
    return `
      <div class="flex items-start justify-between gap-4 border-b border-obs-border pb-3">
        <div>
          <div class="text-xs uppercase tracking-wider text-sky-400 font-semibold">${esc(kicker)}</div>
          <h3 class="text-xl font-lexend font-bold text-white">${esc(title)}</h3>
        </div>
        <button onclick="GM.actions.closeModal()" class="p-2 rounded-lg bg-obs-card hover:bg-obs-border text-slate-300" aria-label="Close">✕</button>
      </div>`;
  }

  function effectChips(effect) {
    const names = { fan: 'Fans', media: 'Media', board: 'Board', squad: 'Squad' };
    return Object.keys(names).filter(k => effect[k]).map(k => `
      <span class="px-2 py-0.5 rounded-md text-xs font-semibold ${effect[k] > 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}">${names[k]} ${effect[k] > 0 ? '+' : ''}${effect[k]}</span>`).join('');
  }

  function logHtml(entry) {
    const reaction = entry.reaction ? `<div class="text-xs text-slate-400">${esc(entry.reaction.name)} ${entry.reaction.swing > 0 ? 'liked that' : 'did not like that'}.</div>` : '';
    const stale = entry.stale ? '<div class="text-xs text-slate-400">The room saw that answer coming, so it got little coverage.</div>' : '';
    return `
      <div class="p-3 rounded-xl bg-obs-card border border-obs-border space-y-1">
        <div class="text-sm text-slate-300">${esc(entry.question)}</div>
        <div class="text-sm text-white">"${esc(entry.answer)}"</div>
        <div class="flex flex-wrap gap-1.5">${effectChips(entry.effect)}</div>${reaction}${stale}
      </div>`;
  }

  function lobby() {
    const state = GM.core.getState();
    const press = GM.interviews.ensurePress(state);
    const type = press.pending ? press.pending.type : 'general';
    GM.ui.showModal(`
      ${header(press.pending ? 'The media are waiting' : 'Press room', GM.interviews.TYPE_LABELS[type])}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        ${press.journalists.map(j => `
          <div class="p-3 rounded-xl bg-obs-card border border-obs-border">
            <div class="text-sm font-semibold text-white">${esc(j.name)}</div>
            <div class="text-xs text-slate-400">${esc(j.outlet)}, ${GM.data.PRESS.JOURNALIST_STYLES[j.style].label.toLowerCase()}</div>
            <div class="text-xs mt-1 ${j.relation >= 60 ? 'text-emerald-300' : j.relation < 40 ? 'text-amber-300' : 'text-slate-300'}">Relationship ${j.relation}</div>
          </div>`).join('')}
      </div>
      <div class="flex flex-wrap gap-2 justify-end">
        ${press.pending ? `
          <button onclick="GM.actions.skipPress()" class="px-4 py-2 rounded-xl bg-obs-bg hover:bg-obs-border border border-obs-border text-slate-200 text-sm font-semibold">Skip it</button>
          <button onclick="GM.actions.delegatePress()" class="px-4 py-2 rounded-xl bg-obs-bg hover:bg-obs-border border border-obs-border text-slate-200 text-sm font-semibold">Send the head coach</button>` : ''}
        <button onclick="GM.actions.startPress()" class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold">Take questions</button>
      </div>`);
  }

  function renderQuestion() {
    const press = GM.interviews.ensurePress(GM.core.getState());
    const q = conference.questions[conference.index];
    const j = press.journalists.find(x => x.id === q.journalistId);
    const last = conference.log[conference.log.length - 1];
    GM.ui.showModal(`
      ${header(`Question ${conference.index + 1} of ${conference.questions.length}`, conference.label)}
      ${last ? logHtml(last) : ''}
      <div class="p-4 rounded-xl bg-obs-card border border-obs-border">
        <div class="text-xs text-slate-400">${esc(j.name)}, ${esc(j.outlet)}${q.followUp ? ', follow-up' : ''}</div>
        <p class="text-white mt-1">"${esc(q.text)}"</p>
      </div>
      <div class="grid grid-cols-1 gap-2">
        ${q.answers.map(a => `
          <button onclick="GM.actions.answerPress('${a.id}')" class="p-3 rounded-xl bg-obs-bg hover:bg-emerald-500/15 border border-obs-border hover:border-emerald-500/40 text-left transition">
            <span class="text-xs font-bold text-emerald-300">${a.label}</span>
            <span class="block text-sm text-white">${esc(a.text)}</span>
          </button>`).join('')}
      </div>`);
  }

  function renderSummary(kicker) {
    GM.ui.showModal(`
      ${header(kicker, conference.headline)}
      <div class="flex flex-wrap gap-1.5">${effectChips(conference.totals) || '<span class="text-sm text-slate-300">Nobody’s opinion moved much.</span>'}</div>
      <div class="space-y-2">${conference.log.map(logHtml).join('')}</div>
      <div class="flex justify-end">
        <button onclick="GM.actions.closeModal()" class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">Done</button>
      </div>`);
  }

  function startPress() {
    conference = GM.interviews.startConference();
    renderQuestion();
  }

  function answerPress(answerId) {
    if (!conference || conference.done) return;
    GM.interviews.answerQuestion(conference, answerId);
    if (!conference.done) {
      renderQuestion();
      return;
    }
    GM.ui.renderAll();
    renderSummary('Tomorrow’s headline');
  }

  function delegatePress() {
    conference = GM.interviews.delegate();
    GM.ui.renderAll();
    renderSummary('Your head coach spoke for you');
  }

  function skipPress() {
    GM.interviews.skip();
    GM.ui.closeModal();
    GM.ui.renderAll();
    GM.ui.showToast('You skipped the press. The media noticed.');
  }

  function openProspectInterview(playerId, quote) {
    const state = GM.core.getState();
    const p = state.draftClass.find(x => x.id === playerId);
    if (!p || !p.newgen) return;
    const left = GM.newgen.interviewBudget(state);
    const known = GM.newgen.knownTraits(p);
    GM.ui.showModal(`
      ${header(`Prospect interview, ${left} questions left this season`, p.name)}
      <div class="text-sm text-slate-300">${p.pos}, ${Math.floor(p.age)}, ${GM.core.formatHeight(p.heightCm)}. Came through a ${esc(p.newgen.route)}.</div>
      ${quote ? `<p class="p-4 rounded-xl bg-obs-card border border-obs-border text-white">${esc(quote)}</p>` : ''}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        ${Object.entries(GM.newgen.TOPICS).map(([id, t]) => {
          const asked = p.newgen.known.includes(id);
          return `<button ${asked || !left ? 'disabled' : ''} onclick="GM.actions.askProspect('${p.id}', '${id}')" class="p-3 rounded-xl border text-sm font-semibold ${asked || !left ? 'bg-obs-bg border-obs-border text-slate-500' : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-white'}">${t.label}${asked ? ' (asked)' : ''}</button>`;
        }).join('')}
      </div>
      ${known.length ? `<div class="grid grid-cols-2 gap-2 text-sm">${known.map(k => `<div class="p-3 rounded-xl bg-obs-bg border border-obs-border flex justify-between gap-2"><span class="capitalize text-slate-400">${k.trait}</span><span class="text-white font-semibold">${k.word}</span></div>`).join('')}</div>` : ''}
      ${p.newgen.known.length === 3 ? `<div class="text-sm text-slate-300">Your read: <span class="text-white font-semibold">${esc(GM.newgen.personalityLabel(p))}</span>, ${esc(p.newgen.media.toLowerCase())} with the media.</div>` : ''}`);
  }

  function askProspect(playerId, topic) {
    const result = GM.newgen.interviewProspect(playerId, topic);
    GM.ui.renderAll();
    if (result.ok) openProspectInterview(playerId, result.quote);
    else GM.ui.showToast(result.message);
  }

  Object.assign(GM.ui, {
    openPressConference: lobby,
    startPress,
    answerPress,
    delegatePress,
    skipPress,
    openProspectInterview,
    askProspect
  });
})(window.GM = window.GM || {});
