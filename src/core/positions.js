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
        const usual = key => kinds.reduce((s, [name, share]) => s + GM.core.easeTop(TYPICAL + ATTRIBUTES[key].tilt * step(at) + (ARCHETYPE_SHAPE[name][key] || 0)) * share / 100, 0);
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

  Object.assign(GM.core, { POSITIONS, placeEffect, ratingAt, placeOf, effectFor, byPlace, unitsOf, setSpot, bringIn });
})(window.GM = window.GM || {});
