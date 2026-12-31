'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function latestUnityAssetsCommit() {
  const git = spawnSync('git', ['log', '-1', '--format=%H', '--', 'unity/Assets'], { cwd: ROOT, encoding: 'utf8' });
  if (git.status !== 0) {
    const detail = (git.stderr || git.stdout || '').trim() || 'unknown error';
    throw new Error(`git log for unity/Assets failed: ${detail}`);
  }
  const sha = git.stdout.trim();
  if (!sha) throw new Error('git log found no commits for unity/Assets');
  return sha;
}

function checkUnitySync() {
  const metaPath = path.join(ROOT, 'match-web', 'build-meta.json');
  const latestUnitySha = latestUnityAssetsCommit();

  if (!fs.existsSync(metaPath)) {
    throw new Error(`match-web/build-meta.json is missing. Latest unity/Assets commit is ${latestUnitySha.slice(0, 7)}. Rebuild Unity WebGL.`);
  }

  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (err) {
    throw new Error(`could not parse match-web/build-meta.json: ${err.message}`);
  }

  if (!meta.unityCommit) {
    throw new Error('match-web/build-meta.json has no unityCommit. Rebuild Unity WebGL.');
  }

  if (meta.unityCommit !== latestUnitySha) {
    throw new Error(`match-web/ was built from ${String(meta.unityCommit).slice(0, 7)}, but unity/Assets is at ${latestUnitySha.slice(0, 7)}. Rebuild Unity WebGL.`);
  }
}

if (require.main === module) {
  try {
    checkUnitySync();
  } catch (err) {
    console.error(`[unity-sync] ${err.message}`);
    process.exit(1);
  }
}

module.exports = { checkUnitySync };
