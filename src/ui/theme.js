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

  function toHsl(hex) {
    const [r, g, b] = parse(hex).map(v => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  }

  function fromHsl(h, s, l) {
    const f = n => {
      const k = (n + h / 30) % 12;
      return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
    };
    return toHex([f(0), f(8), f(4)]);
  }

  /** Brightens a colour, keeping it vivid, until it can be read on the dark ground. */
  function readable(hex) {
    const [h, s, l] = toHsl(hex);
    let level = l;
    while (level < 0.9 && contrast(fromHsl(h, s, level), GROUND) < 7) level += 0.02;
    return fromHsl(h, Math.min(s, 0.82), level);
  }

  const cache = {};

  /** Every colour the interface needs from one club, worked out from its two kit colours. `pair` is for clubs that are not in the league yet. */
  function clubColors(teamId, pair = GM.data.TEAM_COLORS[teamId] || FALLBACK) {
    const known = cache[teamId];
    if (known && known.pair === pair.join()) return known.colors;
    const [primary, secondary] = pair;
    const accent = toHsl(secondary)[1] > 0.6 && secondary !== primary ? readable(secondary) : readable(primary);
    const field = contrast(primary, '#ffffff') < 4.5 ? mix(primary, '#000000', 0.28) : primary;
    const [h, s, l] = toHsl(field);
    const colors = {
      primary: field,
      secondary,
      deep: mix(field, '#000000', 0.55),
      // Neighbours on the colour wheel, for the gradients.
      warm: fromHsl((h + 34) % 360, s * 0.86, Math.min(0.42, l * 1.12)),
      cool: fromHsl((h + 326) % 360, s * 0.9, Math.min(0.36, l * 0.95)),
      accent,
      ink: contrast(accent, '#0d0d10') > contrast(accent, '#ffffff') ? '#0d0d10' : '#ffffff'
    };
    cache[teamId] = { pair: pair.join(), colors };
    return colors;
  }

  /** Inline custom properties that put one element in another club's colours. */
  function clubVars(teamId, pair) {
    const c = clubColors(teamId, pair);
    return `--club:${c.primary};--club-2:${c.secondary};--club-deep:${c.deep};--hue-a:${c.warm};--hue-b:${c.cool};--accent:${c.accent};--accent-ink:${c.ink}`;
  }

  /** The whole interface wears the user's club. */
  function applyTheme() {
    const root = document.documentElement;
    clubVars(GM.core.getUserTeam().id).split(';').forEach(pair => {
      const at = pair.indexOf(':');
      root.style.setProperty(pair.slice(0, at), pair.slice(at + 1));
    });
  }

  /** The text font. The menu needs it before there is a career, so it is kept beside the save as well. */
  function fontNow() {
    const state = GM.core.peekState();
    if (state) return state.ui.font;
    try {
      return localStorage.getItem('bm_type') || 'source';
    } catch {
      return 'source';
    }
  }

  const applyFont = font => ['inter', 'lexend', 'barlow'].forEach(f => document.body.classList.toggle(`font-${f}`, font === f));

  Object.assign(GM.ui, { clubColors, clubVars, applyTheme, fontNow, applyFont });
})(window.GM = window.GM || {});
