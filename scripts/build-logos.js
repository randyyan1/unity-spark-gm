// Draws every club's logo for centre court in the Unity match: unity/Assets/Match/Resources/Textures/logo_<club>.png.
// The pictures hold amounts, not colours: red for the letters and the mark, green for the second club colour. Floor.hlsl
// puts the club's colours in. Run it after a change to logoData.js or logo.js:   node scripts/build-logos.js [sheet.png]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'unity/Assets/Match/Resources/Textures');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`file://${path.join(ROOT, 'styles/fonts.css')}`);
  await page.setContent(`<style>${fs.readFileSync(path.join(ROOT, 'styles/fonts.css'), 'utf8').replace(/url\((['"]?)(?!data:)([^)'"]+)\1\)/g, (_, q, file) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'styles', file)).toString('base64')})`)}</style>`);
  for (const file of ['data/worldSeed.js', 'data/expansionData.js', 'data/logoData.js', 'figure/logo.js']) await page.addScriptTag({ path: path.join(ROOT, 'src', file) });
  const clubs = await page.evaluate(async () => {
    await document.fonts.load('700 100px "Barlow Condensed"');
    if (!document.fonts.check('700 100px "Barlow Condensed"')) throw new Error('The font did not load.');
    const { TEAM_SEED, TEAM_COLORS, EXPANSION_CITIES } = window.GM.data;
    const all = [
      ...TEAM_SEED.map(t => {
        const nick = t.id === 'POR' ? 'Trail Blazers' : t.name.split(' ').pop();
        return { id: t.id, city: t.name.slice(0, -nick.length).trim(), nick, colors: TEAM_COLORS[t.id] };
      }),
      ...EXPANSION_CITIES.map(t => ({ id: t.id, city: t.city, nick: t.nickname, colors: t.colors })),
      { id: 'none', city: 'BM', nick: 'Basketball', colors: ['#1f5fae', '#ffffff'] }
    ];
    return all.map(club => {
      const draw = (size, colours) => {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        window.GM.figure.drawLogo(c.getContext('2d'), club, size, colours);
        return c;
      };
      document.body.append(draw(190, { primary: club.colors[0], secondary: club.colors[1], ink: '#ffffff' }));
      return { id: club.id, png: draw(512, { primary: '#000000', secondary: '#00ff00', ink: '#ff0000' }).toDataURL('image/png').split(',')[1] };
    });
  });
  // Unity needs an import file beside each picture. The one of the eyes has the right settings; only its number must differ.
  const meta = fs.readFileSync(path.join(OUT, 'eyes.png.meta'), 'utf8');
  for (const { id, png } of clubs) {
    const file = path.join(OUT, `logo_${id}.png`);
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    fs.writeFileSync(`${file}.meta`, meta.replace(/^guid: .*/m, `guid: ${crypto.createHash('md5').update(`logo_${id}`).digest('hex')}`));
  }
  if (process.argv[2]) await page.screenshot({ path: process.argv[2], fullPage: true });
  await browser.close();
  console.log(`${clubs.length} logos`);
})().catch(err => { console.error(err); process.exit(1); });
