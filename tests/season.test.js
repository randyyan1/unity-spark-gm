'use strict';

// A season as the user lives it: schedule, box scores, the G League, the playoffs, the summer and the money.

const test = require('node:test');
const assert = require('node:assert');
const loadGame = require('./loadGame');

const sum = (list, pick) => list.reduce((n, x) => n + pick(x), 0);

function playTo(GM, phase) {
  const state = GM.core.getState();
  for (let day = 0; day < 400 && state.phaseIndex < phase; day++) {
    state.job = { ...state.job, status: 'employed', firedDay: null };
    GM.core.getUserTeam().ownerPatience = 70;
    GM.sim.advanceDay();
  }
  assert.equal(state.phaseIndex, phase);
  return state;
}

test('every club plays 82 games, half of them at home, without long runs in one building', () => {
  const GM = loadGame();
  const { schedule, teams } = GM.core.getState();
  teams.forEach(t => {
    const homes = schedule.map(r => r.games.find(g => g.homeId === t.id || g.awayId === t.id)).map(g => g.homeId === t.id);
    assert.equal(homes.length, 82);
    assert.equal(homes.filter(Boolean).length, 41, `${t.id} home games`);
    const longest = homes.reduce((s, h) => ({ last: h, run: h === s.last ? s.run + 1 : 1, best: Math.max(s.best, h === s.last ? s.run + 1 : 1) }), { last: null, run: 0, best: 0 }).best;
    assert.ok(longest <= 5, `${t.id} has ${longest} in a row in one building`);
  });
});

test('box scores add up to the final score', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [home, away] = state.teams;
  for (let i = 0; i < 20; i++) {
    const before = Object.fromEntries(state.players.map(p => [p.id, p.pts || 0]));
    const res = GM.sim.playGame(home.id, away.id);
    const scored = team => sum(state.players.filter(p => p.teamId === team.id && p.league === 'NBA'), p => (p.pts || 0) - before[p.id]);
    assert.equal(scored(home), res.hScore);
    assert.equal(scored(away), res.aScore);
  }
});

test('G League stats stay out of the NBA line', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const kid = state.players.find(p => p.teamId === state.userTeamId && p.league === 'GLEAGUE');
  for (let i = 0; i < 12; i++) GM.sim.advanceDay();
  assert.equal(kid.gp || 0, 0);
  assert.ok(kid.farm.gp > 0 && GM.sim.perGame(kid).pts > 0);
});

test('the playoffs keep a full bracket, and the better seed hosts games 1, 2, 5 and 7', () => {
  const GM = loadGame();
  const state = playTo(GM, 6);
  const po = state.playoffs;
  const [playIn, ...rounds] = [...po.past.map(r => r.series), po.series];
  assert.equal(playIn.length, 6);
  assert.deepEqual(rounds.map(r => r.length), [8, 4, 2, 1]);
  rounds.flat().forEach(s => {
    if (s.conf) assert.ok(po.seedNo[s.a] < po.seedNo[s.b]);
    else assert.ok(po.seeds.indexOf(s.a) < po.seeds.indexOf(s.b));
    assert.equal(s.games.length, s.aw + s.bw);
    assert.equal(Math.max(s.aw, s.bw), 4);
    s.games.forEach((g, i) => assert.equal(g.homeId, [0, 1, 4, 6].includes(i) ? s.a : s.b));
  });
  assert.equal(po.champion, po.series[0].winner);
  const mine = [...playIn, ...rounds.flat()].filter(s => [s.a, s.b].includes(state.userTeamId));
  assert.equal(GM.sim.userPlayoffGames(state).length, sum(mine, s => s.games.length));
});

test('a GM who is dismissed on the last day still sees the playoffs start', () => {
  const GM = loadGame();
  const state = playTo(GM, 3);
  while (state.gamesPlayed < 81) GM.sim.advanceDay();
  // The board loses patience between the last game and the playoff draw.
  // This stands in for the press step, whose answers could win some patience back.
  GM.interviews.maybeInvite = () => { GM.core.getUserTeam().ownerPatience = 1; };
  for (let day = 0; day < 10 && state.phaseIndex === 3; day++) GM.sim.advanceDay();
  assert.equal(state.job.status, 'fired');
  assert.equal(state.phaseIndex, 4);
  assert.equal(state.playoffs.name, 'Play-in');
});

test('the draft and the summer tournaments belong to the year the season ends in', () => {
  const GM = loadGame();
  const state = playTo(GM, 6);
  assert.equal(GM.core.seasonName(), `${state.year - 1}-${String(state.year % 100)}`);
  const open = GM.sim.tournamentsFor(state).filter(t => t.open);
  assert.ok(open.length && open.every(t => t.year === state.year));
  const result = GM.sim.simulateFIBATournament(open[0].id);
  assert.equal(result.status, 'simulated');
  assert.equal(GM.sim.simulateFIBATournament(open[0].id).status, 'already_completed');
});

test('promises can only be made while there is time to keep them', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const [first] = GM.sim.openTeamPromises(state);
  assert.ok(GM.sim.makeTeamPromise(first.id).ok);
  assert.ok(!GM.sim.openTeamPromises(state).some(d => d.id === first.id));
  playTo(GM, 6);
  GM.sim.advanceDay();
  assert.ok(state.promises.every(p => p.status !== 'Active' || p.current >= 0));
});

