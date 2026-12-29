'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function checkUnitySync() {
  const metaPath = path.join(ROOT, 'match-web', 'build-meta.json');
  const git = spawnSync('git', ['log', '-1', '--format=%H', '--', 'unity/Assets'], { cwd: ROOT, encoding: 'utf8' });
  if (git.status !== 0 || !git.stdout.trim()) return;
  const latestUnitySha = git.stdout.trim();

  if (!fs.existsSync(metaPath)) {
    console.warn(`[unity-sync] Warning: match-web/build-meta.json is missing. Latest unity/Assets commit is ${latestUnitySha.slice(0, 7)}. Rebuild Unity WebGL if C# changes are missing in-game.`);
    return;
  }
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (meta.unityCommit && meta.unityCommit !== latestUnitySha) {
      console.warn(`[unity-sync] Warning: match-web/ was built from ${meta.unityCommit.slice(0, 7)}, but unity/Assets is at ${latestUnitySha.slice(0, 7)}. Rebuild Unity WebGL to pick up recent C# changes.`);
    }
  } catch (err) {
    console.warn('[unity-sync] Warning: could not parse match-web/build-meta.json:', err.message);
  }
}

if (require.main === module) checkUnitySync();
module.exports = { checkUnitySync };
