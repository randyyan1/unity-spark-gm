'use strict';

// Writes real fixtures from a fresh save, so the Unity engine is balanced on the game's own rosters.
// node scripts/export-match-specs.js out.json [count]
const fs = require('node:fs');
const loadGame = require('../tests/loadGame');

const [out, count = 56] = process.argv.slice(2);
if (!out) {
  console.error('Say where to write: node scripts/export-match-specs.js out.json [count]');
  process.exit(1);
}
const GM = loadGame();
const ids = GM.core.getState().teams.map(t => t.id);
const n = ids.length;
const specs = Array.from({ length: Number(count) }, (_, i) => {
  const home = i % n;
  const away = (home + 1 + (Math.floor(i / n) % (n - 1))) % n;
  return GM.match.createSpec({ homeId: ids[home], awayId: ids[away], userTeamId: ids[home], seed: i + 1 });
});
fs.writeFileSync(out, JSON.stringify(specs));
