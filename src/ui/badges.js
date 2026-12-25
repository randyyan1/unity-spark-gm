(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // Badge metals by tier: none, bronze, silver, gold, hall of fame.
  const METALS = [
    ['#4a4a52', '#2c2c32', '#8c8c90'],
    ['#c88552', '#7a431f', '#2b1405'],
    ['#eef1f3', '#97a1a9', '#1c2226'],
    ['#ffe07a', '#c98a12', '#2e1f00'],
    ['#b77bff', '#5a1fb0', '#ffffff']
  ];
  const FLAW = ['#8e3440', '#4a141d', '#ffc2c2'];
  const GLYPHS = {
    Shooting: '<circle cx="20" cy="21" r="8" fill="none" stroke-width="2.6"/><circle cx="20" cy="21" r="2.6" stroke="none" fill="var(--ink)"/>',
    Playmaking: '<path d="M12 25 C14 16 20 14 27 16 M22 11.5 L28 16 L23.5 22" fill="none" stroke-width="2.8"/>',
    Finishing: '<path d="M20 11 C27 17 28 21 26 26 C24 30 16 30 14 26 C12.6 22.5 15 20 16.5 18 C17 21 19 21 19.5 19 C20 16.5 19 14 20 11 Z" stroke="none" fill="var(--ink)"/>',
    Defense: '<path d="M20 11 L28 14 L28 20 C28 25.5 24 29 20 31 C16 29 12 25.5 12 20 L12 14 Z" fill="none" stroke-width="2.6"/>',
    Mentality: '<path d="M22 10.5 L13.5 22.5 H19 L17.5 31.5 L27 18.5 H21 Z" stroke="none" fill="var(--ink)"/>',
    Flaw: '<path d="M20 12 V23 M20 29.2 V29.4" fill="none" stroke-width="3.4"/>'
  };

  let serial = 0;

  /** Hexagonal badge in the metal of its tier, with its name beside it. Flaws are red. */
  function badge(b) {
    const { BADGE_CATALOG, BADGE_TIERS } = GM.data;
    const def = BADGE_CATALOG.find(x => x.id === b.id) || { label: b.id, cat: 'Shooting' };
    const [a, c, ink] = def.flaw ? FLAW : METALS[b.tier] || METALS[0];
    const note = def.flaw ? 'Flaw' : b.tier ? `${BADGE_TIERS[b.tier]}, ${def.cat.toLowerCase()}` : 'Locked';
    serial += 1;
    return `<span class="badge" title="${def.label}, ${note}" style="--ink:${ink}">
      <svg viewBox="0 0 40 42" aria-hidden="true"><defs><linearGradient id="bg${serial}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><path d="M20 1 L38 11 L38 31 L20 41 L2 31 L2 11 Z" fill="url(#bg${serial})"/><path d="M20 4.5 L35 12.8 L35 29.2 L20 37.5 L5 29.2 L5 12.8 Z" fill="none" stroke="${ink}" stroke-opacity=".25"/><g stroke="${ink}" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[def.cat] || GLYPHS.Shooting}</g></svg>
      <span><b>${def.label}</b><small>${note}</small></span>
    </span>`;
  }

  GM.ui.badge = badge;
})(window.GM = window.GM || {});
