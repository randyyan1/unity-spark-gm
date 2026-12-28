(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * Which of the five positions everyone plays, and how good they are there. `p.pos` and `p.overall` are what a player is
   * by nature and never change here. `tactics.spots` holds those the user moved, as { playerId: position }. Rivals move nobody:
   * their squads are not built by position, so forcing one of each on them would sink them.
   */

  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  // How many rating points one point of difference between two jobs is worth.
  const STRETCH = 0.75;
  // A coach can find a better place for a player, not a better player.
  const BEST_GAIN = 4;
  const WORST_LOSS = 30;
  // Every position away from his own costs a little, whatever his ratings say.
  const UNFAMILIAR = 0.5;
  // A regular's core ratings, for working out what each job usually scores.
  const TYPICAL = 80;
  // Rating points for each cm outside the usual height. Being short costs more than being tall.
  const TOO_SHORT = 0.6;
  const TOO_TALL = 0.3;

  // Measured in new leagues: without this a shooting guard almost never makes a better point guard.
  const EASIER = { PG: 2.5 };

  const step = pos => POSITIONS.indexOf(pos) - 2;

  let norms = null;

  /** What the job scores for an average man who plays it, so every position is measured against its own kind. */
  function normOf(pos) {
    if (!norms) {
      const { ATTRIBUTES, ARCHETYPE_SHAPE, POSITION_NEEDS } = GM.data;
      norms = Object.fromEntries(POSITIONS.map(at => {
        const kinds = Object.entries(GM.core.POSITION_ARCHETYPES[at]);
        const total = kinds.reduce((s, [, share]) => s + share, 0) || 1;
        const usual = key => kinds.reduce((s, [name, share]) => s + GM.core.easeTop(TYPICAL + ATTRIBUTES[key].tilt * step(at) + (ARCHETYPE_SHAPE[name]?.[key] || 0)) * share / total, 0);
        return [at, Object.entries(POSITION_NEEDS[at]).reduce((s, [key, w]) => s + w * usual(key), 0) - (EASIER[at] || 0)];
      }));
    }
    return norms[pos];
  }

  function jobScore(p, pos, attrs) {
    const [low, high] = GM.data.POS_HEIGHT_RANGES[pos];
    const tall = p.heightCm || (low + high) / 2;
    const off = Math.max(0, low - tall) * TOO_SHORT + Math.max(0, tall - high) * TOO_TALL;
    return Object.entries(GM.data.POSITION_NEEDS[pos]).reduce((s, [key, w]) => s + w * attrs[key], 0) - normOf(pos) - off / STRETCH;
  }

  /** What playing here does to a player's rating: 0 at his own position, a little up or a lot down elsewhere. */
  function placeEffect(p, pos) {
    if (!pos || pos === p.pos) return 0;
    const attrs = GM.core.attributesFor(p);
    return Math.round(GM.core.clamp((jobScore(p, pos, attrs) - jobScore(p, p.pos, attrs)) * STRETCH - Math.abs(step(pos) - step(p.pos)) * UNFAMILIAR, -WORST_LOSS, BEST_GAIN)) || 0;
  }

  /** A player's rating at a position. */
  const ratingAt = (p, pos) => GM.core.clamp(Math.round(p.overall + placeEffect(p, pos)), 25, 99);

  /** Best alternate position a player can reasonably cover, or null if strictly one-position. */
  function secondaryPos(p) {
    if (!p || !p.pos) return null;
    if (p.pos2 && POSITIONS.includes(p.pos2) && p.pos2 !== p.pos) return p.pos2;
    if (!p.buckets) return null;
    const heightFit = pos => {
      const [low, high] = GM.data.POS_HEIGHT_RANGES[pos] || [195, 205];
      const h = p.heightCm || (low + high) / 2;
      return Math.max(0, low - h, h - high);
    };
    const alts = POSITIONS.filter(pos => pos !== p.pos)
      .map(pos => ({ pos, eff: placeEffect(p, pos), dist: Math.abs(step(pos) - step(p.pos)), hOff: heightFit(pos) }))
      .sort((a, b) => b.eff - a.eff || a.dist - b.dist || a.hOff - b.hOff);
    return alts[0] && alts[0].eff >= -12 ? alts[0].pos : null;
  }

  /** Position label formatted as MAIN|SEC (e.g. PG|SG), or just MAIN if no secondary. */
  function posLabel(p) {
    if (!p || !p.pos) return '';
    const sec = secondaryPos(p);
    return sec ? `${p.pos}|${sec}` : p.pos;
  }

  /** Accumulates season minutes played at each court slot. */
  function recordPositionMinutes(team, players, minutesById) {
    if (!team || !players || !minutesById) return;
    players.forEach(p => {
      const min = minutesById[p.id] || 0;
      if (min <= 0) return;
      const pos = placeOf(team, p);
      p.posMin = p.posMin || {};
      p.posMin[pos] = Math.round(((p.posMin[pos] || 0) + min) * 10) / 10;
    });
  }

  /** Promotes the main position a player actually plays across the season to p.pos. */
  function updateMainPositions(state, { endOfSeason = false } = {}) {
    if (!state || !state.players) return;
    state.players.forEach(p => {
      if (!p.posMin) return;
      const entries = Object.entries(p.posMin).filter(([pos, m]) => POSITIONS.includes(pos) && m > 0).sort((a, b) => b[1] - a[1]);
      if (!entries.length) return;
      const totalMin = entries.reduce((s, [, m]) => s + m, 0);
      const [topPos, topMin] = entries[0];
      const curMin = p.posMin[p.pos] || 0;
      const promote = endOfSeason
        ? (totalMin >= 150 && topPos !== p.pos && topMin > curMin)
        : (totalMin >= 360 && topPos !== p.pos && topMin >= 260 && topMin / totalMin >= 0.60);
      if (promote) {
        if (!p.bornPos) p.bornPos = p.pos;
        const oldPos = p.pos;
        p.pos = topPos;
        const second = entries.find(([pos]) => pos !== topPos);
        p.pos2 = (second && second[1] / totalMin >= 0.15) ? second[0] : oldPos;
        const team = p.teamId ? GM.core.getTeam(p.teamId) : null;
        if (team?.tactics?.spots?.[p.id] === p.pos) {
          delete team.tactics.spots[p.id];
        }
        if (p.teamId === state.userTeamId && GM.core.pushInbox) {
          GM.core.pushInbox({
            category: 'squad',
            title: `${p.name} is now a primary ${p.pos}`,
            body: `After spending most of the season at ${p.pos}, ${p.name} is now listed as ${posLabel(p)}.`,
            entityType: 'player',
            entityId: p.id
          });
        }
        return;
      }
      const second = entries.find(([pos]) => pos !== p.pos);
      if (second && second[1] >= 100 && second[1] / totalMin >= 0.20) {
        p.pos2 = second[0];
      }
    });
  }

  /** Where a player plays for his club. Only your own club moves anyone. */
  function placeOf(team, p) {
    return (team?.id === GM.core.getState().userTeamId && team.tactics.spots?.[p.id]) || p.pos;
  }

  /** What his place at the club does to a player's rating. */
  const effectFor = (team, p) => placeEffect(p, placeOf(team, p));

  const byPlace = team => (a, b) => POSITIONS.indexOf(placeOf(team, a)) - POSITIONS.indexOf(placeOf(team, b)) || a.heightCm - b.heightCm;

  /** Tonight's starters, the five who come on for them, and whoever is left. The first two run guard to center. */
  function unitsOf(team, rotation = GM.sim.selectRotation(team)) {
    const starters = GM.core.startingFive(team, rotation);
    const { five, bench } = GM.core.depthOf(team);
    const minutes = p => rotation.minutesById[p.id] || 0;
    const others = [...five, ...bench].map(r => r.p).filter(p => !p.injury && !starters.includes(p)).sort((a, b) => minutes(b) - minutes(a));
    return { starters, second: others.slice(0, 5).sort(byPlace(team)), rest: others.slice(5) };
  }

  function writeSpots(team, places) {
    const all = { ...team.tactics.spots, ...places };
    team.tactics.spots = Object.fromEntries(Object.entries(all).filter(([id, pos]) => {
      const p = GM.core.findPlayerById(id);
      return p && p.teamId === team.id && p.pos !== pos;
    }));
  }

  /** Puts a player at a position. Whoever has it in the same unit takes his place in return. */
  function setSpot(team, id, pos) {
    const { starters, second } = unitsOf(team);
    const p = GM.core.findPlayerById(id);
    const from = p && placeOf(team, p);
    if (!p || p.teamId !== team.id || from === pos || !POSITIONS.includes(pos)) return false;
    const other = [starters, second].find(u => u.includes(p))?.find(x => placeOf(team, x) === pos);
    writeSpots(team, { [id]: pos, ...(other ? { [other.id]: from } : {}) });
    return true;
  }

  /** A starter and a substitute trade places. The substitute plays where the starter did, the starter goes back to his own position. */
  function bringIn(team, starterId, subId) {
    const starter = GM.core.findPlayerById(starterId);
    const pos = starter && placeOf(team, starter);
    if (!pos || !GM.core.swapPlaces(team, starterId, subId)) return false;
    writeSpots(team, { [subId]: pos, [starterId]: starter.pos });
    return true;
  }

  Object.assign(GM.core, { POSITIONS, placeEffect, ratingAt, secondaryPos, posLabel, recordPositionMinutes, updateMainPositions, placeOf, effectFor, byPlace, unitsOf, setSpot, bringIn });
})(window.GM = window.GM || {});
