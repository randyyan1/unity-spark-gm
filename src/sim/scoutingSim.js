(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  function scoutTargets(state) {
    return [...(state.draftClass || []), ...(state.worldProPlayers || [])];
  }

  function findTarget(state, playerId) {
    return scoutTargets(state).find(p => p.id === playerId) || null;
  }

  function fileReport(state, scout, player) {
    const fog = state.fogMode !== false;
    const err = Math.max(1, Math.round((100 - (scout.accuracy || 80)) / 8));
    const ovrLow = Math.max(55, player.overall - err);
    const ovrHigh = Math.min(99, player.overall + err);
    const paLow = Math.max(player.overall, player.pa - err - 1);
    const paHigh = Math.min(99, player.pa + err);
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
      notes: `${GM.neural && GM.neural.scoutJudgment ? GM.neural.scoutJudgment(player, scout) : `${scout.name} filed on ${player.name}.`} ${player.archetype}, ${player.pos}, look ${ovrLow}-${ovrHigh} OVR.`
    };
    state.scoutReports = state.scoutReports || [];
    state.scoutReports.unshift(report);
    if (state.scoutReports.length > 40) state.scoutReports.pop();
    if (GM.core.pushInbox) {
      GM.core.pushInbox({
        category: 'scout',
        title: `Scout report: ${player.name}`,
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
    if (!player) return { ok: false, message: 'Pick a draft or global prospect.' };
    scout.targetId = player.id;
    scout.assignmentProgress = player.scoutKnowledge || 0;
    GM.core.saveState();
    return { ok: true, message: `${scout.name} assigned to ${player.name}.` };
  }

  function advanceScouting() {
    const state = GM.core.getState();
    const targets = scoutTargets(state);
    state.scouts.forEach(sc => {
      sc.progress = Math.min(100, (sc.progress || 0) + 8);
      if (!sc.targetId && state.autoScout !== false) {
        const watched = new Set(state.scouts.map(s => s.targetId));
        const next = targets.find(p => !watched.has(p.id) && !p.scouted && (p.scoutKnowledge || 0) < 100);
        if (next) sc.targetId = next.id;
      }
      if (!sc.targetId) return;
      const player = findTarget(state, sc.targetId);
      if (!player) {
        sc.targetId = null;
        return;
      }
      const lead = (GM.core.getUserTeam().staff?.scoutLead?.rating || 76) - 76;
      const gain = Math.max(4, Math.round(10 + ((sc.accuracy || 80) - 75) / 4 + lead * 0.15 + ((GM.core.getUserTeam().facilities?.analytics || 5) - 5) * 0.8 + ((state.manager?.attrs?.judgement || 10) - 10) * 0.3));
      player.scoutKnowledge = Math.min(100, (player.scoutKnowledge || 0) + gain);
      sc.assignmentProgress = player.scoutKnowledge;
      if (player.scoutKnowledge >= 70 && !player.scouted) {
        player.scouted = player.scoutKnowledge >= 88;
        fileReport(state, sc, player);
      } else if (player.scoutKnowledge >= 100) {
        player.scouted = true;
        fileReport(state, sc, player);
        sc.targetId = null;
        sc.assignmentProgress = 100;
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

  /** Sends whoever is free, or the scout who has learned least about their current target. */
  function sendScoutTo(playerId) {
    const state = GM.core.getState();
    const known = s => (s.targetId ? (findTarget(state, s.targetId)?.scoutKnowledge || 0) : -1);
    const scout = [...state.scouts].sort((a, b) => known(a) - known(b))[0];
    return scout ? assignScout(scout.id, playerId) : { ok: false, message: 'You have no scouts.' };
  }

  function scoutingViewLabel(player) {
    const state = GM.core.getState();
    if (!player) return '';
    if (player.teamId === state.userTeamId) return `OVR ${player.overall} / PA ${player.pa}`;
    if (state.fogMode === false || (player.scoutKnowledge || 0) >= 92 || player.scouted && (player.scoutKnowledge || 0) >= 92) {
      return `OVR ${player.overall} / PA ${player.pa}`;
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
    advanceScouting,
    assignScout,
    scoutingViewLabel,
    scoutTargets,
    scoutTickUsed,
    runScoutTick,
    sendScoutTo
  });
})(window.GM = window.GM || {});
