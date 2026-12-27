'use strict';

// Plays drafts and careers without a window.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGame = require('../test/loadGame.js');

const start = () => {
  const GM = loadGame();
  return { GM, state: GM.core.getState() };
};

function toOffseason(GM, state) {
  while (state.phaseIndex !== 6) {
    state.job = { status: 'employed' };
    GM.core.getUserTeam().ownerPatience = 70;
    GM.sim.advanceDay();
  }
}

/** Stops at a draft stage without playing a season first. */
function toStage(GM, state, stage) {
  state.phaseIndex = 6;
  while (state.draft.stage !== stage) GM.sim.advanceDraft(state);
}

const mine = (GM, state, league) => GM.core.getTeamPlayers(state.userTeamId, league);
const ids = list => list.map(p => p.id);

test('a class has 84 ranked prospects, and only their scouted range is shown', () => {
  const { GM, state } = start();
  assert.equal(state.draftClass.length, 84);
  assert.deepEqual(state.draftClass.map(p => p.draft.rank).join(), Array.from({ length: 84 }, (_, i) => i + 1).join());
  state.draftClass.forEach(p => {
    const seen = GM.draftClass.read(state, p);
    assert.equal(seen.verdict, null, 'nobody can judge a prospect before scouting');
    assert(seen.ceiling[1] - seen.ceiling[0] >= 10, 'an unscouted ceiling is a wide guess');
    assert(seen.ovr[0] <= seen.ovr[1]);
  });
  const p = state.draftClass[20];
  Object.assign(p, { scoutKnowledge: 100, age: 26 });
  const { ceiling } = GM.draftClass.read(state, p);
  assert.deepEqual([...ceiling], [p.arc.ceiling, p.arc.ceiling], 'a full report shows the real potential of a grown player');
  assert(GM.sim.scoutingViewLabel(p).endsWith(`PA ${p.arc.ceiling}`));
});

test('scouting finds hidden gems the media missed', () => {
  const { GM, state } = start();
  let gems = 0;
  let real = 0;
  for (let i = 0; i < 40; i++) {
    state.year += 1; // each year has its own class strength
    state.draftClass = GM.draftClass.buildClass(state);
    // Below this a gem is more often a useful bench player than a starter.
    state.draftClass.filter(p => p.draft.rank > 14 && p.draft.rank <= 56).forEach(p => {
      p.scoutKnowledge = 100;
      if (GM.draftClass.read(state, p).verdict !== 'gem') return;
      gems += 1;
      if (p.arc.ceiling >= 80) real += 1;
    });
  }
  assert(gems > 80, `${gems} late gems in 40 classes`);
  assert(real / gems > 0.6, `${real} of ${gems} were real`);
});

test('the lottery only moves lottery clubs, and every pick has one owner', () => {
  const { GM, state } = start();
  const table = [...state.teams].sort((a, b) => a.id.localeCompare(b.id));
  table.forEach((t, i) => { t.w = 10 + i * 2; t.l = 72 - i * 2; });
  const inLottery = Object.keys(GM.sim.lotteryOdds(state));
  toStage(GM, state, 'combine');
  const from = [...state.draft.order.map(o => o.from)];
  assert.equal(from.length, 60);
  assert.equal(inLottery.length, 16);
  assert.deepEqual(from.slice(0, 16).sort(), [...inLottery].sort());
  assert.deepEqual(from.slice(16, 30), table.map(t => t.id).filter(id => !inLottery.includes(id)));
  assert.deepEqual(from.slice(30), table.map(t => t.id), 'round two follows the table');
  assert.equal(new Set(state.draft.order.map(o => o.pickId)).size, 60);
});

