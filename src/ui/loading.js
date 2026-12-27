(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // The one loading bar of the game: a line of plain text over a thin bar in the club's colour. Its look is in styles/loading.css.

  /** `side` is extra html at the right end of the text, such as a button. */
  function loadBar(text, percent = 0, side = '') {
    return `<div class="loadbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}">
      <div class="loadbar-text"><span>${text}</span>${side}</div>
      <div class="loadbar-track"><i style="transform:scaleX(${percent / 100})"></i></div>
    </div>`;
  }

  /** Moves a bar already on screen. Pass an empty text to keep the one it shows. */
  function setLoadBar(root, text, percent) {
    const bar = root.querySelector('.loadbar');
    if (!bar) return;
    bar.setAttribute('aria-valuenow', Math.round(percent));
    bar.querySelector('.loadbar-track i').style.transform = `scaleX(${percent / 100})`;
    if (text) bar.querySelector('.loadbar-text span').textContent = text;
  }

  Object.assign(GM.ui, { loadBar, setLoadBar });
})(window.GM = window.GM || {});
