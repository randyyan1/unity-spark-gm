(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  const markOf = teamId => GM.data.CLUB_MARKS[teamId] || GM.data.CLUB_MARKS.none;

  /** Letters bent round a circle, centred at the top, or at the bottom and still the right way up. */
  function bend(g, text, radius, font, below) {
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const wide = [...text].map(ch => g.measureText(ch).width + radius * 0.022);
    let at = -wide.reduce((a, b) => a + b, 0) / 2;
    [...text].forEach((ch, i) => {
      const turn = (at + wide[i] / 2) / radius;
      at += wide[i];
      g.save();
      g.rotate(below ? -turn : turn);
      g.translate(0, below ? radius : -radius);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  }

  /**
   * A club's round logo in a square of `size`: its mark in the middle, the city over it and the name under it.
   * scripts/build-logos.js draws the same one for centre court in the Unity match.
   */
  function drawLogo(g, club, size, { primary, secondary, ink }) {
    const disc = (r, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); };
    g.save();
    g.scale(size / 1000, size / 1000);
    g.translate(500, 500);
    disc(500, secondary);
    disc(478, primary);
    disc(342, secondary);
    disc(328, primary);
    g.fillStyle = ink;
    const name = club.nick.toUpperCase(), city = club.city.toUpperCase();
    bend(g, city, 409, `700 ${city.length > 12 ? 92 : 104}px "Barlow Condensed", "Arial Narrow", sans-serif`);
    bend(g, name, 409, `700 ${name.length > 12 ? 92 : 104}px "Barlow Condensed", "Arial Narrow", sans-serif`, true);
    [-1, 1].forEach(side => { g.fillStyle = secondary; g.beginPath(); g.arc(side * 410, 0, 17, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = ink;
    g.scale(0.96, 0.96);
    g.translate(-256, -256);
    g.fill(new Path2D(markOf(club.id)));
    g.restore();
  }

  /** The mark alone, as a picture inside a line of text. */
  const markTag = teamId => `<svg class="mark" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="${markOf(teamId)}"/></svg>`;

  Object.assign(GM.figure, { drawLogo, markTag });
})(window.GM = window.GM || {});
