(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // Who starts, who comes off the bench and for how long.
  // `tactics.rotation` holds the squad in order with everyone's minutes, `tactics.starters` the five the user chose.
  // Without a choice the five with the most minutes start, which is how every other club does it.

  const GAME = 240;
  const MOST = 42;
  const LEAST_FOR_A_STARTER = 4;
  const BIGS = ['PF', 'C'];
  const SUGGESTED = [32, 32, 32, 32, 32, 20, 20, 20, 20];
  const STAFF_MINUTES = [34, 33, 32, 31, 30, 24, 22, 18, 16];

  /** Default minutes for a fit player at this place in the depth chart, before the total is brought to 240. */
  const suggestedAt = i => SUGGESTED[i] || 0;

  /** Minutes the staff give a fit player at this place in their ranking. */
  const staffMinutesAt = i => STAFF_MINUTES[i] || 0;

  /** Minutes the rotation screen shows for this club, keyed by player id. */
  function minutesOf(team) {
    const depth = depthOf(team);
    return Object.fromEntries([...depth.five, ...depth.bench].map(r => [r.p.id, r.minutes]));
  }

  /** Brings minutes to 240 in proportion, with nobody above 42 unless the squad is too small. Those in `fixed` keep theirs. */
  function shareOut(minutes, fixed = []) {
    const out = { ...minutes };
    const free = Object.keys(out).filter(id => out[id] > 0 && !fixed.includes(id));
    const total = () => Object.values(out).reduce((s, m) => s + m, 0);
    if (!free.length || total() === GAME) return out;
    const top = Math.max(MOST, Math.min(48, Math.ceil((GAME - fixed.reduce((s, id) => s + (out[id] || 0), 0)) / free.length)));
    for (let pass = 0; pass < 8; pass++) {
      const open = free.filter(id => out[id] < top || total() > GAME);
      const mine = open.reduce((s, id) => s + out[id], 0);
      if (!mine) break;
      const scale = (mine + GAME - total()) / mine;
      open.forEach(id => { out[id] = Math.min(top, Math.max(1, out[id] * scale)); });
    }
    free.forEach(id => { out[id] = Math.round(out[id]); });
    // Rounding leaves a minute or two over. The longest shifts take it up.
    free.sort((a, b) => out[b] - out[a]);
    for (let i = 0, left = GAME - total(); left && i < 200; i++) {
      const id = free[i % free.length];
      const step = Math.sign(left);
      if (out[id] + step > top || out[id] + step < 1) continue;
      out[id] += step;
      left -= step;
    }
    return out;
  }

  /** The whole squad as { p, minutes }, injured players included: the starters guard to center, then the bench in order. */
  function depthOf(team) {
    const squad = GM.core.getTeamPlayers(team.id, 'NBA');
    const saved = (team.tactics.rotation || []).filter(r => squad.some(p => p.id === r.playerId));
    const chosen = (team.tactics.starters || []).filter(id => squad.some(p => p.id === id));
    let rows;
    if (saved.length) {
      rows = saved.map(r => ({ p: squad.find(p => p.id === r.playerId), minutes: Math.max(0, Number(r.minutes) || 0) }));
      squad.filter(p => !saved.some(r => r.playerId === p.id)).sort((a, b) => b.overall - a.overall).forEach(p => rows.push({ p, minutes: 0 }));
      if (rows.reduce((s, r) => s + r.minutes, 0) > GAME) {
        const capped = shareOut(Object.fromEntries(rows.map(r => [r.p.id, r.minutes])));
        rows.forEach(r => { r.minutes = capped[r.p.id] || 0; });
      }
    } else {
      const fit = [...squad].filter(p => !p.injury).sort((a, b) => b.targetMpg - a.targetMpg || b.overall - a.overall);
      const hurt = [...squad].filter(p => p.injury).sort((a, b) => b.overall - a.overall);
      const shared = shareOut(Object.fromEntries(fit.map((p, i) => [p.id, suggestedAt(i)])));
      rows = [...fit.map(p => ({ p, minutes: shared[p.id] || 0 })), ...hurt.map(p => ({ p, minutes: 0 }))];
    }
    const most = [...rows].sort((a, b) => b.minutes - a.minutes || b.p.overall - a.p.overall);
    // Once the user has chosen, the bench keeps its order, so nobody jumps about while minutes change.
    if (!chosen.length) rows = most;
    const five = [...chosen, ...most.map(r => r.p.id).filter(id => !chosen.includes(id))].slice(0, 5);
    const inOrder = GM.core.byPlace(team);
    return {
      five: rows.filter(r => five.includes(r.p.id)).sort((a, b) => inOrder(a.p, b.p)),
      bench: rows.filter(r => !five.includes(r.p.id))
    };
  }

  /** The five who start tonight, guard to center. Someone in the same place steps in for a starter who is out. */
  function startingFive(team, { players, minutesById }) {
    const rest = [...players].sort((a, b) => (minutesById[b.id] || 0) - (minutesById[a.id] || 0) || b.overall - a.overall);
    const chosen = team.tactics.starters?.length ? depthOf(team).five.map(r => r.p) : [];
    const at = p => GM.core.placeOf(team, p);
    const take = p => rest.splice(rest.indexOf(p), 1)[0];
    const five = chosen.filter(p => rest.includes(p)).map(take);
    chosen.filter(p => !five.includes(p)).forEach(out => {
      const next = rest.find(p => at(p) === at(out)) || rest.find(p => BIGS.includes(at(p)) === BIGS.includes(at(out))) || rest[0];
      if (next) five.push(take(next));
    });
    return [...five, ...rest].slice(0, 5).sort(GM.core.byPlace(team));
  }

  /** Writes a depth back to the club and tells the players what to expect. */
  function saveDepth(team, { five, bench }) {
    team.tactics.starters = five.map(r => r.p.id);
    team.tactics.rotation = [...five, ...bench].map(({ p, minutes }) => {
      p.targetMpg = minutes;
      return { playerId: p.id, minutes };
    });
  }

  /** Two players trade places: starting spot, place on the bench and minutes. */
  function swapPlaces(team, a, b) {
    const depth = depthOf(team);
    const rows = [...depth.five, ...depth.bench];
    const [x, y] = [a, b].map(id => rows.find(r => r.p.id === id));
    if (!x || !y || x === y) return false;
    [x.p, y.p] = [y.p, x.p];
    saveDepth(team, depth);
    return true;
  }

  /** Sets one player's minutes and leaves everybody else's alone. */
  function setMinutes(team, id, minutes) {
    const depth = depthOf(team);
    const rows = [...depth.five, ...depth.bench];
    const row = rows.find(r => r.p.id === id);
    if (!row || !Number.isFinite(minutes)) return false;
    const others = rows.reduce((s, r) => s + (r === row ? 0 : r.minutes), 0);
    const top = row.p.injury ? 0 : Math.max(0, Math.min(MOST, GAME - others));
    const low = Math.min(top, depth.five.includes(row) ? LEAST_FOR_A_STARTER : 0);
    const next = GM.core.clamp(Math.round(minutes), low, top);
    if (next === row.minutes) return false;
    row.minutes = next;
    saveDepth(team, depth);
    return true;
  }

  /** Brings the whole rotation to 240, in proportion to what everyone has now. */
  function evenOut(team) {
    const depth = depthOf(team);
    const rows = [...depth.five, ...depth.bench];
    const shared = shareOut(Object.fromEntries(rows.map(r => [r.p.id, r.minutes])));
    rows.forEach(r => { r.minutes = shared[r.p.id]; });
    saveDepth(team, depth);
  }

  /** All positions a player is allowed to cover in auto-subs (natural + secondary by default, customizable). */
  function eligiblePositions(p) {
    if (!p) return ['PG'];
    const order = GM.core.POSITIONS || ['PG', 'SG', 'SF', 'PF', 'C'];
    if (Array.isArray(p.eligiblePos) && p.eligiblePos.length) {
      return order.filter(pos => p.eligiblePos.includes(pos));
    }
    const base = [p.pos, p.pos2].filter(Boolean);
    return order.filter(pos => base.includes(pos));
  }

  /** Toggles whether a player can fill a position during non-1-for-1 auto-subs (always keeps at least 1). */
  function toggleEligiblePos(team, id, pos) {
    const p = GM.core.findPlayerById(id);
    if (!p || !(GM.core.POSITIONS || ['PG', 'SG', 'SF', 'PF', 'C']).includes(pos)) return false;
    const cur = eligiblePositions(p);
    const has = cur.includes(pos);
    if (has && cur.length <= 1) return false;
    p.eligiblePos = has ? cur.filter(x => x !== pos) : [...cur, pos];
    return true;
  }

  Object.assign(GM.core, { GAME_MINUTES: GAME, SUGGESTED_MINUTES: SUGGESTED, STAFF_MINUTES, suggestedAt, staffMinutesAt, minutesOf, shareOut, depthOf, startingFive, saveDepth, swapPlaces, setMinutes, evenOut, eligiblePositions, toggleEligiblePos });
})(window.GM = window.GM || {});
