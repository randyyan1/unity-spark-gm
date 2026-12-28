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
    if (room.step !== 'question' || !/^[1-7]$/.test(e.key)) return undefined;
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
    if (seat) {
      const game = room.post ? GM.interviews.ensurePress(state()).lastGame : GM.interviews.nextGame(state());
      const kit = GM.figure && GM.figure.pregameKit ? GM.figure.pregameKit(seat, seat.teamId) : undefined;
      people.push({ p: seat, id: seat.id, name: seat.name, home: !!(game && game.home), kit });
    }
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

  /** The two biggest stories in one line. The whole interview matrix stays behind the scenes. */
  function storiesHtml(slot) {
    const top = GM.interviews.board(state()).filter(r => r.cells[slot]).sort((a, b) => b.cells[slot] - a.cells[slot]).slice(0, 2);
    if (!top.length) return '';
    return `<p class="pr-stories">They will ask about: ${top.map(r => `<b>${esc(r.label.toLowerCase())}${r.about ? ` (${esc(r.about)})` : ''}</b>`).join(' and ')}.</p>`;
  }

  // ---- the lobby -----------------------------------------------------------------------------

  /** Opens the live press conference directly (player chosen beforehand in the task row). */
  function openPressConference({ then = null, pregame = false, direct = false, seatId = undefined } = {}) {
    if (room) closePressRoom(true);
    if (pregame) GM.interviews.settle(state());
    GM.ui.closeModal();
    const s = state();
    const inv = GM.interviews.invitation(s);
    const chosenSeat = seatId !== undefined ? seatId : s.ui.pressSeatId;
    room = { step: 'lobby', conf: null, chosen: null, seat: chosenSeat || null, seated: null, then, set: null };
    frame();
    if (direct && inv) {
      seatPeople();
      startPress();
      return;
    }
    lobby();
  }

  function lobby() {
    const { button } = GM.ui;
    const s = state();
    const inv = GM.interviews.invitation(s);
    if (!inv) {
      closePressRoom();
      GM.ui.showToast('No press conference is scheduled right now.');
      return;
    }
    room.step = 'lobby';
    const day = GM.interviews.gameDay(s);
    const next = GM.interviews.nextGame(s);
    const post = inv.slot === 'pressPost';
    room.post = !!post;
    const seats = inv.type !== 'general' ? GM.interviews.seatOptions(s, inv.type) : [];
    const wants = seats.length && GM.interviews.mediaWantsPlayer(s, inv.type);
    room.seats = seats;
    if (room.seat === undefined) room.seat = wants ? seats[0].id : null;
    if (room.seat && !seats.some(o => o.id === room.seat)) room.seat = null;
    draw(`
      <h2>${inv.label}</h2>
      <p class="pr-note">${post ? 'Postgame press conference is ready.' : next ? `${day.press}, before tip-off at ${day.tip}.` : 'Press conference is ready.'}</p>
      ${storiesHtml(post ? 'pressPost' : 'pressPre')}
      ${seats.length ? `<h3>Bring a player?</h3>
        <div class="pr-seats">
          <button class="${room.seat ? '' : 'on'}" onclick="GM.actions.seatPress('')"><b>Coach alone</b></button>
          ${seats.map(o => `<button class="${room.seat === o.id ? 'on' : ''}" onclick="GM.actions.seatPress('${o.id}')"><b>${esc(o.name)}</b><small>${esc(o.why)}</small></button>`).join('')}
        </div>` : ''}`,
    `${room.then ? button('Skip to arena', 'GM.actions.leavePress()') : button('Close', 'GM.actions.closePressRoom()')}
      ${button('Send assistant', 'GM.actions.delegatePress()')}
      ${button('Walk in', 'GM.actions.startPress()', 'primary')}`);
    seatPeople();
  }

  function seatPress(id) {
    if (!room || room.step !== 'lobby') return;
    room.seat = id || null;
    state().ui.pressSeatId = room.seat;
    lobby();
  }

  // ---- questions and answers -----------------------------------------------------------------

  function startPress() {
    if (!room) openPressConference({ direct: true });
    room.conf = GM.interviews.startConference(undefined, { seatId: room.seat });
    seatPeople();
    renderQuestion();
  }

  function renderQuestion() {
    const { conf } = room;
    const q = conf.questions[conf.index];
    const j = GM.interviews.ensurePress(state()).journalists.find(x => x.id === q.journalistId);
    const firstQ = conf.index === 0;
    room.step = 'question';
    room.chosen = null;
    draw(`
      <p class="pr-note">${conf.label} • Q${conf.index + 1}/${conf.questions.length}</p>
      <div class="question"><small>${esc(j.name)}, ${esc(j.outlet)}${q.followUp ? ', follow-up' : ''}</small><p>${esc(q.text)}</p></div>
      ${q.player ? `<p class="pr-note">${esc(GM.core.findPlayerById(q.playerId).name)} steps up to answer...</p>` : `
      <div class="pr-answers" role="group" aria-label="Your answer">
        ${q.answers.map((a, i) => `<button data-tone="${a.id}" onclick="GM.actions.answerPress('${a.id}')"><kbd>${i + 1}</kbd><b>${a.label}</b><span>${esc(a.text)}</span></button>`).join('')}
        ${GM.interviews.cycleAnswers ? '<button class="pr-more" onclick="GM.ui.cyclePress()">More options ↻</button>' : ''}
      </div>`}`, '');
    // Pertinent, calm broadcast camera flow: walk-up wide room -> reporter row -> slow pan to table.
    const to = q.player ? q.playerId : 'coach';
    const ms = saying(q.text);
    const reel = firstQ
      ? [
          { shot: 'room', speaker: null, who: 'coach', ms: 2100 },
          { shot: 'row', speaker: j.id, who: j.id, ms: Math.max(2000, ms) }
        ]
      : [
          { shot: 'pan', from: to, speaker: j.id, who: j.id, ms: 2800, panMs: 2400 },
          { shot: 'row', speaker: j.id, who: j.id, ms: Math.max(1800, ms - 800) }
        ];
    film(reel);
    // Players answer automatically without waiting for the coach's permission.
    if (q.player) {
      const mine = room;
      clearTimeout(room.cue);
      room.cue = setTimeout(() => {
        if (room === mine && room.step === 'question') answerPress('');
      }, Math.max(1800, ms));
    }
  }

  /** Clicking an answer immediately speaks it — no extra confirmation click required. */
  function choosePress(id) {
    answerPress(id);
  }

  function answerPress(id = room && room.chosen) {
    if (!room || !room.conf || room.conf.done || room.step !== 'question') return;
    const asked = room.conf.questions[room.conf.index];
    if (!asked.player && !id) return;
    clearTimeout(room.cue);
    const entry = GM.interviews.answerQuestion(room.conf, id);
    if (entry) answered(asked, entry);
  }

  /** The answer is on screen while spoken, with a single slow pan back to the wide table shot. */
  function answered(asked, entry) {
    const { conf } = room;
    room.step = 'answer';
    draw(`
      <p class="pr-note">${conf.label}</p>
      ${logHtml(entry)}`,
    GM.ui.button(conf.done ? 'Finish' : 'Next', 'GM.actions.nextPress()', 'primary'));
    const talks = asked.player ? asked.playerId : 'coach';
    const beside = room.seat && !asked.player ? room.seat : null;
    const ms = saying(entry.answer);
    film([
      { shot: 'pan', from: asked.journalistId, speaker: talks, who: talks, ms: 2600, panMs: 2400 },
      { shot: 'side', speaker: talks, who: talks, ms: Math.max(2200, ms) }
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
      room.cue = setTimeout(() => { if (room === mine) onward(); }, 1800);
    }, ms);
  }

  /** On to the next question, or to the concise headline summary. */
  function onward() {
    if (!room || room.step !== 'answer') return;
    clearTimeout(room.cue);
    if (!room.conf.done) return void renderQuestion();
    GM.ui.renderAll();
    summary('Tomorrow’s headline');
  }

  /** Concise summary card (full media relationships and history live in Club -> Media & Press). */
  function summary(kicker) {
    const { button, empty } = GM.ui;
    const { conf } = room;
    room.step = 'summary';
    draw(`
      <p class="pr-note">${kicker}</p>
      <h2 class="pr-headline">${esc(conf.headline)}</h2>
      <div class="tools">${effectChips(conf.totals) || empty('No major shift in opinion.')}</div>
      <p class="pr-note">Full press history and reporter relationships are under <b>Club &rarr; Media &amp; Press</b>.</p>`,
    `${room.then ? button('Go to arena', 'GM.actions.leavePress()', 'primary') : button('Done', 'GM.actions.closePressRoom()', 'primary')}`);
  }

  function delegatePress() {
    const conf = GM.interviews.delegate();
    if (room) {
      room.conf = conf;
      GM.ui.renderAll();
      summary('Assistant spoke for you');
      return;
    }
    GM.ui.renderAll();
    GM.ui.showToast(`Assistant handled the press: "${conf.headline}"`);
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
          <p>${GM.core.posLabel(p)}, ${Math.floor(p.age)}, ${GM.core.formatHeight(p.heightCm)}. From ${esc(GM.story.of(p).town)}, played for ${esc(p.story.school)}.</p>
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

  function cyclePress() {
    if (!room || !room.conf || room.step !== 'question') return;
    const q = room.conf.questions[room.conf.index];
    if (GM.interviews.cycleAnswers) {
      GM.interviews.cycleAnswers(q, (q.page || 0) + 1, false);
      renderQuestion();
    }
  }

  Object.assign(GM.ui, {
    openPressConference,
    openPressLobby: lobby,
    seatPress,
    startPress,
    choosePress,
    answerPress,
    cyclePress,
    nextPress: onward,
    closePressRoom,
    leavePress,
    delegatePress,
    skipPress,
    openProspectInterview,
    askProspect
  });
})(window.GM = window.GM || {});
