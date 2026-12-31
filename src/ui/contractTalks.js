(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  /**
   * Contract talks, full screen: a scene in the general manager's office. Everybody says a line, the camera cuts to
   * them, and then the offer comes up beside the picture. Each offer plays their answer.
   * `room` is what is on screen: { p, agent, ask, set, steps, then, back, step: 'scene' | 'offer' | 'end' }.
   */
  let room = null;

  const esc = text => GM.core.escapeHtml(String(text));
  const el = () => document.getElementById('office');
  const first = p => p.name.split(' ')[0];
  const SIDE = 440; // how wide the offer is
  const PACE = { base: 1300, letter: 42 };

  const years = n => GM.core.plural(n, 'year');
  const roleOf = id => GM.data.SQUAD_ROLES[id].label.toLowerCase();

  /** A line of this conversation. It changes from one round of talks to the next. */
  function line(kind, more = {}) {
    const { p, ask } = room;
    const cap = GM.sim.contractCapTalk ? GM.sim.contractCapTalk(p) : null;
    const say = {
      first: first(p), cares: GM.core.listOf(ask.cares), money: `$${ask.salary}M`, years: years(ask.years), role: roleOf(ask.squadRole),
      room: cap ? `$${cap.believed.toFixed(1)}M` : '', ...more
    };
    return GM.core.contractLine(kind, say, `${p.id}:${p.talkRounds}:${GM.core.getState().dayOfYear}`);
  }

  function host() {
    if (el()) return el();
    const box = document.createElement('div');
    box.id = 'office';
    box.className = 'hidden';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Contract talks');
    document.body.appendChild(box);
    return box;
  }

  const asking = () => {
    const layer = document.getElementById('confirm-layer');
    return !!layer && !layer.classList.contains('hidden');
  };

  window.addEventListener('keydown', e => {
    if (!room || e.repeat || e.ctrlKey || e.metaKey || e.altKey || asking()) return;
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      if (room.step === 'scene') skipContractScene();
      else leaveContractTalks();
    } else if (room.step === 'scene' && [' ', 'Enter', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      play();
    }
  }, true);

  // ---- the scene -----------------------------------------------------------------------------

  function clubLook(teamId) {
    const team = GM.data.TEAM_SEED.find(t => t.id === teamId) || GM.core.getTeam(teamId);
    const [primary, secondary] = GM.data.TEAM_COLORS[teamId] || ['#3b3f49', '#c9ced8'];
    const nick = GM.core.nickname(GM.core.getTeam(teamId));
    return { id: teamId, city: GM.core.getTeam(teamId).name.replace(nick, '').trim() || team.short, nick, primary, secondary, ink: '#ffffff' };
  }

  function callEverybody() {
    const { p, agent } = room;
    const { userTeamId } = GM.core.getState();
    const manager = GM.core.coachPerson();
    const people = [
      { p: manager, id: 'gm', name: manager.name },
      { p, id: 'player', name: p.name, kit: GM.core.coachKit(GM.core.ownClothes(p), userTeamId) },
      { p: agent, id: 'agent', name: agent.name }
    ];
    room.set = GM.figure.officeSet(el().querySelector('canvas'), people, clubLook(userTeamId));
  }

  /** Plays lines one after the other: [who, what they say, camera, more for the camera]. `then` is what comes after. */
  function scene(steps, then) {
    Object.assign(room, { step: 'scene', steps, then });
    el().classList.add('film');
    play();
  }

  function play() {
    clearTimeout(room.cue);
    const step = room.steps.shift();
    if (!step) return finish();
    const [who, text, view, more] = step;
    room.set.cut(text ? who : null, view, more);
    const name = { gm: 'You', player: room.p.name, agent: `${room.agent.name}, agent` }[who];
    el().querySelector('.of-line').innerHTML = text ? `<small>${esc(name)}</small><p>${esc(text)}</p>` : '';
    const mine = room;
    room.cue = setTimeout(() => { if (room === mine) play(); }, PACE.base + (text || '').length * PACE.letter);
    return undefined;
  }

  function finish() {
    const { then } = room;
    room.steps = [];
    room.then = null;
    el().querySelector('.of-line').innerHTML = '';
    if (then) then();
  }

  function skipContractScene() {
    if (!room || room.step !== 'scene') return;
    clearTimeout(room.cue);
    finish();
  }

  // ---- the offer -----------------------------------------------------------------------------

  function panel(html) {
    const side = el().querySelector('.of-side');
    side.innerHTML = html;
    side.scrollTop = 0;
    el().classList.remove('film');
    document.activeElement?.blur();
    // Below this the offer covers the picture's lower half instead of its side.
    room.set.cut(null, 'guests', { aside: window.innerWidth > 900 ? SIDE / window.innerWidth : 0 });
  }

  /** Room for wages. A new deal replaces the current wage and honors Bird room for own expiring players. */
  function wageRoom(p) {
    const { userTeamId } = GM.core.getState();
    if (GM.sim.reSignRoom) return GM.sim.reSignRoom(userTeamId, p);
    const own = p.teamId === userTeamId;
    return Math.max(0, GM.sim.getWageRoom(userTeamId) + (own ? p.salary || 0 : 0));
  }

  function offerPanel(note = '') {
    const { SQUAD_ROLES } = GM.data;
    const { field, input, select, button } = GM.ui;
    const { p, ask, last } = room;
    const at = last || { years: ask.years, salary: ask.salary, bonus: 0, squadRole: ask.squadRole, option: 'none', noTrade: false };
    const tries = p.talkRounds == null ? 3 : p.talkRounds;
    const lengths = Array.from({ length: GM.sim.maxContractYears(p.teamId === GM.core.getState().userTeamId) }, (_, i) => i + 1);
    room.step = 'offer';
    const cap = GM.sim.contractCapTalk ? GM.sim.contractCapTalk(p) : null;
    const facts = [['They ask', `$${ask.salary}M, ${years(ask.years)}`], ['Market value', `$${GM.sim.marketSalary(p)}M`], ['You can pay', `$${wageRoom(p).toFixed(1)}M`]];
    if (cap) facts.push(['They think you can pay', `$${cap.believed.toFixed(1)}M`]);
    panel(`
      <h2>${esc(p.name)}</h2>
      <p class="of-tries">${GM.core.plural(tries, 'offer')} left</p>
      ${note ? `<p class="of-note" role="status">${esc(note)}</p>` : ''}
      <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="of-fields">
        ${field('Wage a year ($M)', input('contract-salary', at.salary, 'type="number" min="1" step="0.1"'))}
        ${field('Years', select(lengths.map(n => [n, years(n)]), at.years, '', 'id="contract-years"'))}
        ${field('Playing time', select(Object.entries(SQUAD_ROLES).map(([id, r]) => [id, `${r.label} (${r.minutes} min)`]), at.squadRole, '', 'id="contract-role"'))}
        ${field('Signing bonus ($M)', input('contract-bonus', at.bonus, 'type="number" min="0" step="0.5"'))}
        ${field('Option year', select([['none', 'None'], ['player', 'Player option'], ['team', 'Team option']], at.option, '', 'id="contract-option"'))}
        ${field('No-trade clause', select([['no', 'No'], ['yes', 'Yes']], at.noTrade ? 'yes' : 'no', '', 'id="contract-ntc"'))}
      </div>
      <div class="of-pitches" role="group" aria-label="Pitch angle">
        ${Object.entries(GM.data.DIALOGUE_BANK?.CONTRACT_PITCHES || {}).map(([id, d]) => {
          const used = room.pitched && room.pitched.has(id);
          return `<button class="btn-chip" ${used ? 'disabled' : ''} onclick="GM.ui.pitchContract('${id}')">${esc(d.label)}</button>`;
        }).join('')}
      </div>
      <div class="of-foot">${button('Leave', 'GM.actions.leaveContractTalks()')}${button('Make the offer', `GM.actions.submitContractOffer('${p.id}')`, 'primary')}</div>`);
  }

  function pitchContract(pitchId) {
    if (!room || room.step !== 'offer') return;
    room.pitched = room.pitched || new Set();
    if (room.pitched.has(pitchId)) return;
    const d = GM.dialogueEngine && GM.dialogueEngine.contractPitch ? GM.dialogueEngine.contractPitch(pitchId, { first: room.p.name.split(' ')[0] }) : null;
    if (!d) return;
    room.pitched.add(pitchId);
    const next = GM.sim.applyContractPitch ? GM.sim.applyContractPitch(room.p.id, pitchId) : null;
    if (next) room.ask = next;
    else room.ask.salary = Math.max(1, Number((room.ask.salary + d.shift).toFixed(1)));
    if (room.p.talkRounds != null && d.patience) room.p.talkRounds = Math.min(4, room.p.talkRounds + 1);
    scene([['gm', d.gm, 'gm'], ['agent', d.agent, 'agent']], () => offerPanel(`${d.label} pitch landed.`));
  }

  function endPanel(title, note) {
    room.step = 'end';
    panel(`<h2>${esc(title)}</h2><p>${esc(note)}</p><div class="of-foot">${GM.ui.button('Done', 'GM.actions.leaveContractTalks()', 'primary')}</div>`);
  }

  // ---- from start to finish --------------------------------------------------------------------

  function openContractTalks(playerId) {
    const p = GM.core.findPlayerById(playerId);
    if (!p) return;
    const blocked = GM.sim.talksBlocked(p);
    if (blocked) return void GM.ui.showToast(blocked);
    if (room) shut();
    if (GM.sim.clearContractPitch) GM.sim.clearContractPitch(p);
    const back = GM.ui.parkModal();
    room = { p, agent: GM.core.agentOf(p), ask: GM.sim.contractDemand(p), back, signed: false, last: null, steps: [] };
    const box = host();
    box.style.cssText = GM.ui.clubVars(GM.core.getState().userTeamId);
    box.innerHTML = `
      <div class="of-picture"><canvas></canvas></div>
      <div class="of-words"><div class="of-line" aria-live="polite"></div><button class="of-skip" onclick="GM.actions.skipContractScene()">Skip</button></div>
      <section class="of-side"></section>`;
    box.querySelector('.of-picture').addEventListener('click', () => { if (room && room.step === 'scene') play(); });
    box.classList.remove('hidden');
    document.activeElement?.blur();
    callEverybody();
    const { ask } = room;
    const again = p.talkRounds != null;
    const extras = ['playerOption', 'noTrade'].filter(k => ask[k]).map(k => GM.data.CONTRACT_LINES.extras[k]).join(' ');
    const cap = GM.sim.contractCapTalk ? GM.sim.contractCapTalk(p) : null;
    const capLines = cap && (cap.tight || cap.refuse) ? [['agent', line('cap'), 'agent']] : [];
    const mine = room;
    // The first picture takes a moment on the first visit. Nobody talks before it is there.
    room.step = 'scene';
    room.then = () => (cap && cap.refuse ? endPanel('No deal', cap.message) : offerPanel());
    box.classList.add('film');
    room.set.cut(null, 'side');
    room.set.ready.then(() => {
      if (room !== mine || room.step !== 'scene') return;
      const opening = again ? [[null, '', 'side'], ['agent', line('again'), 'agent']] : [
        [null, '', 'side'],
        ['gm', line('hello'), 'desk'],
        ...(ask.cares.length ? [['player', line('cares'), 'player']] : []),
        ...(ask.ties.length ? [['agent', line('ties', { tie: GM.core.listOf(ask.ties) }), 'guests']] : []),
        ['agent', `${line('ask')}${extras ? ` ${extras}` : ''}`, 'agent']
      ];
      const close = cap && cap.refuse ? [...capLines, ['agent', line('capwalk'), 'agent'], [null, '', 'side']] : capLines;
      scene([...opening, ...close], () => (cap && cap.refuse ? endPanel('No deal', cap.message) : offerPanel()));
    });
  }

  /** What the other side says to an offer. Called with the offer and what GM.sim.offerContract made of it. */
  function hearContractAnswer(offer, result) {
    if (!room) return;
    room.last = offer;
    if (!result.answer) return void offerPanel(result.message);
    const deal = { money: `$${offer.salary}M`, years: years(offer.years) };
    const said = ['gm', line('offer', deal), 'gm'];
    if (result.answer === 'signed') {
      room.signed = true;
      return void scene([
        said,
        ['player', line('signed'), 'player'],
        [null, '', 'sign', { signing: true }],
        ['gm', line('welcome'), 'desk']
      ], () => endPanel(`${room.p.name} signed`, `${deal.years} at ${deal.money} a year.`));
    }
    if (result.answer === 'walk') {
      return void scene([said, ['agent', line('walk'), 'agent'], [null, '', 'side']], () => endPanel('No deal', 'They will not talk for 20 days.'));
    }
    if (result.answer === 'cap') {
      return void scene([said, ['agent', line('cap'), 'agent'], ['agent', line('capwalk'), 'agent'], [null, '', 'side']], () => endPanel('No deal', result.message));
    }
    room.ask = GM.sim.contractDemand(room.p);
    scene([said, [null, '', 'player'], ['agent', line(result.answer), 'agent']], () => offerPanel());
    return undefined;
  }

  function shut() {
    clearTimeout(room.cue);
    room.set.stop();
    room = null;
    el().classList.add('hidden');
    el().innerHTML = '';
  }

  function leaveContractTalks() {
    if (!room) return;
    const { back, signed } = room;
    shut();
    GM.ui.renderAll();
    if (!signed) back();
  }

  Object.assign(GM.ui, { openContractTalks, hearContractAnswer, skipContractScene, leaveContractTalks, pitchContract });
})(window.GM = window.GM || {});
