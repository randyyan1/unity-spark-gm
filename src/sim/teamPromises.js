(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // What you can promise the owner and the fans. Player promises live in dynamicsSim.js.
  // `lift` is what keeping it adds to job security. Breaking it costs one point more.
  // `over` is how many more wins that is than the owner asked for, so a weak club is not asked for the moon.
  const TEAM_PROMISES = {
    wins45: { kind: 'wins', over: 3, lift: 2 },
    wins50: { kind: 'wins', over: 7, lift: 4 },
    wins58: { kind: 'wins', over: 13, lift: 7 },
    chem78: { label: 'End the season with chemistry at 78 or better', kind: 'chemistry', target: 78, lift: 3 },
    finals: { label: 'Reach the NBA Finals', kind: 'rounds', lift: 8 }
  };
  const MOST_WINS = 65;

  const chemistryOf = team => GM.core.computeTeamChemistry(team, GM.core.getTeamPlayers(team.id, 'NBA')).chemistry;

  /** Playoff rounds reached. The Finals are GM.sim.playoffRounds(state), and the play-in does not count. */
  function roundsReached(state, teamId) {
    const po = state.playoffs;
    if (!po) return 0;
    const rounds = [...(po.past || []).map(r => r.series), po.series].filter(list => !list.some(s => s.playIn));
    return rounds.filter(list => list.some(s => s.a === teamId || s.b === teamId)).length;
  }

  /** Promises from older saves were told apart by their titles. */
  function ensureTeamPromises(state) {
    state.promises.forEach(pr => {
      if (pr.playerId || pr.kind) return;
      pr.kind = /chemistry/i.test(pr.title) ? 'chemistry' : 'wins';
      pr.title = pr.kind === 'chemistry' ? TEAM_PROMISES.chem78.label : `Win ${pr.target} games`;
      pr.lift = 3;
    });
  }

  function updateTeamPromises(state) {
    ensureTeamPromises(state);
    const team = GM.core.clubOf(state);
    state.promises.filter(pr => !pr.playerId && pr.status === 'Active').forEach(pr => {
      if (pr.kind === 'wins') pr.current = team.w;
      if (pr.kind === 'chemistry') pr.current = chemistryOf(team);
      if (pr.kind === 'rounds') pr.current = roundsReached(state, team.id);
      // Chemistry is judged on the last day, because it can still fall.
      if (pr.kind !== 'chemistry' && pr.current >= pr.target) settle(team, pr, true);
    });
  }

  function settle(team, pr, kept) {
    pr.status = kept ? 'Fulfilled' : 'Broken';
    pr.season = GM.core.getState().season;
    team.ownerPatience = GM.core.clamp(team.ownerPatience + (kept ? pr.lift || 3 : -(pr.lift || 3) - 1), 2, 99);
    GM.bonds.boss(kept ? 7 : -10, kept ? 'You kept a promise' : 'You broke a promise');
    GM.fans.promise(GM.core.getState(), pr.title, kept);
    GM.core.pushInbox({
      category: 'board',
      title: kept ? 'You kept a promise' : 'You broke a promise',
      body: `${pr.title}. The owner ${kept ? 'noticed, and your job is a little safer' : 'has a long memory for these things'}.`
    });
  }

  function closeTeamPromises(state) {
    updateTeamPromises(state);
    const team = GM.core.clubOf(state);
    state.promises.filter(pr => !pr.playerId && pr.status === 'Active').forEach(pr => settle(team, pr, pr.current >= pr.target));
  }

  /** What you can still promise: one promise of each kind at a time, and no wins target you have already reached. */
  function openTeamPromises(state) {
    ensureTeamPromises(state);
    const active = new Set(state.promises.filter(pr => !pr.playerId && pr.status === 'Active').map(pr => pr.kind));
    const wins = GM.core.clubOf(state).w;
    const asked = state.board?.objectives?.find(o => o.metric === 'wins')?.target || 41;
    const filled = ([id, { over, ...d }]) => {
      if (d.kind === 'rounds') return { id, ...d, target: GM.sim.playoffRounds(state) };
      if (d.kind !== 'wins') return { id, ...d };
      const target = Math.min(MOST_WINS, asked + over);
      return { id, ...d, target, label: `Win ${target} games` };
    };
    return Object.entries(TEAM_PROMISES).map(filled).filter(d => !active.has(d.kind) && !(d.kind === 'wins' && wins >= d.target));
  }

  function makeTeamPromise(id) {
    const state = GM.core.getState();
    const spec = openTeamPromises(state).find(d => d.id === id);
    if (!spec || state.phaseIndex > 3) return { ok: false, message: 'It is too late to promise that this season.' };
    state.promises.unshift({ id: GM.core.nextId(), title: spec.label, kind: spec.kind, target: spec.target, lift: spec.lift, current: 0, status: 'Active' });
    updateTeamPromises(state);
    GM.core.logDecision('board', 'promise', { id });
    GM.core.saveState();
    return { ok: true, message: `You promised to ${spec.label[0].toLowerCase()}${spec.label.slice(1)}.` };
  }

  /** Where a board target stands today, in words. */
  function objectiveProgress(objective) {
    const team = GM.core.getUserTeam();
    const state = GM.core.getState();
    const { metric, target } = objective;
    if (metric === 'wins') {
      const games = team.w + team.l;
      const pace = games ? (team.w / games) * GM.data.CBA.REG_GAMES : target;
      return { text: `${team.w} of ${target}`, met: team.w >= target, ok: state.phaseIndex > 3 ? team.w >= target : pace >= target - 2 };
    }
    if (metric === 'payroll') {
      const payroll = GM.core.getTeamPayroll(team.id);
      return { text: `$${payroll}M of $${target}M`, met: payroll <= target, ok: payroll <= target };
    }
    if (metric === 'chemistry') {
      const now = chemistryOf(team);
      return { text: `${now}% now`, met: now >= target, ok: now >= target };
    }
    const cash = Math.round(team.finances?.cash || 0);
    return { text: `$${cash}M now`, met: cash >= target, ok: cash >= target };
  }

  Object.assign(GM.sim, { TEAM_PROMISES, updateTeamPromises, closeTeamPromises, openTeamPromises, makeTeamPromise, objectiveProgress, roundsReached });
})(window.GM = window.GM || {});
