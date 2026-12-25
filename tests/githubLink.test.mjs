import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.join(import.meta.dirname, '..');

// Just enough of GitHub's REST API for the link: one repository, its branches and files.
function fakeGithub({ isPrivate = true, empty = false, token = 'good' } = {}) {
  const gh = { isPrivate, branches: empty ? {} : { main: {} }, commits: [], online: true };
  const reply = (status, data) => ({ ok: status < 300, status, json: async () => data });
  gh.fetch = async (url, opts) => {
    if (!gh.online) throw new TypeError('offline');
    const u = new URL(url);
    assert.equal(u.origin, 'https://api.github.com');
    if (opts.headers.Authorization !== `Bearer ${token}`) return reply(401, {});
    const route = u.pathname.replace('/repos/me/link', '');
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (u.pathname.indexOf('/repos/me/link') !== 0) return reply(404, {});
    if (route === '') return reply(200, { private: gh.isPrivate, default_branch: 'main' });
    if (route === '/git/refs') {
      gh.branches[body.ref.replace('refs/heads/', '')] = {};
      return reply(201, {});
    }
    const ref = route.match(/^\/git\/ref\/heads\/(.+)$/);
    if (ref) return gh.branches[ref[1]] ? reply(200, { object: { sha: 'c1' } }) : reply(Object.keys(gh.branches).length ? 404 : 409, {});
    const name = route.replace('/contents/', '');
    if (opts.method === 'PUT') {
      const branch = gh.branches[body.branch || 'main'] || (body.branch ? null : (gh.branches.main = {}));
      if (!branch) return reply(404, {});
      if ((branch[name] && branch[name].sha) !== body.sha) return reply(409, {});
      branch[name] = { sha: `s${gh.commits.length + 1}`, content: body.content };
      gh.commits.push(name);
      return reply(200, {});
    }
    const file = (gh.branches[u.searchParams.get('ref')] || {})[name];
    return file ? reply(200, { sha: file.sha, size: file.content.length, content: file.content.replace(/(.{60})/g, '$1\n') }) : reply(404, {});
  };
  gh.put = (name, data) => {
    gh.branches['app-link'] = gh.branches['app-link'] || {};
    gh.branches['app-link'][name] = { sha: 'theirs', content: Buffer.from(JSON.stringify(data)).toString('base64') };
  };
  gh.read = name => JSON.parse(Buffer.from(gh.branches['app-link'][name].content, 'base64').toString());
  return gh;
}

function loadGame(gh) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script defer src="(src\/(?:data|core|bridge|sim)\/[^"]+)"/g)].map(m => m[1]);
  const saved = {};
  const ctx = vm.createContext({
    console, fetch: gh.fetch, AbortController, TextEncoder, TextDecoder, btoa, atob,
    setTimeout: () => 1, clearTimeout: () => {},
    localStorage: { getItem: k => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = v; }, removeItem: k => { delete saved[k]; } }
  });
  ctx.window = ctx;
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
  ctx.GM.core.getState();
  return { GM: ctx.GM, saved };
}

const studyFile = {
  schema: 'study-forge-signals/2',
  exportedAt: '2026-12-25T00:00:00.000Z',
  generation: { angleWeights: { if_cond: 1.7, if_not: 1, before_if: 1, after_if: 1, visual_cloze: 1, connection: 1 } },
  human: { samples: 300, recall: 0.9, fragile: 0, revised: 0.2, depth: 0.5, challenge: 0, rhythm: 0.8, fatigue: {} }
};

test('Study Forge data arrives through GitHub and the game summary goes back', async () => {
  const gh = fakeGithub();
  gh.put('study-forge-signals.json', studyFile);
  const { GM, saved } = loadGame(gh);
  const result = await GM.githubLink.connect('me/link', 'good');
  assert.equal(result.ok, true, result.message);
  assert.equal(GM.core.getState().neuralNet.gates[0], 1.7);
  assert.equal(GM.bridge.humanModel().studySamples, 300);
  assert.equal(gh.read('bm-signals.json').schema, 'bm-signals/2');
  await GM.githubLink.sync();
  assert.equal(gh.commits.length, 1);
  const elsewhere = Object.entries(saved).filter(([k]) => k !== 'unity_spark_gm_github_link_v1');
  assert.ok(!JSON.stringify(elsewhere).includes('good"') && !JSON.stringify(gh.read('bm-signals.json')).includes('good"'));
});

test('a public repository is refused and nothing is written', async () => {
  const gh = fakeGithub({ isPrivate: false });
  const { GM } = loadGame(gh);
  const result = await GM.githubLink.connect('me/link', 'good');
  assert.equal(result.ok, false);
  assert.match(result.message, /public/);
  assert.equal(gh.commits.length, 0);
  assert.equal(GM.githubLink.status().connected, false);
});
