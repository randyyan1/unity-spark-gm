'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('./loadGame');
const loadUi = require('./loadUi');

function roster(GM) {
  const team = GM.core.getUserTeam();
  const rotation = GM.sim.selectRotation(team);
  const players = rotation.players
    .filter(p => (rotation.minutesById[p.id] || 0) >= 18)
    .slice()
    .sort((a, b) => b.overall - a.overall);
  return { team, players, best: players[0], other: players[players.length - 1] };
}

function ratesOver(GM, team, ids, games = 36) {
  const rotation = GM.sim.selectRotation(team);
  const totals = Object.fromEntries(ids.map(id => [id, { pts: 0, min: 0 }]));
  for (let i = 0; i < games; i++) {
    const lines = GM.sim.simBoxScore(rotation, 112);
    ids.forEach(id => {
      totals[id].pts += lines[id]?.pts || 0;
      totals[id].min += lines[id]?.min || 0;
    });
  }
  return Object.fromEntries(ids.map(id => [id, totals[id].pts / Math.max(1, totals[id].min)]));
}

test('with no order, the better player still scores more', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best, other } = roster(GM);
  assert.equal(GM.core.offenseOrder(team).set, false);
  const rates = ratesOver(GM, team, [best.id, other.id]);
  assert.ok(rates[best.id] > rates[other.id], `${best.name} ${rates[best.id]} vs ${other.name} ${rates[other.id]}`);
});

test('the coach can build around a lesser player and give him the shots', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best, other } = roster(GM);
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  const order = GM.core.offenseOrder(team);
  assert.equal(order.builtAround, other.id);
  assert.equal(order.first, other.id);
  assert.equal(team.tactics.playerInstructions[other.id].playmaking, 'creator');
  assert.notEqual(team.tactics.playerInstructions[best.id]?.playmaking, 'creator');
  const rates = ratesOver(GM, team, [best.id, other.id]);
  assert.ok(rates[other.id] > rates[best.id], `${other.name} ${rates[other.id]} should score faster than ${best.name} ${rates[best.id]}`);
});

test('a second option scores more than a finisher of similar standing', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, players, best } = roster(GM);
  GM.core.setOffenseOrder(team, 'builtAround', best.id);
  // Both men get both jobs, so it is the job that is measured and not who is the better scorer.
  let asSecond = 0;
  let asFinisher = 0;
  [[players[1], players[2]], [players[2], players[1]]].forEach(([second, finisher]) => {
    GM.core.setOffenseOrder(team, 'second', second.id);
    assert.equal(GM.core.shotRole(team, second.id), 'second');
    assert.equal(GM.core.shotRole(team, finisher.id), 'finisher');
    const rates = ratesOver(GM, team, [second.id, finisher.id], 48);
    asSecond += rates[second.id];
    asFinisher += rates[finisher.id];
  });
  assert.ok(asSecond > asFinisher, `second option ${asSecond} vs finisher ${asFinisher}`);
});

test('Primary Creator becomes the first option', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, other } = roster(GM);
  team.tactics.playerInstructions = { [other.id]: { playmaking: 'creator' } };
  GM.core.orderFromDirective(team, other.id, 'playmaking', 'creator');
  assert.equal(GM.core.offenseOrder(team).first, other.id);
  assert.equal(GM.core.shotRole(team, other.id), 'first');
});

test('a coached fallback game gives the chosen option more shots', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, best } = roster(GM);
  const starters = GM.core.startingFive(team, GM.sim.selectRotation(team)).slice().sort((a, b) => a.overall - b.overall);
  const other = starters[0].id === best.id ? starters[1] : starters[0];
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  let chosen = 0;
  let star = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const match = GM.match.createMatch({ homeId: team.id, awayId: team.id === 'BOS' ? 'LAL' : 'BOS', userTeamId: team.id, seed });
    match.simToEnd();
    chosen += match.box[other.id]?.fga || 0;
    star += match.box[best.id]?.fga || 0;
  }
  assert.ok(chosen > star, `chosen ${other.name} ${chosen} shots, best player ${best.name} ${star}`);
});

