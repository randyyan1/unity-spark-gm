(function (GM) {
  'use strict';

  // Carries the Study Forge link through a private GitHub repository, so both apps can be on
  // different devices. Same summary numbers as the direct link, nothing else. The access key stays in
  // its own storage key on this device and is never part of a save or an export.
  // Study Forge has the same code in js/36-game-cloud.js. Keep the two in step from API down.
  const KEY = 'unity_spark_gm_github_link_v1';
  const MY_FILE = 'bm-signals.json';
  const THEIR_FILE = 'study-forge-signals.json';

  // Nothing is sent or read from the main menu, where no career is open.
  const allowed = () => !!GM.core.peekState();
  const blocked = 'Open a career first.';
  const buildMine = () => GM.bridge.collectExport();
  const samplesOf = file => Number(file && file.play && file.play.samples) || 0;
  const takeTheirs = file => GM.bridge.importText(JSON.stringify(file)).ok;

  const API = 'https://api.github.com';
  const BRANCH = 'app-link';
  const CODE_PREFIX = 'BMLINK-';
  const MAX_BYTES = 256 * 1024;
  const WRITE_GAP_MS = 10 * 60 * 1000;
  const SYNC_MS = 5 * 60 * 1000;
  const TIMEOUT_MS = 15000;

  let state = null;
  let running = null;
  let timer = 0;

  class LinkError extends Error {}

  function load() {
    if (state) return state;
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
    raw = raw && typeof raw === 'object' ? raw : {};
    state = {
      repo: cleanRepo(raw.repo),
      token: typeof raw.token === 'string' ? raw.token : '',
      wroteAt: Number(raw.wroteAt) || 0,
      wrote: typeof raw.wrote === 'string' ? raw.wrote : '',
      seen: typeof raw.seen === 'string' ? raw.seen : '',
      syncedAt: Number(raw.syncedAt) || 0,
      error: typeof raw.error === 'string' ? raw.error : ''
    };
    return state;
  }

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {}
  }

  // Accepts "owner/name" or a pasted github.com address.
  function cleanRepo(text) {
    const m = String(text || '').trim().match(/^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/);
    return m ? m[1] : '';
  }

  // One code carries the repository and the key, so other devices need a single paste.
  function code() {
    const conn = load();
    return conn.repo && conn.token ? CODE_PREFIX + encode(JSON.stringify([conn.repo, conn.token])) : '';
  }

  function readCode(text) {
    const raw = String(text || '').replace(/\s/g, '');
    if (!raw.startsWith(CODE_PREFIX)) return null;
    try {
      const [repo, token] = JSON.parse(decode(raw.slice(CODE_PREFIX.length)));
      return cleanRepo(repo) && typeof token === 'string' && token ? { repo, token } : null;
    } catch (_) {
      return null;
    }
  }

  function connectCode(text) {
    const found = readCode(text);
    return found ? connect(found.repo, found.token) : Promise.resolve({ ok: false, message: 'That code is not complete.' });
  }

  const encode = text => btoa(Array.from(new TextEncoder().encode(text), b => String.fromCharCode(b)).join(''));
  const decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(String(b64).replace(/\s/g, '')), c => c.charCodeAt(0)));

  // Resolves to { status, data }. Only the statuses listed in `allow` come back as non-errors.
  async function api(conn, method, path, body, allow = []) {
    const abort = new AbortController();
    const stop = setTimeout(() => abort.abort(), TIMEOUT_MS);
    let res;
    let data = null;
    try {
      res = await fetch(`${API}/repos/${conn.repo}${path}`, {
        method,
        cache: 'no-store',
        signal: abort.signal,
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${conn.token}`, 'X-GitHub-Api-Version': '2022-11-28' },
        body: body ? JSON.stringify(body) : undefined
      });
      data = await res.json().catch(() => null);
    } catch (_) {
      throw new LinkError('GitHub could not be reached. It will try again.');
    } finally {
      clearTimeout(stop);
    }
    if (res.ok || allow.includes(res.status)) return { status: res.status, data };
    if (res.status === 401) throw new LinkError('GitHub did not accept the access key. It may have expired.');
    if (res.status === 403) throw new LinkError('The access key needs "Contents: Read and write" on this repository.');
    if (res.status === 404) throw new LinkError('Repository not found, or the access key cannot open it.');
    throw new LinkError(`GitHub answered with an error (${res.status}). It will try again.`);
  }

  async function readFile(conn, name) {
    const { status, data } = await api(conn, 'GET', `/contents/${name}?ref=${BRANCH}`, null, [404]);
    if (status === 404 || !data || typeof data.content !== 'string' || data.size > MAX_BYTES) return { sha: data && data.sha, json: null };
    try {
      return { sha: data.sha, json: JSON.parse(decode(data.content)) };
    } catch (_) {
      return { sha: data.sha, json: null };
    }
  }

  // The files live on their own branch, so a repository that also holds code keeps a clean history.
  async function ensureBranch(conn, defaultBranch) {
    if ((await api(conn, 'GET', `/git/ref/heads/${BRANCH}`, null, [404, 409])).status === 200) return;
    let head = await api(conn, 'GET', `/git/ref/heads/${defaultBranch}`, null, [404, 409]);
    if (head.status !== 200) {
      await api(conn, 'PUT', '/contents/README.md', { message: 'Set up app link', content: encode('Private link data between Study Forge and Basketball Manager.\n') });
      head = await api(conn, 'GET', `/git/ref/heads/${defaultBranch}`);
    }
    // 422: the other app created the branch in the meantime
    await api(conn, 'POST', '/git/refs', { ref: `refs/heads/${BRANCH}`, sha: head.data.object.sha }, [422]);
  }

  // Everything but the timestamp, so an unchanged summary makes no commit.
  function fingerprint(payload) {
    return JSON.stringify(Object.assign({}, payload, { exportedAt: '' }));
  }

  async function writeMine(conn, defaultBranch, force) {
    const payload = buildMine();
    const print = fingerprint(payload);
    if (!force && (print === conn.wrote || Date.now() - conn.wroteAt < WRITE_GAP_MS)) return;
    await ensureBranch(conn, defaultBranch);
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await readFile(conn, MY_FILE);
      // A device with less history must not replace a fuller summary by itself.
      if (!force && current.json && samplesOf(current.json) > samplesOf(payload)) return;
      const put = await api(conn, 'PUT', `/contents/${MY_FILE}`, {
        message: `Update ${MY_FILE} [skip ci]`,
        content: encode(JSON.stringify(payload, null, 2)),
        branch: BRANCH,
        sha: current.sha || undefined
      }, [409]);
      if (put.status !== 409) {
        conn.wrote = print;
        conn.wroteAt = Date.now();
        return;
      }
    }
    throw new LinkError('GitHub was busy. It will try again.');
  }

  async function run(conn, force) {
    // Checked every time: a repository can be made public after it was connected.
    const { data } = await api(conn, 'GET', '');
    if (!data || data.private !== true) throw new LinkError('That repository is public. Use a private one, so your data stays yours.');
    const theirs = (await readFile(conn, THEIR_FILE)).json;
    if (theirs && typeof theirs.exportedAt === 'string' && theirs.exportedAt !== conn.seen && takeTheirs(theirs)) conn.seen = theirs.exportedAt;
    await writeMine(conn, data.default_branch || 'main', force);
  }

  function sync({ force = false } = {}) {
    const conn = load();
    if (!conn.repo || !conn.token || !allowed()) return Promise.resolve(false);
    if (running) return running;
    running = run(conn, force).then(() => {
      conn.syncedAt = Date.now();
      conn.error = '';
      return true;
    }, err => {
      conn.error = err instanceof LinkError ? err.message : 'The link failed. It will try again.';
      return false;
    }).then(ok => {
      running = null;
      if (state === conn) persist();
      return ok;
    });
    return running;
  }

  async function connect(repo, token) {
    const name = cleanRepo(repo);
    const secret = String(token || '').trim();
    if (!name) return { ok: false, message: 'Type the repository as owner/name.' };
    if (!secret) return { ok: false, message: 'Paste the access key.' };
    if (!allowed()) return { ok: false, message: blocked };
    if (running) await running;
    state = { repo: name, token: secret, wroteAt: 0, wrote: '', seen: '', syncedAt: 0, error: '' };
    const conn = state;
    const ok = await sync();
    if (ok) return { ok: true, message: 'Connected through GitHub.' };
    const message = conn.error;
    if (state === conn) disconnect();
    return { ok: false, message };
  }

  function disconnect() {
    state = null;
    try { localStorage.removeItem(KEY); } catch (_) {}
  }

  // Never returns the access key.
  function status() {
    const conn = load();
    return { connected: !!(conn.repo && conn.token), repo: conn.repo, syncedAt: conn.syncedAt, error: conn.error };
  }

  function start() {
    if (timer) return;
    setTimeout(sync, 12000);
    timer = setInterval(() => { if (!document.hidden) sync(); }, SYNC_MS);
    document.addEventListener('visibilitychange', () => { if (document.hidden) sync(); });
  }

  GM.githubLink = { connect, connectCode, code, disconnect, sync, start, status };
})(window.GM = window.GM || {});
