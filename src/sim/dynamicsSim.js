(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  const TALK_COOLDOWN = 6;
  const MEETING_COOLDOWN = 12;
  const CONCERN_PATIENCE = 10;
  const PROMISE_DAYS = 18;

  function nbaRoster(state, teamId) {
    return state.players.filter(p => p.teamId === teamId && p.league === 'NBA');
  }

  function clock(state) {
    return (state.season || 1) * 200 + (state.dayOfYear || 1);
  }

  function roleForRank(p, rank) {
    if (rank < 2) return 'star';
    if (rank < 5) return 'starter';
    if (rank === 5) return 'sixth';
    if (rank < 9) return 'rotation';
    return p.age <= 22 ? 'prospect' : 'depth';
  }

  /** Fills in squad role, trust and tenure for anyone who lacks them (new careers, old saves, new arrivals). */
  function ensureSquadFields(state) {
    state.teams.forEach(team => {
      team.dynamics = team.dynamics || { cohesion: 60, support: 65 };
      const roster = nbaRoster(state, team.id).sort((a, b) => b.overall - a.overall);
      roster.forEach((p, rank) => {
        if (!p.squadRole) p.squadRole = roleForRank(p, rank);
      });
      const captain = roster.find(p => p.id === team.captainId);
      if (!captain && roster.length) {
        team.captainId = [...roster].sort((a, b) => influenceScore(state, b, team) - influenceScore(state, a, team))[0].id;
      }
    });
    state.players.forEach(p => {
      GM.core.ensurePersonality(p);
      if (p.trust == null) p.trust = 60;
      if (p.trainRating == null) p.trainRating = 6.6;
      if (p.teamId && p.clubId !== p.teamId) {
        const firstLook = p.clubId == null && !p.rookieSeason && state.season === 1 && state.dayOfYear === 1;
        const yearsBack = firstLook ? Math.floor(GM.core.hash01(`${p.id}:tenure`) * Math.min(6, Math.max(1, p.age - 19))) : 0;
        p.joinedSeason = state.season - yearsBack;
        // The staff you take over already know their own players, the grown ones for certain.
        if (firstLook && p.teamId === state.userTeamId) p.potKnown = GM.potential.settled(p) ? 100 : 60;
        p.clubId = p.teamId;
        p.wantsOut = false;
        p.avgMin = null;
      }
    });
  }

  function influenceScore(state, p, team) {
    const q = GM.core.ensurePersonality(p);
    const tenure = Math.max(0, (state.season || 1) - (p.joinedSeason || state.season || 1));
    return q.leadership * 2 + tenure * 5 + ((p.overall || 70) - 70) * 1.4 + (p.age - 22) * 1.4 + (team.captainId === p.id ? 14 : 0);
  }

  function getHierarchy(teamId) {
    const state = GM.core.getState();
    const team = GM.core.getTeam(teamId);
    const ranked = nbaRoster(state, teamId)
      .map(p => ({ player: p, score: influenceScore(state, p, team) }))
      .sort((a, b) => b.score - a.score);
    return ranked.map((row, i) => ({
      ...row,
      tier: i < 2 ? 'Team Leaders' : i < 5 ? 'Highly Influential' : i < 9 ? 'Influential' : 'Others'
    }));
  }

  function getSocialGroups(teamId) {
    const state = GM.core.getState();
    const zoneOf = code => (state.fibaCountries.find(c => c.code === code) || {}).zone || 'Global';
    const left = getHierarchy(teamId).map(r => r.player);
    const groups = [];
    const take = (label, test, min) => {
      const members = left.filter(test);
      if (members.length < min) return;
      members.forEach(m => left.splice(left.indexOf(m), 1));
      groups.push({ label, members });
    };
    const veterans = getHierarchy(teamId).slice(0, 6).map(r => r.player.id);
    take('Core group', p => veterans.includes(p.id) && state.season - (p.joinedSeason || state.season) >= 1, 2);
    take('Newcomers', p => state.season > 1 && p.joinedSeason === state.season, 2);
    take('Young players', p => p.age <= 23, 2);
    ['Europe', 'Americas', 'Africa', 'Asia-Oceania'].forEach(z => take(`${z} group`, p => zoneOf(p.nationality) === z, 3));
    if (left.length) groups.push({ label: 'On the outside', members: left });
    return groups;
  }

  /** How things stand for a player. Each factor runs from -10 to +10. */
  function situation(state, p, team) {
    const q = GM.core.ensurePersonality(p);
    const expected = GM.data.SQUAD_ROLES[p.squadRole || 'rotation'].minutes;
    const games = team.w + team.l;
    const winPct = games ? team.w / games : 0.5;
    const market = GM.sim.marketSalary(p);
    const c = GM.core.clamp;
    const minutes = p.avgMin == null || p.league !== 'NBA' ? 0 : c((p.avgMin - expected) * 0.4 + 2, -6, 6);
    return {
      minutes,
      winning: games < 5 ? 0 : c((winPct - 0.45) * (10 + q.ambition * 0.8), -10, 10),
      contract: c(((p.salary || 0) - market) * 0.7 + 1, -8, 6),
      training: c(((p.trainRating || 6.6) - 6.4) * 4, -5, 6),
      treatment: c(((p.trust == null ? 60 : p.trust) - 58) * 0.2, -10, 8)
    };
  }

  /** The same factors as this player feels them: the backstory says which ones matter more. */
  function happinessFactors(state, p, team) {
    const felt = GM.story.feel(p, situation(state, p, team));
    return Object.fromEntries(Object.entries(felt).map(([key, v]) => [key, Math.round(GM.core.clamp(v, -10, 10))]));
  }

  function happinessLabel(p) {
    const m = p.morale || 75;
    if (m >= 88) return 'Delighted';
    if (m >= 78) return 'Happy';
    if (m >= 68) return 'Content';
    if (m >= 56) return 'Unsettled';
    return 'Unhappy';
  }

  function recordPlayingTime(team, minutesById) {
    const state = GM.core.getState();
    nbaRoster(state, team.id).forEach(p => {
      const mins = Math.round(minutesById[p.id] || 0);
      // Injuries are rolled before a coached game is recorded, so a player hurt that day still gets the game they played.
      if (p.injury && !mins) return;
      p.avgMin = p.avgMin == null ? mins : Number((p.avgMin * 0.85 + mins * 0.15).toFixed(1));
      if (mins > 0 && state.phaseIndex < 4) {
        p.gp = (p.gp || 0) + 1;
        p.minTotal = (p.minTotal || 0) + mins;
      }
    });
  }

  function openConcern(state, p, kind) {
    const bodies = {
      minutes: `${p.name} expected ${GM.data.SQUAD_ROLES[p.squadRole].label.toLowerCase()} minutes and is averaging ${Math.round(p.avgMin || 0)}.`,
      contract: `${p.name} feels underpaid at $${p.salary}M and wants a new deal.`,
      winning: `${p.name} wants to play for a contender and is losing faith in the project.`,
      treatment: `${p.name} is unhappy with how you have treated them.`
    };
    const concern = { id: GM.core.nextId(), playerId: p.id, kind, openedAt: clock(state), status: 'open' };
    state.concerns.unshift(concern);
    if (state.concerns.length > 40) state.concerns.length = 40;
    GM.core.pushInbox({
      category: 'squad',
      title: `${p.name} wants to talk`,
      body: `${bodies[kind]} Answer in Staff & Chemistry, under Dressing Room, before it spreads.`,
      entityType: 'player',
      entityId: p.id
    });
  }

  function updateMood(state) {
    const { clamp, avg } = GM.core;
    state.teams.forEach(team => {
      const roster = nbaRoster(state, team.id);
      if (!roster.length) return;
      roster.forEach(p => {
        GM.story.live(p, situation(state, p, team));
        const f = happinessFactors(state, p, team);
        const target = clamp(77 + f.minutes * 1.6 + f.winning * 0.7 + f.contract * 0.8 + f.training * 0.5 + f.treatment, 25, 95);
        p.morale = Number(clamp((p.morale || 75) + (target - (p.morale || 75)) * 0.09, 1, 100).toFixed(1));
        p.trust += (60 - p.trust) * 0.004;
      });
      const tenure = avg(roster.map(p => Math.min(4, state.season - (p.joinedSeason || state.season))));
      const leaders = [...roster].sort((a, b) => influenceScore(state, b, team) - influenceScore(state, a, team)).slice(0, 4);
      const target = clamp(48 + tenure * 6 + (avg(leaders.map(p => p.morale)) - 70) * 0.7, 20, 95);
      team.dynamics.cohesion = Number(clamp(team.dynamics.cohesion + (target - team.dynamics.cohesion) * 0.03, 5, 100).toFixed(2));
      const weights = roster.map(p => Math.max(5, influenceScore(state, p, team)));
      const total = weights.reduce((a, b) => a + b, 0);
      team.dynamics.support = Math.round(roster.reduce((s, p, i) => s + p.trust * weights[i], 0) / total);
    });
  }

  function reviewConcerns(state) {
    const { clamp } = GM.core;
    const team = GM.core.getUserTeam();
    const now = clock(state);
    state.concerns.filter(c => c.status === 'open').forEach(c => {
      const p = state.players.find(x => x.id === c.playerId);
      if (!p || p.teamId !== team.id) {
        c.status = 'closed';
        return;
      }
      if (now - c.openedAt < CONCERN_PATIENCE) return;
      c.status = 'ignored';
      GM.bonds.move('player', p, -12, 'You ignored their complaint', { flat: true });
      p.morale = clamp(p.morale - 8, 1, 100);
      if (p.morale < 58 && GM.core.ensurePersonality(p).loyalty < 13 && !p.wantsOut) requestTrade(p);
    });

    const openCount = state.concerns.filter(c => c.status === 'open').length;
    if (openCount >= 3 || (state.gamesPlayed || 0) < 4) return;
    nbaRoster(state, team.id).forEach(p => {
      if (state.concerns.filter(c => c.status === 'open').length >= 3) return;
      if (p.wantsOut || p.injury || now - (p.lastConcernAt || 0) < 38) return;
      if (state.promises.some(pr => pr.playerId === p.id && pr.status === 'Active')) return;
      const f = happinessFactors(state, p, team);
      const [kind, worst] = Object.entries(f).filter(([k]) => k !== 'training').sort((a, b) => a[1] - b[1])[0];
      const patience = GM.core.ensurePersonality(p).temperament;
      const expected = GM.data.SQUAD_ROLES[p.squadRole || 'rotation']?.minutes || 18;
      const minGap = p.avgMin != null && expected - p.avgMin >= 7;
      const contractGap = (f.contract || 0) <= -3;
      const roleOrPay = minGap || contractGap;
      if (p.morale > (roleOrPay ? 88 : 76)) return;
      if ((worst <= -2 || roleOrPay) && Math.random() < Math.max(0.02, 0.09 - patience * 0.003)) {
        p.lastConcernAt = now;
        const topic = minGap && worst > -2 ? 'minutes' : (contractGap && worst > -2 ? 'contract' : kind);
        openConcern(state, p, topic);
      }
    });
  }

  function requestTrade(p) {
    p.wantsOut = true;
    p.tradeListed = true;
    GM.fans.wantsOut(GM.core.getState(), p);
    GM.core.pushInbox({
      category: 'squad',
      title: `${p.name} asks for a trade`,
      body: `${p.name} no longer sees a future here. Other clubs know about it, so expect offers below full value.`,
      entityType: 'player',
      entityId: p.id
    });
  }

  function addPlayerPromise(state, p, kind) {
    const titles = {
      minutes: `Give ${p.name} ${GM.data.SQUAD_ROLES[p.squadRole].minutes}+ minutes`,
      contract: `Offer ${p.name} an improved deal`,
      winning: `Win 9 of ${p.name}'s next 16 games`,
      trade: `Find ${p.name} a new team`
    };
    const team = GM.core.getUserTeam();
    const target = kind === 'minutes' ? GM.data.SQUAD_ROLES[p.squadRole].minutes - 2 : kind === 'winning' ? 9 : 1;
    state.promises.unshift({
      id: GM.core.nextId(),
      title: titles[kind],
      target,
      current: 0,
      status: 'Active',
      playerId: p.id,
      kind,
      startWins: team.w,
      dueAt: clock(state) + PROMISE_DAYS
    });
  }

  function reviewPromises(state) {
    const { clamp } = GM.core;
    const team = GM.core.getUserTeam();
    state.promises.forEach(pr => {
      if (!pr.playerId || pr.settled) return;
      const p = state.players.find(x => x.id === pr.playerId);
      const gone = !p || p.teamId !== team.id;
      if (gone) {
        pr.status = pr.kind === 'trade' ? 'Fulfilled' : 'Void';
        pr.settled = true;
        return;
      }
      if (pr.status === 'Active') {
        if (pr.kind === 'minutes') pr.current = Math.round(p.avgMin || 0);
        if (pr.kind === 'winning') pr.current = Math.max(0, team.w - pr.startWins);
        if (pr.current >= pr.target) pr.status = 'Fulfilled';
        else if (clock(state) > pr.dueAt) pr.status = 'Broken';
      }
      if (pr.status === 'Active') return;
      pr.settled = true;
      const kept = pr.status === 'Fulfilled';
      GM.bonds.move('player', p, kept ? 14 : -24, kept ? 'You kept your promise' : 'You broke your promise', { flat: true });
      p.morale = clamp(p.morale + (kept ? 6 : -14), 1, 100);
      GM.core.logDecision('promise', kept ? 'kept' : 'broken', { kind: pr.kind });
      GM.core.pushInbox({
        category: 'squad',
        title: kept ? `Promise to ${p.name} kept` : `You broke your promise to ${p.name}`,
        body: kept ? `${p.name} appreciates that you kept your word.` : `${p.name} feels misled, and teammates noticed.`,
        entityType: 'player',
        entityId: p.id
      });
      if (!kept) {
        nbaRoster(state, team.id).filter(x => x !== p).forEach(x => GM.bonds.move('player', x, -2, `You broke a promise to ${p.name}`, { flat: true }));
        if (GM.core.ensurePersonality(p).loyalty < 14 && !p.wantsOut) requestTrade(p);
      }
    });
    const closed = state.promises.filter(pr => pr.status !== 'Active');
    if (closed.length > 12) {
      const drop = new Set(closed.slice(12).map(pr => pr.id));
      state.promises = state.promises.filter(pr => !drop.has(pr.id));
    }
  }

  function peopleSkill() {
    return (GM.core.getState().manager?.attrs?.people || 10) - 10;
  }

  function talkToPlayer(playerId, topicId, tone) {
    const { clamp } = GM.core;
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === playerId);
    const topic = GM.data.TALK_TOPICS[topicId];
    if (!p || !topic || p.teamId !== state.userTeamId) return { ok: false, message: 'You can only talk to your own players.' };
    if (clock(state) - (p.lastTalkAt || 0) < TALK_COOLDOWN) {
      return { ok: false, message: `You spoke to ${p.name} a few days ago. Give it some time.` };
    }
    p.lastTalkAt = clock(state);
    const q = GM.core.ensurePersonality(p);
    let score = topic.good(p) ? 5 : -5;
    if (tone === 'passionate') score += q.determination >= 12 ? 2 : -1;
    if (tone === 'assertive') score += topic.harsh ? (q.professionalism >= 11 ? 2 : -2) : 0;
    if (tone === 'calm') score += q.temperament <= 8 ? 2 : 0;
    if (tone === 'analytical') score += q.professionalism >= 12 ? 2 : 0;
    if (tone === 'empathetic') score += q.temperament <= 10 ? 2 : 0.5;
    if (tone === 'challenging') score += q.determination >= 13 && q.professionalism >= 10 ? 3 : -2;
    if (topic.harsh) score += (q.professionalism + q.temperament - 20) * 0.25;
    score += (p.trust - 60) * 0.06 + peopleSkill() * 0.3 + (Math.random() - 0.5) * 3;
    const good = score > 0;
    GM.bonds.move('player', p, score * 0.8, good ? 'Your talk helped' : 'Your talk went badly', { flat: true });
    p.morale = clamp(p.morale + score * (topic.harsh ? 0.4 : 0.8), 1, 100);
    if (good) p.form = clamp((p.form || 74) + (topic.harsh ? 4 : 2), 40, 99);
    if (good && (topicId === 'discuss_minutes' || topicId === 'discuss_role') && Array.isArray(state.concerns)) {
      state.concerns.filter(c => c.playerId === p.id && c.kind === 'minutes' && c.status === 'open').forEach(c => { c.status = 'closed'; });
    }
    GM.core.logDecision('talk', topicId, { tone, good });
    GM.core.saveState();
    const message = GM.dialogueEngine && GM.dialogueEngine.talkOutcome
      ? GM.dialogueEngine.talkOutcome(p.name, !!topic.harsh, good, `${p.id}:${topicId}:${tone}:${clock(state)}`)
      : good
        ? (topic.harsh ? `${p.name} accepts the criticism and promises a response.` : `${p.name} leaves the chat motivated.`)
        : (topic.harsh ? `${p.name} thinks the criticism is unfair.` : `${p.name} doesn't think you mean it.`);
    return { ok: true, good, message };
  }

  /** choice: promise, explain, reassure, challenge, tactical_role, dismiss or list */
  function answerConcern(concernId, choice, viaAssistant) {
    const { clamp } = GM.core;
    const state = GM.core.getState();
    const c = state.concerns.find(x => x.id === concernId);
    const p = c && state.players.find(x => x.id === c.playerId);
    if (!c || c.status !== 'open' || !p) return { ok: false, message: 'That conversation is already closed.' };
    const q = GM.core.ensurePersonality(p);
    let message;
    let goodOutcome = true;
    if (choice === 'promise') {
      const kind = c.kind === 'treatment' ? 'winning' : c.kind;
      addPlayerPromise(state, p, kind);
      p.morale = clamp(p.morale + 8, 1, 100);
      message = `${p.name} is happy to hear it and will hold you to the promise.`;
    } else if (choice === 'explain') {
      const score = (q.temperament + q.professionalism - 20) * 0.5 + (p.trust - 55) * 0.15 + peopleSkill() * 0.5 + (viaAssistant ? -2 : 0) + (Math.random() - 0.5) * 8;
      goodOutcome = score > 0;
      p.morale = clamp(p.morale + (goodOutcome ? 6 : -4), 1, 100);
      GM.bonds.move('player', p, goodOutcome ? 4 : -5, goodOutcome ? 'You explained yourself' : 'Your explanation did not hold up', { flat: true });
      message = goodOutcome ? `${p.name} accepts your explanation.` : `${p.name} isn't convinced.`;
    } else if (choice === 'reassure') {
      const score = (p.trust - 48) * 0.2 + (12 - q.temperament) * 0.4 + peopleSkill() * 0.5 + (Math.random() - 0.5) * 6;
      goodOutcome = score > 0;
      p.morale = clamp(p.morale + (goodOutcome ? 7 : -2), 1, 100);
      GM.bonds.move('player', p, goodOutcome ? 5 : -1, goodOutcome ? 'You reassured them' : 'Reassurance fell flat', { flat: true });
      message = goodOutcome ? `${p.name} appreciates the reassurance.` : `${p.name} wants actions, not words.`;
    } else if (choice === 'challenge') {
      const score = (q.determination - 10) * 0.8 + (q.professionalism - 10) * 0.5 + peopleSkill() * 0.3 + (Math.random() - 0.5) * 6;
      goodOutcome = score > 0;
      p.morale = clamp(p.morale + (goodOutcome ? 6 : -6), 1, 100);
      if (goodOutcome) p.form = clamp((p.form || 74) + 3, 40, 99);
      GM.bonds.move('player', p, goodOutcome ? 3 : -6, goodOutcome ? 'You challenged them and they answered' : 'Your challenge upset them', { flat: true });
      message = goodOutcome ? `${p.name} answers the challenge.` : `${p.name} resents being pushed.`;
    } else if (choice === 'tactical_role') {
      const score = ((state.manager?.attrs?.tactics || 10) - 9) * 0.8 + (q.professionalism - 9) * 0.4 + (Math.random() - 0.5) * 5;
      goodOutcome = score > 0;
      p.morale = clamp(p.morale + (goodOutcome ? 7 : -3), 1, 100);
      GM.bonds.move('player', p, goodOutcome ? 4 : -2, goodOutcome ? 'You mapped out their role' : 'They doubted the scheme', { flat: true });
      message = goodOutcome ? `${p.name} likes the tactical blueprint.` : `${p.name} doubts the touches will come.`;
    } else if (choice === 'list') {
      p.tradeListed = true;
      p.wantsOut = true;
      p.morale = clamp(p.morale + 2, 1, 100);
      message = `${p.name} is on the trade block.`;
    } else {
      GM.bonds.move('player', p, -14, 'You dismissed their complaint', { flat: true });
      p.morale = clamp(p.morale - 7, 1, 100);
      goodOutcome = false;
      message = `${p.name} storms out.`;
      if (q.temperament <= 8 && !p.wantsOut) requestTrade(p);
    }
    if (GM.dialogueEngine && GM.dialogueEngine.concernLine) {
      message = GM.dialogueEngine.concernLine(choice, p.name, goodOutcome) || message;
    }
    c.status = 'answered';
    if (!viaAssistant) GM.core.logDecision('talk', `concern_${choice}`, { kind: c.kind });
    GM.core.saveState();
    return { ok: true, message };
  }

  function holdTeamMeeting(tone) {
    const { clamp } = GM.core;
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    if (clock(state) - (state.lastMeetingAt || 0) < MEETING_COOLDOWN) {
      return { ok: false, message: 'The squad heard from you recently. Another meeting would wear thin.' };
    }
    state.lastMeetingAt = clock(state);
    const games = team.w + team.l;
    const winPct = games ? team.w / games : 0.5;
    const suits = tone === 'demand' || tone === 'defense' || tone === 'reset' ? winPct < 0.55
      : tone === 'praise' || tone === 'championship' ? winPct >= 0.52
        : true;
    let score = (suits ? 3 : -4) + (team.dynamics.support - 60) * 0.12 + peopleSkill() * 0.35 + (Math.random() - 0.5) * 3;
    if (tone === 'relax') score *= 0.6;
    if (tone === 'championship' && winPct >= 0.6) score += 1.5;
    nbaRoster(state, team.id).forEach(p => {
      const q = GM.core.ensurePersonality(p);
      const own = score + ((tone === 'demand' || tone === 'defense') ? (q.determination - 10) * 0.2 : 0);
      p.morale = clamp(p.morale + own, 1, 100);
      if ((tone === 'demand' || tone === 'focus' || tone === 'defense') && own > 0) p.form = clamp((p.form || 74) + 3, 40, 99);
    });
    team.dynamics.cohesion = clamp(team.dynamics.cohesion + score * 0.6, 5, 100);
    GM.core.logDecision('meeting', tone, { winPct: Number(winPct.toFixed(2)), good: score > 0 });
    GM.core.saveState();
    const message = GM.dialogueEngine && GM.dialogueEngine.meetingLine
      ? GM.dialogueEngine.meetingLine(tone, score > 0)
      : (score > 0 ? 'The meeting went well. The room responded.' : 'The meeting fell flat and a few players rolled their eyes.');
    return { ok: true, message };
  }

  function setCaptain(playerId) {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const old = state.players.find(p => p.id === team.captainId && p.teamId === team.id);
    const next = state.players.find(p => p.id === playerId && p.teamId === team.id);
    if (!next || next === old) return { ok: false, message: 'Pick a different player.' };
    team.captainId = next.id;
    next.morale = GM.core.clamp(next.morale + 5, 1, 100);
    GM.bonds.move('player', next, 6, 'You made them captain');
    if (old) {
      old.morale = GM.core.clamp(old.morale - 12, 1, 100);
      GM.bonds.move('player', old, -12, 'You took the captaincy away', { flat: true });
    }
    GM.core.logDecision('talk', 'captain', {});
    GM.core.saveState();
    return { ok: true, message: `${next.name} is the new captain.` };
  }

  function setSquadRole(playerId, roleId) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === playerId && x.teamId === state.userTeamId);
    const roles = GM.data.SQUAD_ROLES;
    if (!p || !roles[roleId]) return { ok: false, message: 'Player not found.' };
    const change = roles[roleId].rank - roles[p.squadRole || 'rotation'].rank;
    if (!change) return { ok: true, message: 'No change.' };
    p.squadRole = roleId;
    p.morale = GM.core.clamp(p.morale + (change > 0 ? 2 : change * 5), 1, 100);
    GM.bonds.move('player', p, change > 0 ? 1 : change * 4, change > 0 ? 'You gave them a bigger role' : 'You cut their role', { flat: true });
    GM.core.logDecision('talk', 'squad_role', { change });
    GM.core.saveState();
    return { ok: true, message: `${p.name} now expects ${roles[roleId].label.toLowerCase()} minutes.` };
  }

  function runDynamicsDay(state) {
    ensureSquadFields(state);
    updateMood(state);
    GM.bonds.runDay(state);
    reviewPromises(state);
    reviewConcerns(state);
  }

  Object.assign(GM.sim, {
    clock,
    ensureSquadFields,
    getHierarchy,
    getSocialGroups,
    happinessFactors,
    happinessLabel,
    recordPlayingTime,
    talkToPlayer,
    answerConcern,
    holdTeamMeeting,
    setCaptain,
    setSquadRole,
    runDynamicsDay
  });
})(window.GM = window.GM || {});
