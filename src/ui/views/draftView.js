(function (GM) {
  'use strict';

  GM.views = GM.views || {};
  GM.ui = GM.ui || {};

  // The Draft screen. Built from the shared kit so it follows the look of the rest of the game.

  const TABS = [['board', 'Big Board'], ['room', 'Draft Room'], ['young', 'Young Players'], ['picks', 'Picks'], ['history', 'Past Drafts']];
  const VERDICTS = { gem: ['Better than ranked', 'good'], risk: ['Bust risk', 'bad'], fair: ['As ranked', 'slate'] };
  // Below this media rank a find counts as a hidden gem.
  const LATE = 30;
  const STATUS_TONES = { star: 'good', starter: 'good', rotation: 'info', bench: 'slate', gleague: 'slate', free: 'warn', gone: 'bad' };
  const muted = text => `<span class="text-slate-400">${text}</span>`;
  const strong = text => `<b>${text}</b>`;
  const place = n => `<b class="fig">${n}</b>`;
  const note = text => `<p class="note">${text}</p>`;
  const acts = html => `<div class="acts">${html}</div>`;
  const short = id => (id ? GM.core.getTeam(id).short : 'Nobody');
  const club = (id, extra) => GM.ui.clubCell(GM.core.getTeam(id), extra);
  const mineRow = (state, id) => (id === state.userTeamId ? 'class="mine"' : '');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function trend(p) {
    const move = p.draft.openRank - p.draft.rank;
    if (Math.abs(move) < 2) return '';
    return GM.ui.tag(move > 0 ? `Up ${move}` : `Down ${-move}`, move > 0 ? 'good' : 'bad');
  }

  function verdictTag(p, seen) {
    if (!seen.verdict) return GM.ui.tag(seen.known >= 0.4 ? 'Needs a longer look' : 'Not scouted', 'slate');
    const [label, tone] = VERDICTS[seen.verdict];
    if (seen.pot.bloomer) return GM.ui.tag('Late bloomer', 'good');
    return GM.ui.tag(seen.verdict === 'gem' && p.draft.rank > LATE ? 'Hidden gem' : label, tone);
  }

  function knownMeter(seen) {
    return `${Math.round(seen.known * 100)}%${GM.ui.meter(seen.known * 100, 'known')}`;
  }

  /** The prospect as their row and card show them: a range of ratings, never the real ones. */
  const now = seen => GM.ui.ovr(GM.draftClass.span(seen.ovr));
  const top = (p, seen) => GM.ui.potential(p, seen.pot);

  function prospectCard(p, seen, line, extra = {}) {
    return GM.ui.playerCard(p, { rating: GM.draftClass.span(seen.ovr), line, ...extra });
  }

  function onScoutList(state, id) {
    return state.scouts.find(s => s.targetId === id);
  }

  function scoutButton(state, p, seen) {
    if (seen.known >= 1) return '';
    const by = onScoutList(state, p.id);
    return by ? GM.ui.tag(`${by.name.split(' ')[0]} watching`, 'info') : GM.ui.button('Scout', `GM.actions.scoutProspect('${p.id}')`);
  }

  function boardButtons(state, p) {
    const at = state.draft.board.indexOf(p.id);
    const call = move => `GM.actions.rankProspect('${p.id}', '${move}')`;
    if (state.draft.avoid.includes(p.id)) return `${GM.ui.tag('Ruled out', 'bad')} ${GM.ui.button('Undo', call('avoid'))}`;
    if (at < 0) return `${GM.ui.button('Rank', call('add'))} ${GM.ui.button('Rule out', call('avoid'))}`;
    const arrow = (label, move, off, path) => `<button class="nudge" onclick="${call(move)}" ${off ? 'disabled' : ''} aria-label="${label} ${p.name}" title="${label}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="${path}"/></svg></button>`;
    return `${strong(`My No. ${at + 1}`)} ${arrow('Move up', 'up', at === 0, 'm3 10 5-5 5 5')}${arrow('Move down', 'down', at === state.draft.board.length - 1, 'm3 6 5 5 5-5')}${arrow('Unrank', 'remove', false, 'm4 4 8 8m0-8-8 8')}`;
  }

  function boardTab(state) {
    const { card, table, select, playerCell, empty } = GM.ui;
    if (!state.draftClass.length) return card('Big board', empty('This draft is over. The next class arrives with the new season.'));
    const preview = GM.newgen.classPreview(state);
    const sort = state.ui.draftSort || 'ours';
    const pos = state.ui.draftPos || '';
    const ours = GM.draftClass.boardOrder(state);
    const at = new Map(ours.map((p, i) => [p.id, i + 1]));
    const seen = new Map(ours.map(p => [p.id, GM.draftClass.read(state, p)]));
    const gap = p => p.draft.rank - at.get(p.id);
    const sorters = {
      ours: (a, b) => at.get(a.id) - at.get(b.id),
      media: (a, b) => a.draft.rank - b.draft.rank,
      gems: (a, b) => (seen.get(b.id).verdict === 'gem') - (seen.get(a.id).verdict === 'gem') || gap(b) - gap(a)
    };
    const list = ours.filter(p => !pos || p.pos === pos || GM.core.secondaryPos(p) === pos).sort(sorters[sort] || sorters.ours);
    const full = ours.filter(p => seen.get(p.id).known >= 0.75).length;
    const controls = `
      ${select([['ours', 'Our order'], ['media', 'Media order'], ['gems', 'Where we disagree']], sort, "GM.actions.setTab('draftSort', this.value)", 'aria-label="Order"')}
      ${select([['', 'All positions'], ...GM.draftClass.POSITIONS.map(x => [x, x])], pos, "GM.actions.setTab('draftPos', this.value)", 'aria-label="Position"')}`;
    return `
      <section class="class-top">
        <div>
          <h3>${preview.grade}</h3>
          <p>${preview.scout} rates ${preview.standout.name} highest and sees the most depth at ${preview.deep}. You know ${plural(full, 'prospect')} well out of ${ours.length}.</p>
          <p>Potential runs from Franchise (95 or better) down to G League. Four bars mean your scouts are certain. A late bloomer only shows after heavy scouting.</p>
        </div>
        <div class="class-cards">${ours.slice(0, 5).map((p, i) => prospectCard(p, seen.get(p.id), `Media No. ${p.draft.rank}<br>${GM.ui.potentialLine(p, seen.get(p.id).pot)}`)).join('')}</div>
      </section>
      ${card('Big board', table(['Us', 'Media', 'Prospect', 'Age', 'Rating', 'Potential', 'Scouted', 'Our view', 'My board'], list.map(p => {
        const s = seen.get(p.id);
        return [place(at.get(p.id)), `<span class="moved">${p.draft.rank} ${trend(p)}</span>`, playerCell(p, `${GM.core.posLabel(p)}, ${p.archetype}`), Math.floor(p.age), now(s), top(p, s), knownMeter(s), verdictTag(p, s), `<div class="acts start">${boardButtons(state, p)} ${scoutButton(state, p, s)}</div>`];
      }), undefined, list.map(p => (state.draft.avoid.includes(p.id) ? 'class="ruled-out"' : state.draft.board.includes(p.id) ? 'class="mine"' : ''))), controls)}
    `;
  }

  // Draft room

  function orderCard(state) {
    const { card, button, crest } = GM.ui;
    const left = state.draft.order.filter(o => !o.playerId);
    return card('Draft order', `<div class="order">${left.map(o => {
      const mine = o.owner === state.userTeamId;
      return `<div class="order-row ${mine ? 'mine' : ''}">${place(o.no)}${crest(o.owner)}<span>${o.from !== o.owner ? muted(`from ${o.from}`) : `Round ${o.round}`}</span>${mine ? button('Trade it', `GM.actions.openPickOffers('${o.pickId}')`, 'primary') : button('Ask the price', `GM.actions.askPickPrice('${o.pickId}')`)}</div>`;
    }).join('')}</div>`);
  }

  /** How the lottery works, in two or three sentences. */
  function lotteryRules(state) {
    if (!GM.core.hasConferences(state)) return 'The four worst records enter the lottery for the first two picks.';
    const { draws, floor } = GM.sim.lotteryField(state);
    return `The ${draws} clubs that miss the playoffs or lose the No. 7 play-in game enter the lottery, and it decides the first ${draws} picks. The three worst records get fewer chances, so losing on purpose does not pay, but they pick no later than No. ${floor}. Nobody can win it two years running.`;
  }

  function seasonRoom(state) {
    const { card, table, tag, button, crest } = GM.ui;
    const order = GM.sim.draftTable(state);
    const odds = GM.sim.lotteryOdds(state);
    const offseason = state.phaseIndex === 6;
    const ownerOf = t => GM.sim.findPick(state, `pick-${state.draft.year}-1-${t.id}`)?.owner;
    return `
      ${card(offseason ? 'The lottery is next' : 'The draft comes after the playoffs', `
        ${note(`${lotteryRules(state)} There are ${GM.data.DRAFT.ROUNDS} rounds of ${state.teams.length} picks, and clubs can then sign undrafted players.`)}
        ${offseason ? button('Hold the lottery', 'GM.actions.stepDraft()', 'primary') : ''}
        <div class="lottery">${order.slice(0, 4).map(t => `
          <button class="ball" style="${GM.ui.clubVars(t.id)}" onclick="GM.actions.openTeamPage('${t.id}')">
            <b>${odds[t.id]}%</b><span>${t.name}</span><small>${t.w}-${t.l}${ownerOf(t) !== t.id ? `, pick owned by ${short(ownerOf(t))}` : ''}</small>
          </button>`).join('')}</div>
      `)}
      ${card(offseason ? 'Chances in the lottery' : state.gamesPlayed ? 'If the season ended today' : 'Before the first game, weakest squad first', table(['Place', 'Club', 'Record', 'Chance of the first pick', 'Pick belongs to'], order.map((t, i) => [
        place(i + 1), club(t.id), `${t.w}-${t.l}`, odds[t.id] ? `${odds[t.id]}%` : muted('None'), ownerOf(t) === state.userTeamId ? tag('You', 'good') : crest(ownerOf(t))
      ]), undefined, order.map(t => mineRow(state, t.id))))}
    `;
  }

  function combineRoom(state) {
    const { card, table, playerCell, button, tag, statBand } = GM.ui;
    const { formatHeight } = GM.core;
    const left = GM.data.DRAFT.WORKOUTS - state.draft.workouts;
    const pact = state.draftClass.find(p => p.id === state.draft.pactId);
    const moved = l => (l.now < l.was ? tag(`Up ${l.was - l.now}`, 'good') : l.now > l.was ? tag(`Down ${l.now - l.was}`, 'bad') : '');
    const ours = GM.draftClass.boardOrder(state);
    return `
      ${statBand([
        [state.draft.order.filter(o => o.owner === state.userTeamId).map(o => o.no).join(', ') || 'None', 'Your picks'],
        [left, 'Workouts left'],
        [GM.newgen.interviewBudget(state), 'Interview questions left'],
        [pact ? pact.name : 'None yet', 'Agreed to go undrafted']
      ])}
      ${card('Lottery result', `<div class="lottery">${state.draft.lottery.slice(0, 4).map(l => `
        <button class="ball" style="${GM.ui.clubVars(l.teamId)}" onclick="GM.actions.openTeamPage('${l.teamId}')">
          <b>No. ${l.now}</b><span>${GM.core.getTeam(l.teamId).name}</span><small>${l.odds ? `Had a ${l.odds}% chance of the first pick` : 'Not in the lottery'} ${moved(l)}</small>
        </button>`).join('')}</div>`)}
      ${card('Combine and private workouts', `
        ${note(`A workout tells your scouts a lot about one prospect. From No. ${GM.data.DRAFT.LATE_RANK} down, you can also ask a prospect who already prefers you to go undrafted and sign with you. You get one agreement a year.`)}
        ${table(['Media', 'Prospect', 'Age', 'Wingspan', 'Vertical', 'Sprint', 'Shooting', 'Our view', 'Wants', ''], ours.map(p => {
          const m = p.draft.measured;
          const late = p.draft.rank >= GM.data.DRAFT.LATE_RANK;
          const interest = late ? GM.sim.interestIn(state, p) : null;
          return [
            place(p.draft.rank), playerCell(p), Math.floor(p.age), `<span class="nowrap" data-sort="${m.wingspanCm}">${formatHeight(m.wingspanCm).split(' (')[0]}</span>`, `<span class="nowrap">${m.vertical} in</span>`, `<span class="nowrap">${m.sprint} s</span>`, `${m.shooting}%`,
            verdictTag(p, GM.draftClass.read(state, p)),
            interest ? tag(interest.label, interest.yes ? 'good' : interest.close ? 'warn' : 'slate') : muted('To be picked'),
            acts(`${late && !pact ? button('Ask to go undrafted', `GM.actions.askToGoUndrafted('${p.id}')`) : ''}${p.draft.worked ? tag('Worked out', 'info') : button('Workout', `GM.actions.workOut('${p.id}')`, 'plain', !left)}`)
          ];
        }))}
      `, button('Start draft night', 'GM.actions.stepDraft()', 'primary'))}
      <div class="split top">
        ${card('Where every club picks', table(['Pick', 'Club', 'Odds', ''], state.draft.lottery.map(l => [place(l.now), club(l.teamId), l.odds ? `${l.odds}%` : muted('Not in the lottery'), moved(l)]), undefined, state.draft.lottery.map(l => mineRow(state, l.teamId))))}
        ${orderCard(state)}
      </div>
    `;
  }

  function newsCard(state) {
    const tones = { mine: 'good', note: 'warn', pick: 'slate' };
    const labels = { mine: 'You', note: 'News', pick: 'Pick' };
    return GM.ui.card('Draft night so far', state.draft.log.slice(0, 14).map(l => GM.ui.row(l.text, GM.ui.tag(labels[l.tone], tones[l.tone]))).join('') || GM.ui.empty('The first pick is about to be made.'));
  }

  /** The draft stage: the club on the clock in its own colours, who comes next, and the pick that was just made. */
  function stage(state, slot, body) {
    const { crest, playerCard } = GM.ui;
    const team = GM.core.getTeam(slot.owner);
    const mine = slot.owner === state.userTeamId;
    const last = state.draft.order[state.draft.at - 1];
    const picked = last && GM.core.findPlayerById(last.playerId);
    return `
      <section class="stage" style="${GM.ui.clubVars(slot.owner)}">
        <span class="stage-no" aria-hidden="true">${slot.no}</span>
        <div class="stage-main">
          <p>Round ${slot.round} of ${GM.data.DRAFT.ROUNDS}, pick ${slot.no}</p>
          <h3>${mine ? 'You are on the clock' : `${team.name} are on the clock`}</h3>
          ${body}
        </div>
        ${picked ? `<div class="stage-last"><small>No. ${last.no}, ${short(last.owner)}</small>${playerCard(picked, { rating: GM.ui.knownRating(picked), line: `Media ranked No. ${picked.draft.rank}` })}</div>` : ''}
        <ol class="stage-next">${state.draft.order.slice(state.draft.at + 1, state.draft.at + 9).map(o => `<li class="${o.owner === state.userTeamId ? 'mine' : ''}"><small>${o.no}</small>${crest(o.owner)}</li>`).join('')}</ol>
      </section>`;
  }

  function liveRoom(state) {
    const { table, playerCell, button, crest, tag } = GM.ui;
    const slot = GM.sim.onClock(state);
    const mine = slot.owner === state.userTeamId;
    const otcTeam = GM.core.getTeam(slot.owner);
    const next = state.draft.order.find(o => !o.playerId && o.owner === state.userTeamId);
    const offers = state.draft.offers.map(o => `
      <div class="offer" style="${GM.ui.clubVars(o.teamId)}">
        ${crest(o.teamId)}<p><b>${GM.core.getTeam(o.teamId).name} call!</b> Offer: ${GM.core.listOf(o.give.map(id => GM.sim.pickLabel(state, GM.sim.findPick(state, id))))}</p>
        ${button('Accept Trade', `GM.actions.acceptPickOffer('${o.id}')`, 'primary')}
      </div>`).join('');
    const list = GM.draftClass.boardOrder(state, GM.sim.availableProspects(state)).slice(0, 28);
    const reads = new Map(list.map(p => [p.id, GM.draftClass.read(state, p)]));
    const boardRows = state.draft.order.map(o => {
      const picked = o.playerId && GM.core.findPlayerById(o.playerId);
      const isCur = o.no === slot.no;
      const isMine = o.owner === state.userTeamId;
      return `<div class="draft-slot ${isCur ? 'now' : ''} ${isMine ? 'mine' : ''}">
        <b class="fig">${o.no}</b>
        ${crest(o.owner)}
        <span>${picked ? `<b>${picked.name}</b> <small>${GM.core.posLabel(picked)}</small>` : isCur ? '<b>ON THE CLOCK</b>' : `<small>${o.from !== o.owner ? `from ${o.from}` : `Rd ${o.round}`}</small>`}</span>
        ${!picked && !isMine ? button('Trade', `GM.actions.askPickPrice('${o.pickId}')`) : !picked && isMine ? button('Shop', `GM.actions.openPickOffers('${o.pickId}')`) : ''}
      </div>`;
    }).join('');
    const ticks = state.draft.order.slice(Math.max(0, state.draft.at - 2), state.draft.at + 8).map(o => {
      const picked = o.playerId && GM.core.findPlayerById(o.playerId);
      const t = GM.core.getTeam(o.owner);
      return `<span class="draft-tick ${o.no === slot.no ? 'now' : ''} ${o.owner === state.userTeamId ? 'mine' : ''}">#${o.no} ${t.short}${picked ? ` · ${picked.name.split(' ').pop()}` : o.no === slot.no ? ' · OTC' : ''}</span>`;
    }).join('');
    const posNeeds = GM.draftClass.POSITIONS.map(pos => {
      const n = GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(p => p.pos === pos).length;
      return `<span class="draft-need ${n < 2 ? 'low' : ''}"><b>${pos}</b> ${n}</span>`;
    }).join('');
    const recentLog = state.draft.log.slice(0, 12).map(l => GM.ui.row(l.text, tag(l.tone === 'mine' ? 'You' : l.tone === 'note' ? 'Trade' : 'Pick', l.tone === 'mine' ? 'good' : l.tone === 'note' ? 'warn' : 'slate'))).join('') || GM.ui.empty('Draft night is underway.');
    return `
      <div class="draft-warroom" style="${GM.ui.clubVars(slot.owner)}">
        <header class="draft-otc ${mine ? 'mine' : ''}">
          <div>
            <small>ROUND ${slot.round} OF ${GM.data.DRAFT.ROUNDS} · PICK #${slot.no} ${mine ? '· YOUR PICK' : ''}</small>
            <h2>${crest(slot.owner)} ${mine ? 'YOU ARE ON THE CLOCK' : `${otcTeam.name.toUpperCase()} ON THE CLOCK`}</h2>
            <p class="muted" style="margin:2px 0 0;font-size:12.5px">${next ? `Your next pick: #${next.no} (${next.from !== next.owner ? `from ${next.from}` : `Rd ${next.round}`})` : 'No picks left tonight'}</p>
          </div>
          <div class="tools">
            ${!mine ? button(`Trade for #${slot.no}`, `GM.actions.askPickPrice('${slot.pickId}')`, 'plain') : button('Trade This Pick', `GM.actions.openPickOffers('${slot.pickId}')`, 'plain')}
            ${next && !mine ? button(`Shop #${next.no}`, `GM.actions.openPickOffers('${next.pickId}')`, 'plain') : ''}
            ${!mine ? button('Next Pick', "GM.actions.runDraft('one')", next ? 'plain' : 'primary') : ''}
            ${!mine && next ? button('Go to My Pick', "GM.actions.runDraft('mine')", 'primary') : ''}
            ${button(next ? 'Auto-Finish' : 'Finish Draft', "GM.actions.runDraft('all')", 'plain')}
            ${button('Big Board', "GM.actions.setTab('draftTab','board')", 'plain')}
          </div>
        </header>
        <div class="draft-ticker"><b>ON AIR</b>${ticks}</div>
        <div class="draft-grid">
          <section class="card">
            <header class="card-head"><h3>Draft Board (1–${state.draft.order.length})</h3></header>
            <div class="card-body"><div class="draft-board-list">${boardRows}</div></div>
          </section>
          <section class="card">
            <header class="card-head"><h3>Best Available Prospects</h3><div class="card-side">${mine ? tag('Pick to Draft', 'good') : tag(`${otcTeam.short} Picking`, 'info')}</div></header>
            <div class="card-body">${table(['Med', 'Prospect', 'Rating', 'Potential', 'View', ''], list.map(p => {
              const s = reads.get(p.id);
              return [place(p.draft.rank), playerCell(p, `${GM.core.posLabel(p)}, age ${Math.floor(p.age)}`), now(s), top(p, s), verdictTag(p, s), mine ? acts(button('Draft', `GM.actions.draftProspect('${p.id}')`, 'primary')) : ''];
            }))}</div>
          </section>
          <section class="card">
            <header class="card-head"><h3>War Room Desk</h3></header>
            <div class="card-body draft-desk-body">
              <div><small class="muted">YOUR ROSTER DEPTH</small><div class="draft-needs">${posNeeds}</div></div>
              ${offers ? `<div class="offers-live">${offers}</div>` : `<p class="note" style="margin:0">Incoming trade calls appear here. Click <b>Trade</b> on any pick to call a club.</p>`}
              <div class="draft-log-scroll">${recentLog}</div>
            </div>
          </section>
        </div>
      </div>`;
  }

  function undraftedRoom(state) {
    const { card, table, playerCell, button, tag } = GM.ui;
    const left = GM.data.DRAFT.UNDRAFTED_SLOTS - state.draft.signed;
    return `
      ${card(`Undrafted players: ${plural(left, 'signing')} left`, `
        ${note('They choose the club. A path to minutes, a good G League campus and knowing them already all help. Rival clubs sign two more players after each of your offers.')}
        ${table(['Media', 'Player', 'Age', 'Rating', 'Potential', 'Our view', 'Wants', 'Why', ''], GM.draftClass.boardOrder(state).map(p => {
          const s = GM.draftClass.read(state, p);
          const i = GM.sim.interestIn(state, p);
          return [place(p.draft.rank), playerCell(p, `${GM.core.posLabel(p)}, ${p.archetype}`), Math.floor(p.age), now(s), top(p, s), verdictTag(p, s), tag(i.label, i.yes ? 'good' : i.close ? 'warn' : 'slate'), muted(i.reasons.slice(0, 2).join(', ') || 'No strong feelings'), acts(button('Offer two-way deal', `GM.actions.offerTwoWay('${p.id}')`, 'primary', !left))];
        }), 'Every undrafted player has signed.')}
      `, button('Close signings', 'GM.actions.stepDraft()'))}
      ${newsCard(state)}
    `;
  }

  /** Letter grade for a class: what the media thought the players were worth against the cost of the picks. */
  function gradeClass(rows) {
    const worth = GM.sim.slotValue;
    const got = rows.reduce((s, r) => s + worth(r.rank), 0);
    const cost = rows.reduce((s, r) => s + (r.no ? worth(r.no) : 2), 0);
    if (!rows.length) return ['No picks', 'slate'];
    const ratio = got / cost;
    return ratio >= 1.25 ? ['A', 'good'] : ratio >= 1.05 ? ['B', 'good'] : ratio >= 0.85 ? ['C', 'slate'] : ratio >= 0.65 ? ['D', 'warn'] : ['F', 'bad'];
  }

  function doneRoom(state) {
    const { card, table, playerCell, playerCard, button, tag, ovr, attr, empty } = GM.ui;
    const cls = state.draftHistory.find(c => c.year === state.draft.year);
    if (!cls) return card('Draft complete', empty('Nothing to show for this year.'));
    const all = [...cls.picks, ...cls.undrafted];
    const mine = all.filter(r => r.teamId === state.userTeamId);
    const live = new Map(mine.map(r => [r.id, GM.core.findPlayerById(r.id)]));
    return `
      ${card('Your new players', `
        ${mine.length ? `<div class="shelf">${mine.map(r => live.get(r.id)).filter(Boolean).map(p => playerCard(p, { line: p.draft.no ? `Pick No. ${p.draft.no}` : 'Undrafted' })).join('')}</div>` : ''}
        ${table(['Pick', 'Player', 'Media', 'Rating', 'Potential', 'Starts in', ''], mine.map(r => {
          const p = live.get(r.id);
          return [r.no ? place(r.no) : tag('Undrafted', 'info'), p ? playerCell(p) : r.name, r.rank, ovr(r.ovr), p ? GM.ui.potential(p) : attr(r.pa), p?.league === 'NBA' ? 'Main roster' : 'G League', p ? acts(button(p.league === 'NBA' ? 'Send down' : 'Call up', `GM.actions.moveYoungster('${p.id}')`)) : ''];
        }), 'You added nobody this year.')}
      `, button('Start next season', 'GM.actions.advanceDay()', 'primary'))}
      ${card('Grades on the night', `${note('Based on the media ranking only. Ask again in three years.')}${table(['Club', 'Grade', 'Players'], state.teams.map(t => {
        const rows = all.filter(r => r.teamId === t.id);
        const [grade, tone] = gradeClass(rows.filter(r => r.no));
        return [club(t.id), `<span class="letter-grade tone-${tone}">${grade}</span>`, muted(rows.map(r => `${r.name} (${r.no || 'undrafted'})`).join(', '))];
      }), undefined, state.teams.map(t => mineRow(state, t.id)))}`)}
    `;
  }

  function roomTab(state) {
    const rooms = { season: seasonRoom, combine: combineRoom, live: liveRoom, undrafted: undraftedRoom, done: doneRoom };
    return rooms[state.draft.stage](state);
  }

  // After the draft

  function youngTab(state) {
    const { card, table, playerCell, button, tag, ovr } = GM.ui;
    const kids = GM.core.getTeamPlayers(state.userTeamId).filter(p => p.age <= 25 || (p.arc && p.age <= 28)).sort((a, b) => a.age - b.age || b.overall - a.overall);
    return card('Young players', `
      ${note('Training adds a little every week. The big jumps come from playing. Reviews come after games 28, 55 and 82. Potential moves until a player is 22 to 25, so trust the numbers more than the label.')}
      ${table(['Rating', 'Player', 'Drafted', 'Age', 'Potential', 'Playing', 'Status', 'Staff advice', ''], kids.map(p => {
        const o = GM.sim.outlook(state, p);
        const from = p.draft?.no ? `No. ${p.draft.no}, ${p.draft.year}` : `Undrafted${p.draft?.year ? `, ${p.draft.year}` : ''}`;
        return [
          ovr(GM.ui.knownRating(p)), playerCell(p), `<span class="nowrap">${from}</span>`, Math.floor(p.age), GM.ui.potential(p), `<span class="stacked nowrap">${p.league !== 'NBA' ? 'G League' : p.gp ? `${Math.round(p.avgMin || 0)} min` : 'Main roster'}${GM.ui.numbersLine(state, p)}</span>`, tag(o.status, o.tone), muted(o.advice),
          acts(`${p.league === 'NBA' && p.overall >= 80 ? '' : button(p.league === 'NBA' ? 'Send down' : 'Call up', `GM.actions.moveYoungster('${p.id}')`)}${p.league === 'GLEAGUE' ? button('Release', `GM.actions.askRelease('${p.id}')`, 'danger') : ''}`)
        ];
      }), 'You have nobody aged 25 or younger. The draft is the way to fix that.')}
    `);
  }

  /** A draft pick as a card, in the colours of the club whose record decides it. */
  function pickCard(state, pick, detail = '') {
    const live = state.draft.order?.find(o => o.pickId === pick.id);
    const from = GM.core.getTeam(pick.from).name;
    const foot = pick.from === pick.owner ? detail || from : `From ${from}`;
    return `<div class="pick-card" style="${GM.ui.clubVars(pick.from)}"><small>${pick.year}</small><b>${live ? `No. ${live.no}` : `Round ${pick.round}`}</b><span>${foot}</span></div>`;
  }

  function picksTab(state) {
    const { card, table, empty } = GM.ui;
    const open = GM.sim.tradeWindowOpen(state);
    const left = p => !state.draft.order?.find(o => o.pickId === p.id)?.playerId;
    const mine = GM.sim.picksOwnedBy(state, state.userTeamId).filter(left);
    const lost = state.draftPicks.filter(p => p.from === state.userTeamId && p.owner !== state.userTeamId && left(p));
    const rivals = state.teams.filter(t => t.id !== state.userTeamId);
    const owned = new Map(rivals.map(t => [t.id, GM.sim.picksOwnedBy(state, t.id).filter(left)]));
    const years = [...new Set([...owned.values()].flat().map(p => p.year))].sort();
    const ask = p => {
      const label = GM.sim.pickLabel(state, p);
      const live = state.draft.order?.find(o => o.pickId === p.id);
      return `<button class="pick-ask" onclick="GM.actions.askPickPrice('${p.id}')" ${open ? '' : 'disabled'} aria-label="Ask the price of ${label}" title="${label}">${live ? `No. ${live.no}` : `R${p.round}`}${p.from !== p.owner ? ` <small>${p.from}</small>` : ''}</button>`;
    };
    return `
      ${card('Your picks', `
        ${note(open ? 'Choose a pick to see what every club would give you for it. Picks can also go into any deal on the trade desk.' : 'The trade deadline has passed. You can trade picks again in the offseason.')}
        ${mine.length ? `<div class="pick-shelf">${mine.map(p => `<div class="pick-mine">${pickCard(state, p, `Value ${Math.round(GM.sim.pickValue(state, p))}`)}${GM.ui.button('See offers', `GM.actions.openPickOffers('${p.id}')`, 'plain', !open)}</div>`).join('')}</div>` : empty('You have traded every pick away.')}
        ${lost.length ? note(`Traded away: ${lost.map(p => `${GM.sim.pickLabel(state, p)} to ${short(p.owner)}`).join('; ')}.`) : ''}
      `)}
      ${card('Ask the price', `
        ${open ? note('Choose a pick to hear what the club wants for it. R1 is a first-round pick.') : ''}
        ${table(['Club', ...years], rivals.map(t => [club(t.id), ...years.map(y => `<div class="pick-asks">${owned.get(t.id).filter(p => p.year === y).map(ask).join('') || muted('None')}</div>`)]))}
      `)}
    `;
  }

  function historyTab(state) {
    const { card, table, playerCell, playerCard, tag, select, empty, ovr } = GM.ui;
    const all = state.draftHistory;
    if (!all.length) return card('Past drafts', empty('Finish your first draft and it will be remembered here, along with how every pick turned out.'));
    const live = r => state.players.find(p => p.id === r.id);
    const outcome = r => GM.sim.standing(state, live(r));
    const outcomeTag = r => tag(GM.data.OUTCOME_LABELS[outcome(r)], STATUS_TONES[outcome(r)]);
    const best = r => Math.max(r.best || 0, live(r)?.overall || 0);
    const name = r => (live(r) ? playerCell(live(r)) : `${r.name} ${muted(r.pos)}`);
    const from = id => (id ? GM.ui.crest(id) : muted('Nobody'));
    const finds = all.flatMap(c => [...c.picks, ...c.undrafted].filter(r => r.teamId && (!r.no || r.round >= 2) && best(r) >= 78).map(r => ({ r, year: c.year }))).sort((a, b) => best(b.r) - best(a.r)).slice(0, 10);
    const cls = all.find(c => String(c.year) === String(state.ui.draftYear)) || all[0];
    const rows = [...cls.picks, ...cls.undrafted];
    const shown = rows.filter(r => r.no || r.teamId || best(r) >= 74);
    const again = new Map([...rows].sort((a, b) => best(b) - best(a)).map((r, i) => [r.id, i + 1]));
    const stars = finds.map(f => ({ ...f, p: live(f.r) })).filter(f => f.p).slice(0, 5);
    return `
      ${card('Late finds', `
        ${note('Second-round picks and undrafted signings who made it.')}
        ${stars.length ? `<div class="shelf">${stars.map(({ r, year, p }) => playerCard(p, { rating: best(r), line: `${r.no ? `No. ${r.no}` : 'Undrafted'}, ${year}` })).join('')}</div>` : ''}
        ${table(['Player', 'Year', 'Came in', 'Club', 'Then', 'Best', 'Now'], finds.map(({ r, year }) => [name(r), year, r.no ? `No. ${r.no}` : 'Undrafted', from(r.teamId), ovr(r.ovr), ovr(best(r)), outcomeTag(r)]), 'Nobody yet. It usually takes two or three years.')}
      `)}
      ${card(`${cls.year} draft`, table(['Pick', 'Player', 'Club', 'Media', 'Then', 'Best', 'If redrafted', 'Now'], shown.map(r => [
        r.no ? place(r.no) : muted('Undrafted'), name(r), from(r.teamId), r.rank, ovr(r.ovr), ovr(best(r)), cls.year === state.draft.year ? muted('Too early') : `No. ${again.get(r.id)}`, outcomeTag(r)
      ]), undefined, shown.map(r => mineRow(state, r.teamId))), select(all.map(c => [c.year, `${c.year} class`]), cls.year, "GM.actions.setTab('draftYear', this.value)", 'aria-label="Draft year"'))}
    `;
  }

  /** The draft part of a player profile: the scouting file before the draft, and the story after it. */
  function draftFile(p) {
    const { card, row, tag, button } = GM.ui;
    const state = GM.core.getState();
    if (!p.draft) return '';
    if (p.league !== 'DRAFT') {
      const log = (p.arc?.log || []).map(l => `${GM.core.seasonName(l.season)}: ${l.from} to ${l.to}`).join('; ');
      const by = p.draft.teamId ? ` by ${GM.core.getTeam(p.draft.teamId).name}` : '';
      const story = p.draft.no ? `Round ${p.draft.round}, pick ${p.draft.no} in ${p.draft.year}${by}` : `Undrafted in ${p.draft.year}${p.draft.teamId ? `, signed${by}` : ''}`;
      return card('Draft story', row(`${strong(story)}${p.draft.rank ? ` ${muted(`The media had this player ${p.draft.rank}.`)}` : ''}`) + (log ? row(`${strong('Leaps')} ${muted(log)}`) : ''));
    }
    const seen = GM.draftClass.read(state, p);
    const m = p.draft.measured;
    const { best, worst } = GM.draftClass.strengths(p);
    const slot = GM.sim.onClock(state);
    const mine = slot && slot.owner === state.userTeamId;
    const known = GM.newgen.knownTraits(p);
    const facts = [
      ['Media ranking', `${p.draft.rank} ${trend(p)}`],
      ['Our view', verdictTag(p, seen)],
      ...(state.draft.stage === 'season' ? [] : [['Wingspan', GM.core.formatHeight(m.wingspanCm)], ['Vertical', `${m.vertical} in`], ['Three-quarter sprint', `${m.sprint} s`], ['Shooting drill', `${m.shooting}%`]]),
      ...(seen.known >= 0.4 ? [['Best at', best.join(', ')], ['Weakest at', worst.join(', ')]] : []),
      ...(known.length ? [['Character', known.map(k => `${k.trait}: ${k.word.toLowerCase()}`).join(', ')]] : [])
    ];
    return card('Scouting file', `
      <p class="take">${GM.draftClass.scoutTake(state, p)}</p>
      <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="tools">
        ${mine ? button(`Draft at No. ${slot.no}`, `GM.actions.draftProspect('${p.id}')`, 'primary') : ''}
        ${button('Interview', `GM.actions.openProspectInterview('${p.id}')`)}
        ${state.draft.stage === 'combine' && !p.draft.worked ? button('Private workout', `GM.actions.workOut('${p.id}')`, 'plain', state.draft.workouts >= GM.data.DRAFT.WORKOUTS) : ''}
        ${boardButtons(state, p)}
        ${p.draft.worked ? tag('Worked out for you', 'info') : ''}
      </div>
    `);
  }

  /** Draft picks under each roster on the trade desk. */
  function pickButtons(state, teamId, side) {
    const chosen = side === 'out' ? state.trade.outIds : state.trade.inIds;
    const picks = GM.sim.picksOwnedBy(state, teamId).filter(p => GM.sim.pickValue(state, p) > 0);
    if (!picks.length) return '';
    return `<div class="pick-list"><h4>Draft picks</h4>${picks.map(p => {
      const on = chosen.includes(p.id);
      return `<button class="${on ? 'on' : ''}" aria-pressed="${on}" onclick="GM.actions.toggleTradePick('${side}', '${p.id}')">${GM.sim.pickLabel(state, p)}</button>`;
    }).join('')}</div>`;
  }

  GM.views.draft = function viewDraft() {
    const state = GM.core.getState();
    const tab = state.ui.draftTab || 'board';
    const views = { board: boardTab, room: roomTab, young: youngTab, picks: picksTab, history: historyTab };
    const { label } = GM.data.DRAFT_STAGES[state.draft.stage];
    return GM.ui.page('Draft', `${state.draft.year} draft. ${label}.`, GM.ui.tabs('draftTab', tab, TABS), (views[tab] || boardTab)(state));
  };

  Object.assign(GM.ui, { draftFile, pickButtons, pickCard });
})(window.GM = window.GM || {});
