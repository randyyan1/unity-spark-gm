'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FONTS_OUT_DIR = path.join(ROOT, 'styles', 'fonts');
const FONTS_CSS_OUT = path.join(ROOT, 'styles', 'fonts.css');
const FLAGS_CSS_OUT = path.join(ROOT, 'styles', 'windows-flags.css');
const FLAGS_FONT = 'TwemojiCountryFlags.woff2';

const PACKAGES = [
  { name: '@fontsource/barlow', weights: [400, 500, 600, 700] },
  { name: '@fontsource/barlow-condensed', weights: [500, 600, 700, 800, '600-italic', '700-italic', '800-italic'] },
  { name: '@fontsource/inter', weights: [400, 500, 600, 700, 800] },
  { name: '@fontsource/source-sans-3', weights: [400, 500, 600, 700] },
  { name: '@fontsource/lexend', weights: [400, 500, 600, 700, 800] }
];

function ensureCleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true });
}

function collectFontCss() {
  ensureCleanDir(FONTS_OUT_DIR);

  const chunks = [];
  let copiedCount = 0;

  for (const pkg of PACKAGES) {
    for (const weight of pkg.weights) {
      const cssPath = require.resolve(`${pkg.name}/${weight}.css`);
      const cssDir = path.dirname(cssPath);
      const raw = fs.readFileSync(cssPath, 'utf8');

      // Match optional subset comment followed by an @font-face block
      const blockRegex = /(\/\*[^*]*\*\/\s*)?@font-face\s*\{[^}]*\}/g;
      let match;

      while ((match = blockRegex.exec(raw)) !== null) {
        const comment = match[1] || '';
        const block = match[0];

        // Keep latin and latin-ext subsets only to keep desktop bundle small
        const isLatin =
          /latin/.test(comment) ||
          /latin/.test(block);
        if (!isLatin) continue;

        const woff2Match = block.match(/url\(\.\/files\/([^)]+\.woff2)\)\s*format\(['"]?woff2['"]?\)/);
        if (!woff2Match) continue;

        const fileName = woff2Match[1];
        const srcFile = path.join(cssDir, 'files', fileName);
        if (!fs.existsSync(srcFile)) continue;

        const destFile = path.join(FONTS_OUT_DIR, fileName);
        if (!fs.existsSync(destFile)) {
          fs.copyFileSync(srcFile, destFile);
          copiedCount += 1;
        }

        // Rewrite src to reference local ./fonts/<fileName> woff2 only
        const rewritten = block.replace(
          /src:\s*[^;]+;/,
          `src: url(./fonts/${fileName}) format('woff2');`
        );
        chunks.push(rewritten.trim());
      }
    }
  }

  fs.writeFileSync(FONTS_CSS_OUT, `${chunks.join('\n\n')}\n`, 'utf8');
  console.log(`Bundled ${copiedCount} font files into styles/fonts/ and wrote styles/fonts.css (${chunks.length} @font-face rules).`);
}

/** Adds the flag characters to every face the game uses, so flags work whichever font a screen picks. */
function writeFlagFonts() {
  fs.copyFileSync(path.join(path.dirname(require.resolve('country-flag-emoji-polyfill')), FLAGS_FONT), path.join(FONTS_OUT_DIR, FLAGS_FONT));
  const faces = fs.readFileSync(FONTS_CSS_OUT, 'utf8').match(/@font-face\s*\{[^}]*\}/g);
  const seen = new Set(faces.map(face => ['font-family', 'font-style', 'font-weight'].map(key => face.match(new RegExp(`${key}:[^;]+;`))[0]).join(' ')));
  const css = [...seen].map(face => `@font-face { ${face} src: url(./fonts/${FLAGS_FONT}) format('woff2'); unicode-range: U+1F1E6-1F1FF; }`);
  fs.writeFileSync(FLAGS_CSS_OUT, `${css.join('\n')}\n`, 'utf8');
  console.log(`Wrote styles/windows-flags.css (${css.length} faces).`);
}

/** The app loads plain scripts from file://, where ES modules are blocked, so three.js ships as one global. */
function bundleThree() {
  const outfile = path.join(ROOT, 'vendor', 'three.js');
  require('esbuild').buildSync({
    entryPoints: [path.join(__dirname, 'three-entry.js')],
    outfile,
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'THREE',
    legalComments: 'inline'
  });
  console.log(`Bundled three.js into vendor/three.js (${Math.round(fs.statSync(outfile).size / 1024)} KB).`);
}

/** Writes down which version this is, for the main menu: the time of its last change, or now outside git. */
function stampVersion() {
  const git = require('child_process').spawnSync('git', ['log', '-1', '--format=%cI'], { cwd: ROOT, encoding: 'utf8' });
  const made = (git.status === 0 && git.stdout.trim()) || new Date().toISOString();
  fs.writeFileSync(path.join(ROOT, 'vendor', 'made.js'), `window.GM_MADE = ${JSON.stringify(made)};\n`, 'utf8');
  console.log(`Stamped the version: ${made}`);
}

collectFontCss();
writeFlagFonts();
bundleThree();
stampVersion();
require('./check-unity-sync').checkUnitySync();