test('a full draft by hand gives every pick a player and nobody twice', () => {
  const { GM, state } = start();
  const before = new Set(ids(state.players));
  toStage(GM, state, 'live');
  let picks = 0;
  while (state.draft.stage === 'live') {
    GM.sim.runDraft(state, 'mine');
    if (state.draft.stage !== 'live') break;
    assert.equal(GM.sim.onClock(state).owner, state.userTeamId);
    assert(GM.sim.makeUserPick(GM.sim.availableProspects(state)[0].id).ok);
    picks += 1;
  }
  assert.equal(picks, 2);
  assert.equal(new Set(state.draft.order.map(o => o.playerId)).size, 60);
  GM.sim.finishDraft(state);
  assert.equal(state.draft.stage, 'done');
  assert.equal(new Set(ids(state.players)).size, state.players.length);
  assert.equal(state.players.filter(p => !before.has(p.id)).length, 84);
  assert.equal(state.draftHistory[0].picks.length, 60);
  assert.equal(state.draftHistory[0].undrafted.length, 24);
});

test('skipping the draft still finishes it, and rookies keep their first contract year', () => {
  const { GM, state } = start();
  toOffseason(GM, state);
  const year = state.year;
  GM.sim.startNewSeason();
  const rookies = state.players.filter(p => p.draft?.year === year && p.draft.no && p.teamId);
  assert(rookies.length >= 50, `${rookies.length} drafted players still have a club`);
  rookies.filter(p => p.draft.no <= 30).forEach(p => assert.equal(p.contractYears, 4));
  rookies.forEach(p => assert.equal(p.rookieSeason, state.season));
  assert.equal(state.draft.stage, 'season');
  assert.equal(state.draftClass.length, 84);
});

test('staff follow your board and never pick someone you ruled out', () => {
  const { GM, state } = start();
  const [wanted] = state.draftClass.slice(-1);
  const out = state.draftClass[0];
  GM.sim.rankOnBoard(wanted.id, 'add');
  GM.sim.rankOnBoard(out.id, 'avoid');
  toStage(GM, state, 'live');
  GM.sim.runDraft(state, 'all');
  assert.equal(wanted.teamId, state.userTeamId);
  assert.notEqual(out.teamId, state.userTeamId);
});

test('a prospect can agree to go undrafted and sign with you', () => {
  let kept = 0;
  let agreed = 0;
  // About 88% are kept. With only 12 tries, bad luck alone failed this now and then.
  for (let i = 0; i < 24; i++) {
    const { GM, state } = start();
    toStage(GM, state, 'combine');
    assert.equal(GM.sim.askToGoUndrafted(state.draftClass[0].id).ok, false, 'a top prospect will not risk it');
    const p = state.draftClass.find(x => x.draft.rank >= GM.data.DRAFT.LATE_RANK && GM.sim.interestIn(state, x).yes);
    if (!p) continue;
    agreed += 1;
    assert(GM.sim.askToGoUndrafted(p.id).ok);
    assert.equal(GM.sim.askToGoUndrafted(p.id).ok, false, 'one agreement a year');
    GM.sim.advanceDraft(state);
    GM.sim.runDraft(state, 'all');
    if (p.teamId === state.userTeamId) {
      kept += 1;
      assert.equal(p.draft.undrafted, true);
      assert.equal(p.league, 'GLEAGUE');
    }
  }
  assert(agreed >= 16 && kept >= agreed * 0.55, `${kept} of ${agreed} agreements were kept`);
});

test('undrafted players choose a club, and you can sign three at most', () => {
  const { GM, state } = start();
  toStage(GM, state, 'live');
  GM.sim.runDraft(state, 'all');
  assert.equal(state.draft.stage, 'undrafted');
  let signed = 0;
  for (let i = 0; i < 12; i++) {
    const p = state.draftClass.find(x => GM.sim.interestIn(state, x).yes);
    if (!p) break;
    if (GM.sim.offerTwoWay(p.id).ok) signed += 1;
  }
  assert(signed <= 3);
  assert.equal(mine(GM, state).filter(p => p.draft?.undrafted && p.draft.year === state.draft.year).length, signed);
});

