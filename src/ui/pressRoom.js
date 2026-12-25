(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  let conference = null;

  const esc = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const header = (title, note) => GM.ui.modalHead(esc(title), esc(note));

  function effectChips(effect) {
    const names = { fan: 'Fans', media: 'Media', board: 'Board', squad: 'Squad' };
    return Object.keys(names).filter(k => effect[k]).map(k => GM.ui.tag(`${names[k]} ${effect[k] > 0 ? '+' : ''}${effect[k]}`, effect[k] > 0 ? 'good' : 'warn')).join('');
  }

  function logHtml(entry) {
    const reaction = entry.reaction ? `<small>${esc(entry.reaction.name)} ${entry.reaction.swing > 0 ? 'liked that' : 'did not like that'}.</small>` : '';
    const stale = entry.stale ? '<small>The room saw that answer coming, so it got little coverage.</small>' : '';
    return `<div class="quote"><p>${esc(entry.question)}</p><b>"${esc(entry.answer)}"</b><div class="tools">${effectChips(entry.effect)}</div>${reaction}${stale}</div>`;
  }

  function lobby() {
    const { button } = GM.ui;
    const state = GM.core.getState();
    const press = GM.interviews.ensurePress(state);
    const type = press.pending ? press.pending.type : 'general';
    GM.ui.showModal(`
      ${header(GM.interviews.TYPE_LABELS[type], press.pending ? 'The media are waiting' : 'Press room')}
      <div class="split">
        ${press.journalists.map(j => `
          <div class="reporter"><span class="post-mark">${esc(j.name[0])}</span><div><b>${esc(j.name)}</b><small>${esc(j.outlet)}, ${GM.data.PRESS.JOURNALIST_STYLES[j.style].label.toLowerCase()}</small></div><span>Relationship <b class="fig ${j.relation >= 60 ? 'text-emerald-300' : j.relation < 40 ? 'text-amber-300' : ''}">${j.relation}</b></span></div>`).join('')}
      </div>
      <div class="modal-foot">
        ${press.pending ? button('Skip it', 'GM.actions.skipPress()') + button('Send the head coach', 'GM.actions.delegatePress()') : ''}
        ${button('Take questions', 'GM.actions.startPress()', 'primary')}
      </div>`);
  }

  function renderQuestion() {
    const press = GM.interviews.ensurePress(GM.core.getState());
    const q = conference.questions[conference.index];
    const j = press.journalists.find(x => x.id === q.journalistId);
    const last = conference.log[conference.log.length - 1];
    GM.ui.showModal(`
      ${header(conference.label, `Question ${conference.index + 1} of ${conference.questions.length}`)}
      ${last ? logHtml(last) : ''}
      <div class="question"><small>${esc(j.name)}, ${esc(j.outlet)}${q.followUp ? ', follow-up' : ''}</small><p>${esc(q.text)}</p></div>
      <div class="answers">
        ${q.answers.map(a => `<button onclick="GM.actions.answerPress('${a.id}')"><b>${a.label}</b><span>${esc(a.text)}</span></button>`).join('')}
      </div>`);
  }

  function renderSummary(kicker) {
    GM.ui.showModal(`
      ${header(conference.headline, kicker)}
      <div class="tools">${effectChips(conference.totals) || GM.ui.empty('Nobody’s opinion moved much.')}</div>
      <div class="stack">${conference.log.map(logHtml).join('')}</div>
      <div class="modal-foot">${GM.ui.button('Done', 'GM.actions.closeModal()', 'primary')}</div>`);
  }

  function startPress() {
    conference = GM.interviews.startConference();
    renderQuestion();
  }

  /** The full words of an answer to the question on screen. */
  const pressAnswer = id => (conference && !conference.done ? conference.questions[conference.index].answers.find(a => a.id === id)?.text : '') || '';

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
    const { button, playerCard, card, row, knownRating } = GM.ui;
    GM.ui.showModal(`
      ${header(`Prospect interview: ${p.name}`, `${left} question${left === 1 ? '' : 's'} left this season`)}
      <div class="talks">
        ${playerCard(p, { rating: knownRating(p), line: p.archetype })}
        <div class="stack">
          <p>${p.pos}, ${Math.floor(p.age)}, ${GM.core.formatHeight(p.heightCm)}. Came through a ${esc(p.newgen.route)}.</p>
          ${quote ? `<div class="question"><small>${esc(p.name)}</small><p>${esc(quote)}</p></div>` : ''}
          <div class="tools">
            ${Object.entries(GM.newgen.TOPICS).map(([id, t]) => {
              const asked = p.newgen.known.includes(id);
              return button(`${t.label}${asked ? ' (asked)' : ''}`, `GM.actions.askProspect('${p.id}', '${id}')`, 'primary', asked || !left);
            }).join('')}
          </div>
          ${known.length ? card('What you know', known.map(k => row(`<span class="capitalize">${k.trait}</span>`, `<b>${k.word}</b>`)).join('')) : ''}
          ${p.newgen.known.length === 3 ? `<p>Your read: <b>${esc(GM.newgen.personalityLabel(p))}</b>, ${esc(p.newgen.media.toLowerCase())} with the media.</p>` : ''}
        </div>
      </div>`);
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
    pressAnswer,
    answerPress,
    delegatePress,
    skipPress,
    openProspectInterview,
    askProspect
  });
})(window.GM = window.GM || {});
