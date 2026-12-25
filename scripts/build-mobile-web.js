'use strict';

/**
 * Gathers the game into www/ for the iPhone and iPad app (Capacitor). Run `npm run prepare:app` first,
 * then run this from the game's folder:
 *   node scripts/build-mobile-web.js [out folder]
 * The phone app has no Electron, so mobile/phone.js stands in for the desktop bridge and points the
 * game at the Unity match that ships inside the app.
 */

const fs = require('fs');
const path = require('path');

// The game is the current folder, so the build workflow can use this script on any branch.
const root = process.cwd();
const mine = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'www'));

// The same files the desktop app ships (package.json "build.files"), minus Electron itself.
const FILES = [
  'src', 'data', 'vendor', 'match-web', 'styles/fonts',
  'styles/app.css', 'styles/figure.css', 'styles/match.css', 'styles/match-theme.css',
  'styles/tailwind.css', 'styles/fonts.css', 'build/icon.png'
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of FILES) {
  const from = path.join(root, item);
  if (!fs.existsSync(from)) {
    console.warn(`skipped ${item}: not found`);
    continue;
  }
  fs.cpSync(from, path.join(out, item), { recursive: true });
}
fs.copyFileSync(path.join(mine, 'mobile', 'phone.js'), path.join(out, 'phone.js'));

// phone.js must run before the game's own scripts, and the page should not zoom or bounce under a finger.
let page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
page = page.replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />');
if (!page.includes('viewport-fit=cover')) throw new Error('index.html has no viewport tag to adjust');
page = page.replace(/<meta charset="[^"]*"\s*\/?>/i, m => `${m}\n  <script src="phone.js"></script>`);
if (!page.includes('src="phone.js"')) throw new Error('index.html has no charset tag to follow');
// The desktop page only allows its bm-match: frame. In the app the match is a page of the app itself.
page = page.replace(/frame-src ([^;"]*)/, (all, list) => (list.includes("'self'") ? all : `frame-src 'self' ${list}`));
fs.writeFileSync(path.join(out, 'index.html'), page);

console.log(`Mobile web files are in ${path.relative(root, out) || out}`);