test('picks can be traded on the trade desk and on the Draft screen', () => {
  const { GM, state } = start();
  const mineFirst = GM.sim.picksOwnedBy(state, state.userTeamId);
  const other = state.teams.find(t => t.id !== state.userTeamId);
  const theirs = GM.sim.picksOwnedBy(state, other.id).find(p => p.round === 2);
  const verdict = GM.sim.evaluateTrade(other.id, [mineFirst.find(p => p.round === 1).id], [theirs.id]);
  assert(verdict.ok, 'a first for a second is always fine by them');
  assert.equal(GM.sim.evaluateTrade(other.id, [mineFirst.find(p => p.round === 2).id], [GM.sim.picksOwnedBy(state, other.id)[0].id]).ok, false);

  const target = state.draftPicks.find(p => p.owner !== state.userTeamId && GM.sim.quoteFor(state, p.id));
  const cost = GM.sim.quoteFor(state, target.id);
  const seller = target.owner;
  assert(GM.sim.tradeUp(target.id).ok);
  assert.equal(target.owner, state.userTeamId);
  cost.forEach(id => assert.equal(GM.sim.findPick(state, id).owner, seller));
});

test('a late pick with a high ceiling becomes a starter with minutes, and far less often without', () => {
  const grow = minutes => {
    const { GM, state } = start();
    const kids = Array.from({ length: 60 }, (_, i) => {
      const p = GM.draftClass.buildClass(state)[30];
      GM.draftClass.setOverall(p, 66);
      Object.assign(p, { id: `kid-${minutes}-${i}`, teamId: state.userTeamId, league: 'NBA', age: 22, avgMin: minutes, injury: null, pa: 74 });
      p.arc = { ceiling: 86, ready: 22, leaps: 4, log: [] };
      return p;
    });
    state.players.push(...kids);
    // Three seasons of reviews, with the minutes held steady.
    for (let review = 0; review < 9; review++) GM.sim.reviewGrowth(state);
    assert(kids.every(p => p.overall <= 87), 'nobody passes their ceiling by more than a rounding point');
    return kids.filter(p => p.overall >= 80).length / kids.length;
  };
  const played = grow(28);
  const sat = grow(3);
  assert(played > 0.5, `${played} of the players with minutes made it`);
  assert(sat < played - 0.3, `${sat} made it from the bench`);
});

test('an overrated prospect cools off instead of reaching the projection', () => {
  const { GM, state } = start();
  const p = state.draftClass[1];
  GM.draftClass.setOverall(p, 74);
  Object.assign(p, { teamId: state.userTeamId, league: 'NBA', age: 22, avgMin: 28, pa: 90 });
  p.arc = { ceiling: 76, ready: 22, leaps: 1, log: [] };
  state.players.push(p);
  for (let review = 0; review < 12; review++) GM.sim.reviewGrowth(state);
  assert(p.pa < 84 && p.overall <= 76, `projected ${p.pa}, rated ${p.overall}`);
});

test('an old save with twelve plain prospects gets a full class and keeps their names', () => {
  const { GM, state } = start();
  const old = Array.from({ length: 12 }, () => GM.core.createPlayer({ teamId: null, league: 'DRAFT', pos: 'SG', archetype: 'Shot Creator', age: 20, baseOvr: 72, nationality: 'USA', isProspect: true }));
  state.draftClass = old;
  ['draft', 'draftPicks', 'draftHistory'].forEach(key => delete state[key]);
  GM.sim.ensureDraft(state);
  assert.equal(state.draftClass.length, 84);
  old.forEach(p => assert(state.draftClass.includes(p)));
  assert(state.draftClass.every(p => p.arc && p.draft));
  assert.equal(state.draftPicks.length, 30 * 2 * 4);
});

test('eight seasons keep the league balanced, and late picks reach the starting five', () => {
  const { GM, state } = start();
  const late = new Set();
  const topFive = () => {
    const fives = state.teams.map(t => state.players.filter(p => p.teamId === t.id && p.league === 'NBA').sort((a, b) => b.overall - a.overall).slice(0, 5)).flat();
    return { fives, avg: GM.core.avg(fives.map(p => p.overall)) };
  };
  const first = topFive().avg;
  for (let i = 0; i < 8; i++) {
    toOffseason(GM, state);
    GM.sim.startNewSeason();
    topFive().fives.filter(p => p.draft?.year >= 2026 && (!p.draft.no || p.draft.no > 30)).forEach(p => late.add(p.id));
  }
  assert(Math.abs(topFive().avg - first) < 5, `starters went from ${first} to ${topFive().avg}`);
  assert(late.size >= 10, `${late.size} players taken after the first round started somewhere`);
  const unsigned = Math.max(...state.players.filter(p => !p.teamId && p.leftTeamId !== state.userTeamId).map(p => p.overall));
  assert(unsigned < 93, `a player rated ${unsigned} has no club`);
  assert(state.players.length < 640, `${state.players.length} players in the league`);
  assert(JSON.stringify(state).length < 2_000_000);
});