test('the match spec carries the coach\'s shot order', () => {
  const GM = loadGame();
  GM.core.resetState();
  const { team, other } = roster(GM);
  GM.core.setOffenseOrder(team, 'builtAround', other.id);
  const spec = GM.match.createSpec({ homeId: team.id, awayId: team.id === 'BOS' ? 'LAL' : 'BOS', userTeamId: team.id, seed: 3 });
  const side = spec.teams.find(t => t.id === team.id);
  assert.equal(side.tactics.offenseOrder.first, other.id);
  assert.equal(side.tactics.offenseOrder.builtAround, other.id);
  assert.equal(side.tactics.offenseOrder.set, true);
  const chosen = side.players.find(p => p.id === other.id);
  const best = Math.max(...GM.core.getTeamPlayers(team.id, 'NBA').map(p => p.overall || 0));
  assert.ok(chosen.overall >= Math.min(99, best + 2), `chosen match overall ${chosen.overall} should lead the club's best ${best}`);
  assert.equal(GM.core.findPlayerById(other.id).overall, other.overall);
});

function averages(GM, team, games, score) {
  const rotation = GM.sim.selectRotation(team);
  const totals = Object.fromEntries(rotation.players.map(p => [p.id, { pts: 0, ast: 0 }]));
  for (let i = 0; i < games; i++) {
    const lines = GM.sim.simBoxScore(rotation, score);
    rotation.players.forEach(p => {
      totals[p.id].pts += lines[p.id]?.pts || 0;
      totals[p.id].ast += lines[p.id]?.ast || 0;
    });
  }
  return Object.fromEntries(rotation.players.map(p => [p.id, { pts: totals[p.id].pts / games, ast: totals[p.id].ast / games }]));
}

test('third and fourth options and the bench still score once an order is set', () => {
  const GM = loadGame();
  GM.core.resetState();
  const team = GM.core.getUserTeam();
  const rotation = GM.sim.selectRotation(team);
  const starters = GM.core.startingFive(team, rotation).slice().sort((a, b) => b.overall - a.overall);
  const bench = rotation.players
    .filter(p => !starters.some(s => s.id === p.id) && (rotation.minutesById[p.id] || 0) >= 18)
    .sort((a, b) => b.overall - a.overall)[0];
  const open = averages(GM, team, 48, 112);
  GM.core.setOffenseOrder(team, 'builtAround', starters[0].id);
  GM.core.setOffenseOrder(team, 'second', starters[1].id);
  const ordered = averages(GM, team, 64, 112);
  const third = starters[2];
  const fourth = starters[3];
  assert.ok(ordered[starters[0].id].pts > ordered[third.id].pts, `${starters[0].name} should still lead ${third.name}`);
  assert.ok(ordered[starters[1].id].pts > ordered[fourth.id].pts * 0.92, `${starters[1].name} ${ordered[starters[1].id].pts} vs ${fourth.name} ${ordered[fourth.id].pts}`);
  assert.ok(ordered[third.id].pts > open[third.id].pts * 0.72, `${third.name} fell from ${open[third.id].pts} to ${ordered[third.id].pts}`);
  assert.ok(ordered[fourth.id].pts > open[fourth.id].pts * 0.72, `${fourth.name} fell from ${open[fourth.id].pts} to ${ordered[fourth.id].pts}`);
  if (bench) {
    assert.ok(ordered[bench.id].pts > open[bench.id].pts * 0.7, `${bench.name} fell from ${open[bench.id].pts} to ${ordered[bench.id].pts}`);
    assert.ok(ordered[bench.id].pts >= 4, `${bench.name} averaged only ${ordered[bench.id].pts}`);
  }
  const openOver = rotation.players.filter(p => open[p.id].pts >= 15);
  const orderedOver = rotation.players.filter(p => ordered[p.id].pts >= 15);
  if (openOver.length >= 3) {
    const outsider = rotation.players
      .filter(p => p.id !== starters[0].id && p.id !== starters[1].id)
      .sort((a, b) => ordered[b.id].pts - ordered[a.id].pts)[0];
    assert.ok(orderedOver.length >= 3 || (outsider && ordered[outsider.id].pts >= 14.2), `only ${orderedOver.length} players averaged 15 after the order: ${orderedOver.map(p => p.name).join(', ')}`);
    assert.ok(outsider && ordered[outsider.id].pts >= Math.min(15, open[outsider.id].pts * 0.82), `${outsider?.name} fell from ${open[outsider?.id]?.pts} to ${ordered[outsider?.id]?.pts}`);
  }
});

