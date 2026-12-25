(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // The one confirmation pop-up of the game. It sits above every other pop-up, so what you were filling in stays as it was.

  let open = null;

  const layer = () => {
    let el = document.getElementById('confirm-layer');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'confirm-layer';
    el.className = 'hidden';
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (e.target === el) return answer(false);
      const pressed = e.target.closest('[data-answer]');
      if (pressed) answer(pressed.dataset.answer === 'yes');
    });
    return el;
  };

  /**
   * Asks before something happens.
   * `note` is a sentence on what will follow, `rows` a short list of [label, value] facts.
   * With `tone: 'danger'` Enter keeps things as they are; otherwise Enter goes ahead. Escape always steps back.
   */
  function confirm({ title, note = '', rows = [], yes = 'Confirm', no = 'Cancel', tone = 'primary', onYes, onNo }) {
    const el = layer();
    open = { onYes, onNo, from: document.activeElement };
    el.innerHTML = `
      <div class="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" ${note ? 'aria-describedby="confirm-note"' : ''}>
        <h3 id="confirm-title">${title}</h3>
        ${note ? `<p id="confirm-note">${note}</p>` : ''}
        ${rows.length ? `<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>` : ''}
        <footer>
          <button class="btn btn-plain btn-big" data-answer="no"><span>${no}</span></button>
          <button class="btn btn-${tone} btn-big" data-answer="yes"><span>${yes}</span></button>
        </footer>
      </div>`;
    el.classList.remove('hidden');
    el.querySelector(`[data-answer="${tone === 'danger' ? 'no' : 'yes'}"]`).focus();
  }

  /** Puts a list or slider back to what it was drawn with, because its change was turned down. */
  function putBack(control) {
    if (!control || !control.isConnected) return;
    if (control.tagName === 'SELECT') {
      const was = [...control.options].findIndex(o => o.defaultSelected);
      control.selectedIndex = Math.max(0, was);
    } else if (control.tagName === 'INPUT') control.value = control.type === 'file' ? '' : control.defaultValue;
  }

  /** Answers the question on screen. Tests and scripts can call this too. */
  function answer(yes) {
    if (!open) return;
    const { onYes, onNo, from } = open;
    open = null;
    layer().classList.add('hidden');
    layer().innerHTML = '';
    if (from && from.isConnected && from !== document.body) from.focus();
    if (yes) return onYes && onYes();
    if (onNo) onNo();
  }

  // Runs before any other key handler, so a key never reaches the match or a pop-up underneath.
  window.addEventListener('keydown', e => {
    if (!open) return;
    e.stopImmediatePropagation();
    const buttons = [...layer().querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      answer(false);
    } else if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      buttons[(Math.max(0, at) + 1) % buttons.length].focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      // Holding the key that opened the question must not answer it.
      e.preventDefault();
      if (at < 0) buttons[buttons.length - 1].focus();
      else if (!e.repeat) answer(buttons[at].dataset.answer === 'yes');
    }
  }, true);

  // ---- how often to ask -----------------------------------------------------

  /** 'all' asks on every button that changes something, 'big' only on what cannot be undone. */
  const confirmLevel = () => (GM.core.getState().ui.confirmLevel === 'big' ? 'big' : 'all');

  function setConfirmLevel(level) {
    if (level === 'big') GM.ui.keepChanges(true);
    GM.core.getState().ui.confirmLevel = level;
    GM.core.saveState();
    const card = document.getElementById('confirm-setting');
    if (card) card.outerHTML = confirmSetting();
  }

  /** The setting as a card, for the settings page. */
  function confirmSetting() {
    const choices = GM.ui.tabBar(confirmLevel(), [['all', 'Every button'], ['big', 'Big decisions only']], id => `GM.ui.setConfirmLevel('${id}')`);
    return `<div id="confirm-setting">${GM.ui.card('Ask me to confirm', `${choices}<p class="note">Big decisions are trades, contracts, draft picks, hiring, sponsors and changing job.</p>`)}</div>`;
  }

  Object.assign(GM.ui, { confirmLevel, setConfirmLevel, confirmSetting, confirm, answerConfirm: answer, confirmOpen: () => !!open, putBack });
})(window.GM = window.GM || {});
