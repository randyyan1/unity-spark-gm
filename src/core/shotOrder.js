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

  /**
   * How much of the scoring and the passing runs through this player.
   * An order the coach set outweighs the rating gap. With no order, the
   * Primary Creator / Secondary / Play Finisher directives still lean the split.
   */
  function usageLean(team, playerId) {
    const dir = team?.tactics?.playerInstructions?.[playerId] || {};
    const role = shotRole(team, playerId);
    const order = offenseOrder(team);
    const volume = dir.shotVolume === 'green_light' ? 1.08 : dir.shotVolume === 'selective' ? 0.9 : 1;
    if (role === 'first') {
      const creates = !order.builtAround || playerId === order.builtAround;
      return { pts: 2.45 * volume, ast: creates ? 1.75 : 1.2 };
    }
    if (role === 'second') return { pts: 1.32 * volume, ast: playerId === order.builtAround ? 1.45 : 1.15 };
    if (role === 'finisher') {
      return { pts: 0.58 * volume, ast: playerId === order.builtAround ? 1.35 : 0.68 };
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

  /** Keep Primary Creator, Secondary and Play Finisher in line with the order. */
  function syncDirectives(team) {
    const order = offenseOrder(team);
    if (!order.set) return;
    clubIds(team).forEach(id => {
      const d = instructionOf(team, id);
      const first = firstOption(order);
      if (id === first) {
        d.playmaking = 'creator';
        d.shotVolume = 'green_light';
      } else if (id === order.builtAround && id !== order.second) {
        d.playmaking = 'creator';
      } else if (id === order.second) {
        d.playmaking = 'balanced';
        if (d.shotVolume === 'green_light') d.shotVolume = 'balanced';
      } else {
        d.playmaking = 'finisher';
        if (d.shotVolume === 'green_light') d.shotVolume = 'selective';
      }
    });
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
