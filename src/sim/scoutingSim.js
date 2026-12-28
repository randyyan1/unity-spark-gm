(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // A season is only long enough to know part of a class well, so who you send scouts to matters.
  // The last part of a report takes longest: that is where late bloomers show themselves.
  const PROSPECT_PACE = 0.4;
  const LAST_LOOK_PACE = 0.24;
  const LEAGUE_PACE = 0.5;

  function scoutTargets(state) {
    return [...(state.draftClass || []), ...(state.worldProPlayers || [])];
  }

  /** Anyone can be scouted: prospects, players abroad, and players of other clubs. Your own staff know your own players. */
  function findTarget(state, playerId) {
    return [...scoutTargets(state), ...state.players].find(p => p.id === playerId && p.teamId !== state.userTeamId) || null;
  }

  function paceFor(p, known) {
    if (p.league === 'DRAFT') return known < 75 ? PROSPECT_PACE : LAST_LOOK_PACE;
    return p.teamId || p.league === 'FA' ? LEAGUE_PACE : 1;
  }

  /** Draft prospects are read through the scouts' opinion. Only a full report shows the real potential. */
  function prospectReport(state, scout, player) {
    const seen = GM.draftClass.read(state, player);
    const { span } = GM.draftClass;
    return {
      ovrLow: seen.ovr[0],
      ovrHigh: seen.ovr[1],
      paLow: seen.ceiling[0],
      paHigh: seen.ceiling[1],
      exact: false,
      notes: `${scout.name} on ${player.name} (${player.pos}, media No. ${player.draft.rank}): rated ${span(seen.ovr)} now, ${GM.potential.say(state, player)}. ${GM.draftClass.scoutTake(state, player)}`
    };
  }

  function headline(seen, player) {
    if (seen.bloomer) return seen.known >= 1 ? `Late bloomer found: ${player.name}, ${seen.cls.label} potential` : `Possible late bloomer: ${player.name}`;
    if (seen.known >= 1 && seen.cls.id === 'franchise') return `${player.name} has Franchise potential`;
    return `Scout report: ${player.name}`;
  }

  /** One scout's view of a league or overseas player. Scouts read the same report a little differently, the weaker ones more so. */
  function scoutOpinion(scout, player, seen) {
    if (!seen.level) return `${scout.name} needs a longer look at ${player.name}.`;
    const slant = seen.level === 4 ? 0 : (GM.core.hash01(`${player.id}:${scout.id}:opinion`) - 0.5) * (100 - (scout.accuracy || 80)) / 6;
    const room = seen.mid - player.overall + slant;
    const view = room >= 8 ? 'a player who can get a lot better' : room >= 2.5 ? 'a player with room to grow' : room >= 1 ? 'close to a finished player' : 'a finished player';
    const { spoken, weakest } = GM.draftClass.strengths(player);
    return `${scout.name} sees ${player.name} as ${view}, at their best in ${spoken.join(' and ')} and weakest at ${weakest}.`;
  }

  function fileReport(state, scout, player) {
    const fog = state.fogMode !== false;
    const err = Math.max(1, Math.round((100 - (scout.accuracy || 80)) / 8));
    const ovrLow = Math.max(55, player.overall - err);
    const ovrHigh = Math.min(99, player.overall + err);
    const seen = GM.potential.read(state, player);
    const [paLow, paHigh] = seen.range || [player.overall, 99];
    const report = {
      id: GM.core.nextId(),
      playerId: player.id,
      scoutId: scout.id,
      day: state.dayOfYear,
      season: state.season,
      ovrLow,
      ovrHigh,
      paLow,
      paHigh,
      exact: !fog || (player.scoutKnowledge || 0) >= 92,
      notes: `${scoutOpinion(scout, player, seen)} ${player.archetype}, ${player.pos}, rated ${ovrLow} to ${ovrHigh}, ${GM.potential.say(state, player)}.`,
      ...(player.league === 'DRAFT' ? prospectReport(state, scout, player) : {})
    };
    state.scoutReports = state.scoutReports || [];
    state.scoutReports.unshift(report);
    if (state.scoutReports.length > 40) state.scoutReports.pop();
    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'scout',
        title: headline(seen, player),
        body: report.notes,
        entityType: 'player',
        entityId: player.id
      });
    }
    return report;
  }

  function assignScout(scoutId, playerId) {
    const state = GM.core.getState();
    const scout = (state.scouts || []).find(s => s.id === scoutId);
    const player = findTarget(state, playerId);
    if (!scout) return { ok: false, message: 'Scout not found.' };
    if (!player) return { ok: false, message: 'Your staff work with your own players every day, so they need no scout.' };
    if (GM.potential.knowledge(state, player) >= 100 && !GM.targets.unfinished(state, player.id)) return { ok: false, message: GM.potential.settled(player) ? `There is nothing left to learn about ${player.name}.` : `Your scouts have seen all there is to see of ${player.name}. Only time will tell the rest.` };
    scout.targetId = player.id;
    scout.auto = false;
    scout.assignmentProgress = GM.potential.knowledge(state, player);
    GM.core.saveState();
    return { ok: true, message: `${scout.name} assigned to ${player.name}.` };
  }

  // Left alone, scouts look at your main targets, then your shortlist and board first, then top un-scouted draft prospects, then upcoming opponents.
  function nextTarget(state, targets) {
    const watched = new Set(state.scouts.map(s => s.targetId));
    const wanted = [...(state.shortlist || []), ...(state.draft?.board || [])];
    const open = p => p && p.teamId !== state.userTeamId && GM.potential.knowledge(state, p) < 100 && !watched.has(p.id);
    const main = GM.targets.list(state).find(([t, p]) => t.seen < 100 && !GM.targets.watchers(state, p.id).length);
    if (main) return main[1];
    const listed = (state.shortlist || []).map(id => findTarget(state, id)).filter(Boolean);
    const draftPool = [...(state.draftClass || [])].sort((a, b) => (a.draft?.rank || 99) - (b.draft?.rank || 99));
    const rival = GM.sim.nextRival ? GM.sim.nextRival(state) : null;
    const opp = rival ? state.players.filter(p => p.teamId === rival.id && p.league === 'NBA').sort((a, b) => b.overall - a.overall) : [];
    return [...listed, ...targets].find(p => wanted.includes(p.id) && open(p))
      || draftPool.find(open)
      || opp.find(open)
      || targets.find(open);
  }

  function advanceScouting() {
    const state = GM.core.getState();
    GM.targets.advance(state);
    const targets = scoutTargets(state);
    state.scouts.forEach(sc => {
      sc.progress = Math.min(100, (sc.progress || 0) + 8);
      if (!sc.targetId && state.autoScout !== false) {
        const next = nextTarget(state, targets);
        if (next) { sc.targetId = next.id; sc.auto = true; }
      }
      if (!sc.targetId) return;
      const player = findTarget(state, sc.targetId);
      if (!player) {
        sc.targetId = null;
        return;
      }
      const lead = GM.staff.scouting(GM.core.getUserTeam(), player.draft && !player.teamId ? 'Prospects' : 'Pros') - 78;
      const gain = Math.max(4, Math.round(10 + ((sc.accuracy || 80) - 75) / 4 + lead * 0.15 + ((GM.core.getUserTeam().facilities?.analytics || 5) - 5) * 0.8 + ((state.manager?.attrs?.judgement || 10) - 10) * 0.3));
      const before = GM.potential.knowledge(state, player);
      const busy = GM.targets.unfinished(state, player.id);
      if (before >= 100) {
        // The potential is no secret, but a main target is worth watching for more than that.
        if (busy) return;
        // Someone else finished this one, or the coaches already know the player.
        sc.targetId = null;
        return;
      }
      const known = GM.potential.learn(state, player, gain * paceFor(player, before));
      sc.assignmentProgress = known;
      if (player.scoutKnowledge >= 88) player.scouted = true;
      // Two reports per player: a first read, and a final one when there is nothing left to learn.
      if (known >= 100) {
        fileReport(state, sc, player);
        if (!busy) sc.targetId = null;
        sc.assignmentProgress = 100;
      } else if (known >= 75 && !player.firstRead && scoutTargets(state).includes(player)) {
        player.firstRead = true;
        fileReport(state, sc, player);
      }
    });
  }

  /** One extra scouting run per game day, on top of the daily one. */
  function scoutTickUsed(state) {
    return state.scoutTickAt === `${state.season}:${state.dayOfYear}`;
  }

  function runScoutTick() {
    const state = GM.core.getState();
    if (scoutTickUsed(state)) return { ok: false, message: 'Your scouts already did an extra run today.' };
    state.scoutTickAt = `${state.season}:${state.dayOfYear}`;
    advanceScouting();
    GM.core.saveState();
    return { ok: true, message: 'Your scouts filed an extra day of work.' };
  }

  /** Sends whoever is free, or the scout who has learned least about their current target. A second scout on the same player is fine. */
  function sendScoutTo(playerId) {
    const state = GM.core.getState();
    const known = s => {
      const target = s.targetId && findTarget(state, s.targetId);
      return target ? GM.potential.knowledge(state, target) : -1;
    };
    const free = state.scouts.filter(s => s.targetId !== playerId).sort((a, b) => known(a) - known(b))[0];
    if (!free) return { ok: false, message: state.scouts.length ? 'All your scouts are already on this player.' : 'You have no scouts.' };
    return assignScout(free.id, playerId);
  }

  function scoutingViewLabel(player) {
    const state = GM.core.getState();
    if (!player) return '';
    const { span } = GM.potential;
    if (player.league === 'DRAFT' && player.arc) {
      const seen = GM.draftClass.read(state, player);
      return `OVR ${span(seen.ovr)} / PA ${span(seen.ceiling)}`;
    }
    if (player.teamId === state.userTeamId || state.fogMode === false || (player.scoutKnowledge || 0) >= 92) {
      const seen = GM.potential.read(state, player);
      return `OVR ${span(GM.potential.rating(state, player))} / PA ${seen.level ? span(seen.range) : 'unknown'}`;
    }
    const reports = (state.scoutReports || []).filter(r => r.playerId === player.id);
    if (reports.length) {
      const r = reports[0];
      return `OVR ${r.ovrLow}-${r.ovrHigh} / PA ${r.paLow}-${r.paHigh}`;
    }
    if ((player.scoutKnowledge || 0) > 20) return `Look ${Math.round(player.scoutKnowledge)}% complete`;
    return 'Unscouted';
  }

  Object.assign(GM.sim, {
    fileReport,
    advanceScouting,
    assignScout,
    scoutingViewLabel,
    scoutTargets,
    scoutTickUsed,
    runScoutTick,
    sendScoutTo
  });
})(window.GM = window.GM || {});
