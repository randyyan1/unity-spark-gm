(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  /**
   * Who the offense is built around, and who takes the shots.
   * Left empty, the better players still take more. Once the coach sets an order,
   * that order decides usage in simulated games, the fallback match, and the coached match.
   */

  const blank = () => ({ builtAround: '', first: '', second: '' });

  function clubIds(team) {
    if (!team || !GM.core.getTeamPlayers) return new Set();
    return new Set(GM.core.getTeamPlayers(team.id, 'NBA').map(p => p.id));
  }

  function offenseOrder(team) {
    const raw = team?.tactics?.offenseOrder || {};
    const ids = clubIds(team);
    const keep = id => (id && ids.has(id) ? id : '');
    const builtAround = keep(raw.builtAround);
    const first = keep(raw.first);
    let second = keep(raw.second);
    if (second && second === first) second = '';
    return { builtAround, first, second, set: Boolean(builtAround || first || second) };
  }

  /** The player who takes the shots: the named first option, or who the team is built around. */
  function firstOption(order) {
    if (order.first) return order.first;
    if (order.builtAround && order.builtAround !== order.second) return order.builtAround;
    return '';
  }

  /** first, second, finisher, or '' when the coach has not set an order. */
  function shotRole(team, playerId) {
    const order = offenseOrder(team);
    if (!order.set || !playerId) return '';
    if (playerId === firstOption(order)) return 'first';
    if (playerId === order.second) return 'second';
    return 'finisher';
  }

  /** How far this player sits below the best scorer on the club. A chosen option who is already the best needs only a small lift. */
  function ratingGap(team, playerId) {
    const player = GM.core.findPlayerById ? GM.core.findPlayerById(playerId) : null;
    if (!player || !team) return 0;
    const best = Math.max(player.overall || 0, ...GM.core.getTeamPlayers(team.id, 'NBA').map(p => p.overall || 0));
    return Math.max(0, best - (player.overall || 0));
  }

  /** A player's build still decides how he scores and who sets up the shots. */
  function buildLean(playerId) {
    const player = GM.core.findPlayerById ? GM.core.findPlayerById(playerId) : null;
    if (!player) return { pts: 1, ast: 1 };
    const family = GM.core.archetypeFamily ? GM.core.archetypeFamily(player.archetype) : '';
    const a = GM.core.attributesFor ? GM.core.attributesFor(player) : {};
    const passing = ((a.pass || 70) + (a.vision || 70)) / 2;
    const pts = family === 'Shot Creator' ? 1.05
      : family === '3&D Wing' ? 1.02
      : family === 'Floor General' ? 0.95
      : family === 'Two-Way Anchor' ? 0.97
      : 1;
    const astBase = family === 'Floor General' ? 1.42
      : family === 'Shot Creator' ? 1.08
      : family === '3&D Wing' ? 0.98
      : family === 'Rim Runner' ? 0.94
      : family === 'Two-Way Anchor' ? 0.9
      : 1;
    const passLift = 1 + (GM.core.clamp ? GM.core.clamp((passing - 78) * 0.011, -0.1, 0.18) : 0);
    return { pts, ast: astBase * passLift };
  }

  /**
   * How much of the scoring and the passing runs through this player.
   * An order the coach set puts the first and second options in front.
   * Everyone else still scores from his minutes, his build and the tactics.
   * Assists follow the passer, so a third or fourth option can still set up the offense.
   * With no order, the Primary Creator / Secondary / Play Finisher directives still lean the split.
   */
  function usageLean(team, playerId) {
    const dir = team?.tactics?.playerInstructions?.[playerId] || {};
    const role = shotRole(team, playerId);
    const order = offenseOrder(team);
    const volume = dir.shotVolume === 'green_light' ? 1.08 : dir.shotVolume === 'selective' ? 0.9 : 1;
    const build = buildLean(playerId);
    const gap = ratingGap(team, playerId);
    if (role === 'first') {
      // A lesser player named first still leads. A star named first leads without taking everyone else's shots.
      return { pts: (1.08 + gap * 0.18) * volume * Math.max(1, build.pts), ast: build.ast };
    }
    if (role === 'second') return { pts: (1.12 + gap * 0.03) * volume * build.pts, ast: build.ast };
    if (role === 'finisher') {
      const hub = playerId === order.builtAround;
      return { pts: (hub ? 1.04 : 1) * volume * build.pts, ast: build.ast * (hub ? 1.08 : 1) };
    }
    const ptsDir = dir.shotVolume === 'green_light' ? 1.34 : dir.shotVolume === 'selective' ? 0.74 : 1;
    const playPts = dir.playmaking === 'creator' ? 1.3 : dir.playmaking === 'finisher' ? 0.84 : 1;
    const ast = dir.playmaking === 'creator' ? 1.42 : dir.playmaking === 'finisher' ? 0.7 : 1;
    return { pts: ptsDir * playPts, ast };
  }

  function instructionOf(team, playerId) {
    team.tactics.playerInstructions = team.tactics.playerInstructions || {};
    team.tactics.playerInstructions[playerId] = team.tactics.playerInstructions[playerId] || {};
    return team.tactics.playerInstructions[playerId];
  }

  /** Keep the first and second options in line with the order. Everyone else keeps his own role. */
  function syncDirectives(team) {
    const order = offenseOrder(team);
    if (!order.set) return;
    const first = firstOption(order);
    if (first) {
      const d = instructionOf(team, first);
      d.playmaking = 'creator';
      d.shotVolume = 'green_light';
    }
    if (order.builtAround && order.builtAround !== first && order.builtAround !== order.second) {
      instructionOf(team, order.builtAround).playmaking = 'creator';
    }
    if (order.second) {
      const d = instructionOf(team, order.second);
      d.playmaking = 'balanced';
      if (d.shotVolume === 'green_light') d.shotVolume = 'balanced';
    }
  }

  function ensureOrder(team) {
    if (!team) return blank();
    team.tactics = team.tactics || {};
    const cur = team.tactics.offenseOrder;
    team.tactics.offenseOrder = {
      builtAround: cur?.builtAround || '',
      first: cur?.first || '',
      second: cur?.second || ''
    };
    return team.tactics.offenseOrder;
  }

  /**
   * Set one place in the order. `field` is builtAround, first or second.
   * An empty id clears that place. Choosing who the team is built around
   * also makes them the first option until the coach names someone else.
   */
  function setOffenseOrder(team, field, playerId) {
    if (!team || !['builtAround', 'first', 'second'].includes(field)) return offenseOrder(team);
    const order = ensureOrder(team);
    const ids = clubIds(team);
    const id = playerId && ids.has(playerId) ? playerId : '';
    const hadFirst = Boolean(order.first);
    order[field] = id;
    if (field === 'builtAround' && id && !hadFirst) order.first = id;
    if (field === 'first' && id && !order.builtAround) order.builtAround = id;
    if (order.first && order.first === order.second) {
      if (field === 'second') order.first = '';
      else order.second = '';
    }
    if (!order.builtAround && !order.first && !order.second) {
      team.tactics.offenseOrder = blank();
      return offenseOrder(team);
    }
    syncDirectives(team);
    return offenseOrder(team);
  }

  /** A directive change moves the same order, so the two screens cannot disagree. */
  function orderFromDirective(team, playerId, key, val) {
    if (!team || !playerId) return;
    const order = ensureOrder(team);
    if (key === 'playmaking' && val === 'creator') {
      if (order.first && order.first !== playerId && !order.second) order.second = order.first;
      order.first = playerId;
      if (!order.builtAround) order.builtAround = playerId;
      if (order.second === playerId) order.second = '';
    } else if (key === 'playmaking' && val === 'balanced') {
      if (order.first === playerId || (!order.first && order.builtAround === playerId)) order.first = '';
      order.second = playerId;
    } else if (key === 'playmaking' && val === 'finisher') {
      if (order.first === playerId || (!order.first && order.builtAround === playerId)) order.first = '';
      if (order.second === playerId) order.second = '';
    } else if (key === 'shotVolume' && val === 'green_light' && !firstOption(offenseOrder(team))) {
      order.first = playerId;
      if (!order.builtAround) order.builtAround = playerId;
    }
    if (order.first && order.first === order.second) order.second = '';
    if (offenseOrder(team).set) syncDirectives(team);
  }

  Object.assign(GM.core, { offenseOrder, shotRole, usageLean, setOffenseOrder, orderFromDirective, ensureOffenseOrder: ensureOrder, firstOption });
})(window.GM = window.GM || {});
