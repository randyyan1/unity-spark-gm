(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // The draft calendar: scouting all season, then lottery and combine, draft night, and undrafted signings.
  // Every step can be played by hand or left to staff, so skipping ahead never leaves a season stuck.

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const clubs = state => state.teams.map(t => t.id);
  const teamOf = (state, id) => state.teams.find(t => t.id === id);
  const nba = (state, teamId) => state.players.filter(p => p.teamId === teamId && p.league === 'NBA');

  // Picks as assets

  function pickId(year, round, from) {
    return `pick-${year}-${round}-${from}`;
  }

  function addPickYear(state, year) {
    for (let round = 1; round <= GM.data.DRAFT.ROUNDS; round++) {
      clubs(state).forEach(from => {
        const id = pickId(year, round, from);
        if (!state.draftPicks.some(p => p.id === id)) state.draftPicks.push({ id, year, round, from, owner: from });
      });
    }
  }

  function findPick(state, id) {
    return (state.draftPicks || []).find(p => p.id === id) || null;
  }

  function picksOwnedBy(state, teamId) {
    return state.draftPicks.filter(p => p.owner === teamId).sort((a, b) => a.year - b.year || a.round - b.round);
  }

  /** What a pick is worth on the points scale of tradeValue(). The first pick is worth 60, a late second-rounder next to nothing. */
  function slotValue(no) {
    return 58 * Math.exp(-(no - 1) / 14) + 2;
  }

  /** Drafts held before the league grew had a third round. */
  function roundsIn(state, year) {
    return Math.max(...state.draftPicks.filter(p => p.year === year).map(p => p.round), GM.data.DRAFT.ROUNDS);
  }

  /** Reverse order of the table so far. Used for the real order and to guess where a pick will land. */
  function standings(state) {
    const best = {};
    // Before the season starts every record is level, so the weakest squad goes first.
    const topEight = t => (best[t.id] ??= GM.core.avg(GM.core.getTeamPlayers(t.id, 'NBA').map(p => p.overall).sort((a, b) => b - a).slice(0, 8)));
    return [...state.teams].sort((a, b) => a.w - b.w || (a.ptsFor - a.ptsAgainst) - (b.ptsFor - b.ptsAgainst) || topEight(a) - topEight(b));
  }

  /**
   * Where each club's own picks would land if the season ended now, as [first round, second round].
   * The lottery is nearly level, so its clubs sit close together around the middle of it.
   */
  function landing(state) {
    const mark = `${state.season}:${state.gamesPlayed}:${state.phaseIndex}:${state.teams.length}`;
    if (landingCache.state === state && landingCache.mark === mark) return landingCache.spots;
    const table = standings(state).map(t => t.id);
    const { balls } = lotteryField(state);
    const total = Object.values(balls).reduce((a, b) => a + b, 0);
    const size = Object.keys(balls).length;
    const spots = {};
    let next = size;
    table.forEach((id, i) => {
      // More balls means an earlier pick on average.
      const first = balls[id] ? size * (0.6 - (balls[id] / total) * 2) : (next += 1);
      spots[id] = [Math.max(1, first), i + 1];
    });
    landingCache = { state, mark, spots };
    return spots;
  }

  let landingCache = {};

  /** Same points scale as tradeValue(), so picks and players can sit in one deal. */
  function pickValue(state, pick, team) {
    const order = state.draft?.order;
    const live = order && pick.year === state.draft.year ? order.find(o => o.pickId === pick.id) : null;
    if (live && live.playerId) return 0;
    const n = state.teams.length;
    let value;
    if (live) value = slotValue(live.no);
    else {
      const out = pick.year - state.year;
      const place = (landing(state)[pick.from] || [n / 2, n / 2])[pick.round === 1 ? 0 : 1];
      const mid = (n + 1) / 2;
      const certainty = out > 0 ? 0.25 : Math.min(1, (state.gamesPlayed || 0) / 60);
      const no = (pick.round - 1) * n + mid + (place - mid) * certainty;
      value = slotValue(no) * Math.pow(0.88, Math.max(0, out));
    }
    if (team?.windowState === 'Rebuilding') value *= 1.15;
    if (team?.windowState === 'Contending') value *= 0.85;
    return Number(value.toFixed(1));
  }

  function pickLabel(state, pick) {
    const live = state.draft?.order?.find(o => o.pickId === pick.id);
    const via = pick.from !== pick.owner ? `, from ${pick.from}` : '';
    return live ? `No. ${live.no} (${pick.year}${via})` : `${pick.year} round ${pick.round}${via}`;
  }

  function movePick(state, id, teamId) {
    const pick = findPick(state, id);
    if (!pick) return;
    pick.owner = teamId;
    const slot = state.draft?.order?.find(o => o.pickId === id);
    if (slot && !slot.playerId) slot.owner = teamId;
    // Calls about the pick on the clock end as soon as it changes hands.
    if (slot && slot === onClock(state)) state.draft.offers = [];
  }

  // The draft year

  function ensureDraft(state) {
    if (!Array.isArray(state.draftPicks)) state.draftPicks = [];
    if (!Array.isArray(state.draftHistory)) state.draftHistory = [];
    if (!state.draft || state.draft.year !== state.year) openDraftYear(state);
    GM.sim.ensureOrigins(state);
  }

  function openDraftYear(state) {
    const first = !state.draft;
    state.draft = { year: state.year, stage: 'season', at: 0, order: null, lottery: null, board: [], avoid: [], offers: [], log: [], workouts: 0, signed: 0, pactId: null };
    state.draftPicks = state.draftPicks.filter(p => p.year >= state.year);
    for (let y = state.year; y <= state.year + GM.data.DRAFT.FUTURE_YEARS; y++) addPickYear(state, y);
    const old = state.draftClass || [];
    const classIds = new Set(old.map(p => p.id));
    if (!first) {
      state.scoutReports = (state.scoutReports || []).filter(r => !classIds.has(r.playerId)).slice(0, 20);
      (state.scouts || []).forEach(s => { if (!(state.worldProPlayers || []).some(p => p.id === s.targetId)) s.targetId = null; });
    }
    state.draftClass = first && old.length ? GM.draftClass.upgradeClass(state, old) : GM.draftClass.buildClass(state);
  }

  /** Media rankings move through the season, and the biggest mover makes the news. */
  function runDraftDay(state) {
    if (state.phaseIndex > 3 || !state.gamesPlayed || state.gamesPlayed % 9 !== 0 || state.draft.stage !== 'season') return;
    GM.draftClass.moveStock(state.draftClass);
    if (state.gamesPlayed % 27 !== 0) return;
    const riser = [...state.draftClass].sort((a, b) => (b.draft.openRank - b.draft.rank) - (a.draft.openRank - a.draft.rank))[0];
    const top = state.draftClass[0];
    GM.core.pushSocial({
      type: 'mail', author: 'Draft Desk', tag: 'DRAFT', title: `${top.name} leads the ${state.draft.year} draft class`,
      body: `${riser.name} is the big riser, up from ${riser.draft.openRank} to ${riser.draft.rank}.`, entityType: 'player', entityId: riser.id
    });
  }

  /**
   * The balls each lottery club holds, by club id, worst record first. Before the play-in the table today decides who is in.
   * `safe` clubs cannot fall below pick `floor`.
   */
  function lotteryField(state) {
    const { PLAYOFF_CLUBS, BALLS, WORST, FLOOR_FROM_END, SMALL } = GM.data.LOTTERY;
    const table = standings(state).map(t => t.id);
    if (!GM.core.hasConferences(state)) {
      return { balls: Object.fromEntries(SMALL.balls.map((n, i) => [table[i], n])), draws: SMALL.draws, safe: [], floor: 0 };
    }
    const best = [...table].reverse();
    const past = state.playoffs?.past?.[0]?.series.filter(s => s.playIn);
    const inConf = conf => best.filter(id => teamOf(state, id).conf === conf);
    const losers = past ? state.playoffs.playInLosers : GM.core.CONFERENCES.map(conf => inConf(conf)[7]);
    const playIn = past ? past.filter(s => s.playIn === 'alive').flatMap(s => [s.a, s.b]) : GM.core.CONFERENCES.flatMap(conf => inConf(conf).slice(8, 10));
    const held = new Set([...losers, ...playIn, ...GM.core.CONFERENCES.flatMap(conf => inConf(conf).slice(0, 8))]);
    const out = table.filter(id => !held.has(id));
    const balls = {};
    table.forEach(id => {
      if (losers.includes(id)) balls[id] = BALLS.seventhGame;
      else if (playIn.includes(id)) balls[id] = BALLS.playIn;
      else if (out.includes(id)) balls[id] = out.indexOf(id) < WORST ? BALLS.worst : BALLS.out;
    });
    const size = table.length - PLAYOFF_CLUBS;
    return { balls, draws: size, safe: out.slice(0, WORST), floor: size - FLOOR_FROM_END };
  }

  /** Chance of the first pick for every club in the lottery, in percent. */
  function lotteryOdds(state) {
    const { balls } = lotteryField(state);
    const total = Object.values(balls).reduce((a, b) => a + b, 0);
    return Object.fromEntries(Object.entries(balls).map(([id, n]) => [id, Number(((n / total) * 100).toFixed(1))]));
  }

  /** No club may win the first pick two years running, or pick in the top five three years running. */
  function mayPick(state, id, no) {
    const [last, before] = state.lotteryLog || [];
    if (no === 1 && last?.[0] === id) return false;
    return !(no <= GM.data.LOTTERY.TOP && last?.includes(id) && before?.includes(id));
  }

  function drawLottery(state) {
    const { balls, draws, safe, floor } = lotteryField(state);
    const winners = [];
    for (let no = 1; no <= draws; no++) {
      const left = Object.keys(balls).filter(id => !winners.includes(id));
      const protectedLeft = left.filter(id => safe.includes(id));
      // The last places above the floor are kept for the worst clubs when they still have not been drawn.
      const due = no <= floor && protectedLeft.length >= floor - no + 1 ? protectedLeft : left;
      const allowed = due.filter(id => mayPick(state, id, no));
      const pool = allowed.length ? allowed : due;
      let roll = Math.random() * pool.reduce((s, id) => s + balls[id], 0);
      winners.push(pool.find(id => (roll -= balls[id]) < 0) || pool[pool.length - 1]);
    }
    return winners;
  }

  function runLottery(state) {
    const table = standings(state).map(t => t.id);
    const odds = lotteryOdds(state);
    const winners = drawLottery(state);
    const first = [...winners, ...table.filter(id => !winners.includes(id))];
    state.lotteryLog = [winners.slice(0, GM.data.LOTTERY.TOP), ...(state.lotteryLog || [])].slice(0, 2);
    state.draft.lottery = first.map((id, i) => ({ teamId: id, was: table.indexOf(id) + 1, now: i + 1, odds: odds[id] || 0 }));
    state.draft.order = [];
    for (let round = 1; round <= roundsIn(state, state.draft.year); round++) {
      (round === 1 ? first : table).forEach(from => {
        const id = pickId(state.draft.year, round, from);
        state.draft.order.push({ no: state.draft.order.length + 1, round, pickId: id, from, owner: findPick(state, id)?.owner || from, playerId: null });
      });
    }
  }

  function openCombine(state) {
    runLottery(state);
    state.draftClass.forEach(p => {
      p.draft.stock = Number((p.draft.stock + GM.draftClass.combineScore(p)).toFixed(2));
      p.scoutKnowledge = Math.min(100, (p.scoutKnowledge || 0) + 10);
    });
    GM.draftClass.rankClass(state.draftClass);
    state.draft.stage = 'combine';
    const mine = state.draft.order.filter(o => o.owner === state.userTeamId).map(o => `No. ${o.no}`);
    GM.core.pushInbox({
      category: 'draft',
      title: `Draft lottery: ${teamOf(state, state.draft.order[0].owner).name} pick first`,
      body: mine.length ? `You hold ${mine.join(', ')}. You can run ${GM.data.DRAFT.WORKOUTS} private workouts before draft night.` : 'You have no picks this year. You can still trade for one or sign undrafted players.'
    });
  }

  function workOut(playerId) {
    const state = GM.core.getState();
    const p = state.draftClass.find(x => x.id === playerId);
    if (!p || state.draft.stage !== 'combine') return { ok: false, message: 'Private workouts run between the lottery and draft night.' };
    if (p.draft.worked) return { ok: false, message: `${p.name} already worked out for you.` };
    if (state.draft.workouts >= GM.data.DRAFT.WORKOUTS) return { ok: false, message: 'No workout slots left.' };
    state.draft.workouts += 1;
    p.draft.worked = true;
    p.scoutKnowledge = Math.min(100, (p.scoutKnowledge || 0) + 35);
    GM.core.logDecision('draft', 'workout', { rank: p.draft.rank });
    GM.core.saveState();
    return { ok: true, message: GM.draftClass.scoutTake(state, p) };
  }

  // What clubs think

  function positionNeed(state, teamId, pos) {
    const at = nba(state, teamId).filter(p => p.pos === pos);
    return (at.length <= 1 ? 1.4 : at.length >= 3 ? -0.8 : 0) + (at.some(p => p.overall >= 84) ? -0.4 : 0.4);
  }

  /** An AI club's grade for a prospect. Better front offices see slightly past the media ranking. */
  function clubGrade(state, team, p) {
    const eye = clamp((((team.gm?.competency || 78) * 0.4 + (team.staff?.scoutLead?.rating || 78) * 0.6) - 60) / 40, 0, 1);
    const truth = GM.draftClass.gradeOf(p.overall, p.arc.ceiling);
    const noise = (GM.core.hash01(`${team.id}:${p.id}:grade`) - 0.5) * 2 * (3.4 - 1.6 * eye);
    const timeline = team.windowState === 'Contending' ? (p.draft.seenOvr - 69) * 0.12 : team.windowState === 'Rebuilding' ? (p.pa - 80) * 0.08 : 0;
    return p.draft.stock + (truth - p.draft.stock) * (0.04 + 0.1 * eye) + noise + timeline + positionNeed(state, team.id, p.pos);
  }

  function onClock(state) {
    const d = state.draft;
    return d.stage === 'live' ? d.order[d.at] || null : null;
  }

  function available(state) {
    return state.draftClass.filter(p => !p.draft.no);
  }

  // Making picks

  function rookieDeal(no) {
    if (no > 30) return { salary: 1.4, years: no <= 45 ? 3 : 2 };
    return { salary: Number((2 + 8.5 * Math.exp(-(no - 1) / 10)).toFixed(1)), years: 4 };
  }

  function join(state, p, teamId, deal, league) {
    GM.potential.keepScouting(p);
    Object.assign(p, {
      teamId,
      league,
      salary: deal.salary,
      contractYears: deal.years,
      // The summer rollover happens after the draft and must not use up the first year.
      reSignedThisOffseason: true,
      leftTeamId: null,
      scouted: true,
      scoutKnowledge: 100,
      rookieSeason: state.season + 1,
      squadRole: league === 'NBA' ? null : 'prospect'
    });
    state.draftClass = state.draftClass.filter(x => x.id !== p.id);
    state.players.push(p);
    if (state === GM.core.getState() && league === 'NBA' && teamId === state.userTeamId && GM.sim.adjustRotation) {
      GM.sim.adjustRotation(teamOf(state, teamId), { addedIds: [p.id] });
    }
  }

  function rosterSpot(state, teamId, round) {
    return round === 1 && nba(state, teamId).length < GM.data.CBA.MAX_ROSTER ? 'NBA' : 'GLEAGUE';
  }

  function announce(state, text, tone = 'pick') {
    state.draft.log.unshift({ text, tone });
    if (state.draft.log.length > 60) state.draft.log.length = 60;
  }

  // A pick this many places from the media ranking is news.
  const STEAL = 11;

  function take(state, p) {
    const slot = onClock(state);
    const team = teamOf(state, slot.owner);
    const gap = slot.no - p.draft.rank;
    slot.playerId = p.id;
    Object.assign(p.draft, { no: slot.no, round: slot.round, teamId: team.id, ovr: p.overall, pa: p.pa });
    const line = `No. ${slot.no}: ${team.short} take ${p.name} (${p.pos}, ${Math.floor(p.age)}), ranked ${p.draft.rank} by the media.`;
    announce(state, line + (gap >= STEAL ? ' That could be the steal of the night.' : gap <= -STEAL ? ' Few people saw that coming.' : ''), team.id === state.userTeamId ? 'mine' : 'pick');
    join(state, p, team.id, rookieDeal(slot.no), rosterSpot(state, team.id, slot.round));
    if (team.id === state.userTeamId) GM.fans.drafted(state, p, slot.no);
    state.draft.at += 1;
    state.draft.offers = [];
    if (state.draft.at >= state.draft.order.length) openUndrafted(state);
    return slot;
  }

  /** A prospect who has a deal with the user's club has the agent turn other clubs away. One time in eight a club picks anyway. */
  function aiChoice(state, team) {
    const ranked = available(state).map(p => ({ p, v: clubGrade(state, team, p) })).sort((a, b) => b.v - a.v);
    const best = ranked[0].p;
    if (best.id !== state.draft.pactId || GM.core.hash01(`${best.id}:pact`) < 0.125) return best;
    announce(state, `${team.short} called about ${best.name}. The agent told them no.`, 'note');
    return (ranked[1] || ranked[0]).p;
  }

  function maybeAiSwap(state) {
    const d = state.draft;
    const slot = d.order[d.at];
    if (Math.random() > 0.06 || slot.owner === state.userTeamId) return;
    const buyer = d.order.slice(d.at + 2, d.at + 7).find(o => o.owner !== slot.owner && o.owner !== state.userTeamId);
    const extra = buyer && picksOwnedBy(state, buyer.owner).find(p => p.year > d.year && p.round === GM.data.DRAFT.ROUNDS);
    if (!extra) return;
    const [seller, mover] = [slot.owner, buyer.owner];
    movePick(state, slot.pickId, mover);
    movePick(state, buyer.pickId, seller);
    movePick(state, extra.id, seller);
    announce(state, `Trade: ${teamOf(state, mover).short} move up to No. ${slot.no}. ${teamOf(state, seller).short} get No. ${buyer.no} and a ${extra.year} round ${extra.round} pick.`, 'note');
  }

  function aiPick(state) {
    maybeAiSwap(state);
    return take(state, aiChoice(state, teamOf(state, onClock(state).owner)));
  }

  /** Who the staff would take for you: your board first, then the best three by what the squad needs. */
  function staffChoice(state) {
    const avoid = state.draft.avoid;
    // No need to spend a pick on someone who has already agreed to sign.
    const list = GM.draftClass.boardOrder(state, available(state)).filter(p => p.id !== state.draft.pactId);
    const need = p => positionNeed(state, state.userTeamId, p.pos);
    const ranked = state.draft.board.find(id => list.some(p => p.id === id));
    const best = ranked ? list[0] : list.slice(0, 3).filter(p => !avoid.includes(p.id)).sort((a, b) => need(b) - need(a))[0] || list[0];
    return best;
  }

  /** Plays rival picks one at a time, or all of them until the user is on the clock. 'staff' also makes the user's current pick. */
  function runDraft(state, mode = 'mine') {
    let steps = 0;
    while (state.draft.stage === 'live') {
      const mine = onClock(state).owner === state.userTeamId;
      if (mine && mode !== 'all' && !(mode === 'staff' && !steps)) {
        if (!state.draft.offers.length && !state.draft.asked) makeOffers(state);
        return;
      }
      if (mode === 'start' || ((mode === 'one' || mode === 'staff') && steps >= 1)) return;
      if (mine) take(state, staffChoice(state));
      else aiPick(state);
      state.draft.asked = false;
      steps += 1;
    }
  }

  function makeUserPick(playerId) {
    const state = GM.core.getState();
    const slot = onClock(state);
    if (!slot || slot.owner !== state.userTeamId) return { ok: false, message: 'You are not on the clock.' };
    const p = available(state).find(x => x.id === playerId);
    if (!p) return { ok: false, message: 'That prospect is off the board.' };
    const gap = slot.no - p.draft.rank;
    take(state, p);
    state.draft.asked = false;
    GM.core.logDecision('draft', gap >= 0 ? 'value' : 'reach', { round: slot.round });
    welcome(state, p, `Drafted ${p.name} at No. ${slot.no}`);
    GM.core.saveState();
    return { ok: true, message: `Welcome to ${GM.core.getUserTeam().name}, ${p.name}.` };
  }

  function welcome(state, p, title) {
    const where = p.league === 'NBA' ? 'joins the main roster' : 'starts in the G League';
    GM.core.pushInbox({
      category: 'draft',
      title,
      body: `${p.pos}, ${Math.floor(p.age)}, rated ${GM.potential.span(GM.potential.rating(state, p))} with ${GM.potential.say(state, p)}. ${p.name} ${where} on a ${p.contractYears}-year deal at $${p.salary}M. Your coaches will get to know the player by working together. ${p.name} ${GM.story.line(p)}.`,
      entityType: 'player',
      entityId: p.id
    });
  }

  // Trades on draft night

  function packageValue(state, ids, team) {
    return ids.reduce((s, id) => s + pickValue(state, findPick(state, id), team), 0);
  }

  /** Rivals who want someone still on the board call the user with offers for the pick. */
  function makeOffers(state) {
    const d = state.draft;
    d.asked = true;
    const slot = onClock(state);
    const target = pickValue(state, findPick(state, slot.pickId));
    const callers = [...new Set(d.order.slice(d.at + 1, d.at + 16).map(o => o.owner))].filter(id => id !== state.userTeamId);
    callers.forEach(id => {
      if (d.offers.length >= 2) return;
      const team = teamOf(state, id);
      const fav = available(state).map(p => ({ p, v: clubGrade(state, team, p) })).sort((a, b) => b.v - a.v)[0].p;
      if (fav.draft.rank > slot.no + 1 && Math.random() > 0.25) return;
      const give = cheapestPackage(state, id, target * (0.95 + Math.random() * 0.2), slot.pickId);
      if (give) d.offers.push({ id: GM.core.nextId(), teamId: id, give, wants: fav.name });
    });
  }

  /** Smallest set of up to three picks worth at least the target. */
  function cheapestPackage(state, teamId, target, exceptId) {
    const pool = picksOwnedBy(state, teamId).filter(p => p.id !== exceptId && pickValue(state, p) > 0).map(p => ({ id: p.id, v: pickValue(state, p) }));
    let best = null;
    const consider = (ids, v) => {
      if (v >= target && (!best || v < best.v)) best = { ids, v };
    };
    for (let i = 0; i < pool.length; i++) {
      consider([pool[i].id], pool[i].v);
      for (let j = i + 1; j < pool.length; j++) {
        consider([pool[i].id, pool[j].id], pool[i].v + pool[j].v);
        for (let k = j + 1; k < pool.length; k++) consider([pool[i].id, pool[j].id, pool[k].id], pool[i].v + pool[j].v + pool[k].v);
      }
    }
    return best ? best.ids : null;
  }

  function acceptPickOffer(offerId) {
    const state = GM.core.getState();
    const slot = onClock(state);
    const offer = state.draft.offers.find(o => o.id === offerId);
    if (!slot || !offer) return { ok: false, message: 'That offer is gone.' };
    const team = teamOf(state, offer.teamId);
    movePick(state, slot.pickId, team.id);
    offer.give.forEach(id => movePick(state, id, state.userTeamId));
    announce(state, `Trade: you send No. ${slot.no} to ${team.short} for ${GM.core.listOf(offer.give.map(id => pickLabel(state, findPick(state, id))))}.`, 'mine');
    GM.core.logDecision('draft', 'trade_down', {});
    GM.core.saveState();
    return { ok: true, message: `${team.short} get No. ${slot.no}.` };
  }

  /**
   * What every rival would give for a pick you own: their best picks, and their best player.
   * Each offer is one they accept on the trade desk, so taking it always goes through.
   */
  function shopPick(state, id) {
    const pick = findPick(state, id);
    if (!pick || pick.owner !== state.userTeamId || !pickValue(state, pick)) return [];
    const user = teamOf(state, state.userTeamId);
    const budget = (user.finances?.wageBudget || 999) - GM.core.getTeamPayroll(user.id);
    return state.teams.filter(t => t.id !== user.id).flatMap(team => {
      const accepts = give => GM.sim.evaluateTrade(team.id, [id], give).ok;
      const theirs = picksOwnedBy(state, team.id).filter(p => pickValue(state, p) > 0);
      const worth = p => GM.sim.tradeValue(p, user);
      const player = nba(state, team.id).filter(p => p.salary <= budget).sort((a, b) => worth(b) - worth(a)).find(p => worth(p) > 0 && accepts([p.id]));
      // A player who is worth much less than the pick comes with one of their picks on top.
      const extra = player && [...theirs].sort((a, b) => pickValue(state, b) - pickValue(state, a)).find(p => accepts([player.id, p.id]));
      const offers = [bestPackage(theirs.map(p => p.id), ids => packageValue(state, ids), accepts), player && [player.id, extra?.id].filter(Boolean)];
      return offers.filter(Boolean).map(give => ({
        teamId: team.id,
        give,
        value: give.reduce((s, x) => s + (x === player?.id ? worth(player) : pickValue(state, findPick(state, x))), 0)
      }));
    }).sort((a, b) => b.value - a.value);
  }

  /** The most valuable set of up to three picks that the owner would still agree to give. */
  function bestPackage(ids, valueOf, accepts) {
    const sets = [];
    ids.forEach((a, i) => {
      sets.push([a]);
      ids.slice(i + 1).forEach((b, j) => {
        sets.push([a, b]);
        ids.slice(i + j + 2).forEach(c => sets.push([a, b, c]));
      });
    });
    return sets.map(give => ({ give, v: valueOf(give) })).sort((a, b) => b.v - a.v).find(s => accepts(s.give))?.give || null;
  }

  /** Puts a trade with draft picks into the draft night news. */
  function reportPickTrade(state, team, sent, got) {
    if (!['combine', 'live'].includes(state.draft.stage)) return;
    announce(state, `Trade: you send ${GM.core.listOf(sent)} to ${team.short} for ${GM.core.listOf(got)}.`, 'mine');
  }

  /** The cheapest picks of yours a rival would accept for one of theirs. */
  function quoteFor(state, targetId) {
    const pick = findPick(state, targetId);
    if (!pick || pick.owner === state.userTeamId) return null;
    const owner = teamOf(state, pick.owner);
    const haggle = 1.12 - ((state.manager?.attrs?.negotiation || 10) - 10) * 0.01;
    return cheapestPackage(state, state.userTeamId, pickValue(state, pick, owner) * haggle, targetId);
  }

  function tradeUp(targetId) {
    const state = GM.core.getState();
    const slot = state.draft.order?.find(o => o.pickId === targetId);
    if (slot?.playerId) return { ok: false, message: 'That pick has been used.' };
    const give = quoteFor(state, targetId);
    if (!give) return { ok: false, message: 'You do not have enough picks to get this done.' };
    const pick = findPick(state, targetId);
    const from = teamOf(state, pick.owner);
    const label = pickLabel(state, pick);
    const sent = GM.core.listOf(give.map(id => pickLabel(state, findPick(state, id))));
    movePick(state, targetId, state.userTeamId);
    give.forEach(id => movePick(state, id, from.id));
    announce(state, `Trade: you get ${label} from ${from.short} for ${sent}.`, 'mine');
    GM.core.logDecision('draft', 'trade_up', {});
    GM.core.saveState();
    return { ok: true, message: `You now own ${label}.` };
  }

  // Undrafted players

  /** What makes an undrafted player choose a club: a path to minutes, a good development set-up, and how well you know them. */
  function appeal(state, teamId, p) {
    const team = teamOf(state, teamId);
    const reasons = [];
    const add = (points, good, bad) => {
      if (points >= 3 && good) reasons.push(good);
      if (points <= -3 && bad) reasons.push(bad);
      return points;
    };
    let score = add(positionNeed(state, teamId, p.pos) * 5, `sees a path to minutes at ${p.pos}`, `sees too many players at ${p.pos}`);
    score += add(((team.facilities?.youth || 5) - 5) * 2, 'likes your G League campus', 'worries about your G League campus');
    score += add(((team.staff?.headCoach?.rating || 78) - 80) * 0.5, 'rates you as a coach', '');
    score += ((team.prestige || 85) - 88) * 0.5;
    score += (GM.core.hash01(`${teamId}:${p.id}:home`) - 0.5) * 12;
    const tie = GM.story.pull(state, p, teamId);
    score += tie.points * 5;
    reasons.push(...tie.reasons);
    if (teamId === state.userTeamId) {
      score += add((p.newgen?.known.length || 0) * 4, 'enjoyed talking to you', '');
      if (p.draft.worked) score += add(9, 'came away from the workout impressed', '');
      score += ((state.manager?.attrs?.people || 10) - 10) * 0.6;
    }
    return { score, reasons };
  }

  function bestRival(state, p) {
    return state.teams.filter(t => t.id !== state.userTeamId)
      .map(t => ({ team: t, score: appeal(state, t.id, p).score }))
      .sort((a, b) => b.score - a.score)[0];
  }

  function interestIn(state, p) {
    const mine = appeal(state, state.userTeamId, p);
    const rival = bestRival(state, p);
    const lead = mine.score - rival.score;
    const pact = state.draft.pactId === p.id;
    const label = pact ? 'Promised to you' : lead >= 0 ? 'Prefers you' : lead > -6 ? `Leaning to ${rival.team.short}` : `Set on ${rival.team.short}`;
    return { yes: pact || lead >= 0, close: lead > -6, label, reasons: mine.reasons, rival: rival.team };
  }

  /**
   * Before the draft you can ask a likely late pick to go undrafted and sign with you, as Austin Reaves did with the Lakers.
   * They only agree if they already prefer you to everyone else.
   */
  function askToGoUndrafted(playerId) {
    const state = GM.core.getState();
    const p = state.draftClass.find(x => x.id === playerId);
    if (!p || state.draft.stage !== 'combine') return { ok: false, message: 'You can only agree this between the lottery and draft night.' };
    if (state.draft.pactId) return { ok: false, message: 'You already have an agreement with a prospect this year.' };
    if (p.draft.rank < GM.data.DRAFT.LATE_RANK) return { ok: false, message: `${p.name} expects to be picked and won't risk it.` };
    const interest = interestIn(state, p);
    if (!interest.yes) return { ok: false, message: `${p.name}'s agent says no for now. A workout and interviews would help.` };
    state.draft.pactId = p.id;
    GM.core.logDecision('draft', 'agreement', { rank: p.draft.rank });
    GM.core.saveState();
    return { ok: true, message: `Agreed. The agent will tell other clubs to pass on ${p.name}.` };
  }

  function signUndrafted(state, p, teamId) {
    Object.assign(p.draft, { no: null, round: null, teamId, ovr: p.overall, pa: p.pa, undrafted: true });
    state.draft.undrafted = state.draft.undrafted || [];
    state.draft.undrafted.push(p.id);
    join(state, p, teamId, { salary: 0.6, years: 2 }, 'GLEAGUE');
    p.twoWay = true;
    announce(state, `${teamOf(state, teamId).short} sign undrafted ${p.pos} ${p.name}.`, teamId === state.userTeamId ? 'mine' : 'pick');
  }

  function openUndrafted(state) {
    state.draft.stage = 'undrafted';
    state.draft.undrafted = [];
    state.draft.aiSigned = {};
    const pact = state.draftClass.find(p => p.id === state.draft.pactId);
    if (!pact) return;
    signUndrafted(state, pact, state.userTeamId);
    state.draft.signed += 1;
    welcome(state, pact, `${pact.name} kept the agreement and signed`);
  }

  function rivalsSign(state, count) {
    const limit = GM.data.DRAFT.AI_UNDRAFTED_SLOTS;
    for (let i = 0; i < count; i++) {
      const p = [...state.draftClass].sort((a, b) => b.draft.stock - a.draft.stock)[0];
      const room = state.teams.filter(t => t.id !== state.userTeamId && (state.draft.aiSigned[t.id] || 0) < limit);
      if (!p || !room.length) return;
      const club = room.map(t => ({ t, v: appeal(state, t.id, p).score })).sort((a, b) => b.v - a.v)[0].t;
      state.draft.aiSigned[club.id] = (state.draft.aiSigned[club.id] || 0) + 1;
      signUndrafted(state, p, club.id);
    }
  }

  function offerTwoWay(playerId) {
    const state = GM.core.getState();
    const p = state.draftClass.find(x => x.id === playerId);
    if (!p || state.draft.stage !== 'undrafted') return { ok: false, message: 'That player is not available.' };
    if (state.draft.signed >= GM.data.DRAFT.UNDRAFTED_SLOTS) return { ok: false, message: 'Your undrafted signings are used up.' };
    const interest = interestIn(state, p);
    let result;
    if (interest.yes) {
      state.draft.signed += 1;
      signUndrafted(state, p, state.userTeamId);
      welcome(state, p, `Signed undrafted ${p.pos} ${p.name}`);
      result = { ok: true, message: `${p.name} signed a two-way deal.` };
    } else {
      signUndrafted(state, p, interest.rival.id);
      state.draft.aiSigned[interest.rival.id] = (state.draft.aiSigned[interest.rival.id] || 0) + 1;
      result = { ok: false, message: `${p.name} chose ${interest.rival.name}.` };
    }
    rivalsSign(state, 2);
    GM.core.logDecision('draft', 'undrafted', { signed: result.ok });
    GM.core.saveState();
    return result;
  }

  function closeSignings(state) {
    rivalsSign(state, 99);
    state.draftClass.slice().forEach(p => {
      Object.assign(p.draft, { no: null, round: null, teamId: null, ovr: p.overall, pa: p.pa, undrafted: true });
      state.draft.undrafted.push(p.id);
      GM.potential.keepScouting(p);
      Object.assign(p, { teamId: null, league: 'FA', salary: 0.6, contractYears: 0, scouted: true, scoutKnowledge: 100, rookieSeason: state.season + 1 });
      state.players.push(p);
    });
    state.draftClass = [];
    archive(state);
    state.draft.stage = 'done';
  }

  function archive(state) {
    const entry = id => {
      const p = GM.core.findPlayerById(id);
      const d = p.draft;
      return { id, name: p.name, pos: p.pos, teamId: d.teamId, no: d.no, round: d.round, rank: d.rank, ovr: d.ovr, pa: d.pa, best: p.overall, starts: 0 };
    };
    state.draftHistory.unshift({
      year: state.draft.year,
      picks: state.draft.order.map(o => entry(o.playerId)),
      undrafted: state.draft.undrafted.map(entry)
    });
    [...state.draft.order.map(o => o.playerId), ...state.draft.undrafted].forEach(id => GM.records.closeDraftFile(GM.core.findPlayerById(id)));
    state.draftHistory.length = Math.min(state.draftHistory.length, GM.data.DRAFT.HISTORY_YEARS);
    state.draftPicks = state.draftPicks.filter(p => p.year > state.draft.year);
  }

  // Moving through the calendar

  /** One step on. Whatever the user left open is settled by staff. */
  /** What the main button does next. On draft night it never goes past one of the user's picks. */
  function nextDraftStep(state) {
    const slot = state.draft.stage === 'live' && onClock(state);
    if (!slot) return GM.data.DRAFT_STAGES[state.draft.stage].next;
    if (slot.owner === state.userTeamId) return 'Make Your Pick';
    return state.draft.order.some(o => !o.playerId && o.owner === state.userTeamId) ? 'Go to My Pick' : 'Finish Draft';
  }

  function advanceDraft(state = GM.core.getState()) {
    const { stage } = state.draft;
    if (stage === 'season') openCombine(state);
    else if (stage === 'combine') {
      state.draft.stage = 'live';
      runDraft(state, 'start');
    } else if (stage === 'live') runDraft(state, 'all');
    else if (stage === 'undrafted') closeSignings(state);
    return state.draft.stage;
  }

  function finishDraft(state) {
    ensureDraft(state);
    let guard = 0;
    while (state.draft.stage !== 'done' && guard++ < 8) advanceDraft(state);
  }

  // Board controls

  function rankOnBoard(playerId, move) {
    const state = GM.core.getState();
    const d = state.draft;
    const i = d.board.indexOf(playerId);
    if (move === 'add' && i < 0) d.board.push(playerId);
    else if (move === 'remove' && i >= 0) d.board.splice(i, 1);
    else if (move === 'up' && i > 0) [d.board[i - 1], d.board[i]] = [d.board[i], d.board[i - 1]];
    else if (move === 'down' && i >= 0 && i < d.board.length - 1) [d.board[i + 1], d.board[i]] = [d.board[i], d.board[i + 1]];
    else if (move === 'avoid') {
      d.board = d.board.filter(id => id !== playerId);
      d.avoid = d.avoid.includes(playerId) ? d.avoid.filter(id => id !== playerId) : [...d.avoid, playerId];
    }
    if (move === 'add') d.avoid = d.avoid.filter(id => id !== playerId);
    GM.core.saveState();
  }

  Object.assign(GM.sim, {
    ensureDraft,
    addPickYear,
    slotValue,
    lotteryField,
    lotteryOdds,
    runDraftDay,
    advanceDraft,
    finishDraft,
    runDraft,
    onClock,
    draftTable: standings,
    nextDraftStep,
    staffChoice,
    availableProspects: available,
    makeUserPick,
    workOut,
    askToGoUndrafted,
    offerTwoWay,
    interestIn,
    acceptPickOffer,
    quoteFor,
    shopPick,
    reportPickTrade,
    tradeUp,
    findPick,
    picksOwnedBy,
    pickValue,
    pickLabel,
    movePick,
    rankOnBoard
  });
})(window.GM = window.GM || {});
