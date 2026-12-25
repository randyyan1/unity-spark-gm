(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  const GROUND = '#0d0d10';
  const FALLBACK = ['#3a4252', '#c9ced8'];

  const parse = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const toHex = rgb => `#${rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

  function mix(a, b, t) {
    const [x, y] = [parse(a), parse(b)];
    return toHex(x.map((v, i) => v + (y[i] - v) * t));
  }

  function luminance(hex) {
    const [r, g, b] = parse(hex).map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  function saturation(hex) {
    const rgb = parse(hex);
    const max = Math.max(...rgb);
    return max ? (max - Math.min(...rgb)) / max : 0;
  }

  /** Lightens a colour until it can be read on the dark ground. */
  function readable(hex) {
    let out = hex;
    for (let i = 0; i < 12 && contrast(out, GROUND) < 6; i++) out = mix(out, '#ffffff', 0.12);
    return out;
  }

  const cache = {};

  /** Every colour the interface needs from one club, worked out from its two kit colours. */
  function clubColors(teamId) {
    if (cache[teamId]) return cache[teamId];
    const [primary, secondary] = GM.data.TEAM_COLORS[teamId] || FALLBACK;
    const accent = saturation(secondary) > 0.45 ? readable(secondary) : readable(primary);
    const field = contrast(primary, '#ffffff') < 4.5 ? mix(primary, '#000000', 0.28) : primary;
    cache[teamId] = {
      primary: field,
      secondary,
      deep: mix(field, '#000000', 0.55),
      accent,
      ink: contrast(accent, '#0d0d10') > contrast(accent, '#ffffff') ? '#0d0d10' : '#ffffff'
    };
    return cache[teamId];
  }

  /** Inline custom properties that put one element in another club's colours. */
  function clubVars(teamId) {
    const c = clubColors(teamId);
    return `--club:${c.primary};--club-2:${c.secondary};--club-deep:${c.deep};--accent:${c.accent};--accent-ink:${c.ink}`;
  }

  /** The whole interface wears the user's club. */
  function applyTheme() {
    const root = document.documentElement;
    clubVars(GM.core.getUserTeam().id).split(';').forEach(pair => {
      const at = pair.indexOf(':');
      root.style.setProperty(pair.slice(0, at), pair.slice(at + 1));
    });
  }

  Object.assign(GM.ui, { clubColors, clubVars, applyTheme });
})(window.GM = window.GM || {});
