'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadUi = require('./loadUi');

const ROOT = path.join(__dirname, '..');

function openCareer() {
  const GM = loadUi();
  GM.core.resetState();
  return GM;
}

function screenText(GM) {
  return GM.testDocument.getElementById('main-content').textContent.replace(/\s+/g, ' ').trim();
}

test('src/ui scripts load in index.html order against a fake DOM', () => {
  const GM = loadUi();
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const expected = [...html.matchAll(/src="(src\/ui\/[^"]+)"/g)].map(m => m[1]);
  const ui = GM.loadedScripts.filter(src => src.startsWith('src/ui/'));
  assert.deepEqual(ui, expected);
  assert(ui.length > 0, 'expected src/ui scripts in index.html');
  assert.equal(typeof GM.ui.renderAll, 'function');
  assert.equal(typeof GM.actions.setNav, 'function');
  assert.equal(typeof GM.views.club, 'function');
  assert.equal(typeof GM.views.dynamics, 'function');
  assert.equal(typeof GM.views.tactics, 'function');
  assert.equal(typeof GM.views.frontoffice, 'function');
  assert.equal(typeof GM.ui.openPlayerModal, 'function');
});

test('Club, Dynamics, Tactics, Player, and Front Office open', () => {
  const GM = openCareer();
  const state = GM.core.getState();
  const player = GM.core.getTeamPlayers(state.userTeamId, 'NBA')[0];
  assert(player, 'career should have a roster player');

  const screens = [
    ['club', 'Club'],
    ['dynamics', 'Dynamics'],
    ['tactics', 'Tactics'],
    ['frontoffice', 'Front Office']
  ];

  for (const [view, label] of screens) {
    assert.doesNotThrow(() => GM.actions.setNav(view), `${label} threw while opening`);
    assert.equal(GM.core.getState().ui.view, view, `${label} did not become the current screen`);
    const text = screenText(GM);
    assert(text.length > 40, `${label} opened empty`);
    assert.doesNotMatch(text, /\bundefined\b|\bNaN\b|\[object /, `${label} showed broken text`);
  }

  assert.doesNotThrow(() => GM.ui.openPlayerModal(player.id), 'Player threw while opening');
  const modal = GM.testDocument.getElementById('generic-modal');
  const backdrop = GM.testDocument.getElementById('generic-modal-backdrop');
  assert(modal.innerHTML.includes(player.name), 'Player page did not show the player');
  assert.equal(backdrop.classList.contains('hidden'), false, 'Player page stayed closed');
});
