(function (GM) {
  'use strict';

  GM.views = GM.views || {};
  GM.ui = GM.ui || {};

  // The Draft screen. Built from the shared kit so it follows the look of the rest of the game.

  const TABS = [['board', 'Big Board'], ['room', 'Draft Room'], ['young', 'Young Players'], ['picks', 'Picks'], ['history', 'Past Drafts']];
  const VERDICTS = { gem: ['Better than ranked', 'good'], risk: ['Bust risk', 'bad'], fair: ['As ranked', 'slate'] };
  const LATE = 12;
  const STATUS_TONES = { star: 'good', starter: 'good', rotation: 'info', bench: 'slate', gleague: 'slate', free: 'warn', gone: 'bad' };
  const muted = text => `<span class="text-slate-400">${text}</span>`;
  const strong = text => `<span class="font-bold text-white">${text}</span>`;
  const note = text => `<p class="text-xs text-slate-400">${text}</p>`;
  const short = id => (id ? GM.core.getTeam(id).short : 'Nobody');
  const listOf = names => names.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function trend(p) {
    const move = p.draft.openRank - p.draft.rank;
    if (Math.abs(move) < 2) return '';
    return GM.ui.tag(move > 0 ? `Up ${move}` : `Down ${-move}`, move > 0 ? 'good' : 'bad');
  }

  function verdictTag(p, seen) {
    if (!seen.verdict) return GM.ui.tag(seen.known >= 0.4 ? 'Needs a longer look' : 'Not scouted', 'slate');
    const [label, tone] = VERDICTS[seen.verdict];
    return GM.ui.tag(seen.verdict === 'gem' && p.draft.rank > LATE ? 'Hidden gem' : label, tone);
  }

  function knownMeter(seen) {
    return `<div class="w-20 space-y-1"><span>${Math.round(seen.known * 100)}%</span>${GM.ui.meter(seen.known * 100)}</div>`;
  }

  function onScoutList(state, id) {
    return state.scouts.find(s => s.targetId === id);
  }

  function scoutButton(state, p, seen) {
    if (seen.known >= 1) return '';
    const by = onScoutList(state, p.id);
    return by ? GM.ui.tag(`${by.name} watching`, 'info') : GM.ui.button('Scout', `GM.actions.scoutProspect('${p.id}')`);
  }

  function boardButtons(state, p) {
    const at = state.draft.board.indexOf(p.id);
    const call = move => `GM.actions.rankProspect('${p.id}', '${move}')`;
    if (state.draft.avoid.includes(p.id)) return `${GM.ui.tag('Ruled out', 'bad')} ${GM.ui.button('Undo', call('avoid'))}`;
    if (at < 0) return `${GM.ui.button('Rank', call('add'))} ${GM.ui.button('Rule out', call('avoid'))}`;
    return `${GM.ui.button('Up', call('up'), 'plain', at === 0)} ${GM.ui.button('Down', call('down'), 'plain', at === state.draft.board.length - 1)} ${GM.ui.button('Unrank', call('remove'))}`;
  }

  function boardTab(state) {
    const { card, table, select, chipPlayer, empty } = GM.ui;
    if (!state.draftClass.length) return card('Big board', empty('This draft is over. The next class arrives with the new season.'));
    const preview = GM.newgen.classPreview(state);
    const sort = state.ui.draftSort || 'ours';
    const pos = state.ui.draftPos || '';
    const ours = GM.draftClass.boardOrder(state);
    const place = new Map(ours.map((p, i) => [p.id, i + 1]));
    const seen = new Map(ours.map(p => [p.id, GM.draftClass.read(state, p)]));
    const gap = p => p.draft.rank - place.get(p.id);
    const sorters = {
      ours: (a, b) => place.get(a.id) - place.get(b.id),
      media: (a, b) => a.draft.rank - b.draft.rank,
      gems: (a, b) => (seen.get(b.id).verdict === 'gem') - (seen.get(a.id).verdict === 'gem') || gap(b) - gap(a)
    };
    const list = ours.filter(p => !pos || p.pos === pos).sort(sorters[sort] || sorters.ours);
    const full = ours.filter(p => seen.get(p.id).known >= 0.75).length;
    const controls = `
      <div class="flex flex-wrap gap-2">
        ${select([['ours', 'Our order'], ['media', 'Media order'], ['gems', 'Where we disagree']], sort, "GM.actions.setTab('draftSort', this.value)", 'aria-label="Order"')}
        ${select([['', 'All positions'], ...GM.draftClass.POSITIONS.map(x => [x, x])], pos, "GM.actions.setTab('draftPos', this.value)", 'aria-label="Position"')}
      </div>`;
    return `
      ${card(`${state.draft.year} class: ${preview.grade.toLowerCase()}`, `
        ${note(`${preview.scout} rates ${preview.standout.name} highest and sees the most depth at ${preview.deep}. You know ${plural(full, 'prospect')} well out of ${ours.length}. Your scouts can't watch everyone, so choose who is worth the time.`)}
        ${note('The rating is what a prospect can do now. The ceiling is a guess, and it stays a guess after draft night. Late picks do become starters.')}
      `)}
      ${card('Big board', table(['Us', 'Media', 'Prospect', 'Age', 'Rating', 'Ceiling', 'Scouted', 'Our view', '', 'My board'], list.map(p => {
        const s = seen.get(p.id);
        return [strong(place.get(p.id)), `${p.draft.rank} ${trend(p)}`, chipPlayer(p), Math.floor(p.age), GM.draftClass.span(s.ovr), GM.draftClass.span(s.ceiling), knownMeter(s), verdictTag(p, s), scoutButton(state, p, s), `<div class="flex flex-wrap gap-1">${boardButtons(state, p)}</div>`];
      })), controls)}
    `;
  }

  // Draft room

  function orderTable(state) {
    const { table, card } = GM.ui;
    const mine = o => (o.owner === state.userTeamId ? GM.ui.tag('Yours', 'good') : '');
    return card('Draft order', table(['Pick', 'Club', ''], state.draft.order.filter(o => !o.playerId).map(o => [
      strong(`No. ${o.no}`), `${short(o.owner)}${o.from !== o.owner ? ` ${muted(`from ${o.from}`)}` : ''}`, mine(o) || GM.ui.button('Ask the price', `GM.actions.askPickPrice('${o.pickId}')`)
    ])));
  }

  function seasonRoom(state) {
    const { card, table, tag, button } = GM.ui;
    const order = [...state.teams].sort((a, b) => a.w - b.w || (a.ptsFor - a.ptsAgainst) - (b.ptsFor - b.ptsAgainst));
    const odds = GM.data.DRAFT.LOTTERY_ODDS;
    const offseason = state.phaseIndex === 6;
    return `
      ${card(offseason ? 'The lottery is next' : 'The draft comes after the playoffs', `
        ${note(`The four worst records enter the lottery for the first two picks. There are ${GM.data.DRAFT.ROUNDS} rounds of ${state.teams.length} picks, and clubs can then sign undrafted players.`)}
        ${offseason ? button('Hold the lottery', 'GM.actions.stepDraft()', 'primary') : ''}
      `)}
      ${card('If the season ended today', table(['Place', 'Club', 'Record', 'Chance of the first pick', 'Pick belongs to'], order.map((t, i) => {
        const pick = GM.sim.findPick(state, `pick-${state.draft.year}-1-${t.id}`);
        return [i + 1, t.id === state.userTeamId ? strong(t.name) : t.name, `${t.w}-${t.l}`, odds[i] ? `${odds[i]}%` : 'None', pick && pick.owner === state.userTeamId ? tag('You', 'good') : short(pick?.owner)];
      })))}
    `;
  }

  function combineRoom(state) {
    const { card, table, chipPlayer, button, tag, stat } = GM.ui;
    const { formatHeight } = GM.core;
    const left = GM.data.DRAFT.WORKOUTS - state.draft.workouts;
    const pact = state.draftClass.find(p => p.id === state.draft.pactId);
    const moved = l => (l.now < l.was ? tag(`Up ${l.was - l.now}`, 'good') : l.now > l.was ? tag(`Down ${l.now - l.was}`, 'bad') : '');
    const ours = GM.draftClass.boardOrder(state);
    return `
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${stat(state.draft.order.filter(o => o.owner === state.userTeamId).map(o => o.no).join(', ') || 'None', 'Your picks')}
        ${stat(left, 'Workouts left')}
        ${stat(GM.newgen.interviewBudget(state), 'Interview questions left')}
        ${stat(pact ? pact.name : 'None yet', 'Agreed to go undrafted')}
      </div>
      ${card('Combine and private workouts', `
        ${note('A workout tells your scouts a lot about one prospect. From No. 15 down, you can also ask a prospect who already prefers you to go undrafted and sign with you. You get one agreement a year.')}
        ${table(['Media', 'Prospect', 'Age', 'Wingspan', 'Vertical', 'Sprint', 'Shooting drill', 'Our view', 'Wants', ''], ours.map(p => {
          const m = p.draft.measured;
          const late = p.draft.rank >= 15;
          const interest = late ? GM.sim.interestIn(state, p) : null;
          return [
            p.draft.rank, chipPlayer(p), Math.floor(p.age), formatHeight(m.wingspanCm).split(' (')[0], `${m.vertical} in`, `${m.sprint} s`, `${m.shooting}%`,
            verdictTag(p, GM.draftClass.read(state, p)),
            interest ? tag(interest.label, interest.yes ? 'good' : interest.close ? 'warn' : 'slate') : muted('To be picked'),
            `<div class="flex flex-wrap gap-1">${p.draft.worked ? tag('Worked out', 'info') : button('Workout', `GM.actions.workOut('${p.id}')`, 'plain', !left)}${late && !pact ? button('Ask to go undrafted', `GM.actions.askToGoUndrafted('${p.id}')`) : ''}</div>`
          ];
        }))}
      `, button('Start draft night', 'GM.actions.stepDraft()', 'primary'))}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${card('Lottery result', table(['Pick', 'Club', 'Odds', ''], state.draft.lottery.map(l => [strong(`No. ${l.now}`), GM.core.getTeam(l.teamId).name, l.odds ? `${l.odds}%` : muted('Not in the lottery'), moved(l)])))}
        ${orderTable(state)}
      </div>
    `;
  }

  function newsCard(state) {
    const tones = { mine: 'good', note: 'warn', pick: 'slate' };
    const labels = { mine: 'You', note: 'News', pick: 'Pick' };
    return GM.ui.card('Draft night so far', state.draft.log.slice(0, 14).map(l => GM.ui.row(l.text, GM.ui.tag(labels[l.tone], tones[l.tone]))).join('') || GM.ui.empty('The first pick is about to be made.'));
  }

  function liveRoom(state) {
    const { card, table, chipPlayer, button, row } = GM.ui;
    const slot = GM.sim.onClock(state);
    const club = GM.core.getTeam(slot.owner);
    const mine = slot.owner === state.userTeamId;
    const next = state.draft.order.find(o => !o.playerId && o.owner === state.userTeamId);
    const offers = state.draft.offers.map(o => row(
      `${strong(GM.core.getTeam(o.teamId).name)} ${muted(`offer ${listOf(o.give.map(id => GM.sim.pickLabel(state, GM.sim.findPick(state, id))))} for your pick. They want ${o.wants}.`)}`,
      button('Accept', `GM.actions.acceptPickOffer('${o.id}')`, 'primary')
    )).join('');
    const counts = GM.draftClass.POSITIONS.map(pos => `${pos} ${GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(p => p.pos === pos).length}`).join(', ');
    const list = GM.draftClass.boardOrder(state, GM.sim.availableProspects(state)).slice(0, 16);
    return `
      ${card(mine ? `You are on the clock at No. ${slot.no}` : `${club.name} are on the clock at No. ${slot.no}`, `
        ${note(`Round ${slot.round} of ${GM.data.DRAFT.ROUNDS}. ${mine ? `Your squad by position: ${counts}.` : next ? `You pick next at No. ${next.no}.` : 'You have no picks left tonight.'}`)}
        ${offers}
        <div class="flex flex-wrap gap-2">
          ${mine ? '' : button('Next pick', "GM.actions.runDraft('one')", 'primary')}
          ${mine || !next ? '' : button('Skip to my pick', "GM.actions.runDraft('mine')")}
          ${button(mine ? 'Let staff finish the draft' : 'Finish the draft', "GM.actions.runDraft('all')")}
        </div>
      `)}
      ${card('Best available on your board', table(['Media', 'Prospect', 'Age', 'Rating', 'Ceiling', 'Scouted', 'Our view', ''], list.map(p => {
        const s = GM.draftClass.read(state, p);
        return [p.draft.rank, chipPlayer(p), Math.floor(p.age), GM.draftClass.span(s.ovr), GM.draftClass.span(s.ceiling), knownMeter(s), verdictTag(p, s), mine ? button('Draft', `GM.actions.draftProspect('${p.id}')`, 'primary') : ''];
      })))}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">${newsCard(state)}${orderTable(state)}</div>
    `;
  }

  function undraftedRoom(state) {
    const { card, table, chipPlayer, button, tag } = GM.ui;
    const left = GM.data.DRAFT.UNDRAFTED_SLOTS - state.draft.signed;
    return `
      ${card(`Undrafted players: ${plural(left, 'signing')} left`, `
        ${note('They choose the club. A path to minutes, a good G League campus and knowing them already all help. Rival clubs sign two more players after each of your offers.')}
        ${table(['Media', 'Player', 'Age', 'Rating', 'Ceiling', 'Our view', 'Wants', 'Why', ''], GM.draftClass.boardOrder(state).map(p => {
          const s = GM.draftClass.read(state, p);
          const i = GM.sim.interestIn(state, p);
          return [p.draft.rank, chipPlayer(p), Math.floor(p.age), GM.draftClass.span(s.ovr), GM.draftClass.span(s.ceiling), verdictTag(p, s), tag(i.label, i.yes ? 'good' : i.close ? 'warn' : 'slate'), muted(i.reasons.slice(0, 2).join(', ') || 'No strong feelings'), button('Offer two-way deal', `GM.actions.offerTwoWay('${p.id}')`, 'primary', !left)];
        }), 'Every undrafted player has signed.')}
      `, button('Close signings', 'GM.actions.stepDraft()'))}
      ${newsCard(state)}
    `;
  }

  /** Letter grade for a class: what the media thought the players were worth against the cost of the picks. */
  function gradeClass(rows) {
    const worth = n => 58 * Math.exp(-(n - 1) / 9) + 2;
    const got = rows.reduce((s, r) => s + worth(r.rank), 0);
    const cost = rows.reduce((s, r) => s + (r.no ? worth(r.no) : 2), 0);
    if (!rows.length) return ['No picks', 'slate'];
    const ratio = got / cost;
    return ratio >= 1.25 ? ['A', 'good'] : ratio >= 1.05 ? ['B', 'good'] : ratio >= 0.85 ? ['C', 'slate'] : ratio >= 0.65 ? ['D', 'warn'] : ['F', 'bad'];
  }

  function doneRoom(state) {
    const { card, table, chipPlayer, button, tag } = GM.ui;
    const cls = state.draftHistory.find(c => c.year === state.draft.year);
    if (!cls) return card('Draft complete', GM.ui.empty('Nothing to show for this year.'));
    const all = [...cls.picks, ...cls.undrafted];
    const mine = all.filter(r => r.teamId === state.userTeamId);
    return `
      ${card('Your new players', table(['Pick', 'Player', 'Media', 'Rating', 'Projected', 'Starts in', ''], mine.map(r => {
        const p = GM.core.findPlayerById(r.id);
        return [r.no ? strong(`No. ${r.no}`) : tag('Undrafted', 'info'), p ? chipPlayer(p) : r.name, r.rank, r.ovr, r.pa, p?.league === 'NBA' ? 'Main roster' : 'G League', p ? button(p.league === 'NBA' ? 'Send down' : 'Call up', `GM.actions.moveYoungster('${p.id}')`) : ''];
      }), 'You added nobody this year.'), button('Start next season', 'GM.actions.advanceDay()', 'primary'))}
      ${card('Grades on the night', `${note('Based on the media ranking only. Ask again in three years.')}${table(['Club', 'Grade', 'Players'], state.teams.map(t => {
        const rows = all.filter(r => r.teamId === t.id);
        const [grade, tone] = gradeClass(rows.filter(r => r.no));
        return [t.id === state.userTeamId ? strong(t.name) : t.name, tag(grade, tone), muted(rows.map(r => `${r.name} (${r.no || 'undrafted'})`).join(', '))];
      }))}`)}
    `;
  }

  function roomTab(state) {
    const rooms = { season: seasonRoom, combine: combineRoom, live: liveRoom, undrafted: undraftedRoom, done: doneRoom };
    return rooms[state.draft.stage](state);
  }

  // After the draft

  function youngTab(state) {
    const { card, table, chipPlayer, button, tag } = GM.ui;
    const kids = GM.core.getTeamPlayers(state.userTeamId).filter(p => p.age <= 25 || (p.arc && p.age <= 28)).sort((a, b) => a.age - b.age || b.overall - a.overall);
    return card('Young players', `
      ${note('Training adds a little every week. The big jumps come from playing. Reviews happen after games 28, 55 and 82, and a player who gets real minutes or a useful G League spell is far more likely to take a leap.')}
      ${table(['Player', 'Drafted', 'Age', 'Rating', 'Projected', 'Playing', 'Status', 'Staff advice', ''], kids.map(p => {
        const o = GM.sim.outlook(state, p);
        const from = p.draft?.no ? `No. ${p.draft.no}, ${p.draft.year}` : `Undrafted, ${p.draft?.year || ''}`;
        return [
          chipPlayer(p), from, Math.floor(p.age), strong(p.overall), p.pa, `<span class="whitespace-nowrap">${p.league !== 'NBA' ? 'G League' : p.gp ? `${Math.round(p.avgMin || 0)} min` : 'Main roster'}</span>`, tag(o.status, o.tone), muted(o.advice),
          `<div class="flex flex-wrap gap-1">${button(p.league === 'NBA' ? 'Send down' : 'Call up', `GM.actions.moveYoungster('${p.id}')`)}${p.league === 'GLEAGUE' ? button('Release', `GM.actions.askRelease('${p.id}')`, 'danger') : ''}</div>`
        ];
      }), 'You have nobody aged 25 or younger. The draft is the way to fix that.')}
    `);
  }

  function picksTab(state) {
    const { card, row, tag, button, empty } = GM.ui;
    const open = GM.sim.tradeWindowOpen(state);
    const left = p => !state.draft.order?.find(o => o.pickId === p.id)?.playerId;
    const mine = GM.sim.picksOwnedBy(state, state.userTeamId).filter(left);
    const lost = state.draftPicks.filter(p => p.from === state.userTeamId && p.owner !== state.userTeamId && left(p));
    return `
      ${card('Your picks', `
        ${note('Picks can go into any deal on the trade desk. A pick from a weak club is worth more.')}
        ${mine.map(p => row(`${strong(GM.sim.pickLabel(state, p))} ${p.from !== state.userTeamId ? muted(GM.core.getTeam(p.from).name) : ''}`, tag(`Value ${Math.round(GM.sim.pickValue(state, p))}`, 'slate'))).join('') || empty('You have traded every pick away.')}
        ${lost.length ? note(`Traded away: ${lost.map(p => `${GM.sim.pickLabel(state, p)} to ${short(p.owner)}`).join('; ')}.`) : ''}
      `)}
      ${open ? '' : card('', note('The trade deadline has passed. Picks can move again in the offseason.'))}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${state.teams.filter(t => t.id !== state.userTeamId).map(t => card(t.name, GM.sim.picksOwnedBy(state, t.id).filter(left).map(p => row(GM.sim.pickLabel(state, p), button('Ask the price', `GM.actions.askPickPrice('${p.id}')`, 'plain', !open))).join('') || empty('No picks left.'))).join('')}
      </div>
    `;
  }

  function historyTab(state) {
    const { card, table, chipPlayer, tag, select, empty } = GM.ui;
    const all = state.draftHistory;
    if (!all.length) return card('Past drafts', empty('Finish your first draft and it will be remembered here, along with how every pick turned out.'));
    const live = r => state.players.find(p => p.id === r.id);
    const outcome = r => GM.sim.standing(state, live(r));
    const outcomeTag = r => tag(GM.data.OUTCOME_LABELS[outcome(r)], STATUS_TONES[outcome(r)]);
    const best = r => Math.max(r.best || 0, live(r)?.overall || 0);
    const name = r => (live(r) ? chipPlayer(live(r)) : `${r.name} ${muted(r.pos)}`);
    const finds = all.flatMap(c => [...c.picks, ...c.undrafted].filter(r => r.teamId && (!r.no || r.no > 16) && best(r) >= 78).map(r => ({ r, year: c.year }))).sort((a, b) => best(b.r) - best(a.r)).slice(0, 10);
    const cls = all.find(c => String(c.year) === String(state.ui.draftYear)) || all[0];
    const rows = [...cls.picks, ...cls.undrafted];
    const again = new Map([...rows].sort((a, b) => best(b) - best(a)).map((r, i) => [r.id, i + 1]));
    return `
      ${card('Late finds', `${note('Third-round picks and undrafted signings who made it.')}${table(['Player', 'Year', 'Came in', 'Club', 'Then', 'Best', 'Now'], finds.map(({ r, year }) => [name(r), year, r.no ? `No. ${r.no}` : 'Undrafted', short(r.teamId), r.ovr, strong(best(r)), outcomeTag(r)]), 'Nobody yet. It usually takes two or three years.')}`)}
      ${card(`${cls.year} draft`, table(['Pick', 'Player', 'Club', 'Media', 'Then', 'Best', 'If redrafted', 'Now'], rows.filter(r => r.no || r.teamId || best(r) >= 74).map(r => [
        r.no ? strong(`No. ${r.no}`) : muted('Undrafted'), name(r), r.teamId === state.userTeamId ? strong(short(r.teamId)) : short(r.teamId), r.rank, r.ovr, best(r), cls.year === state.draft.year ? muted('Too early') : `No. ${again.get(r.id)}`, outcomeTag(r)
      ])), select(all.map(c => [c.year, `${c.year} class`]), cls.year, "GM.actions.setTab('draftYear', this.value)", 'aria-label="Draft year"'))}
    `;
  }

  /** The draft part of a player profile: the scouting file before the draft, and the story after it. */
  function draftFile(p) {
    const { card, row, tag, button, meter } = GM.ui;
    const state = GM.core.getState();
    if (!p.draft) return '';
    if (p.league !== 'DRAFT') {
      const log = (p.arc?.log || []).map(l => `season ${l.season}: ${l.from} to ${l.to}`).join('; ');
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
      ['Came through', p.newgen?.route || 'Unknown'],
      ...(state.draft.stage === 'season' ? [] : [['Wingspan', GM.core.formatHeight(m.wingspanCm)], ['Vertical', `${m.vertical} in`], ['Three-quarter sprint', `${m.sprint} s`], ['Shooting drill', `${m.shooting}%`]]),
      ...(seen.known >= 0.4 ? [['Best at', best.join(', ')], ['Weakest at', worst.join(', ')]] : []),
      ...(known.length ? [['Character', known.map(k => `${k.trait}: ${k.word.toLowerCase()}`).join(', ')]] : [])
    ];
    return card('Scouting file', `
      <p class="text-sm text-slate-200">${GM.draftClass.scoutTake(state, p)}</p>
      <div class="space-y-1 text-xs text-slate-400">Scouted ${Math.round(seen.known * 100)}%${meter(seen.known * 100)}</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${facts.map(([k, v]) => row(muted(k), v)).join('')}</div>
      <div class="flex flex-wrap items-center gap-2">
        ${mine ? button(`Draft at No. ${slot.no}`, `GM.actions.draftProspect('${p.id}')`, 'primary') : ''}
        ${scoutButton(state, p, seen)}
        ${button('Interview', `GM.actions.openProspectInterview('${p.id}')`)}
        ${state.draft.stage === 'combine' && !p.draft.worked ? button('Private workout', `GM.actions.workOut('${p.id}')`, 'plain', state.draft.workouts >= GM.data.DRAFT.WORKOUTS) : ''}
        ${boardButtons(state, p)}
        ${p.draft.worked ? tag('Worked out for you', 'info') : ''}
      </div>
    `);
  }

  /** Draft picks as extra rows on the trade desk. */
  function pickButtons(state, teamId, side) {
    const chosen = side === 'out' ? state.trade.outIds : state.trade.inIds;
    const picks = GM.sim.picksOwnedBy(state, teamId).filter(p => GM.sim.pickValue(state, p) > 0);
    if (!picks.length) return '';
    return `<div class="flex flex-wrap gap-2 pt-1">${picks.map(p => GM.ui.button(GM.sim.pickLabel(state, p), `GM.actions.toggleTradePick('${side}', '${p.id}')`, chosen.includes(p.id) ? 'primary' : 'plain')).join('')}</div>`;
  }

  GM.views.draft = function viewDraft() {
    const state = GM.core.getState();
    const tab = state.ui.draftTab || 'board';
    const views = { board: boardTab, room: roomTab, young: youngTab, picks: picksTab, history: historyTab };
    const stage = GM.data.DRAFT_STAGES[state.draft.stage];
    return GM.ui.page('Draft', `${state.draft.year} draft. ${stage.label}.`, GM.ui.tabs('draftTab', tab, TABS), (views[tab] || boardTab)(state));
  };

  Object.assign(GM.ui, { draftFile, pickButtons });
})(window.GM = window.GM || {});
