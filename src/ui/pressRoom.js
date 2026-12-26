(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * The press room, full screen: the sit-down about four hours before a game and the conference after it.
   * `room` is what is on screen: { step: 'lobby' | 'question' | 'answer' | 'summary', conf, chosen, seat, then, set }.
   */
  let room = null;

  const esc = text => GM.core.escapeHtml(String(text));
  const header = (title, note) => GM.ui.modalHead(esc(title), esc(note));
  const el = () => document.getElementById('press-room');
  const state = () => GM.core.getState();

  function host() {
    if (el()) return el();
    const box = document.createElement('div');
    box.id = 'press-room';
    box.className = 'hidden';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Press room');
    document.body.appendChild(box);
    return box;
  }

  window.addEventListener('keydown', e => {
    if (!room || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!document.getElementById('confirm-layer')?.classList.contains('hidden') && document.getElementById('confirm-layer')) return;
    if (e.key === 'Escape' && !['question', 'answer'].includes(room.step)) {
      e.stopImmediatePropagation();
      return closePressRoom();
    }
    if (room.step === 'answer' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return onward();
    }
    if (room.step !== 'question' || !/^[1-5]$/.test(e.key)) return undefined;
    const answer = room.conf.questions[room.conf.index].answers[Number(e.key) - 1];
    if (answer) {
      e.stopImmediatePropagation();
      choosePress(answer.id);
    }
    return undefined;
  }, true);

  // ---- the picture ---------------------------------------------------------------------------

  /** Puts people behind the table and the journalists in front of it. */
  function seatPeople() {
    const seat = room.seat ? GM.core.findPlayerById(room.seat) : null;
    const key = seat ? seat.id : 'alone';
    if (room.seated === key) return;
    room.seated = key;
    const coach = GM.core.coachPerson();
    const people = [{ p: coach, id: 'coach', name: coach.name && coach.name !== 'You' ? coach.name : 'Head coach' }];
    if (seat) people.push({ p: seat, id: seat.id, name: seat.name });
    if (room.set) return void room.set.ready.then(ok => { if (ok && room && room.seated === key) room.set.sit(people); });
    const row = GM.interviews.frontRow(state()).map(j => ({ id: j.id, p: { isCoach: true, id: j.id, name: j.name, look: j.look, age: j.age, teamId: null } }));
    const team = GM.core.getUserTeam();
    const [primary, secondary] = GM.data.TEAM_COLORS[team.id] || ['#1f5fae', '#ffffff'];
    room.set = GM.figure.pressSet(el().querySelector('.pr-stage canvas'), people, { primary, secondary, short: team.short, nick: GM.core.nickname(team) }, row);
    room.set.onCut = nameTalker;
  }

  /** The strap in the picture: whoever is talking in it. */
  function nameTalker({ speaker, who, idle }) {
    if (!room) return;
    const j = GM.interviews.ensurePress(state()).journalists.find(x => x.id === who);
    const p = who === 'coach' ? GM.core.coachPerson() : j ? null : GM.core.findPlayerById(who);
    const [name, line] = idle || speaker !== who ? [] : j ? [j.name, j.outlet] : [p.name && p.name !== 'You' ? p.name : 'Head coach', GM.core.getUserTeam().name];
    el().querySelector('.pr-names').innerHTML = name ? `<span>${esc(name)}<small>${esc(line)}</small></span>` : '';
  }

  const film = reel => { if (room.set) room.set.play(reel); };

  // Somebody reading at an ordinary pace is done after this many milliseconds.
  const saying = text => Math.min(6500, 1500 + text.length * 48);

  function frame() {
    const team = GM.core.getUserTeam();
    const box = host();
    box.style.cssText = GM.ui.clubVars(team.id);
    box.innerHTML = `
      <section class="pr-stage"><canvas></canvas><div class="pr-names"></div></section>
      <section class="pr-side"><div class="pr-body"></div><footer class="pr-foot"></footer></section>`;
    box.classList.remove('hidden');
    document.activeElement?.blur();
  }

  function draw(body, foot) {
    const side = el().querySelector('.pr-body');
    side.innerHTML = body;
    side.scrollTop = 0;
    el().querySelector('.pr-foot').innerHTML = foot;
  }

  // ---- parts ---------------------------------------------------------------------------------

  function effectChips(effect) {
    const names = { fan: 'Fans', media: 'Media', board: 'Owner', squad: 'Squad' };
    return Object.keys(names).filter(k => effect[k]).map(k => GM.ui.tag(`${names[k]} ${effect[k] > 0 ? '+' : ''}${effect[k]}`, effect[k] > 0 ? 'good' : 'warn')).join('');
  }

  function logHtml(entry) {
    const who = entry.player ? `<small>${esc(entry.player.name)}, ${esc(entry.player.label.toLowerCase())}</small>` : '';
    const reporter = entry.reporter && entry.reporter.by ? `<small>${esc(entry.reporter.name)} ${entry.reporter.by > 0 ? 'liked that' : 'did not like that'}.</small>` : '';
    const reaction = entry.reaction ? `<small>${esc(entry.reaction.name)} ${entry.reaction.swing > 0 ? 'liked that' : 'did not like that'}.</small>` : '';
    const stale = entry.stale ? '<small>The room saw that answer coming, so it got little coverage.</small>' : '';
    const clash = entry.clash ? '<small>That did not match what you had just said.</small>' : '';
    const chips = effectChips(entry.effect);
    return `<div class="quote"><p>${esc(entry.question)}</p><b>"${esc(entry.answer)}"</b>${who}${chips ? `<div class="tools">${chips}</div>` : ''}${reaction}${reporter}${clash}${stale}</div>`;
  }

  const MOMENTS = { pressPre: 'Interview', tvPre: 'On air', pressPost: 'Press room', tvPost: 'On air' };

  /** The interview matrix: what is going on at the club, against the moments you will be asked about it. */
  function matrixHtml(post) {
    const rows = GM.interviews.board(state());
    const slots = post ? ['pressPost'] : ['pressPre', 'tvPre', 'tvPost', 'pressPost'];
    const top = rows.filter(r => slots.some(s => r.cells[s])).slice(0, 8);
    if (!top.length) return '';
    const words = v => (v > 0.72 ? 'Certain' : v > 0.5 ? 'Likely' : v > 0.3 ? 'Maybe' : 'Unlikely');
    const cell = v => (v ? `<td><span class="heat" style="--v:${v.toFixed(2)}">${words(v)}</span></td>` : '<td><span class="heat none">No</span></td>');
    return `
      <h3>What they want to ask about</h3>
      <table class="matrix">
        ${post ? '' : '<thead><tr><td></td><th colspan="2">Before the game</th><th colspan="2">After the game</th></tr></thead>'}
        <thead><tr><td></td>${slots.map(s => `<th>${MOMENTS[s]}</th>`).join('')}</tr></thead>
        <tbody>${top.map(r => `<tr><th>${esc(r.label)}${r.about ? `<small>${esc(r.about)}</small>` : ''}</th>${slots.map(s => cell(r.cells[s])).join('')}</tr>`).join('')}</tbody>
      </table>`;
  }

  // ---- the lobby -----------------------------------------------------------------------------

  /** Opens the room. `then` is where you were going: it gets its own button, and runs when you are done here. */
  function openPressConference({ then = null } = {}) {
    if (room) closePressRoom(true);
    GM.ui.closeModal();
    room = { step: 'lobby', conf: null, chosen: null, seat: undefined, seated: null, then, set: null };
    frame();
    lobby();
  }

  function lobby() {
    const { button } = GM.ui;
    const s = state();
    const press = GM.interviews.ensurePress(s);
    const inv = GM.interviews.invitation(s);
    room.step = 'lobby';
    const day = GM.interviews.gameDay(s);
    const next = GM.interviews.nextGame(s);
    const post = inv && inv.slot === 'pressPost';
    const last = press.lastGame;
    const against = id => `the ${GM.core.nickname(GM.core.getTeam(id))}`;
    const note = !inv ? 'You have spoken to the media today. They are back after the next game.'
      : post && last ? `You ${last.won ? 'beat' : 'lost to'} ${against(last.oppId)} ${Math.max(last.us, last.them)}-${Math.min(last.us, last.them)}. The room is full.`
        : next ? `${day.press}, four hours before you play ${against(next.oppId)}. Tip-off is at ${day.tip}.`
          : 'A quiet day. The reporters have time for you.';
    const seats = inv && inv.type !== 'general' ? GM.interviews.seatOptions(s, inv.type) : [];
    const wants = seats.length && GM.interviews.mediaWantsPlayer(s, inv.type);
    room.seats = seats;
    // On a day they ask for a player, that player is already at the table. You can still send them home.
    if (room.seat === undefined) room.seat = wants ? seats[0].id : null;
    if (room.seat && !seats.some(o => o.id === room.seat)) room.seat = null;
    draw(`
      <h2>${inv ? inv.label : 'Press room'}</h2>
      <p class="pr-note">${esc(note)}</p>
      ${inv ? matrixHtml(post) : ''}
      ${seats.length ? `<h3>${wants ? 'They asked for a player too' : 'Bring a player if you like'}</h3>
        <div class="pr-seats">
          <button class="${room.seat ? '' : 'on'}" aria-pressed="${!room.seat}" onclick="GM.actions.seatPress('')"><b>On your own</b><small>Nobody else at the table</small></button>
          ${seats.map(o => `<button class="${room.seat === o.id ? 'on' : ''}" aria-pressed="${room.seat === o.id}" onclick="GM.actions.seatPress('${o.id}')"><b>${esc(o.name)}</b><small>${esc(o.why)}</small></button>`).join('')}
        </div>` : ''}
      <h3>In the room</h3>
      <ul class="pr-people">${press.journalists.map(j => `<li><b>${esc(j.name)}</b><small>${esc(j.outlet)}, ${GM.data.PRESS.JOURNALIST_STYLES[j.style].label.toLowerCase()}</small>${GM.ui.bondWord('reporter', j)}</li>`).join('')}</ul>`,
    `${room.then ? button('Go straight to the arena', 'GM.actions.leavePress()') : button('Close', 'GM.actions.closePressRoom()')}
      ${inv && inv.type !== 'general' ? `${room.then ? '' : button(post ? 'Turn them away' : 'Skip it', 'GM.actions.skipPress()')}${button('Send an assistant', 'GM.actions.delegatePress()')}` : ''}
      ${inv ? button('Take questions', 'GM.actions.startPress()', 'primary') : ''}`);
    seatPeople();
  }

  function seatPress(id) {
    if (!room || room.step !== 'lobby') return;
    room.seat = id || null;
    const at = el().querySelector('.pr-body').scrollTop;
    lobby();
    el().querySelector('.pr-body').scrollTop = at;
  }

  // ---- questions and answers -----------------------------------------------------------------

  function startPress() {
    if (!room) openPressConference();
    room.conf = GM.interviews.startConference(undefined, { seatId: room.seat });
    renderQuestion();
  }

  function renderQuestion() {
    const { conf } = room;
    const { button } = GM.ui;
    const q = conf.questions[conf.index];
    const j = GM.interviews.ensurePress(state()).journalists.find(x => x.id === q.journalistId);
    const last = conf.questions[conf.index - 1];
    room.step = 'question';
    room.chosen = null;
    draw(`
      <p class="pr-note">${conf.label}, question ${conf.index + 1} of ${conf.questions.length}</p>
      <div class="question"><small>${esc(j.name)}, ${esc(j.outlet)}${q.followUp ? ', follow-up' : ''}</small><p>${esc(q.text)}</p></div>
      ${q.player ? `<p class="pr-note">This one is for ${esc(GM.core.findPlayerById(q.playerId).name)}. They answer for themselves.</p>` : `
      <div class="pr-answers" role="radiogroup" aria-label="Your answer">
        ${q.answers.map((a, i) => `<button role="radio" aria-checked="false" data-tone="${a.id}" onclick="GM.actions.choosePress('${a.id}')"><kbd>${i + 1}</kbd><b>${a.label}</b><span>${esc(a.text)}</span></button>`).join('')}
      </div>`}`,
    q.player ? button('Let them answer', "GM.actions.answerPress('')", 'primary') : button('Say it', 'GM.actions.answerPress()', 'primary', true));
    // The camera swings to whoever asks, looks them in the face, and then waits for the answer with everybody else.
    const to = q.player ? q.playerId : 'coach';
    const ms = saying(q.text);
    film([
      { shot: 'pan', from: last && last.player ? last.playerId : 'coach', speaker: j.id, who: j.id, ms: 1900 },
      { shot: 'ask', speaker: j.id, who: j.id, ms: Math.max(1600, ms - 1200) },
      { shot: conf.index % 2 ? 'shoulder' : 'close', speaker: j.id, who: conf.index % 2 ? j.id : to, ms: 2400 },
      { shot: 'low', speaker: null, who: to, ms: 7000 }
    ]);
  }

  /** Picking an answer is the first press, "Say it" the second, so a slip never makes the papers. */
  function choosePress(id) {
    if (!room || room.step !== 'question') return;
    room.chosen = id;
    el().querySelectorAll('.pr-answers button').forEach(b => {
      b.classList.toggle('on', b.dataset.tone === id);
      b.setAttribute('aria-checked', String(b.dataset.tone === id));
    });
    const go = el().querySelector('.pr-foot button');
    go.disabled = false;
    go.focus();
  }

  function answerPress(id = room && room.chosen) {
    if (!room || !room.conf || room.conf.done || room.step !== 'question') return;
    const asked = room.conf.questions[room.conf.index];
    if (!asked.player && !id) return;
    const entry = GM.interviews.answerQuestion(room.conf, id);
    if (entry) answered(asked, entry);
  }

  /** The answer is on screen while it is said, and then how the room takes it. It moves on by itself. */
  function answered(asked, entry) {
    const { conf } = room;
    room.step = 'answer';
    draw(`
      <p class="pr-note">${conf.label}</p>
      ${logHtml(entry)}`,
    GM.ui.button(conf.done ? 'Finish' : 'Next question', 'GM.actions.nextPress()', 'primary'));
    const talks = asked.player ? asked.playerId : 'coach';
    const beside = room.seat && !asked.player ? room.seat : null;
    const ms = saying(entry.answer);
    film([
      { shot: 'pan', from: asked.journalistId, speaker: talks, who: talks, ms: 1500 },
      { shot: 'close', speaker: talks, who: talks, ms: Math.max(1500, ms - 1500) },
      { shot: beside && entry.reaction && entry.reaction.seated ? 'low' : 'ask', speaker: null, who: beside && entry.reaction && entry.reaction.seated ? beside : asked.journalistId, ms: 2200 }
    ]);
    const mine = room;
    const taste = entry.reporter ? entry.reporter.by : 0;
    clearTimeout(room.cue);
    room.cue = setTimeout(() => {
      if (room !== mine) return;
      if (room.set) {
        if (taste) room.set.react(asked.journalistId, Math.sign(taste));
        if (beside && entry.reaction) room.set.react(beside, Math.sign(entry.reaction.swing));
      }
      room.cue = setTimeout(() => { if (room === mine) onward(); }, 2300);
    }, ms);
  }

  /** On to the next question, or to the headlines. */
  function onward() {
    if (!room || room.step !== 'answer') return;
    clearTimeout(room.cue);
    if (!room.conf.done) return void renderQuestion();
    GM.ui.renderAll();
    summary('Tomorrow’s headline');
  }

  function summary(kicker) {
    const { button, empty } = GM.ui;
    const { conf } = room;
    room.step = 'summary';
    const more = GM.interviews.invitation(state());
    draw(`
      <p class="pr-note">${kicker}</p>
      <h2 class="pr-headline">${esc(conf.headline)}</h2>
      <div class="tools">${effectChips(conf.totals) || empty('Nobody’s opinion moved much.')}</div>
      <div class="stack">${conf.log.map(logHtml).join('')}</div>`,
    `${more && more.type !== 'general' ? button('Stay for the pregame interview', 'GM.actions.openPressLobby()') : ''}${room.then ? button('Go to the arena', 'GM.actions.leavePress()', 'primary') : button('Done', 'GM.actions.closePressRoom()', 'primary')}`);
  }

  function delegatePress() {
    if (!room) openPressConference();
    room.conf = GM.interviews.delegate();
    GM.ui.renderAll();
    summary('Your head coach spoke for you');
  }

  function skipPress() {
    const cost = GM.interviews.skipCost(state());
    GM.interviews.skip();
    closePressRoom();
    GM.ui.renderAll();
    GM.ui.showToast(cost ? 'You turned the media away. They noticed.' : 'No interview this time. Nobody minds.');
  }

  function closePressRoom(quiet) {
    if (!room) return;
    clearTimeout(room.cue);
    if (room.set) room.set.stop();
    room = null;
    el().classList.add('hidden');
    el().innerHTML = '';
    if (!quiet) GM.ui.renderAll();
  }

  /** On to where you were going when the reporters stopped you. */
  function leavePress() {
    const then = room && room.then;
    closePressRoom(true);
    if (then) then();
  }

  function openProspectInterview(playerId, quote) {
    const p = state().draftClass.find(x => x.id === playerId);
    if (!p || !p.newgen) return;
    const left = GM.newgen.interviewBudget(state());
    const known = GM.newgen.knownTraits(p);
    const { button, playerCard, card, row, knownRating } = GM.ui;
    GM.ui.showModal(`
      ${header(`Prospect interview: ${p.name}`, `${left} question${left === 1 ? '' : 's'} left this season`)}
      <div class="talks">
        ${playerCard(p, { rating: knownRating(p), line: p.archetype })}
        <div class="stack">
          <p>${p.pos}, ${Math.floor(p.age)}, ${GM.core.formatHeight(p.heightCm)}. From ${esc(GM.story.of(p).town)}, played for ${esc(p.story.school)}.</p>
          ${GM.story.known(state(), p) ? `<p>${esc(GM.story.tell(p).text)}</p>` : ''}
          ${quote ? `<div class="question"><small>${esc(p.name)}</small><p>${esc(quote)}</p></div>` : ''}
          <div class="tools">
            ${Object.entries(GM.newgen.TOPICS).map(([id, t]) => {
              const asked = p.newgen.known.includes(id);
              return button(`${t.label}${asked ? ' (asked)' : ''}`, `GM.actions.askProspect('${p.id}', '${id}')`, 'primary', asked || !left);
            }).join('')}
          </div>
          ${known.length ? card('What you know', known.map(k => row(`<span class="capitalize">${k.trait}</span>`, `<b>${k.word}</b>`)).join('')) : ''}
          ${GM.newgen.readFully(p) ? `<p>Your read: <b>${esc(GM.newgen.personalityLabel(p))}</b>, ${esc(p.newgen.media.toLowerCase())} with the media.</p>` : ''}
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
    openPressConference,
    openPressLobby: lobby,
    seatPress,
    startPress,
    choosePress,
    answerPress,
    nextPress: onward,
    closePressRoom,
    leavePress,
    delegatePress,
    skipPress,
    openProspectInterview,
    askProspect
  });
})(window.GM = window.GM || {});
