(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Which buttons ask first, and what they ask. Buttons that only open or sort something are not here.
  // Settings you change several of at a time are confirmed together: see changes.js.
  // A question returns null when there is nothing to ask, and the button then runs straight away.
  // `big` marks what cannot be undone. Those ask even when the player turns the smaller questions off.

  const S = () => GM.core.getState();
  const club = () => GM.core.getUserTeam();
  const team = id => GM.core.getTeam(id);
  const player = id => GM.core.findPlayerById(id);
  const name = id => player(id)?.name || 'this player';
  const plural = (n, word) => GM.core.plural(n, word);
  const field = id => document.getElementById(id);
  const value = id => field(id)?.value;
  const chosen = id => field(id)?.selectedOptions?.[0]?.text || '';
  const low = text => (text ? text[0].toLowerCase() + text.slice(1) : '');
  const list = ids => GM.core.listOf(GM.sim.assetNames(S(), ids));
  const against = m => (m.homeId === S().userTeamId ? `At home to the ${team(m.awayId).name}` : `Away at the ${team(m.homeId).name}`);

  /** The trade as two lines. Used by every button that moves players or picks. */
  const swap = (out, inn) => [['You send', list(out)], ['You get', list(inn)]];

  // ---- the calendar ---------------------------------------------------------

  const UNTIL = { week: 'for a week', month: 'for a month', deadline: 'until the trade deadline', playoffs: 'until the playoffs', offseason: 'until the offseason' };

  /** A warning while the squad is too small to play. */
  function gapRow() {
    const gap = GM.sim.squadGap(S());
    return gap ? [['Squad too small', `Staff sign ${gap} fill-in${gap === 1 ? '' : 's'}`]] : [];
  }

  function askDay() {
    const state = S();
    if (state.job?.status === 'fired') return null;
    if (state.phaseIndex === 6) {
      // The draft steps and the list of expiring contracts ask for themselves.
      if (state.draft.stage !== 'done' || GM.sim.expiringPlayers(state).length) return null;
      return { title: `Start the ${GM.core.seasonName(state.season + 1)} season?`, note: 'The summer ends here. Everyone gets a year older and a new schedule comes out.', rows: gapRow(), yes: 'Start the season' };
    }
    const match = GM.sim.nextUserMatch(state);
    const unread = (state.inbox || []).filter(m => m.unread).length;
    return {
      title: `Continue to day ${(state.dayOfYear || 1) + 1}?`,
      note: match ? 'Your assistant coaches the game. Use Coach Match if you want to run it yourself.' : 'You have no game. The rest of the league plays on.',
      rows: [...(match ? [['Your game', against(match)], ...gapRow()] : []), ...(unread ? [['Inbox', plural(unread, 'unread message')]] : [])],
      yes: 'Continue',
      no: 'Not yet'
    };
  }

  function askUntil(target, holiday) {
    const run = GM.sim.startAdvance(target, holiday);
    if (run.done) return null;
    return {
      title: `${holiday ? 'Go on holiday' : 'Continue'} ${UNTIL[target] || ''}?`,
      note: holiday
        ? 'Your staff decide everything while you are away: lineups, training, player talks and renewals. You can stop at any day.'
        : 'Your assistant coaches every game. It stops when a player wants to talk or a trade offer arrives, and you can stop at any day.',
      rows: gapRow(),
      yes: holiday ? 'Go on holiday' : 'Continue',
      no: 'Not yet'
    };
  }

  function askDraftStep() {
    const state = S();
    const { stage } = state.draft;
    const slot = stage === 'live' && GM.sim.onClock(state);
    if (slot) {
      if (slot.owner === state.userTeamId) return null;
      const next = state.draft.order.find(o => !o.playerId && o.owner === state.userTeamId);
      return next ? { title: `Go to your pick at No. ${next.no}?`, note: 'The clubs before you make their picks now.', yes: 'Go to my pick' } : { title: 'Finish the draft?', note: 'You have no picks left. The other clubs make theirs.', yes: 'Finish the draft' };
    }
    return {
      season: { title: 'Hold the draft lottery?', note: 'It decides who picks first and opens private workouts.', yes: 'Hold the lottery' },
      combine: { title: 'Go to draft night?', note: `Private workouts close when it starts. You have ${plural(GM.data.DRAFT.WORKOUTS - (state.draft.workouts || 0), 'workout')} left.`, yes: 'Start draft night' },
      undrafted: { title: 'Close the signings?', note: 'Every undrafted player you have not signed goes to another club or becomes a free agent.', yes: 'Close signings' }
    }[stage] || null;
  }

  const DRAFT_RUN = {
    one: { title: 'Move on to the next pick?', note: 'The club on the clock makes its choice.', yes: 'Next pick' },
    mine: { title: 'Skip to your pick?', note: 'Every club before you makes its choice.', yes: 'Skip to my pick' },
    all: { title: 'Let your staff finish the draft?', note: 'They use your picks too, following your board. You cannot go back.', yes: 'Finish the draft' }
  };

  // ---- everything else ------------------------------------------------------

  const TONES = {
    demand: ['Demand more from the squad?', 'It works best when results are poor.'],
    praise: ['Praise the squad?', 'It works best when you are winning.'],
    relax: ['Take the pressure off the squad?', 'A safe message with a smaller effect.']
  };
  const ANSWERS = {
    promise: ['Make this promise to %?', 'They will hold you to it. Breaking it costs their trust.', 'Promise'],
    explain: ['Explain yourself to %?', 'They may accept it or not. It depends on how much they trust you.', 'Explain'],
    list: ['Put % on the trade block?', 'Every club will know this player is available.', 'Put on the block'],
    dismiss: ['Dismiss %?', 'They lose trust in you and may ask to leave.', 'Dismiss', 'danger']
  };

  function askOffer(id, accept) {
    const offer = (S().tradeOffers || []).find(o => o.id === id && o.status === 'open');
    if (!offer) return null;
    const yes = accept === true || accept === 'true';
    return {
      title: yes ? `Accept the offer from ${team(offer.partnerId).name}?` : `Turn down ${team(offer.partnerId).name}?`,
      note: yes ? 'The trade goes through straight away.' : 'The offer will be gone.',
      rows: swap(offer.outIds, offer.inIds),
      yes: yes ? 'Accept the trade' : 'Decline',
      tone: yes ? 'primary' : 'danger'
    };
  }

  function askContract(id) {
    const role = chosen('contract-role').replace(/ \(.*/, '');
    const option = value('contract-option');
    const bonus = Number(value('contract-bonus')) || 0;
    return {
      title: `Make ${name(id)} this offer?`,
      note: 'If they accept, it is signed. A poor offer uses up a round of talks.',
      rows: [
        ['Wage', `$${Number(value('contract-salary')) || 0}M a year`],
        ['Length', plural(Number(value('contract-years')) || 1, 'year')],
        ['Playing time', role],
        bonus ? ['Signing bonus', `$${bonus}M`] : null,
        option !== 'none' ? ['Option year', chosen('contract-option')] : null,
        value('contract-ntc') === 'yes' ? ['No-trade clause', 'Yes'] : null
      ].filter(Boolean),
      yes: 'Make the offer'
    };
  }

  function askScout(id) {
    const target = player(id);
    return target && { title: `Send a scout to watch ${target.name}?`, note: 'Whoever is free goes. If nobody is, one scout leaves the player they are watching now.', yes: 'Send a scout' };
  }

  function askSponsor(id) {
    const o = S().sponsorOffers.find(x => x.id === id);
    return o && {
      title: `Sign with ${o.brand}?`,
      note: 'You cannot change sponsor until the deal runs out.',
      rows: [['Deal', GM.data.SPONSOR_SLOTS[o.slot].label], ['Income', `$${o.annual}M a year`], ['Length', plural(o.years, 'season')], o.bonus ? ['Bonus', `$${o.bonus}M for ${o.bonusWins} wins`] : null].filter(Boolean),
      yes: 'Sign the deal'
    };
  }

  const job = p => GM.data.STAFF_POSTS[p.post].label;

  function askHire(id) {
    const c = S().staffMarket.find(x => x.id === id);
    if (!c) return null;
    const { replaces, payoff, problem } = GM.sim.hiringCheck(club(), c);
    if (problem) return null;
    return {
      title: `Hire ${c.name}?`,
      note: replaces ? `${replaces.name} leaves.` : '',
      rows: [['Job', job(c)], ['Rating', replaces ? `${c.rating}, you have ${replaces.rating}` : c.rating], ['Wage', `$${c.wage}M a year`], payoff ? ['Pay-off', `$${payoff}M`] : null].filter(Boolean),
      yes: 'Hire',
      big: true
    };
  }

  function askLetGo(id) {
    const p = GM.staff.find(club(), id);
    if (!p) return null;
    const alone = GM.staff.people(club(), p.post).length === 1;
    return {
      title: `Let ${p.name} go?`,
      note: alone ? 'The job stays empty until you hire someone.' : '',
      rows: [['Job', job(p)], ['Pay-off', `$${GM.sim.payoffFor(p)}M`]],
      yes: 'Let go',
      tone: 'danger',
      big: true
    };
  }

  function askBoard(id) {
    const r = GM.sim.requestCatalog(club()).find(x => x.id === id);
    return r && { title: `Ask the board: ${low(r.label)}?`, note: 'They hear one request every 15 days.', rows: [['Your argument', chosen('board-arg')], r.cost ? ['Cost', `$${r.cost}M`] : null].filter(Boolean), yes: 'Ask the board' };
  }

  const askJob = teamId => ({
    title: `Take over the ${team(teamId).name}?`,
    note: `You get their squad, money and results so far${S().job?.status === 'fired' ? '' : `, and someone else takes over the ${club().name}`}.`,
    yes: 'Take the job',
    big: true
  });

  function askLeague(id) {
    const p = player(id);
    if (!p) return null;
    return p.league === 'NBA'
      ? { title: `Send ${p.name} to the G League?`, note: `They play for ${club().gName} until you call them back.`, yes: 'Send down' }
      : { title: `Call ${p.name} up?`, note: 'They join the main roster today.', yes: 'Call up' };
  }

  function askToken(id, badgeId) {
    const p = player(id);
    const def = badgeId && GM.core.badgeDef(badgeId);
    return p && { title: `Spend a badge token on ${p.name}?`, note: `${def ? `It goes into ${def.label}.` : 'It goes into the badge closest to its next tier.'} There ${p.badgeTokens === 1 ? 'is 1 token' : `are ${p.badgeTokens || 0} tokens`} to spend.`, yes: 'Spend a token' };
  }

  function askPitch(teamId) {
    const p = player(value(`pitch-${teamId}`));
    return p && { title: `Offer ${p.name} to the ${team(teamId).name}?`, note: 'If they are interested, their offer comes to your inbox. Nothing moves until you accept it.', yes: 'Offer the player' };
  }

  function askProspect(id, topic) {
    const left = GM.newgen.interviewBudget(S());
    return { title: `Ask about ${low(GM.newgen.TOPICS[topic]?.label)}?`, note: `This uses 1 of the ${plural(left, 'question')} you have left this season.`, yes: 'Ask' };
  }

  const ASKS = {
    advanceDay: askDay,
    advanceUntil: askUntil,
    stepDraft: askDraftStep,
    runDraft: mode => DRAFT_RUN[mode] || null,
    simulateFIBA: id => {
      const tr = GM.sim.tournamentsFor(S()).find(x => x.id === id);
      return tr?.open ? { title: `Play the ${tr.title}?`, note: 'The whole tournament is played now, and you see who won.', yes: 'Play it' } : null;
    },

    executeTrade: () => ({ title: `Send this trade to the ${team(S().trade.partnerId).name}?`, note: 'If they accept, the players move straight away.', rows: swap(S().trade.outIds, S().trade.inIds), yes: 'Send the trade', big: true }),
    respondToOffer: (id, accept) => ({ ...askOffer(id, accept), big: true }),
    sendPick: (pickId, teamId, give) => ({ title: `Trade with the ${team(teamId).name}?`, note: 'They have already agreed, so this goes through straight away.', rows: swap([pickId], give.split(',')), yes: 'Make the trade', big: true }),
    acceptPickOffer: id => {
      const o = S().draft.offers.find(x => x.id === id);
      const slot = GM.sim.onClock(S());
      return o && slot && { title: `Trade your pick to the ${team(o.teamId).name}?`, note: 'They pick now, in your place.', rows: swap([slot.pickId], o.give), yes: 'Make the trade', big: true };
    },
    submitContractOffer: id => ({ ...askContract(id), big: true }),
    toggleTradeListed: id => (player(id)?.tradeListed
      ? { title: `Take ${name(id)} off the trade block?`, note: 'Other clubs stop calling about this player.', yes: 'Take off the block' }
      : { title: `Put ${name(id)} on the trade block?`, note: 'Clubs will call more often, but the player will not like it.', yes: 'Put on the block' }),
    toggleShortlist: id => (S().shortlist.includes(id)
      ? { title: `Remove ${name(id)} from your shortlist?`, yes: 'Remove' }
      : { title: `Add ${name(id)} to your shortlist?`, note: 'Free scouts look at your shortlist first.', yes: 'Add' }),
    pitchPlayer: askPitch,
    addRequirement: () => ({ title: 'Send this requirement to every club?', note: 'Clubs come to you when they have a match.', rows: [['Position', chosen('req-pos')], ['Rating', `${value('req-ovr')} or better`], ['Age', `${value('req-age')} or younger`], ['Wage', `Up to $${value('req-salary')}M`]], yes: 'Send it' }),
    removeRequirement: () => ({ title: 'Withdraw this requirement?', note: 'Clubs and scouts stop looking for a match.', yes: 'Withdraw', tone: 'danger' }),

    toggleLeagueAssign: askLeague,
    upgradePlayerBadge: askToken,
    setBadgeFocus: (id, badgeId) => {
      const def = GM.core.badgeDef(badgeId);
      return { title: `Change what ${name(id)} works on?`, note: def ? (def.flaw ? `Training goes into losing ${def.label}.` : `Training goes into ${def.label}.`) : 'There will be no badge to work on.', yes: 'Change it' };
    },
    setMentor: (mentorId, id) => (mentorId
      ? { title: `Make ${name(mentorId)} the mentor of ${name(id)}?`, note: 'The young player slowly takes on the mentor\'s habits, good and bad.', yes: 'Set the mentor' }
      : { title: `End the mentoring of ${name(id)}?`, yes: 'End it' }),
    talkToPlayer: id => ({ title: `Talk to ${name(id)}?`, note: 'They will not want another chat for a few days.', rows: [['Topic', chosen('talk-topic')], ['Tone', chosen('talk-tone')]], yes: 'Start the chat' }),
    setSquadRole: (id, role) => ({ title: `Tell ${name(id)} to expect ${low(GM.data.SQUAD_ROLES[role].label)} minutes?`, note: 'Less than before hurts their mood. More than you give them later costs you their trust.', yes: 'Tell them' }),
    answerConcern: (id, choice) => {
      const c = S().concerns.find(x => x.id === id);
      const [title, note, yes, tone] = ANSWERS[choice] || [];
      return c && title ? { title: title.replace('%', name(c.playerId)), note, yes, tone } : null;
    },
    holdTeamMeeting: tone => ({ title: TONES[tone][0], note: `${TONES[tone][1]} The squad will not want another meeting for a while.`, yes: 'Hold the meeting' }),
    setCaptain: id => ({ title: `Make ${name(id)} captain?`, note: club().captainId ? `${name(club().captainId)} loses the job and will be hurt by it.` : '', yes: 'Make captain' }),

    hireStaff: askHire,
    letStaffGo: askLetGo,
    sendStaffOnCourse: id => ({ title: `Send ${GM.staff.find(club(), id)?.name} on a course?`, note: 'It takes 28 days and costs $1M.', yes: 'Send on the course' }),
    toggleDuty: key => {
      const d = GM.data.DUTIES[key];
      return S().duties[key] ? { title: `Take over ${low(d.label)}?`, note: 'You decide from now on.', yes: 'Take over' } : { title: `Hand ${low(d.label)} to ${GM.staff.voice(club(), d.by).name}?`, note: `${d.note}.`, yes: 'Delegate' };
    },

    runScoutTick: () => ({ title: 'Send your scouts out again?', note: 'They can do one extra run a day.', yes: 'Send them out' }),
    sendScoutTo: askScout,
    scoutProspect: askScout,
    assignScout: (scoutId, id) => (id ? { title: `Send ${S().scouts.find(s => s.id === scoutId)?.name} to watch ${name(id)}?`, note: 'The scout leaves the player they are watching now.', yes: 'Send the scout' } : null),
    workOut: id => ({ title: `Invite ${name(id)} to a private workout?`, note: `This uses 1 of the ${plural(GM.data.DRAFT.WORKOUTS - (S().draft.workouts || 0), 'workout')} you have left.`, yes: 'Invite' }),
    askToGoUndrafted: id => ({ title: `Ask ${name(id)} to go undrafted?`, note: 'If they agree, they sign with you after the draft. You can have one agreement a year.', yes: 'Ask' }),
    askProspect,
    draftProspect: id => {
      const slot = GM.sim.onClock(S());
      return { title: `Draft ${name(id)}${slot ? ` at No. ${slot.no}` : ''}?`, note: 'You cannot take a pick back.', yes: 'Draft', big: true };
    },
    offerTwoWay: id => ({ title: `Offer ${name(id)} a two-way deal?`, note: 'If they like another club better, they sign there instead. Rivals sign two more players after your offer.', yes: 'Make the offer' }),

    toggleProtected: id => (GM.sim.protectedIds(S()).includes(id)
      ? { title: `Stop protecting ${name(id)}?`, note: 'A new club can pick this player in the expansion draft.', yes: 'Stop protecting' }
      : { title: `Protect ${name(id)}?`, note: 'No new club can pick this player in the expansion draft.', yes: 'Protect' }),

    makeBoardRequest: askBoard,
    signSponsor: id => ({ ...askSponsor(id), big: true }),
    makeTeamPromise: id => {
      const p = GM.sim.TEAM_PROMISES[id];
      return p && { title: `Promise to ${low(p.label)}?`, note: `Keeping it adds ${p.lift} to your job security. Breaking it costs ${p.lift + 1}.`, yes: 'Promise it' };
    },
    applyOpponentPlan: () => ({ title: 'Use this plan for the next game?', note: 'It replaces the match plan you have now.', yes: 'Use the plan' }),
    spendManagerPoint: key => ({ title: `Spend a point on ${GM.data.MANAGER_ATTRS[key].label.toLowerCase()}?`, note: `You have ${plural(S().manager.points, 'point')}. Spent points cannot be moved.`, yes: 'Spend the point' }),
    startManagerCourse: () => ({ title: 'Ask the club for an executive course?', note: 'It takes 40 days, costs the club $1M and earns you 2 points.', yes: 'Ask for it' }),
    finishJobInterview: teamId => ({ title: 'Finish the interview?', note: `If the ${team(teamId).name} say yes, you take the job straight away.`, yes: 'Finish', no: 'Go back', big: true }),
    takeNewJob: askJob,
    setUserTeam: askJob,

    simulatePractice: () => {
      const plan = GM.sim.practicePlan(S());
      return GM.sim.practiceBar(S()) ? null : { title: 'Simulate practice?', note: `${GM.staff.voice(club(), 'assistantOffense').name} runs it. You can practice once before each day.`, rows: [['Drills', GM.core.listOf(plan.drills.map(id => GM.data.DRILLS[id].label.toLowerCase()))], ['Pace', GM.data.PRACTICE_PACE[plan.pace].label]], yes: 'Simulate' };
    },
    simulateFilm: () => (GM.sim.filmBar(S()) ? null : { title: 'Simulate the film session?', note: `${GM.sim.staffVoice(club(), 'filmCoach')?.name || 'Your staff'} shows the clips on the ${GM.core.nickname(GM.sim.nextRival(S()))}.`, yes: 'Simulate' }),
    delegatePress: () => ({ title: 'Send an assistant instead?', note: `${GM.staff.voice(club(), 'assistantOffense').name} answers for you. The effects are half as big.`, yes: 'Send the assistant' }),
    skipPress: () => (GM.interviews.skipCost(S()) ? { title: 'Turn the media away?', note: 'They will think less of you.', yes: 'Turn them away', tone: 'danger' } : { title: 'Skip this interview?', note: 'It is an ordinary one, so nobody will mind.', yes: 'Skip it' }),
    markAllInboxRead: () => {
      const n = (S().inbox || []).filter(m => m.unread).length;
      return n ? { title: `Mark ${plural(n, 'message')} as read?`, yes: 'Mark as read' } : null;
    },
    leaveGithubLink: () => ({ title: 'Stop sharing on this device?', note: 'What Study Forge already shared stays. You need the code to join again.', yes: 'Stop sharing', tone: 'danger' }),
    importLinkFile: input => (input.files?.[0] ? { title: 'Load this Study Forge file?', note: `${GM.core.escapeHtml(input.files[0].name)} will shape the prospects you see from now on.`, yes: 'Load it' } : null)
  };

  // Anything that moves time on also settles the changes still waiting for a yes.
  const MOVES_TIME = new Set(['advanceDay', 'advanceUntil', 'stepDraft', 'runDraft', 'startNextSeason', 'openMatch', 'finishCoachedMatch', 'takeStaffPick', 'draftProspect']);

  function settle(question, label) {
    const n = GM.ui.waitingChanges().length;
    if (!n) return question;
    const line = `Your ${plural(n, 'unconfirmed change')} will be confirmed too.`;
    if (question) return { ...question, note: `${question.note || ''} ${line}`.trim() };
    return label === 'openMatch' ? { title: 'Use your changes in this match?', note: line, yes: 'Confirm and go to the match' } : null;
  }

  [...new Set([...Object.keys(ASKS), ...MOVES_TIME])].forEach(action => {
    const run = GM.actions[action];
    const asking = function (...args) {
      const go = () => {
        // A day with no question of its own hands over to a draft step or a pop-up that asks instead.
        if (MOVES_TIME.has(action) && (question || action !== 'advanceDay')) GM.ui.keepChanges(true);
        return run.apply(this, args);
      };
      let question = ASKS[action] ? ASKS[action](...args) : null;
      if (question && (!question.title || (GM.ui.confirmLevel() === 'big' && !question.big))) question = null;
      if (MOVES_TIME.has(action)) question = settle(question, action);
      if (!question) return go();
      // The list or slider that was changed, so a no can put it back.
      const control = window.event?.target || document.activeElement;
      GM.ui.confirm({ ...question, onYes: go, onNo: () => GM.ui.putBack(control) });
      return undefined;
    };
    // The same button without its question, for scripts and for steps that have already asked.
    asking.now = run;
    GM.actions[action] = asking;
  });
})(window.GM = window.GM || {});
