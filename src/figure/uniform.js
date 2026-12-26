(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // [family, weight, how wide letters are drawn, how tall capitals are for the size]. All free fonts, see styles/fonts/README.md.
  const FONTS = {
    college: ['Graduate', 400, 0.95, 0.72],
    slab: ['Alfa Slab One', 400, 0.86, 0.73],
    block: ['Saira Extra Condensed', 800, 1.1, 0.7],
    heavy: ['Anton', 400, 1, 0.86],
    round: ['Changa One', 400, 1, 0.68],
    square: ['Russo One', 400, 0.84, 0.72],
    tall: ['Big Shoulders Display', 900, 1.05, 0.8],
    speed: ['Racing Sans One', 400, 0.95, 0.7],
    script: ['Lobster', 400, 1, 0.75],
    western: ['Rye', 400, 0.85, 0.72]
  };
  const fontOf = name => FONTS[name] || FONTS.heavy;

  // The lettering of a script or western word does not suit numbers, so those clubs wear plainer ones.
  const NUMBERS = { script: 'round', western: 'college', speed: 'square' };
  const cutOf = teamId => GM.data.UNIFORMS[teamId] || GM.data.UNIFORMS.none;
  const numbersOf = teamId => { const { font } = cutOf(teamId); return NUMBERS[font] || font; };

  /** The fonts have to be in memory before anything can be lettered. */
  let ready = null;
  const lettering = () => ready || (ready = Promise.all(Object.values(FONTS).map(([family, weight]) => document.fonts.load(`${weight} 40px "${family}"`))).catch(() => {}));

  /** Letters in a row, `tall` high and at most `most` wide, with every letter placed on the arch by itself. `paint` draws one. */
  function letter(g, value, x, y, tall, most, font, { arch = 0, slant = 0 } = {}, paint) {
    if (!value) return 0;
    const [family, weight, wide, cap] = fontOf(font);
    g.save();
    g.font = `${weight} ${tall / cap}px "${family}", "Barlow Condensed", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const script = font === 'script';
    const gap = script ? 0 : tall * 0.05;
    const parts = script ? [value] : [...value];
    const widths = parts.map(ch => (ch === ' ' ? tall * 0.3 : g.measureText(ch).width) * wide + gap);
    const full = widths.reduce((a, b) => a + b, 0) - gap;
    const fit = Math.min(1, most / full);
    g.translate(x, y + tall / 2);
    g.transform(1, -slant, 0, 1, 0, 0);
    let at = -full / 2;
    parts.forEach((ch, i) => {
      const middle = (at + (widths[i] - gap) / 2) * fit, k = middle / (most / 2);
      at += widths[i];
      if (ch === ' ') return;
      g.save();
      // An arch: the word stands on a curve, highest in the middle.
      g.translate(middle, arch * tall * 0.62 * (k * k - 0.4));
      g.transform(1, arch * tall * 1.24 * k / (most / 2) * 0.8, 0, 1, 0, 0);
      g.scale(wide * fit, 1);
      paint(g, ch);
      g.restore();
    });
    g.restore();
    return full * fit;
  }

  /** The college face is thin, so it is sewn a little fatter. */
  const stroke = (font, tall) => (font === 'college' ? tall * 0.05 : 0);

  /** Letters with a rim, and with a second one outside it where the club has a second colour to show. */
  function sewn(g, value, x, y, tall, most, font, shape, { ink, rim, outer }) {
    const width = tall * (tall > 120 ? 0.075 : 0.1);
    const pass = (colour, line) => letter(g, value, x, y, tall, most, font, shape, (c, ch) => {
      c.lineJoin = 'round';
      c.lineWidth = line;
      c.strokeStyle = c.fillStyle = colour;
      if (line) c.strokeText(ch, 0, 0);
      c.fillText(ch, 0, 0);
    });
    if (outer) pass(outer, width * 2.3);
    if (rim) pass(rim, width * 1.2);
    pass(ink, stroke(font, tall));
  }

  Object.assign(GM.figure, { uniform: { FONTS, cutOf, numbersOf, lettering, letter, sewn, stroke } });
})(window.GM = window.GM || {});
