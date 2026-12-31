(function (GM) {
  'use strict';

  /**
   * Main targets: players you want. Each one is { id, seen, pull, said, asked, vouched } in state.targets.
   *   seen: how much of them your people have watched, 0 to 100. It shows what they care about and would ask for.
   *   pull: how much keener on your club you made them, 0 to 50. It makes them cheaper and fades when you go quiet.
   * Scouts keep their target in scout.targetId, staff in person.watching, and you in state.manager.trip.
   */

  const PULL_MAX = 50;
  const FADE = 0.35;
  const DISCOUNT = 0.0024;   // Off the asking price for each point of pull, 12% at most.
  const TRIP_EVERY = 4;      // Days between two games you go to yourself.
  const MEDIA_EVERY = 4;
  const VOUCH_EVERY = 10;
  const PUBLIC_DAYS = 14;    // How long reporters keep asking about someone you talked about.
  const FINE = 0.5;
  const UNREST_FROM = 30;

  const { clamp } = GM.core;
  const cfg = () => GM.data.MAIN_TARGETS;
  const S = () => GM.core.getState();
  const player = id => GM.core.findPlayerById(id);
  const clock = state => GM.sim.clock(state);
  const pick = (list, key) => list[Math.floor(GM.core.hash01(key) * list.length)];
  const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => vars[k]).replace(/(^|[.!?] )([a-z])/g, (m, gap, c) => gap + c.toUpperCase());
  const no = message => ({ ok: false, message });

  /** Your targets as [target, player]. Anyone who joined you or left the game is no longer one. */
  function list(state = S()) {
    if (state.targetsOf !== state.userTeamId) {
      // A new job starts with an empty list, and nobody at the old club keeps watching for you.
      state.targetsOf = state.userTeamId;
      state.targets = [];
      state.teams.forEach(t => GM.staff.everyone(t).forEach(p => { delete p.watching; }));
      if (state.manager) delete state.manager.trip;
    }
    const find = id => [state.players, state.worldProPlayers || [], state.draftClass || []].flatMap(pool => pool.find(p => p.id === id) || [])[0];
    return state.targets.map(t => [t, find(t.id)]).filter(([, p]) => p && p.teamId !== state.userTeamId);
  }

  const of = (state, id) => (list(state).find(([t]) => t.id === id) || [])[0] || null;
  /** Prospects can be watched, but they come through the draft, so there is nothing to talk them into. */
  const canCourt = p => p.league !== 'DRAFT';

  function add(id) {
    const state = S();
    const p = player(id);
    if (!p || p.teamId === state.userTeamId) return no('Pick a player from outside your club.');
    if (of(state, id)) return no(`${p.name} is already a target.`);
    if (list(state).length >= cfg().MAX) return no(`You can have ${cfg().MAX} targets. Drop one first.`);
    state.targets.push({ id, seen: 0, pull: 0 });
    GM.core.saveState();
    return { ok: true, message: `${p.name} is now a target.` };
  }

  function remove(id) {
    const state = S();
    recall(state, id);
    state.targets = state.targets.filter(t => t.id !== id);
    GM.sim.keepScoutsBusy(state);
    GM.core.saveState();
    return { ok: true, message: `${player(id)?.name || 'The player'} is no longer a target.` };
  }

  // ---- watching -----------------------------------------------------------------------------------

  const staff = state => GM.staff.everyone(state.teams.find(t => t.id === state.userTeamId)).filter(p => !p.you);
  const onTrip = (state, id) => !!state.manager?.trip && state.manager.trip.id === id;

  /** Everyone watching a player: { id, name, kind }. */
  const watchers = (state, id) => [
    ...state.scouts.filter(s => s.targetId === id).map(s => ({ id: s.id, name: s.name, kind: 'scout' })),
    ...staff(state).filter(p => p.watching === id).map(p => ({ id: p.id, name: p.name, kind: 'staff' })),
    ...(onTrip(state, id) ? [{ id: 'you', name: 'You', kind: 'you' }] : [])
  ];

  /** Whether a scout still has something to see of a target, even when the potential is no secret. */
  const unfinished = (state, id) => { const t = of(state, id); return !!t && t.seen < 100; };

  function recall(state, id) {
    state.scouts.forEach(s => { if (s.targetId === id) s.targetId = null; });
    staff(state).forEach(p => { if (p.watching === id) delete p.watching; });
    if (onTrip(state, id)) delete state.manager.trip;
  }

  /** Why you cannot go to a game of this target yourself, or ''. */
  function tripBar(state, id) {
    const t = of(state, id);
    const p = player(id);
    if (!t || t.seen < cfg().LEARN.you) return `Have them ${cfg().LEARN.you}% watched first`;
    if (state.phaseIndex === 6) return 'No games in the summer';
    if (p.injury) return 'Injured';
    if (state.manager?.trip) return 'You are already going to a game';
    const wait = TRIP_EVERY - (clock(state) - (state.manager?.tripAt ?? -99));
    return wait > 0 ? `Again in ${GM.core.plural(wait, 'day')}` : '';
  }

  /** Sends a scout, a member of staff or yourself ('you') to watch a target. '' calls everyone back. */
  function send(id, who) {
    const state = S();
    const p = player(id);
    if (!of(state, id)) return no('Make this player a target first.');
    const t = of(state, id);
    if (!who) {
      // Scouts leave this one alone until you send somebody again.
      t.leave = true;
      recall(state, id);
      GM.sim.keepScoutsBusy(state);
      GM.core.saveState();
      return { ok: true, message: `Nobody is watching ${p.name} now.` };
    }
    if (who === 'you') {
      const bar = tripBar(state, id);
      if (bar) return no(`${bar}.`);
      recall(state, id);
      GM.sim.keepScoutsBusy(state);
      state.manager.trip = { id, was: [p.gp || 0, p.pts || 0, p.reb || 0, p.ast || 0] };
      GM.core.saveState();
      return { ok: true, message: `You will be at ${p.name}'s next game.` };
    }
    if (!unfinished(state, id)) return no(`Your people have seen all there is to see of ${p.name}.`);
    if (state.scouts.some(s => s.id === who)) {
      recall(state, id);
      delete t.leave;
      const result = GM.sim.assignScout(who, id);
      GM.sim.keepScoutsBusy(state);
      return result;
    }
    const person = staff(state).find(x => x.id === who);
    if (!person) return no('That person has left.');
    if (person.courseDays) return no(`${person.name} is on a course.`);
    if (staff(state).filter(x => x.watching && x.watching !== id && x !== person).length >= cfg().STAFF_AWAY) return no(`Only ${cfg().STAFF_AWAY} of your staff can be away at once.`);
    recall(state, id);
    delete t.leave;
    person.watching = id;
    GM.sim.keepScoutsBusy(state);
    GM.core.saveState();
    return { ok: true, message: `${person.name} goes to watch ${p.name}.` };
  }

  function letter(p, title, body) {
    GM.core.pushInbox({ category: 'scout', title, body, entityType: 'player', entityId: p.id });
  }

  const skillsOf = p => { const { spoken, weakest } = GM.draftClass.strengths(p); return { best: spoken[0], worst: weakest }; };

  /** What you know about a target once they have been watched, in one or two sentences. */
  function dossier(state, t, p) {
    const { best, worst } = skillsOf(p);
    const ask = canCourt(p) ? ` Would ask for about $${GM.sim.contractDemand(p).salary}M a year.` : '';
    return `Best at ${best}, weakest at ${worst}.${ask}`;
  }

  function look(state, t, p, by, gain) {
    if (t.seen >= 100) return;
    t.seen = Math.min(100, Math.round((t.seen + gain) * 10) / 10);
    if (t.seen >= 100) letter(p, `Full report on ${p.name}`, `${by} has seen enough. ${dossier(state, t, p)}`);
  }

  /** A day on the road for the scouts and staff who follow your targets. */
  function advance(state) {
    list(state).forEach(([t, p]) => {
      state.scouts.filter(s => s.targetId === t.id).forEach(s => look(state, t, p, s.name, 7 + ((s.accuracy || 80) - 75) / 5));
      staff(state).filter(x => x.watching === t.id).forEach(x => {
        look(state, t, p, x.name, 5 + Math.max(0, x.rating - 70) / 8);
        GM.potential.learn(state, p, 3);
      });
      if (t.seen >= 100) staff(state).forEach(x => { if (x.watching === t.id) delete x.watching; });
    });
  }

  /** You were at the game: what the player did in it, and what you made of it. */
  function comeHome(state) {
    const { trip } = state.manager;
    const t = of(state, trip.id);
    const p = player(trip.id);
    delete state.manager.trip;
    if (!t || !p) return;
    state.manager.tripAt = clock(state);
    t.seen = Math.min(100, t.seen + 30);
    if (canCourt(p)) lift(t, 5);
    GM.potential.learn(state, p, 15);
    const [gp, pts, reb, ast] = trip.was;
    const line = (p.gp || 0) === gp + 1 ? `${p.name} had ${GM.sim.lineText({ pts: Math.round(p.pts - pts), reb: Math.round(p.reb - reb), ast: Math.round(p.ast - ast) })}.` : `You watched ${p.name} work out.`;
    letter(p, `You watched ${p.name}`, `${line} ${dossier(state, t, p)}${canCourt(p) ? ' It was noticed that you came yourself.' : ''}`);
  }

  // ---- interest -----------------------------------------------------------------------------------

  const lift = (t, by) => { t.pull = clamp(Math.round((t.pull + (by > 0 ? by * (1 - t.pull / (PULL_MAX + 15)) : by)) * 10) / 10, 0, PULL_MAX); };

  /** How much a player likes the idea of your club, 0 to 100: where they come from, your results and what you did about it. */
  function interest(state, p) {
    const team = GM.core.getUserTeam();
    const games = team.w + team.l;
    const t = of(state, p.id);
    return clamp(Math.round(34 + GM.story.pull(state, p, team.id).points * 18 + (games >= 8 ? (team.w / games - 0.5) * 30 : 0) + ((team.prestige || 85) - 85) * 0.8 + (t ? t.pull : 0)), 1, 99);
  }

  function interestWord(state, p) {
    const now = interest(state, p);
    const [, label, tone] = cfg().INTEREST.find(([min]) => now >= min);
    return { label, tone };
  }

  /** The share a target you have won over takes off what they or their club ask, 0 to 0.12. */
  function discount(state, p) {
    const t = p.teamId === state.userTeamId ? null : (state.targets || []).find(x => x.id === p.id);
    return t && state.targetsOf === state.userTeamId ? t.pull * DISCOUNT : 0;
  }

  // ---- talking about them ---------------------------------------------------------------------------

  const mediaWait = state => Math.max(0, MEDIA_EVERY - (clock(state) - (state.targetSaidAt ?? -99)));

  function speak(id, how) {
    const state = S();
    const t = of(state, id);
    const p = player(id);
    const line = cfg().MEDIA[how];
    if (!t || !line || !canCourt(p)) return no('Make this player a target first.');
    if (mediaWait(state)) return no(`Give the media ${GM.core.plural(mediaWait(state), 'day')} before the next headline.`);
    state.targetSaidAt = t.said = clock(state);
    lift(t, line.lift);
    const says = fill(pick(line.says, `${id}:${t.said}`), { t: p.name });
    GM.core.pushSocial({ type: 'mail', author: 'League Wire', tag: 'TARGET', title: `${GM.core.getUserTeam().short} on ${p.name}`, body: `"${says}"`, entityType: 'player', entityId: id });
    let message = `"${says}"`;
    if (how === 'place') {
      GM.core.getTeamPlayers(state.userTeamId, 'NBA').filter(x => x.pos === p.pos).forEach(x => GM.bonds.move('player', x, -3, `You talked about ${p.name} in public`));
    }
    if (how === 'want' && p.teamId && Math.random() < 0.35) {
      const team = GM.core.getUserTeam();
      team.finances.cash = Number((team.finances.cash - FINE).toFixed(2));
      GM.bonds.boss(-2, 'You got the club fined');
      GM.core.pushInbox({ category: 'finance', title: `Fined $${FINE}M for tampering`, body: `${GM.core.getTeam(p.teamId).name} complained about what you said on ${p.name}.` });
      message += ` The league fines you $${FINE}M.`;
    }
    GM.core.saveState();
    return { ok: true, message };
  }

  /** The target reporters would ask about: someone you talked about, or someone your people keep turning up for. */
  function inTheNews(state) {
    const now = clock(state);
    const fresh = t => t.said != null && now - t.said <= PUBLIC_DAYS;
    const hit = list(state).filter(([t, p]) => canCourt(p) && (fresh(t) || (t.seen >= 50 && watchers(state, t.id).length)))
      .sort(([a], [b]) => fresh(b) - fresh(a) || b.pull - a.pull)[0];
    return hit ? { p: hit[1], fresh: fresh(hit[0]) } : null;
  }

  /** The target reads what you answered in the press room. */
  function heard(state, id, answer) {
    const t = of(state, id);
    const by = cfg().PRESS[answer];
    if (!t || !by) return null;
    lift(t, by);
    return { id, name: player(id).name, swing: by };
  }

  // ---- your own players -----------------------------------------------------------------------------

  /** How one of your players knows someone, as a short sentence, or null. */
  function linkOf(mate, p) {
    if (GM.story.together(mate, p)) return `We were at ${GM.story.of(p).school} together`;
    const club = GM.clubs.shared(mate, p);
    if (club) return `We played together for the ${GM.core.nickname(GM.core.getTeam(club.id))}`;
    if (mate.nationality === p.nationality && p.nationality !== 'USA') return 'We come from the same country';
    return null;
  }

  /** Does this target threaten the player's minutes? */
  const threat = (mate, p) => mate.pos === p.pos && p.overall >= mate.overall - 1;

  function words(bank, mate, p) {
    const link = linkOf(mate, p);
    const kind = bank.rival && !link && threat(mate, p) ? 'rival' : link ? 'close' : 'fair';
    return fill(pick(bank[kind], `${mate.id}:${p.id}`), { t: p.name, link: link || '', ...skillsOf(p) });
  }

  const mateOf = (state, id) => state.players.find(p => p.id === id && p.teamId === state.userTeamId);

  /** One of your players tells you about a target. Somebody who knows them tells you more. */
  function askAbout(mateId, id) {
    const state = S();
    const [mate, t, p] = [mateOf(state, mateId), of(state, id), player(id)];
    if (!mate || !t) return no('Make this player a target first.');
    const known = (t.asked || []).includes(mateId);
    if (!known) {
      const close = !!linkOf(mate, p);
      t.asked = [...(t.asked || []), mateId].slice(-20);
      look(state, t, p, mate.name, close ? 15 : 4);
      GM.potential.learn(state, p, close ? 8 : 2);
      GM.core.saveState();
    }
    return { ok: true, said: words(cfg().OPINION, mate, p), message: '' };
  }

  function vouchBar(state, mate) {
    const wait = VOUCH_EVERY - (clock(state) - (mate.vouchedAt ?? -99));
    return wait > 0 ? `Again in ${GM.core.plural(wait, 'day')}` : '';
  }

  /** Asks one of your players to talk a target up in the media. They only do it if they trust you and lose nothing by it. */
  function askToVouch(mateId, id) {
    const state = S();
    const [mate, t, p] = [mateOf(state, mateId), of(state, id), player(id)];
    if (!mate || !t || !canCourt(p)) return no('Make this player a target first.');
    const bar = vouchBar(state, mate);
    if (bar) return no(`${mate.name} did you that favour lately. ${bar}.`);
    mate.vouchedAt = clock(state);
    const q = GM.core.ensurePersonality(mate);
    const link = linkOf(mate, p);
    const rival = threat(mate, p) && !link;
    const will = ((mate.trust ?? 60) - 50) + (q.professionalism - 10) * 1.5 + (link ? 25 : 0) - (rival ? 30 : 0) + (GM.core.hash01(`${mateId}:${id}:${mate.vouchedAt}`) - 0.5) * 16;
    if (will < 0) {
      const { REFUSE } = cfg();
      GM.bonds.move('player', mate, -1.5, `You asked them to talk up ${p.name}`);
      GM.core.saveState();
      return { ok: false, said: pick(REFUSE[rival ? 'rival' : 'trust'], `${mateId}:${id}`), message: `${mate.name} says no.` };
    }
    t.said = clock(state);
    // A star's word carries further, and an old friend's furthest.
    lift(t, 5 + clamp((mate.overall - 76) / 3, 0, 5) + (link ? 5 : 0));
    const said = words(cfg().VOUCH, mate, p);
    GM.core.pushSocial({ type: 'mail', author: mate.name, tag: 'TARGET', title: `${mate.name} on ${p.name}`, body: `"${said}"`, entityType: 'player', entityId: mate.id });
    GM.core.saveState();
    return { ok: true, said, message: `${mate.name} talks up ${p.name} in the media.` };
  }

  /** Who one of your players would like to play with: somebody they know, or help where you are thin. */
  function askForName(mateId) {
    const state = S();
    const mate = mateOf(state, mateId);
    if (!mate) return no('You can only talk to your own players.');
    const free = p => p.teamId !== state.userTeamId && !of(state, p.id) && p.league !== 'GLEAGUE' && GM.potential.overallExact(state, p);
    const within = p => p.overall >= 72 && p.overall <= mate.overall + 6;
    const pool = state.players.filter(p => free(p) && within(p));
    const best = (a, b) => b.overall - a.overall;
    const friend = pool.filter(p => linkOf(mate, p) && !threat(mate, p)).sort(best)[0];
    const mine = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'].filter(x => x !== mate.pos)
      .map(x => ({ x, best: Math.max(0, ...mine.filter(p => p.pos === x).map(p => p.overall)) })).sort((a, b) => a.best - b.best)[0].x;
    const p = friend || pool.filter(x => x.pos === pos && (!x.teamId || x.wantsOut || x.tradeListed || x.contractYears === 1)).sort(best)[0];
    if (!p) return { ok: true, said: 'I like the group we have, coach.', message: '' };
    const { WISH } = cfg();
    const place = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' }[pos];
    return { ok: true, suggests: p.id, said: fill(pick(WISH[friend ? 'close' : 'need'], `${mateId}:${p.id}`), { t: p.name, link: linkOf(mate, p) || '', pos: place }), message: '' };
  }

  // ---- every day --------------------------------------------------------------------------------------

  function runDay(state) {
    const open = list(state);
    state.targets.filter(t => !open.some(([x]) => x === t)).forEach(t => recall(state, t.id));
    state.targets = open.map(([t]) => t);
    if (state.manager?.trip) comeHome(state);
    open.forEach(([t, p]) => {
      t.pull = Math.max(0, Math.round((t.pull - FADE) * 100) / 100);
      // Somebody who really wants to come may ask their club to let them go.
      if (!p.teamId || p.wantsOut || t.pull < UNREST_FROM || !GM.sim.tradeWindowOpen(state) || Math.random() > t.pull / 1200) return;
      p.wantsOut = true;
      letter(p, `${p.name} asks for a trade`, `${p.name} told the ${GM.core.nickname(GM.core.getTeam(p.teamId))} they want to leave, and that you are the reason.`);
    });
  }

  GM.targets = { list, of, add, remove, canCourt, watchers, unfinished, tripBar, send, advance, interest, interestWord, discount, mediaWait, speak, inTheNews, heard, linkOf, threat, askAbout, askToVouch, vouchBar, askForName, runDay };
})(window.GM = window.GM || {});