test('you can shop your own pick on draft night, and the club that takes it is on the clock', () => {
  const { GM, state } = start();
  toStage(GM, state, 'live');
  GM.sim.runDraft(state, 'mine');
  const slot = GM.sim.onClock(state);
  const offers = GM.sim.shopPick(state, slot.pickId);
  assert(offers.length >= 5, `${offers.length} offers for No. ${slot.no}`);
  offers.forEach(o => assert(GM.sim.evaluateTrade(o.teamId, [slot.pickId], o.give).ok));

  const [best] = offers;
  state.draft.offers = [{ id: 'call', teamId: best.teamId, give: [], wants: 'someone' }];
  state.trade = { partnerId: best.teamId, outIds: [slot.pickId], inIds: best.give };
  assert(GM.sim.executeTrade().ok);
  assert.equal(GM.sim.onClock(state).owner, best.teamId);
  assert.equal(state.draft.offers.length, 0, 'calls about a traded pick end');
  assert.match(state.draft.log[0].text, /^Trade: you send/);
  assert.equal(GM.sim.shopPick(state, slot.pickId).length, 0, 'you cannot shop a pick you no longer own');
  GM.sim.runDraft(state, 'all');
  assert.equal(new Set(state.draft.order.map(o => o.playerId)).size, 60);
});

test('the main button never skips one of your picks', () => {
  const { GM, state } = start();
  toStage(GM, state, 'live');
  assert.equal(GM.sim.nextDraftStep(state), GM.sim.onClock(state).owner === state.userTeamId ? 'Make Your Pick' : 'Go to My Pick');
  GM.sim.runDraft(state, 'mine');
  const slot = GM.sim.onClock(state);
  assert.equal(slot.owner, state.userTeamId);
  assert.equal(GM.sim.nextDraftStep(state), 'Make Your Pick');

  const choice = GM.sim.staffChoice(state);
  GM.sim.runDraft(state, 'staff');
  assert.equal(slot.playerId, choice.id, 'the staff take the player they named');
  assert.equal(state.draft.order.filter(o => o.playerId).length, slot.no, 'only that one pick was made');
  while (state.draft.order.some(o => !o.playerId && o.owner === state.userTeamId)) {
    GM.sim.runDraft(state, 'mine');
    GM.sim.runDraft(state, 'staff');
  }
  if (state.draft.stage === 'live') assert.equal(GM.sim.nextDraftStep(state), 'Finish Draft');
});

test('before the first game the weakest squad has the best lottery odds', () => {
  const { GM, state } = start();
  const topEight = t => GM.core.avg(mine(GM, { userTeamId: t.id }, 'NBA').map(p => p.overall).sort((a, b) => b - a).slice(0, 8));
  const rated = GM.sim.draftTable(state).map(topEight);
  assert.deepEqual([...rated], [...rated].sort((a, b) => a - b));
});

test('a hurt star with no club still gets signed in the summer', () => {
  const { GM, state } = start();
  const club = state.teams.find(t => t.id !== state.userTeamId);
  const star = GM.core.getTeamPlayers(club.id, 'NBA').sort((a, b) => b.overall - a.overall)[0];
  Object.assign(star, { teamId: null, leftTeamId: club.id, overall: 95, age: 27, injury: { name: 'Achilles / ACL Tear', daysLeft: 200, capHit: 4 } });
  GM.sim.runOffseasonRosters(state);
  assert(star.teamId, 'a 95 does not sit out the summer');
});