test('a playmaker who is not a top scoring option can still set up the offense', () => {
  const GM = loadGame();
  GM.core.resetState();
  const teams = GM.core.getState().teams;
  const passing = p => {
    const a = GM.core.attributesFor(p);
    return (a.pass || 0) + (a.vision || 0);
  };
  const found = teams.map(team => {
    const rotation = GM.sim.selectRotation(team);
    const starters = GM.core.startingFive(team, rotation);
    const ranked = starters.slice().sort((a, b) => b.overall - a.overall);
    const passer = rotation.players.slice().sort((a, b) => passing(b) - passing(a))[0];
    if (!passer || passer.id === ranked[0].id || passer.id === ranked[1].id) return null;
    if (passing(passer) < passing(ranked[0]) + 6) return null;
    return { team, ranked, passer };
  }).find(Boolean);
  assert.ok(found, 'expected a club whose best passer is not the first or second option');
  const { team, ranked, passer } = found;
  GM.core.setOffenseOrder(team, 'builtAround', ranked[0].id);
  GM.core.setOffenseOrder(team, 'second', ranked[1].id);
  assert.notEqual(GM.core.shotRole(team, passer.id), 'first');
  assert.notEqual(GM.core.shotRole(team, passer.id), 'second');
  const lines = averages(GM, team, 72, 112);
  const lead = ranked[0];
  assert.ok(lines[passer.id].ast > lines[lead.id].ast, `${passer.name} ${lines[passer.id].ast} ast should set up more than ${lead.name} ${lines[lead.id].ast}`);
  assert.ok(lines[lead.id].pts > lines[passer.id].pts, `${lead.name} should still take more of the shots than ${passer.name}`);
});

test('pace, who shoots, and a scoring five can put every starter over 20', () => {
  const GM = loadGame();
  GM.core.resetState();
  const clubs = GM.core.getState().teams.map(club => {
    const rotation = GM.sim.selectRotation(club);
    const starters = GM.core.startingFive(club, rotation);
    const floor = Math.min(...starters.map(p => {
      const a = GM.core.attributesFor(p);
      return GM.core.avg([a.three, a.mid, a.close, a.layup, a.dunk].sort((x, y) => y - x).slice(0, 3));
    }));
    return { club, starters, floor };
  }).sort((a, b) => b.floor - a.floor);
  let cleared = null;
  const tried = [];
  clubs.forEach(({ club, starters }) => {
    const ranked = starters.slice().sort((a, b) => b.overall - a.overall);
    club.tactics.pace = 110;
    club.tactics.offense = '5-Out Pace';
    club.tactics.habits = { ...(club.tactics.habits || {}), star: -1, ball: 1 };
    GM.core.setOffenseOrder(club, 'builtAround', ranked[0].id);
    GM.core.setOffenseOrder(club, 'second', ranked[1].id);
    const lines = averages(GM, club, 40, 136);
    const row = `${club.id} ${starters.map(p => lines[p.id].pts.toFixed(1)).join(', ')}`;
    tried.push(row);
    if (!cleared && starters.every(p => lines[p.id].pts >= 20)) cleared = row;
  });
  assert.ok(cleared, `no scoring five cleared 20: ${tried.join(' | ')}`);
});

test('the game plan screen lets the coach choose who the offense runs through', () => {
  const GM = loadUi();
  GM.core.resetState();
  GM.actions.setNav('tactics');
  const text = GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ');
  assert.match(text, /Who we play through/);
  assert.match(text, /Built around/);
  assert.match(text, /Takes the shots/);
  const { other } = roster(GM);
  GM.actions.setOffenseOrder('builtAround', other.id);
  const after = GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ');
  assert.match(after, new RegExp(other.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(after, /still scores and sets up plays/);
  assert.equal(GM.core.offenseOrder(GM.core.getUserTeam()).first, other.id);
});
