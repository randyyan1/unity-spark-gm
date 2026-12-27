(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Windows that fill the screen while you do one thing, such as the trade desk. Pop-ups, matches and practices open on top.

  const windows = [];

  /** Leaving for another screen closes the window, so this is the screen it was opened over. */
  const screenNow = () => {
    const { view, foTab } = GM.core.getState().ui;
    return `${view}:${foTab}`;
  };

  /** True while something else is open over the windows and gets the keys first. */
  const covered = () => GM.ui.confirmOpen() || GM.ui.dayScreenOpen()
    || !!document.querySelector('#practice-view, #press-room, #office, #broadcast, #match-view:not(.hidden), #generic-modal-backdrop:not(.hidden)');

  /**
   * `draw` returns the inside of the window, or '' when there is nothing left to show, which closes it.
   * It is drawn again with the rest of the game and keeps its place in every list.
   */
  function fullWindow(id, label, draw) {
    let over = null;
    const host = () => document.getElementById(id);

    function redraw() {
      const el = host();
      if (!el) return;
      const html = over === screenNow() ? draw() : '';
      if (!html) return close();
      const lists = () => [el, ...el.querySelectorAll('[data-keep]')];
      const places = lists().map(x => x.scrollTop);
      el.innerHTML = html;
      GM.ui.linkPlayers(el);
      lists().forEach((x, i) => { x.scrollTop = places[i] || 0; });
    }

    function open() {
      if (!host()) {
        const el = document.createElement('section');
        el.id = id;
        el.className = 'full-window';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', label);
        // Beside the pop-ups in the page, below them in the pile.
        document.getElementById('app-shell').after(el);
      }
      over = screenNow();
      redraw();
      focus();
    }

    /** Puts the keyboard on the main button. */
    function focus() {
      host()?.querySelector('.btn-go, .window-close')?.focus({ preventScroll: true });
    }

    function close() {
      host()?.remove();
    }

    const self = { open, close, redraw, focus, isOpen: () => !!host() };
    windows.push(self);
    return self;
  }

  /** The strip at the top: what this is, and the way back. */
  const windowHead = (title, note, middle, close) => `
    <header class="window-head">
      <div><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</div>
      ${middle}
      <button class="btn btn-plain window-close" onclick="${close}"><span>Close</span></button>
    </header>`;

  const renderAll = GM.ui.renderAll;
  GM.ui.renderAll = function (...args) {
    renderAll.apply(this, args);
    windows.forEach(w => w.redraw());
  };

  // First in line, so an Escape that closes a pop-up is not also taken as one for the window below it.
  window.addEventListener('keydown', e => {
    const top = windows.find(w => w.isOpen());
    if (e.key !== 'Escape' || !top || covered()) return;
    e.preventDefault();
    top.close();
  }, true);

  Object.assign(GM.ui, { fullWindow, windowHead, closeWindows: () => windows.forEach(w => w.close()) });
})(window.GM = window.GM || {});
