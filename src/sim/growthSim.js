(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // How young players bloom, stall or disappoint after the draft.
  // Training adds a point here and there. The big jumps come from leaps, and a leap needs a chance to play.

  const CHECK_GAMES = [28, 55, 82];
  const LAST_LEAP_AGE = 30;
  const HIDDEN_GEM_SHARE = 0.12;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const teamOf = (state, id) => state.teams.find(t => t.id === id);

  /**
   * 0 to 1: how much a player is learning from games. The G League is a good school for raw players,
   * but teaches little to anyone who is already too good for it.
   */
  function chanceToPlay(state, p) {
    if (!p.teamId) return 0;
    if (p.league === 'NBA') return clamp((p.avgMin || 0) / 24, 0, 1);
    const campus = ((teamOf(state, p.teamId)?.facilities?.youth || 5) - 5) * 0.03;
    return clamp((p.overall >= 76 ? 0.35 : 0.68) + campus, 0, 1);
  }

  function workRate(p) {
    const q = GM.core.ensurePersonality(p);
    return (q.professionalism * 0.6 + q.determination * 0.4) / 20;
  }

  /** Good coaches see untapped talent early. Weaker ones miss some of it. */
  function coachNotices(state, p) {
    const coach = teamOf(state, p.teamId)?.staff?.headCoach?.rating || 78;
    return !!p.arc && GM.core.hash01(`${p.id}:coach`) < (coach - 55) / 45;
  }

  function leapChance(state, p) {
    const { arc } = p;
    const team = teamOf(state, p.teamId);
    if (!arc || !team || p.age > LAST_LEAP_AGE || p.injury || arc.ceiling - p.overall < 2) return 0;
    const timing = p.age < arc.ready - 1 ? 0 : p.age < arc.ready ? 0.3 : p.age <= 26 ? 1 : 0.55;
    const coach = 0.8 + ((GM.staff.rating(team, 'headCoach') + GM.staff.rating(team, 'developmentCoach', p)) / 2 - 65) * 0.012;
    const manager = team.id === state.userTeamId ? 1 + ((state.manager?.attrs?.development || 10) - 10) * 0.015 : 1;
    return clamp(timing * (0.1 + 0.62 * chanceToPlay(state, p)) * (0.65 + workRate(p) * 0.7) * coach * manager, 0, 0.9);
  }

  function leap(state, p) {
    const { arc } = p;
    const gap = arc.ceiling - p.overall;
    const size = Math.round(clamp(gap / Math.max(1, arc.leaps) + (Math.random() - 0.4) * 2, 2, 6));
    const from = p.overall;
    GM.draftClass.setOverall(p, Math.min(arc.ceiling, from + size));
    arc.leaps = Math.max(1, arc.leaps - 1);
    // Seeing the jump, everyone raises their projection part of the way to the real ceiling.
    p.pa = Math.max(p.pa, Math.round(p.overall + (arc.ceiling - p.overall) * 0.55));
    p.morale = clamp((p.morale || 75) + 4, 1, 100);
    arc.log.push({ season: state.season, from, to: p.overall });
    if (arc.log.length > 8) arc.log.shift();
    return p.overall - from;
  }

  /** Nobody reaches a projection that was wrong. Expectations come down a little at each review. */
  function cool(p) {
    const { arc } = p;
    if (p.age < arc.ready - 1 || p.pa <= arc.ceiling + 1) return 0;
    const cut = Math.min(p.pa - arc.ceiling, 2 + Math.floor(Math.random() * 3));
    p.pa = Math.max(p.overall, p.pa - cut);
    return cut;
  }

  /**
   * Your own players need no scouts: working with them every day shows the staff what they are and what they can become.
   * A full season covers about half of a young player's potential, and the last part waits until he has settled.
   * Once he has, a season at the club is enough to be certain, and a newcomer takes a few weeks.
   */
  function studyOwnPlayers(state) {
    const coach = teamOf(state, state.userTeamId)?.staff?.headCoach?.rating || 78;
    const slow = 0.35 + (coach - 60) * 0.01;
    state.players.forEach(p => {
      const mine = p.teamId === state.userTeamId;
      GM.potential.watch(p);
      if (!mine || p.age >= 30) return;
      const before = GM.potential.knowledge(state, p);
      const settled = GM.potential.settled(p);
      const reps = p.league === 'GLEAGUE'
        ? (p.farm?.gp ? p.farm.min / p.farm.gp : 0)
        : (p.avgMin || 0);
      const gain = settled ? (p.joinedSeason < state.season ? 100 : 3) : Math.min(slow + Math.min(0.45, reps / 60), 90 - before);
      if (before >= 100 || gain <= 0 || GM.potential.learn(state, p, gain) < 100 || p.age > 25) return;
      const r = GM.potential.read(state, p);
      if (Math.abs(r.gap) < 4) return;
      GM.core.pushInbox({
        category: 'draft',
        title: r.gap > 0 ? `${p.name} can be better than anyone thought` : `Your coaches have a clear view of ${p.name}`,
        body: `The guessing is over and the staff are certain: ${GM.potential.say(state, p)}. Everyone else expects ${r.media.label}.`,
        entityType: 'player',
        entityId: p.id
      });
    });
  }

  function originOf(p) {
    const d = p.draft;
    if (!d) return '';
    if (d.no) return `picked No. ${d.no} in ${d.year}`;
    return `undrafted in ${d.year}`;
  }

  function isLongShot(p) {
    return !!p.draft && (p.draft.undrafted || p.draft.round >= 2);
  }

  function tellStory(state, p, gain) {
    const mine = p.teamId === state.userTeamId;
    const team = teamOf(state, p.teamId);
    const arrived = p.overall >= 80 && p.overall - gain < 80;
    if (mine) {
      GM.potential.watch(p);
      GM.core.pushInbox({
        category: 'draft',
        title: arrived && isLongShot(p) ? `${p.name}, ${originOf(p)}, now looks like a starter` : `${p.name} has taken a leap`,
        body: `Up ${gain} to ${p.overall}. Staff now see ${GM.potential.say(state, p)}.${p.league === 'GLEAGUE' && p.overall >= 74 ? ' The G League has little left to teach this player.' : ''}`,
        entityType: 'player',
        entityId: p.id
      });
    }
    if (!arrived || !isLongShot(p)) return;
    const text = `${p.name}, ${originOf(p)}, has grown into a starter for ${team.short}. This is a player who ${GM.story.line(p)}.`;
    GM.sim.leagueNews(state, text);
    GM.core.pushSocial({ type: 'mail', author: 'League Wire', tag: 'BREAKOUT', title: `${p.name} breaks out`, body: text, entityType: 'player', entityId: p.id });
  }

  function reviewGrowth(state) {
    state.players.forEach(p => {
      if (!p.arc || !p.teamId) return;
      if (Math.random() < leapChance(state, p)) {
        tellStory(state, p, leap(state, p));
        return;
      }
      const cut = cool(p);
      if (cut && p.teamId === state.userTeamId && !p.arc.cooled) {
        p.arc.cooled = true;
        GM.core.pushInbox({ category: 'draft', title: `Staff lower their hopes for ${p.name}`, body: `The progress has not come. They now see ${GM.potential.say(state, p)}.`, entityType: 'player', entityId: p.id });
      }
    });
  }

  function runGrowthDay(state) {
    if (state.phaseIndex > 5 || !CHECK_GAMES.includes(state.gamesPlayed)) return;
    const key = `${state.season}:${state.gamesPlayed}`;
    if (state.growthMark === key) return;
    state.growthMark = key;
    reviewGrowth(state);
    if (GM.core.updateMainPositions) GM.core.updateMainPositions(state, { endOfSeason: false });
    if (GM.core.reviewArchetypeMutations) GM.core.reviewArchetypeMutations(state);
    promoteYoung(state);
  }

  /** AI clubs call up G League players who have outgrown it, in place of their weakest bench player. */
  function promoteYoung(state) {
    state.teams.filter(t => t.id !== state.userTeamId).forEach(team => {
      const squad = state.players.filter(p => p.teamId === team.id);
      const ready = squad.filter(p => p.league === 'GLEAGUE' && !p.injury).sort((a, b) => b.overall - a.overall);
      ready.slice(0, 3).forEach(kid => {
        const bench = squad.filter(p => p.league === 'NBA').sort((a, b) => a.overall - b.overall);
        if (!bench.length || kid.overall < bench[0].overall + 2) return;
        kid.league = 'NBA';
        kid.squadRole = null;
        if (bench.length < 13) return;
        if (bench[0].age <= 23) bench[0].league = 'GLEAGUE';
        else release(bench[0]);
      });
    });
  }

  function release(p) {
    Object.assign(p, { teamId: null, league: 'FA', contractYears: 0, squadRole: null, tradeListed: false, twoWay: false });
  }

  /** Summer clear-out for AI clubs, so three rookies a year do not pile up. */
  function trimAiRosters(state) {
    state.teams.filter(t => t.id !== state.userTeamId).forEach(team => {
      const squad = state.players.filter(p => p.teamId === team.id);
      const top = p => (coachNotices(state, p) ? (p.pa + p.arc.ceiling) / 2 : p.pa);
      // Nobody cuts a drafted player before the end of the first season.
      const fresh = p => (p.draft?.no && p.rookieSeason >= state.season ? 100 : 0);
      const worth = p => p.overall + (p.age <= 25 ? Math.max(0, top(p) - p.overall) * 0.35 : 0) + fresh(p);
      squad.filter(p => p.league === 'NBA').sort((a, b) => worth(b) - worth(a)).slice(13).forEach(p => {
        if (p.age <= 23) p.league = 'GLEAGUE';
        else release(p);
      });
      const farm = squad.filter(p => p.league === 'GLEAGUE').sort((a, b) => worth(b) - worth(a));
      farm.forEach((p, i) => { if (i >= 7 || p.age >= 27) release(p); });
    });
  }

  function releaseYoungster(playerId) {
    const state = GM.core.getState();
    const p = state.players.find(x => x.id === playerId && x.teamId === state.userTeamId && x.league === 'GLEAGUE');
    if (!p) return { ok: false, message: 'Only G League players can be released here.' };
    release(p);
    GM.core.logDecision('draft', 'release', {});
    GM.core.saveState();
    return { ok: true, message: `${p.name} was released.` };
  }

  /** What staff tell you about a young player: where they are, and what would help next. */
  function outlook(state, p) {
    const chance = chanceToPlay(state, p);
    const { arc } = p;
    const hidden = arc ? arc.ceiling - p.pa : 0;
    const notices = coachNotices(state, p);
    let status = 'Developing';
    let tone = 'slate';
    const sure = GM.potential.read(state, p).level >= 3;
    if (sure && (!arc || arc.ceiling - p.overall < 2)) [status, tone] = p.overall >= p.pa ? ['Near full potential', 'slate'] : ['Steady', 'slate'];
    else if (arc?.log.some(l => l.season >= state.season - 1)) [status, tone] = ['Breaking out', 'good'];
    else if (notices && hidden >= 4) [status, tone] = ['More to come', 'good'];
    else if (arc && notices && hidden <= -4 && p.age >= arc.ready) [status, tone] = ['Stalling', 'warn'];
    else if (p.overall < 80 && (arc ? p.age < arc.ready : p.age <= 21)) [status, tone] = ['Still raw', 'info'];
    let advice = 'On track. Keep it up.';
    if (p.league === 'GLEAGUE' && p.overall >= 76) advice = 'Too good for the G League. Call this player up and give out real minutes.';
    else if (p.league === 'NBA' && !p.gp) advice = p.overall >= 74 ? 'Good enough for real minutes this season.' : 'Would learn more in the G League than on the bench.';
    else if (p.league === 'NBA' && chance < 0.35) advice = p.overall >= 74 ? 'More minutes would speed this up.' : 'The G League would teach more than the bench.';
    else if (workRate(p) < 0.42) advice = 'Work habits are holding this player back. A good mentor would help.';
    return { status, tone, advice, chance };
  }

  const LEAST_GAMES = 10;
  const LEAST_PEERS = 12;
  const LIKE_RATED = 8;

  /** Points, rebounds and assists per 36 minutes, and all three in one number. */
  function per36(p) {
    const s = GM.sim.perGame(p);
    const k = 36 / Math.max(1, s.min);
    const [pts, reb, ast] = [s.pts * k, s.reb * k, s.ast * k];
    return { pts, reb, ast, all: pts + reb * 0.8 + ast * 1.1 };
  }

  /**
   * What a young player's numbers say about him, until his potential is settled. He is ranked against players
   * within two years of his age in the same league, and judged against the ones rated closest to him.
   */
  function youngNumbers(state, p) {
    const enough = x => { const s = GM.sim.perGame(x); return s.gp >= LEAST_GAMES && s.min >= 8; };
    if (!p.teamId || GM.potential.settled(p) || !enough(p)) return null;
    const peers = state.players.filter(x => x !== p && x.teamId && x.league === p.league && Math.abs(x.age - p.age) <= 2 && enough(x)).map(x => ({ x, line: per36(x) }));
    if (peers.length < LEAST_PEERS) return null;
    const mine = per36(p);
    const near = [...peers].sort((a, b) => Math.abs(a.x.overall - p.overall) - Math.abs(b.x.overall - p.overall)).slice(0, LIKE_RATED);
    const ratio = mine.all / GM.core.avg(near.map(o => o.line.all));
    return {
      of: peers.length + 1,
      ratio,
      verdict: ratio >= 1.1 ? 'above' : ratio <= 0.9 ? 'below' : 'level',
      rows: [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists']].map(([key, label]) => ({ key, label, value: mine[key], place: 1 + peers.filter(o => o.line[key] > mine[key]).length }))
    };
  }

  // Draft origins and history

  /** Players who were already in the league get a draft past, and a few G League players hide more than anyone expects. */
  function ensureOrigins(state) {
    const ROUND = state.teams.length;
    const PICKS = ROUND * GM.data.DRAFT.ROUNDS;
    const taken = new Set(state.players.filter(p => p.draft && p.draft.no).map(p => `${p.draft.year}:${p.draft.no}`));
    // The nearest pick to `no` that nobody else holds from that year.
    const freePick = (year, no) => {
      for (let step = 0; step < PICKS; step++) {
        const open = [no + step, no - step].find(n => n >= 1 && n <= PICKS && !taken.has(`${year}:${n}`));
        if (open) return open;
      }
      return null;
    };
    state.players.forEach(p => {
      if (p.draft) return;
      const roll = key => GM.core.hash01(`${p.id}:${key}`);
      // Players enter the league between 19 and 22.
      const years = Math.max(1, Math.floor(p.age) - 18 - Math.floor(roll('entry') * 4));
      const year = state.year - years;
      const likely = clamp((88 - (p.pa || p.overall)) / 14, 0, 1);
      const slot = Math.max(1, Math.round(1 + likely * PICKS * 0.92 + (roll('slot') - 0.5) * PICKS * 0.58));
      // Picks from drafts held in this career belong to the players who were picked there.
      const no = slot > PICKS || years < state.season ? null : freePick(year, slot);
      if (no) taken.add(`${year}:${no}`);
      p.draft = { year, no, round: no && Math.ceil(no / ROUND), undrafted: !no, teamId: null };
      // Nobody was at a club before the draft that brought him in.
      if (p.joinedSeason != null) p.joinedSeason = Math.max(p.joinedSeason, state.season - years + 1);
      if (p.league === 'GLEAGUE' && p.age <= 23 && roll('gem') < HIDDEN_GEM_SHARE) {
        const ceiling = 80 + Math.floor(roll('top') * 9);
        if (ceiling > p.pa + 4) p.arc = { ceiling, ready: Math.floor(p.age) + 1 + Math.floor(roll('when') * 2), leaps: Math.max(1, Math.round((ceiling - p.overall) / 4.5)), log: [] };
      }
    });
  }

  function standing(state, p) {
    if (!p) return 'gone';
    if (!p.teamId) return 'free';
    if (p.league === 'GLEAGUE') return 'gleague';
    if (p.overall >= 88) return 'star';
    const rank = state.players.filter(x => x.teamId === p.teamId && x.league === 'NBA' && x.overall > p.overall).length;
    return rank < 5 ? 'starter' : rank < 9 ? 'rotation' : 'bench';
  }

  /** Runs before the yearly stats are cleared. Keeps score of how every past pick turned out. */
  function closeDraftYear(state) {
    const byId = new Map(state.players.map(p => [p.id, p]));
    (state.draftHistory || []).forEach(cls => [...cls.picks, ...cls.undrafted].forEach(row => {
      const p = byId.get(row.id);
      row.now = standing(state, p);
      if (!p) return;
      row.best = Math.max(row.best || 0, p.overall);
      row.age = p.age;
      if (p.gp >= 30 && GM.sim.perGame(p).min >= 24) row.starts = (row.starts || 0) + 1;
    }));
    // Three years on, whoever nobody took and who never became a player is off the books. The draft screen hides them as well.
    (state.draftHistory || []).slice(3).forEach(cls => { cls.undrafted = cls.undrafted.filter(r => r.teamId || (r.best || 0) >= 74); });
  }

  Object.assign(GM.sim, {
    chanceToPlay,
    leapChance,
    reviewGrowth,
    runGrowthDay,
    studyOwnPlayers,
    trimAiRosters,
    releaseYoungster,
    outlook,
    youngNumbers,
    ensureOrigins,
    originOf,
    standing,
    closeDraftYear
  });
})(window.GM = window.GM || {});
