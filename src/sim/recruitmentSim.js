(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const DEADLINE_GAME = 54;
  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const MAX_REQUIREMENTS = 3;
  const TALK_ROUNDS = 3;
  const SULK_DAYS = 20;

  function tradeWindowOpen(state) {
    return state.phaseIndex === 6 || state.phaseIndex === 0 || (state.phaseIndex <= 3 && (state.gamesPlayed || 0) <= DEADLINE_GAME);
  }

  function rosterOf(state, teamId) {
    return state.players.filter(p => p.teamId === teamId && p.league === 'NBA');
  }

  /** What a player is worth to a given club, on an arbitrary points scale. */
  function tradeValue(p, team) {
    const state = GM.core.getState();
    const talent = Math.pow(Math.max(0, (p.overall || 70) - 64), 1.9) / 4;
    const upside = p.age <= 25 ? Math.max(0, (p.pa || p.overall) - p.overall) * (26 - Math.max(19, p.age)) * 0.35 : 0;
    const ageCut = p.age > 30 ? Math.max(0.35, 1 - (p.age - 30) * 0.11) : 1;
    const years = Math.max(1, p.contractYears || 1);
    const surplus = (GM.sim.marketSalary(p) - (p.salary || 0)) * Math.min(3, years) * 0.55;
    let value = talent * ageCut + upside + surplus;
    if (team) {
      const window = team.windowState;
      if (window === 'Rebuilding') value += p.age <= 24 ? upside * 0.4 + 2 : p.age >= 30 ? -talent * 0.25 : 0;
      if (window === 'Contending') value += p.age >= 26 ? talent * 0.08 : -upside * 0.25;
      const depth = rosterOf(state, team.id).filter(x => x.pos === p.pos && x.id !== p.id).length;
      if (p.teamId !== team.id) value += depth <= 1 ? 3 : depth >= 3 ? -3 : 0;
    }
    if (p.injury) value -= Math.min(8, p.injury.daysLeft * 0.12);
    if (p.wantsOut) value *= 0.85;
    return Number(Math.max(-15, value).toFixed(1));
  }

  function evaluateTrade(partnerId, outIds, inIds) {
    const state = GM.core.getState();
    const user = GM.core.getUserTeam();
    const partner = GM.core.getTeam(partnerId);
    const pick = ids => ids.map(id => state.players.find(p => p.id === id)).filter(Boolean);
    const outP = pick(outIds);
    const inP = pick(inIds);
    const sal = list => list.reduce((s, p) => s + (p.salary || 0), 0);
    const problems = [];

    const picks = ids => ids.map(id => GM.sim.findPick(state, id)).filter(Boolean);
    const outPicks = picks(outIds);
    const inPicks = picks(inIds);
    if (outPicks.some(p => p.owner !== user.id) || inPicks.some(p => p.owner !== partner.id)) problems.push('A draft pick in this deal has changed hands.');
    if (!tradeWindowOpen(state)) problems.push('The trade deadline has passed. Trades reopen in the offseason.');
    if (outP.some(p => p.teamId !== user.id) || inP.some(p => p.teamId !== partner.id)) problems.push('A player in this deal has changed clubs.');
    outP.filter(p => p.noTrade && !p.wantsOut).forEach(p => problems.push(`${p.name} has a no-trade clause and won't waive it.`));
    const mine = rosterOf(state, user.id).length - outP.length + inP.length;
    const theirs = rosterOf(state, partner.id).length - inP.length + outP.length;
    if (mine > GM.data.CBA.MAX_ROSTER) problems.push(`You would have ${mine} players. The limit is ${GM.data.CBA.MAX_ROSTER}.`);
    if (theirs > GM.data.CBA.MAX_ROSTER) problems.push(`${partner.short} would have ${theirs} players. The limit is ${GM.data.CBA.MAX_ROSTER}.`);
    if (mine < 8) problems.push('You need at least 8 players left.');
    if (theirs < 8) problems.push(`${partner.short} needs at least 8 players left.`);
    const payroll = GM.core.getTeamPayroll(partner.id);
    const nextPayroll = payroll - sal(inP) + sal(outP);
    const ceiling = Math.max(payroll, (partner.finances?.wageBudget || 165) + 6);
    if (nextPayroll > ceiling + 0.05) problems.push(`${partner.short} can't take on that much salary.`);

    const worth = list => list.reduce((s, p) => s + GM.sim.pickValue(state, p, partner), 0);
    const gets = outP.reduce((s, p) => s + tradeValue(p, partner), 0) + worth(outPicks) - Math.max(0, outP.length - inP.length) * 2.5;
    // A club asks less for a player who wants to join you.
    const priced = p => { const v = tradeValue(p, partner); return v > 0 ? v * (1 - GM.targets.discount(state, p)) : v; };
    const gives = inP.reduce((s, p) => s + priced(p), 0) + worth(inPicks);
    const haggle = 1.04 - ((state.manager?.attrs?.negotiation || 10) - 10) * 0.008;
    const asking = gives > 0 ? gives * haggle : gives;
    const diff = gets - asking;
    const interest = problems.length ? 'Blocked' : diff >= 0 ? 'Will accept' : diff > -4 ? 'Close' : diff > -12 ? 'Not enough' : 'Not interested';
    return { ok: !problems.length && diff >= 0, problems, gets, asking, diff, interest, partner };
  }

  /** Cheapest single asset or 2-asset package (player+pick, 2 players, 2 picks) that passes evaluateTrade. */
  function whatWouldItTake(partnerId, outIds, inIds) {
    const state = GM.core.getState();
    const user = GM.core.getUserTeam();
    const players = rosterOf(state, user.id).map(p => ({ id: p.id, name: p.name, value: tradeValue(p, user), pick: false }));
    const picks = GM.sim.picksOwnedBy(state, user.id).map(p => ({ id: p.id, name: `your ${GM.sim.pickLabel(state, p)} pick`, value: GM.sim.pickValue(state, p), pick: true }));
    const pool = [...players, ...picks].filter(x => !outIds.includes(x.id)).sort((a, b) => a.value - b.value);
    const single = pool.find(x => evaluateTrade(partnerId, [...outIds, x.id], inIds).ok);
    if (single) return { ...single, ids: [single.id], label: single.name };
    const top = pool.slice(-8).reverse();
    let best = null;
    for (let i = 0; i < top.length; i += 1) {
      for (let j = i + 1; j < top.length; j += 1) {
        const a = top[i];
        const b = top[j];
        const ids = [a.id, b.id];
        if (!evaluateTrade(partnerId, [...outIds, ...ids], inIds).ok) continue;
        const sumVal = a.value + b.value;
        if (!best || sumVal < best.value) best = { id: a.id, ids, name: `${a.name} and ${b.name}`, label: `${a.name} + ${b.name}`, value: sumVal };
      }
    }
    return best;
  }

  /** Finds a fair one-for-one between two clubs that improves positional balance or suits both timelines. */
  function findSwap(state, teamA, teamB, filterA = () => true) {
    const a = rosterOf(state, teamA.id).filter(p => !p.noTrade && filterA(p));
    const b = rosterOf(state, teamB.id).filter(p => !p.noTrade);
    const pairs = [];
    a.forEach(x => b.forEach(y => {
      if (Math.abs((x.salary || 0) - (y.salary || 0)) > 9) return;
      const gainA = tradeValue(y, teamA) - tradeValue(x, teamA);
      const gainB = tradeValue(x, teamB) - tradeValue(y, teamB);
      if (gainA > -3 && gainB > 0 && gainA + gainB > 1) pairs.push({ x, y, score: gainA + gainB });
    }));
    pairs.sort((m, n) => n.score - m.score);
    return pairs.length ? pairs[Math.floor(Math.random() * Math.min(4, pairs.length))] : null;
  }

  function movePlayer(p, teamId) {
    p.teamId = teamId;
    p.tradeListed = false;
    delete p.wantsOut;
    p.noTrade = false;
    p.squadRole = null;
    p.leftTeamId = null;
  }

  function leagueNews(state, text) {
    state.leagueNews.unshift({ season: state.season, day: state.dayOfYear, text });
    if (state.leagueNews.length > 60) state.leagueNews.length = 60;
  }

  function runAiTrades(state) {
    if (!tradeWindowOpen(state) || state.phaseIndex === 6 || state.gamesPlayed < 8) return;
    const left = DEADLINE_GAME - state.gamesPlayed;
    const tries = left <= 0 ? 4 : left <= 5 ? 1 : 0;
    const chance = tries ? 0.5 : 0.07;
    // About forty trades a season across thirty clubs.
    const calls = Math.round(Math.max(1, tries) * (state.teams.length / 8));
    for (let i = 0; i < calls; i++) {
      if (Math.random() > chance) continue;
      const pool = state.teams.filter(t => t.id !== state.userTeamId).sort(() => Math.random() - 0.5);
      const swap = pool.length >= 2 && findSwap(state, pool[0], pool[1]);
      if (!swap) continue;
      movePlayer(swap.x, pool[1].id);
      movePlayer(swap.y, pool[0].id);
      [pool[0], pool[1]].forEach(t => { t.dynamics.cohesion = Math.max(5, t.dynamics.cohesion - 3); });
      const text = `${pool[0].short} trade ${swap.x.name} (${swap.x.overall}) to ${pool[1].short} for ${swap.y.name} (${swap.y.overall}).`;
      leagueNews(state, text);
      GM.fans.leagueMove(state, ...(swap.x.overall >= swap.y.overall ? [swap.x, pool[1]] : [swap.y, pool[0]]));
      GM.core.pushSocial({ type: 'mail', author: 'League Wire', tag: 'TRADE', title: 'Trade completed', body: text, entityType: 'player', entityId: swap.x.id });
    }
    if (left === 3) {
      GM.core.pushInbox({ category: 'offer', title: 'Trade deadline in three games', body: 'Clubs are making calls. After the deadline, trades close until the offseason.' });
    }
  }

  function pushOffer(state, partner, mine, theirs, title, body) {
    const offer = {
      id: GM.core.nextId(),
      partnerId: partner.id,
      outIds: [mine.id],
      inIds: [theirs.id],
      expiresDay: (state.dayOfYear || 1) + 4,
      status: 'open'
    };
    state.tradeOffers = state.tradeOffers || [];
    state.tradeOffers.unshift(offer);
    GM.fans.rumor(state, partner, mine, theirs);
    offer.expiresDay = (state.dayOfYear || 1) + 7;
    GM.core.pushInbox({ category: 'offer', title, body: `${body} You have 7 days (until Day ${offer.expiresDay}) to respond.`, status: 'open', offerId: offer.id, expiresDay: offer.expiresDay, entityType: 'player', entityId: theirs.id });
  }

  function maybeGenerateTradeOffer(state) {
    if (!tradeWindowOpen(state) || state.phaseIndex < 1 || (state.gamesPlayed || 0) < 6) return;
    const listed = rosterOf(state, state.userTeamId).filter(p => p.tradeListed);
    const every = listed.length ? 4 : 11;
    if (state.gamesPlayed % every !== 0) return;
    state.tradeOffers = state.tradeOffers || [];
    if (state.tradeOffers.some(o => o.status === 'open')) return;
    const user = GM.core.getUserTeam();
    const partners = state.teams.filter(t => t.id !== user.id).sort(() => Math.random() - 0.5);
    for (const partner of partners) {
      const swap = findSwap(state, user, partner, p => !listed.length || p.tradeListed);
      // A club that was turned down does not come back with the same deal.
      if (swap && !state.tradeOffers.some(o => o.outIds.includes(swap.x.id) && o.inIds.includes(swap.y.id))) {
        pushOffer(state, partner, swap.x, swap.y, `${partner.short} want ${swap.x.name}`,
          `${partner.name} offer ${swap.y.name} (${swap.y.pos}, ${swap.y.overall}, $${swap.y.salary}M) for ${swap.x.name} (${swap.x.pos}, ${swap.x.overall}, $${swap.x.salary}M).`);
        return;
      }
    }
  }

  // Requirements: adverts for the player you want. Clubs answer with players they would move.
  function addRequirement(req) {
    const state = GM.core.getState();
    if (state.requirements.length >= MAX_REQUIREMENTS) return { ok: false, message: `You can run ${MAX_REQUIREMENTS} requirements at once.` };
    if (!POSITIONS.includes(req.pos)) return { ok: false, message: 'Choose a position.' };
    state.requirements.push({
      id: GM.core.nextId(),
      pos: req.pos,
      style: GM.data.ARCHETYPES[req.style] ? req.style : '',
      maxAge: Number(req.maxAge) || 40,
      minOvr: Number(req.minOvr) || 70,
      maxSalary: Number(req.maxSalary) || 60,
      suggestions: []
    });
    refreshRequirements(state);
    GM.core.logDecision('trade', 'requirement', { pos: req.pos });
    GM.core.saveState();
    return { ok: true, message: 'Requirement sent to every club.' };
  }

  function removeRequirement(id) {
    const state = GM.core.getState();
    state.requirements = state.requirements.filter(r => r.id !== id);
    GM.core.saveState();
  }

  function meetsRequirement(req, p) {
    return p.pos === req.pos && p.age <= req.maxAge && p.overall >= req.minOvr && (p.salary || 0) <= req.maxSalary;
  }

  function refreshRequirements(state) {
    state.requirements.forEach(req => {
      const options = [];
      state.teams.filter(t => t.id !== state.userTeamId).forEach(team => {
        const roster = rosterOf(state, team.id).sort((a, b) => b.overall - a.overall);
        roster.filter(p => meetsRequirement(req, p)).forEach(p => {
          const surplus = p.tradeListed || p.wantsOut || roster.indexOf(p) >= 3 || (team.windowState === 'Rebuilding' && p.age >= 28);
          if (surplus && !p.noTrade) options.push({ playerId: p.id, via: `${team.short} would listen`, p });
        });
      });
      state.players.filter(p => !p.teamId && meetsRequirement(req, p)).forEach(p => options.push({ playerId: p.id, via: 'Free agent', p }));
      (state.worldProPlayers || []).filter(p => meetsRequirement(req, p) && (p.scoutKnowledge || 0) >= 70).forEach(p => options.push({ playerId: p.id, via: p.league, p }));
      const score = p => p.overall + (req.style && p.archetype === req.style ? 6 : 0) - (p.salary || 0) * 0.15;
      req.suggestions = options.sort((a, b) => score(b.p) - score(a.p)).slice(0, 5).map(({ playerId, via }) => ({ playerId, via }));
    });
  }

  /** Other clubs' adverts: their thinnest spot, with what they would pay. */
  function rivalRequirements(state) {
    return state.teams.filter(t => t.id !== state.userTeamId).map(team => {
      const roster = rosterOf(state, team.id);
      const thin = POSITIONS.map(pos => {
        const at = roster.filter(p => p.pos === pos);
        return { pos, n: at.length, best: Math.max(0, ...at.map(p => p.overall)) };
      }).sort((a, b) => a.n - b.n || a.best - b.best)[0];
      return { team, pos: thin.pos, minOvr: Math.max(70, thin.best - 4), maxAge: team.windowState === 'Rebuilding' ? 26 : 34 };
    });
  }

  function pitchPlayer(teamId, playerId) {
    const state = GM.core.getState();
    if (!tradeWindowOpen(state)) return { ok: false, message: 'The trade window is closed.' };
    if (state.phaseIndex === 6) return { ok: false, message: 'Clubs will hear pitches once the season starts.' };
    const partner = GM.core.getTeam(teamId);
    const p = state.players.find(x => x.id === playerId && x.teamId === state.userTeamId);
    if (!p) return { ok: false, message: 'Pick one of your players.' };
    p.pitchedAt = p.pitchedAt || {};
    const now = GM.sim.clock(state);
    if (now - (p.pitchedAt[teamId] || 0) < 10) return { ok: false, message: `${partner.short} already looked at ${p.name} this week.` };
    p.pitchedAt[teamId] = now;
    GM.core.logDecision('trade', 'pitch', {});
    const swap = findSwap(state, GM.core.getUserTeam(), partner, x => x.id === playerId);
    if (!swap) {
      GM.core.saveState();
      return { ok: false, message: `${partner.short} passed on ${p.name}.` };
    }
    pushOffer(state, partner, swap.x, swap.y, `${partner.short} respond to your pitch`, `${partner.name} would send ${swap.y.name} (${swap.y.pos}, ${swap.y.overall}, $${swap.y.salary}M) for ${p.name}.`);
    GM.core.saveState();
    return { ok: true, message: `${partner.short} made an offer. It's in your inbox.` };
  }

  function assignScoutsToRequirements(state) {
    if (!state.requirements.length) return;
    const wanted = [...(state.worldProPlayers || []), ...(state.draftClass || [])]
      .filter(p => (p.scoutKnowledge || 0) < 70 && state.requirements.some(r => r.pos === p.pos && p.age <= r.maxAge));
    const taken = new Set(state.scouts.map(s => s.targetId));
    // Scouts you gave an assignment, or a player, stay with it.
    const busy = s => !s.auto || GM.sim.hasJob(s) || wanted.some(p => p.id === s.targetId) || GM.targets.unfinished(state, s.targetId);
    state.scouts.filter(s => !busy(s)).forEach(s => {
      const next = wanted.find(p => !taken.has(p.id));
      if (next) {
        s.targetId = next.id;
        taken.add(next.id);
      }
    });
  }

  function searchPlayers(filters) {
    const state = GM.core.getState();
    const f = filters || {};
    const pool = [...state.players, ...(state.worldProPlayers || [])].filter(p => p.league !== 'DRAFT');
    const text = (f.text || '').trim().toLowerCase();
    // League overalls are exact. Skills still wait on scouting. Draft overalls stay hidden until scouted.
    const known = p => p.teamId === state.userTeamId || state.fogMode === false || (p.scoutKnowledge || 0) >= 70;
    const overallKnown = p => GM.potential.overallExact(state, p);
    const reads = new Map();
    const potential = p => reads.get(p) || reads.set(p, GM.potential.read(state, p)).get(p);
    const rows = pool.filter(p => (
      (!text || p.name.toLowerCase().includes(text))
      && (!f.pos || p.pos === f.pos || GM.core.secondaryPos(p) === f.pos)
      && (!f.minOvr || (overallKnown(p) && p.overall >= Number(f.minOvr)))
      && (!f.maxAge || p.age <= Number(f.maxAge))
      && (!f.maxSalary || (p.salary || 0) <= Number(f.maxSalary))
      && (!f.style || p.archetype === f.style)
      && (!f.potential || (potential(p).level && GM.potential.classIndex(potential(p).mid) <= Number(f.potential)))
      && (!f.skill || (known(p) && GM.core.attributesFor(p)[f.skill] >= 80))
      && (!f.status
        || (f.status === 'free' && !p.teamId && state.players.includes(p))
        || (f.status === 'listed' && (p.tradeListed || p.wantsOut))
        || (f.status === 'expiring' && p.teamId && (p.contractYears || 0) <= 1)
        || (f.status === 'world' && !state.players.includes(p))
        || (f.status === 'shortlist' && state.shortlist.includes(p.id)))
    ));
    const sorters = {
      overall: (a, b) => (overallKnown(b) ? b.overall : 0) - (overallKnown(a) ? a.overall : 0),
      potential: (a, b) => potential(b).mid - potential(a).mid,
      age: (a, b) => a.age - b.age,
      salary: (a, b) => (a.salary || 0) - (b.salary || 0),
      points: (a, b) => (b.pts || 0) / Math.max(1, b.gp || 1) - (a.pts || 0) / Math.max(1, a.gp || 1)
    };
    return rows.sort(sorters[f.sort] || sorters.overall);
  }

  function toggleShortlist(id) {
    const state = GM.core.getState();
    const has = state.shortlist.includes(id);
    state.shortlist = has ? state.shortlist.filter(x => x !== id) : [...state.shortlist, id].slice(-40);
    GM.core.saveState();
    return !has;
  }

  function toggleTradeListed(id) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === id && x.teamId === state.userTeamId);
    if (!p) return { ok: false, message: 'Player not found.' };
    p.tradeListed = !p.tradeListed;
    if (p.tradeListed && !p.wantsOut) {
      p.trust = GM.core.clamp(p.trust - 6, 1, 100);
      p.morale = GM.core.clamp(p.morale - (p.squadRole === 'star' ? 10 : 4), 1, 100);
    }
    GM.core.logDecision('trade', p.tradeListed ? 'list' : 'unlist', { squadRole: p.squadRole });
    GM.core.saveState();
    return { ok: true, message: p.tradeListed ? `${p.name} is on the trade block.` : `${p.name} is off the trade block.` };
  }

  function contractDemand(p) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const q = GM.core.ensurePersonality(p);
    const market = GM.sim.marketSalary(p);
    const own = p.teamId === team.id;
    // Where a player comes from still shapes the role they ask for. The opening wage is market value.
    const needs = GM.story.needs(p);
    const tie = GM.story.pull(state, p, team.id);
    const roster = rosterOf(state, team.id).filter(x => x.id !== p.id).sort((a, b) => b.overall - a.overall);
    const better = roster.filter(x => x.overall > p.overall).length;
    const rank = Math.max(0, better - (needs.minutes >= 0.5 ? 1 : 0));
    const squadRole = rank < 2 ? 'star' : rank < 5 ? 'starter' : rank < 6 ? 'sixth' : rank < 9 ? 'rotation' : p.age <= 22 ? 'prospect' : 'depth';
    return {
      salary: Number(Math.max(1, market - (p.pitchCut || 0)).toFixed(1)),
      years: Math.min(GM.sim.maxContractYears(own), GM.sim.dealLength(p, own) + GM.story.extraYears(p)),
      squadRole,
      cares: GM.story.cares(p),
      ties: tie.reasons,
      playerOption: q.ambition >= 14,
      noTrade: p.overall >= 86 && q.loyalty >= 11
    };
  }

  function clearContractPitch(p) {
    if (!p) return;
    p.pitchCut = 0;
    p.pitched = [];
  }

  /** A pitch that lands takes its shift off the ask the rest of these talks will use. */
  function applyContractPitch(playerId, pitchId) {
    const p = GM.core.findPlayerById(playerId);
    const pitch = GM.data.DIALOGUE_BANK?.CONTRACT_PITCHES?.[pitchId];
    if (!p || !pitch) return null;
    p.pitched = p.pitched || [];
    if (p.pitched.includes(pitchId)) return null;
    p.pitched.push(pitchId);
    p.pitchCut = Number(((p.pitchCut || 0) + Math.abs(pitch.shift || 0)).toFixed(1));
    return contractDemand(p);
  }

  /** Room this club can put toward this player, including Bird room on an own expiring deal. */
  function capRoomFor(p) {
    const team = GM.core.getUserTeam();
    if (GM.sim.reSignRoom) return GM.sim.reSignRoom(team.id, p);
    const own = p.teamId === team.id;
    return Math.max(0, (GM.sim.getWageRoom ? GM.sim.getWageRoom(team.id) : 0) + (own ? p.salary || 0 : 0));
  }

  /** Players hear the cap sheet, not the exact books. The miss stays within about $1.2M and does not jump around mid-talks. */
  function believedCapRoom(p) {
    const state = GM.core.getState();
    const room = Math.max(0, capRoomFor(p));
    const wobble = (GM.core.hash01(`${p.id}:${state.userTeamId}:${state.dayOfYear}:cap`) - 0.5) * 2.4;
    return Number(Math.max(0, room + wobble).toFixed(1));
  }

  /** What the other side thinks the club can pay, and whether they will stay for talks. */
  function contractCapTalk(p) {
    const ask = contractDemand(p);
    const room = Number(Math.max(0, capRoomFor(p)).toFixed(1));
    const believed = believedCapRoom(p);
    const refuse = believed + 0.05 < ask.salary;
    const tight = !refuse && believed < ask.salary + 3;
    const money = `$${ask.salary}M`;
    const seen = `$${believed.toFixed(1)}M`;
    return {
      room,
      believed,
      ask: ask.salary,
      refuse,
      tight,
      message: refuse
        ? `${p.name}'s agent will not deal. They think the club has about ${seen}, short of the ${money} they want.`
        : ''
    };
  }

  /** Why this player's agent will not sit down with you, or '' if they will. */
  function talksBlocked(p) {
    const state = GM.core.getState();
    if (p.league === 'DRAFT') return 'Prospects can only join through the draft.';
    if (p.teamId && p.teamId !== state.userTeamId) return `${p.name} is under contract elsewhere. You would need a trade.`;
    if (p.teamId && p.wantsOut) return `${p.name} has asked for a trade and won't discuss a new deal.`;
    if (p.noTalksUntil && GM.sim.clock(state) < p.noTalksUntil) return `${p.name}'s agent has broken off talks for now.`;
    return '';
  }

  /**
   * How far under the ask a player would still sign, as a share of it. Everyone opens at market value; who he is, where he comes
   * from, how you have treated him and how well you negotiate decide what he settles for.
   */
  function goodwill(p) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const q = GM.core.ensurePersonality(p);
    const own = p.teamId === team.id;
    const games = team.w + team.l;
    const winPct = games ? team.w / games : 0.5;
    let give = (winPct - 0.5) * 0.12 - (q.ambition - 10) * 0.006;
    if (own) give += (q.loyalty - 10) * 0.005 + ((p.trust == null ? 60 : p.trust) - 60) * 0.001;
    give += ((state.manager?.attrs?.negotiation || 10) - 10) * 0.006;
    give += GM.targets.discount(state, p) + GM.story.pull(state, p, team.id).points * 0.03 - GM.story.needs(p).contract * 0.03;
    return GM.core.clamp(give, -0.05, 0.14);
  }

  function scoreOffer(p, ask, offer) {
    const roles = GM.data.SQUAD_ROLES;
    let score = offer.salary / ask.salary + goodwill(p);
    score += (roles[offer.squadRole].rank - roles[ask.squadRole].rank) * 0.05;
    score -= Math.abs(offer.years - ask.years) * 0.03;
    score += ((offer.bonus || 0) / Math.max(4, ask.salary * offer.years)) * 0.7;
    if (offer.option === 'player') score += ask.playerOption ? 0.06 : 0.03;
    if (offer.option === 'team') score -= 0.06;
    if (offer.noTrade) score += ask.noTrade ? 0.06 : 0.02;
    if (GM.neural?.contractLean) score += (GM.neural.contractLean(p, offer.salary, ask.salary) - 0.5) * 0.06;
    return score;
  }

  /** `answer` in the result says how the other side took it: 'signed', 'close', 'low', 'role', 'walk' or 'cap'. Without one, the offer never reached them. */
  function offerContract(playerId, years, salary, terms = {}) {
    const { getState, findPlayerById, getUserTeam, getTeamPayroll, clamp, saveState, pushInbox } = GM.core;
    const { CBA, SQUAD_ROLES } = GM.data;
    const state = getState();
    const p = findPlayerById(playerId);
    const ut = getUserTeam();
    if (!p) return { ok: false, message: 'Player not found.' };
    const blocked = talksBlocked(p);
    if (blocked) return { ok: false, message: blocked };
    const own = p.teamId === ut.id;
    const now = GM.sim.clock(state);

    const ask = contractDemand(p);
    const longest = GM.sim.maxContractYears(own);
    const offer = {
      years: clamp(Math.round(Number(years)) || 1, 1, longest),
      salary: Number(Number(salary).toFixed(1)),
      squadRole: SQUAD_ROLES[terms.squadRole] ? terms.squadRole : ask.squadRole,
      option: ['player', 'team'].includes(terms.option) ? terms.option : 'none',
      noTrade: terms.noTrade === true,
      bonus: Math.max(0, Number(terms.bonus) || 0)
    };
    if (!(offer.salary > 0)) return { ok: false, message: 'Enter a valid wage.' };

    const current = own ? (p.salary || 0) : 0;
    const budget = ut.finances?.wageBudget || CBA.LUXURY_TAX;
    const baseCap = getTeamPayroll(ut.id) - current + offer.salary;
    const birdMax = own && (p.contractYears || 0) <= 1 ? Math.max(budget, getTeamPayroll(ut.id) - current + Math.max(current * 1.2, ask.salary * 1.15)) : budget;
    if (baseCap > birdMax + 0.05) return { ok: false, message: `Offer exceeds the $${budget}M wage budget.` };
    if (!own && rosterOf(state, ut.id).length >= CBA.MAX_ROSTER) return { ok: false, message: 'NBA roster is full.' };
    if (offer.bonus && (ut.finances?.cash || 0) - offer.bonus < 5) return { ok: false, message: 'The club cannot afford that signing bonus.' };

    const capTalk = contractCapTalk(p);
    if (capTalk.refuse) return { ok: false, answer: 'cap', message: capTalk.message };

    const score = scoreOffer(p, ask, offer) + (Math.random() - 0.5) * 0.03;
    if (score < 0.99) {
      p.talkRounds = (p.talkRounds == null ? TALK_ROUNDS : p.talkRounds) - 1;
      if (score < 0.8) p.talkRounds -= 1;
      if (!terms.delegated) GM.core.logDecision('contract', 'rejected', { ratio: Number((offer.salary / ask.salary).toFixed(2)) });
      if (p.talkRounds <= 0) {
        p.talkRounds = null;
        clearContractPitch(p);
        p.noTalksUntil = now + SULK_DAYS;
        if (own) p.morale = clamp((p.morale || 75) - 4, 1, 100);
        saveState();
        return { ok: false, answer: 'walk', message: `${p.name}'s agent walks away from the table.` };
      }
      saveState();
      const smaller = SQUAD_ROLES[offer.squadRole].rank < SQUAD_ROLES[ask.squadRole].rank;
      const gap = smaller
        ? `wants to be a ${SQUAD_ROLES[ask.squadRole].label.toLowerCase()}`
        : `is looking for about $${ask.salary}M over ${GM.core.plural(ask.years, 'year')}`;
      return { ok: false, answer: smaller ? 'role' : score > 0.92 ? 'close' : 'low', message: `${p.name} ${gap}. ${GM.core.plural(p.talkRounds, 'round')} of talks left.` };
    }

    // An extension starts after the current deal, so the summer rollover should not use up its first year.
    p.reSignedThisOffseason = own || state.phaseIndex === 6;
    p.salary = offer.salary;
    // An option adds a year, but never past the longest deal allowed. There, the last year is the option.
    p.contractYears = offer.option === 'none' ? offer.years : Math.min(offer.years, longest - 1);
    p.option = offer.option === 'none' ? null : offer.option;
    p.noTrade = offer.noTrade;
    p.squadRole = offer.squadRole;
    p.talkRounds = null;
    clearContractPitch(p);
    p.tradeListed = false;
    if (!own) {
      GM.potential.keepScouting(p);
      movePlayer(p, ut.id);
      p.noTrade = offer.noTrade;
      p.squadRole = offer.squadRole;
      p.scouted = true;
      p.scoutKnowledge = 100;
      if (!state.players.includes(p)) {
        state.worldProPlayers = state.worldProPlayers.filter(x => x !== p);
        state.players.push(p);
      }
    }
    if (p.league !== 'GLEAGUE') p.league = 'NBA';
    if (GM.sim.adjustRotation && p.league === 'NBA' && (!own || state.duties?.rotation)) {
      GM.sim.adjustRotation(ut, !own ? { addedIds: [p.id] } : {});
    }
    p.morale = clamp((p.morale || 75) + 6, 1, 100);
    p.trust = clamp((p.trust == null ? 60 : p.trust) + 6, 1, 100);
    if (offer.bonus) ut.finances.cash = Number((ut.finances.cash - offer.bonus).toFixed(2));
    state.promises.filter(pr => pr.playerId === p.id && pr.kind === 'contract' && pr.status === 'Active').forEach(pr => { pr.current = 1; });
    if (!terms.delegated) GM.core.logDecision('contract', 'signed', { ratio: Number((offer.salary / ask.salary).toFixed(2)), years: offer.years, squadRole: offer.squadRole });
    GM.fans.signed(state, p, own);
    const extras = [offer.option !== 'none' ? `${offer.option} option` : '', offer.noTrade ? 'no-trade clause' : '', offer.bonus ? `$${offer.bonus}M bonus` : ''].filter(Boolean);
    const valueGap = offer.salary - GM.sim.marketSalary(p);
    const boardReact = valueGap <= 2 ? 'Board pleased with the contract value and cap discipline.' : valueGap <= 6 ? 'Board views the deal as fair market value for the roster.' : 'Board notes the hefty commitment and expects immediate production.';
    const fanReact = p.overall >= 84 ? `Supporters are thrilled to ${own ? 'keep' : 'land'} ${p.name}.` : p.overall >= 76 ? `Fans welcome ${p.name} as a solid rotation piece.` : `Supporters are taking a wait-and-see view on the signing.`;
    pushInbox({
      category: 'contract',
      title: `${ut.name} ${own ? 're-sign' : 'sign'} ${p.name}`,
      body: `We have completed the ${own ? 'contract extension' : 'signing'} of ${p.name} on a ${offer.years}-year deal at $${offer.salary}M/yr${extras.length ? ` (${extras.join(', ')})` : ''}. Wage room is now $${GM.sim.getWageRoom(ut.id)}M.`,
      entityType: 'player',
      entityId: p.id,
      attachment: {
        type: 'dealConfirm',
        kind: 'signing',
        playerId: p.id,
        teamId: ut.id,
        terms: `$${offer.salary}M / yr · ${GM.core.plural(offer.years, 'year')}${extras.length ? ` · ${extras.join(', ')}` : ''}`,
        boardReaction: boardReact,
        fanReaction: fanReact
      }
    });
    saveState();
    return { ok: true, answer: 'signed', message: `${p.name} agreed to ${GM.core.plural(offer.years, 'year')} at $${offer.salary}M.` };
  }

  /** Runs before contracts tick down. An exercised option adds the year that is about to be used up. */
  function settleOptions(state) {
    state.players.filter(p => p.teamId && p.option && p.contractYears === 1 && !p.reSignedThisOffseason).forEach(p => {
      const market = GM.sim.marketSalary(p);
      const stays = p.option === 'player' ? p.salary >= market * 0.97 && !p.wantsOut : market >= p.salary * 0.95;
      const kind = p.option;
      p.option = null;
      if (stays) p.contractYears = 2;
      if (p.teamId === state.userTeamId) {
        GM.core.pushInbox({
          category: 'contract',
          title: `${p.name}: ${kind} option ${stays ? 'picked up' : 'declined'}`,
          body: stays ? `${p.name} is under contract for one more season at $${p.salary}M.` : `${p.name} will become a free agent.`,
          entityType: 'player',
          entityId: p.id
        });
      }
    });
  }

  function projectedOverall(p, seasons) {
    let ovr = p.overall;
    for (let i = 1; i <= seasons; i++) {
      const age = p.age + i;
      if (age <= 23) ovr = Math.min(p.pa, ovr + 2.2);
      else if (age <= 27) ovr = Math.min(p.pa, ovr + 1);
      else if (age >= 32) ovr -= 1.4;
    }
    return Math.round(ovr);
  }

  function squadPlan(offset) {
    const state = GM.core.getState();
    const roster = state.players.filter(p => p.teamId === state.userTeamId);
    const years = p => (p.contractYears || 0) + (p.reSignedThisOffseason ? 1 : 0);
    return POSITIONS.map(pos => {
      const depth = roster
        .filter(p => GM.core.eligiblePositions(p).includes(pos) && years(p) > offset && (offset > 0 || p.league === 'NBA'))
        .map(p => {
          const base = projectedOverall(p, offset);
          const adj = Math.max(40, base + (GM.core.placeEffect ? GM.core.placeEffect(p, pos) : 0));
          return { p, ovr: adj, primary: p.pos === pos, last: years(p) === offset + 1 };
        })
        .sort((a, b) => b.ovr - a.ovr);
      return { pos, depth, gap: depth.length < 2 || depth[0].ovr < 76 };
    });
  }

  Object.assign(GM.sim, {
    DEADLINE_GAME,
    tradeWindowOpen,
    tradeValue,
    evaluateTrade,
    whatWouldItTake,
    movePlayer,
    leagueNews,
    runAiTrades,
    maybeGenerateTradeOffer,
    addRequirement,
    removeRequirement,
    refreshRequirements,
    rivalRequirements,
    pitchPlayer,
    assignScoutsToRequirements,
    searchPlayers,
    toggleShortlist,
    toggleTradeListed,
    contractDemand,
    contractGoodwill: goodwill,
    applyContractPitch,
    clearContractPitch,
    contractCapTalk,
    talksBlocked,
    offerContract,
    settleOptions,
    squadPlan
  });
})(window.GM = window.GM || {});
