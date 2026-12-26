'use strict';

const fs = require('fs');
const path = require('path');
const { protocol } = require('electron');

/**
 * Serves the built Unity match (match-web/) to a frame in the game window. WebAssembly needs
 * a real origin and its own content policy, which file:// pages cannot give it.
 */

const SCHEME = 'bm-match';
const ROOT = path.join(__dirname, '..', 'match-web');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.json': 'application/json'
};
const POLICY = "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'";

/** Must run before the app is ready. */
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
}

/** The file a request asks for, or null when it points outside the build. */
function fileFor(requestUrl, root = ROOT) {
  const wanted = path.normalize(path.join(root, decodeURIComponent(new URL(requestUrl).pathname)));
  return wanted.startsWith(root + path.sep) ? wanted : null;
}

function serve() {
  protocol.handle(SCHEME, async (request) => {
    const file = fileFor(request.url);
    try {
      if (!file) throw new Error('outside the build');
      const body = await fs.promises.readFile(file);
      return new Response(body, { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-security-policy': POLICY } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/** The match page, or null when this copy was made without it. */
function url() {
  return fs.existsSync(path.join(ROOT, 'index.html')) ? `${SCHEME}://game/index.html` : null;
}

const parts = new Map();

/** Whether the built match contains a class of this name. Unity keeps the names in its data file. */
function knows(part, root = ROOT) {
  const key = `${root}|${part}`;
  if (!parts.has(key)) {
    try {
      parts.set(key, fs.readFileSync(path.join(root, 'Build', 'web.data')).includes(part));
    } catch {
      parts.set(key, false);
    }
  }
  return parts.get(key);
}

module.exports = { registerScheme, serve, url, fileFor, knows };