test('owners cover losses and take a share of large profits', () => {
  const GM = loadGame();
  const state = playTo(GM, 6);
  const [poor, rich] = state.teams.filter(t => t.id !== state.userTeamId);
  poor.finances.cash = -20;
  rich.finances.cash = 300;
  while (state.phaseIndex === 6) GM.sim.advanceDay();
  assert.ok(poor.finances.cash >= 12 && poor.finances.cash < 60, `poor has ${poor.finances.cash}`);
  assert.ok(rich.finances.cash < 200, `rich has ${rich.finances.cash}`);
});

test('a pick from a draft held in this career belongs to one player only', () => {
  const GM = loadGame();
  const state = playTo(GM, 6);
  GM.sim.advanceDay();
  const spares = Array.from({ length: 12 }, () => GM.core.createPlayer({ teamId: null, league: 'FA', age: 21, baseOvr: 74 }));
  state.players.push(...spares);
  GM.sim.ensureOrigins(state);
  const held = state.draftHistory.map(c => c.year);
  assert.ok(held.length);
  assert.ok(spares.every(p => !held.includes(p.draft.year) || p.draft.no === null));
  assert.ok(state.players.filter(p => p.draft.year === state.year - 1 && p.draft.no).length <= 60);
});

test('players who start the game were each drafted with their own pick, before they joined their club', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const picks = state.players.filter(p => p.draft.no).map(p => `${p.draft.year}:${p.draft.no}`);
  assert.equal(new Set(picks).size, picks.length);
  assert.ok(state.players.every(p => p.joinedSeason == null || state.year - state.season + p.joinedSeason > p.draft.year));
});

test('the player of a coached game did a lot, and usually won', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  GM.sim.fillRosters(state, { includeUser: true });
  const [home, away] = state.teams;
  let winners = 0;
  for (let i = 0; i < 20; i++) {
    const m = GM.match.createMatch({ homeId: home.id, awayId: away.id, userTeamId: null });
    m.simToEnd();
    const best = m.playerOfTheGame();
    assert.ok(m.box[best].min >= 15, `only ${m.box[best].min} minutes`);
    assert.ok(m.toResult().summary.includes(m.sideOf(best).players[best].name));
    if (m.margin(m.sides.indexOf(m.sideOf(best))) > 0) winners += 1;
  }
  assert.ok(winners >= 11, `${winners} of 20`);
});

test('a new career is still the same league after closing the game before the first action', () => {
  const GM = loadGame();
  const names = () => GM.core.getState().players.map(p => p.name).join();
  const before = names();
  GM.core.setState(null);
  assert.equal(names(), before);
});

test('a player hurt on the day of a coached game still gets that game in their averages', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  const m = GM.match.createMatch({ ...GM.sim.nextUserMatch(state), userTeamId: state.userTeamId });
  m.simToEnd();
  const live = m.toResult();
  const [id, line] = Object.entries(live.box).filter(([, l]) => l.teamId === state.userTeamId).sort((a, b) => b[1].pts - a[1].pts)[0];
  const star = GM.core.findPlayerById(id);
  star.injury = { name: 'Ankle Sprain', daysLeft: 6, capHit: 4 };
  GM.sim.advanceDay({ liveMatch: live });
  assert.equal(star.gp, 1);
  assert.equal(star.minTotal, Math.round(line.min));
  assert.equal(GM.sim.perGame(star).pts, line.pts);
});

test('the next opponent can be scouted in the playoffs too', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  for (let day = 0; day < 400 && !(state.phaseIndex === 5 && GM.sim.nextUserMatch(state)) && state.phaseIndex < 6; day++) {
    // The best squad in the league, so the user's club gets there.
    GM.core.getTeamPlayers(state.userTeamId, 'NBA').forEach(p => { p.overall = 95; });
    state.job = { status: 'employed' };
    GM.sim.advanceDay();
  }
  const next = GM.sim.nextUserMatch(state);
  assert(next.isPlayoff);
  const report = GM.sim.opponentReport(state);
  assert.equal(report.opp.team.id, next.homeId === state.userTeamId ? next.awayId : next.homeId);
  assert(GM.sim.applyOpponentPlan().ok);
});

test('each conference has its own Player of the Month', () => {
  const GM = loadGame();
  const state = GM.core.getState();
  while (state.gamesPlayed < 14) GM.sim.advanceDay();
  const winners = state.awards.filter(a => a.label.startsWith('Player of the Month'));
  assert.deepEqual(winners.map(a => a.label).sort(), ['Player of the Month (East)', 'Player of the Month (West)']);
  winners.forEach(a => assert(a.label.includes(GM.core.getTeam(GM.core.findPlayerById(a.playerId).teamId).conf)));
});

test('a new squad has no two players with the same surname', () => {
  const GM = loadGame();
  GM.core.getState().teams.forEach(t => {
    const surnames = GM.core.getTeamPlayers(t.id, 'NBA').map(p => p.name.split(' ').slice(1).join(' '));
    assert.equal(new Set(surnames).size, surnames.length, `${t.id}: ${surnames}`);
  });
});
