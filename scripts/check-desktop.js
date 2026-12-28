'use strict';

/**
 * Plays a built copy of the game the way a person would and fails if anything goes wrong.
 *   npm install --no-save playwright-core
 *   npm run check:app -- "<path to the game's program>" <folder for screenshots> [more flags for the game]
 * It uses the computer's own save, so run it on a build machine and not on one you play on.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { _electron } = require('playwright-core');

const [program, shots = 'dist/check', ...flags] = process.argv.slice(2);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const problems = [];

async function open() {
  let began = Date.now();
  const app = await _electron.launch({ executablePath: path.resolve(program), args: process.platform === 'linux' ? ['--no-sandbox', ...flags] : flags });
  const page = await app.firstWindow();
  page.on('pageerror', err => problems.push(String(err)));
  page.on('console', msg => { if (msg.type() === 'error') problems.push(msg.text()); });
  await page.waitForFunction(() => window.GM && GM.core && document.readyState === 'complete', null, { timeout: 120000 });
  // Newer versions open on a main menu, with a 3D locker room behind it.
  let menu = null;
  if (await page.evaluate(() => !!GM.front)) {
    if (await page.evaluate(() => !!GM.locker)) {
      await page.waitForSelector('#locker canvas', { timeout: 120000 });
      await pause(12000);
      menu = await page.evaluate(() => GM.locker.sharpness());
    }
    await page.screenshot({ path: path.join(shots, '0-menu.png'), timeout: 180000 });
    began = Date.now();
    await page.evaluate(() => { location.hash = '#play'; location.reload(); });
  }
  await page.waitForSelector('.page-head h2', { timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  const since = () => (Date.now() - began) / 1000;
  // A picture waits for the next drawn frame, and the first one of a match is slow without a graphics card.
  return { app, page, since, menu, shot: name => page.screenshot({ path: path.join(shots, `${name}.png`), timeout: 180000 }) };
}

const progress = page => page.evaluate(() => {
  const { userTeamId, dayOfYear, gamesPlayed } = GM.core.getState();
  return { userTeamId, dayOfYear, gamesPlayed };
});

async function main() {
  fs.mkdirSync(shots, { recursive: true });
  const { app, page, shot, since, menu } = await open();
  const seconds = since();
  const facts = { platform: await page.evaluate(() => desktopAPI.platform), secondsToHome: seconds, menu };
  facts.graphics = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  console.log('Opened:', JSON.stringify(facts));
  assert(seconds < Number(process.env.SLOWEST_START || 30), `the game took ${seconds} seconds to open`);
  // The game reopens on the screen it was closed on, and the live models are on Home.
  await page.locator('#nav-container button').first().click();
  if (await page.evaluate(() => !!(GM.figure && GM.figure.canDraw))) {
    await page.waitForSelector('.figure-stage.ready', { timeout: 120000 });
    facts.secondsToModels = since();
  }

  facts.window = await app.evaluate(({ BrowserWindow, screen }) => ({ size: BrowserWindow.getAllWindows()[0].getSize(), room: screen.getPrimaryDisplay().workAreaSize }));
  assert(facts.window.size.every((side, i) => side <= [facts.window.room.width, facts.window.room.height][i]), 'the window is larger than the screen');
  await shot('1-home');

  const screens = await page.locator('#nav-container button').count();
  for (let i = 0; i < screens; i++) {
    await page.locator('#nav-container button').nth(i).click();
    const text = await page.locator('#main-content').innerText();
    assert(text.length > 40, `screen ${i + 1} is empty`);
    assert(!/undefined|NaN|\[object/.test(text), `screen ${i + 1} shows broken text`);
    await shot(`2-screen-${i + 1}`);
  }
  facts.screens = screens;

  if (facts.platform === 'win32') {
    const flagFaces = await page.evaluate(async () => (await document.fonts.load('16px Lexend', '\u{1F1FA}\u{1F1F8}')).filter(face => /1F1E6/i.test(face.unicodeRange)).length);
    assert.equal(flagFaces, 1, 'the flag font did not load');
  }

  const before = await progress(page);
  await page.evaluate(() => { while (!GM.sim.nextUserMatch(GM.core.getState())) GM.actions.advanceDay(); GM.actions.closeModal(); GM.actions.openMatch(true); }); // true skips the press interview
  await page.waitForSelector('#match-view:not(.hidden)');
  const opened = Date.now();
  // Without the Unity build, or when Unity fails, the game quietly plays on the simpler court.
  const onUnity = () => page.evaluate(() => !!GM.ui.matchView.session.unity);
  assert(/^bm-match:/.test(await page.evaluate(() => desktopAPI.unityMatchUrl)), 'this copy has no Unity match in it');
  await page.waitForFunction(() => !GM.ui.matchView.session.unity || GM.ui.matchView.session.loaded === 1, null, { timeout: 240000 });
  assert(await onUnity(), 'the Unity match did not start');
  facts.secondsToMatch = (Date.now() - opened) / 1000;
  await shot('3-match-ready');
  // Clicked in the page, because a real click waits for frames that come seconds apart without a graphics card.
  const passTheCamera = () => page.waitForFunction(() => {
    const leave = document.querySelector('[data-leave]');
    if (leave) leave.click();
    return !!leave;
  }, null, { timeout: 8000, polling: 200 }).catch(() => {});
  /** Skips the scenes and says the first line of every step. */
  const talk = async () => {
    await page.waitForFunction(() => {
      const { speech } = GM.ui.matchView.session;
      if (!speech.ready) GM.ui.matchView.run('nextscene');
      return speech.ready;
    }, null, { timeout: 120000, polling: 1000 });
    await page.evaluate(() => {
      const { run, session } = GM.ui.matchView;
      while (session.speech.step) run(`say:${session.speech.step.options[0].id}`);
    });
    await pause(3000);
  };
  await page.evaluate(() => GM.ui.matchView.run('intro'));
  // The locker room: scenes, then what the coach says, then out to the show.
  // Some nights the courtside camera is waiting before it.
  await page.waitForFunction(() => {
    const leave = document.querySelector('[data-leave]');
    if (leave) leave.click();
    return GM.ui.matchView.session.speech;
  }, null, { timeout: 60000, polling: 200 });
  await pause(4000);
  await shot('3-match-locker-room');
  await talk();
  await shot('3-match-pregame-talk');
  await page.evaluate(() => GM.ui.matchView.run('roomout'));
  await page.waitForFunction(() => GM.ui.matchView.session.caption, null, { timeout: 420000, polling: 200 });
  await shot('3-match-intro');
  await page.evaluate(() => GM.ui.matchView.run('nextintro'));
  await pause(3000);
  // "Skip to tip-off" has to end the show in Unity as well, or the clock stands at 12:00.
  await page.evaluate(() => GM.ui.matchView.run('tip'));
  // Without a graphics card the match plays in slow motion, so this only waits for the ball to be live.
  await page.waitForFunction(() => GM.ui.matchView.session.match.clock < 720 || !GM.ui.matchView.session.unity, null, { timeout: 240000 });
  assert(await onUnity(), 'the Unity match stopped during play');
  await shot('3-match');
  const clock = () => page.evaluate(() => GM.ui.matchView.session.playback.frame().clock);
  const from = await clock();
  await page.evaluate(() => GM.ui.matchView.run('camera:coach'));
  await pause(8000);
  facts.matchSecondsIn8 = from - (await clock());
  await shot('3-match-coach-camera');
  facts.pace = await page.evaluate(() => GM.ui.matchView.session.pace);
  assert(facts.pace <= 30, `the match draws ${facts.pace} pictures a second, which is hot for a laptop`);
  await page.evaluate(() => GM.ui.matchView.run('timeout'));
  await page.waitForFunction(() => GM.ui.matchView.session.overlay === 'timeout', null, { timeout: 180000 });
  await pause(6000);
  await shot('3-match-timeout');
  const paused = await clock();
  await page.evaluate(() => GM.ui.matchView.run('resume'));
  // The clock waits for the huddle to break up and the ball to come in, which takes minutes in slow motion.
  await page.waitForFunction(c => GM.ui.matchView.session.playback.frame().clock < c, paused, { timeout: 420000 });
  await page.evaluate(() => GM.ui.matchView.run('skip:end'));
  await page.waitForFunction(() => GM.ui.matchView.session.stage === 'final', null, { timeout: 180000 });
  assert(await onUnity(), 'the Unity match stopped before the end');
  facts.score = await page.evaluate(() => GM.ui.matchView.session.match.sides.map(side => side.score));
  await pause(1000);
  await passTheCamera();
  await shot('4-final-score');
  await page.evaluate(() => GM.ui.matchView.run('room'));
  await talk();
  await shot('4-final-talk');
  await page.evaluate(() => GM.ui.matchView.run('roomout'));
  // After a win they celebrate on the way out: about sixty pictures, which takes minutes without a graphics card.
  await page.waitForFunction(() => GM.ui.matchView.session.overlay === 'final', null, { timeout: 420000 });
  await page.evaluate(() => GM.ui.matchView.run('finish'));
  const after = await progress(page);
  assert(after.gamesPlayed > before.gamesPlayed, 'the coached match was not counted');

  const fullScreen = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
  if (facts.platform !== 'darwin') {
    const pressF11 = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' }));
    await pressF11();
    await pause(1500);
    facts.fullScreen = await fullScreen();
    await pressF11();
    await pause(1000);
  }
  await app.close();

  const again = await open();
  assert.deepEqual(await progress(again.page), after, 'the save did not survive a restart');
  await again.shot('5-after-restart');
  facts.save = after;
  await again.app.close();

  assert.deepEqual(problems, []);
  console.log('The game works:', JSON.stringify(facts, null, 2));
}

main().catch(err => {
  console.error(err, problems);
  process.exit(1);
});
