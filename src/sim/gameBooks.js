(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // The full box score of every game your club plays, kept with the game itself, so it goes when the next schedule is made.
  // Kept short because a career holds about a hundred at a time: "id|name|32 28 7 4 1 0 2 10 19 3 7 5 6 2;..." for each side.

  const KEYS = ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'to', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'pf'];

  const misses = mean => Math.max(0, Math.round(mean + GM.sim.gauss() * Math.sqrt(mean) * 0.5));

  /**
   * Shots, turnovers and fouls for a simulated line. The shots always add up to the points it already has.
   * Misses come mostly with minutes, so the side that scored more usually shot better.
   */
  function fillLine(line) {
    const { chanceCount } = GM.sim;
    const rest = line.pts - line.tpm * 3;
    let ftm = Math.min(rest, chanceCount(line.pts * 0.155));
    if ((rest - ftm) % 2) ftm += 1;
    const twos = (rest - ftm) / 2;
    const fgm = twos + line.tpm;
    const tpa = line.tpm + misses(line.tpm * 0.35 + line.min * 0.077);
    return {
      ...line,
      to: chanceCount(line.min * 0.055),
      fgm,
      fga: twos + misses(twos * 0.3 + line.min * 0.07) + tpa,
      tpa,
      ftm,
      fta: ftm + chanceCount(ftm * 0.28),
      pf: Math.min(6, chanceCount(line.min * 0.082))
    };
  }

  /** One side as text. `box` is what happened on the floor in a game you coached. */
  function writeSide(players, lines, box) {
    return players.map(p => {
      const b = box?.[p.id];
      const line = b ? { ...lines[p.id], to: b.to, fgm: b.fgm, fga: b.fga, tpa: b.tpa, ftm: b.ftm, fta: b.fta, pf: b.pf } : fillLine(lines[p.id]);
      return `${p.id}|${p.name}|${KEYS.map(key => line[key]).join(' ')}`;
    }).join(';');
  }

  /** One side as [{ id, name, min, pts, ... }], most minutes first. */
  function readSide(text) {
    return text.split(';').filter(Boolean).map(row => {
      const [id, name, numbers] = row.split('|');
      const values = numbers.split(' ').map(Number);
      return { id, name, ...Object.fromEntries(KEYS.map((key, i) => [key, values[i]])) };
    }).sort((a, b) => b.min - a.min || b.pts - a.pts);
  }

  const total = lines => Object.fromEntries(KEYS.map(key => [key, lines.reduce((sum, l) => sum + l[key], 0)]));

  /** What a played game keeps, or nothing when your club was not in it. */
  const keepBook = result => (result.book ? { day: result.day, book: result.book } : {});

  /** Your game on a day of this season, if its box score was kept. */
  function bookedGame(state, day) {
    const season = (state.schedule || []).flatMap(r => r.games);
    const playoffs = state.playoffs ? GM.sim.userPlayoffGames(state) : [];
    return [...playoffs, ...season].find(g => g.book && g.day === day) || null;
  }

  Object.assign(GM.sim, { writeSide, readSide, sideTotal: total, keepBook, bookedGame });
})(window.GM = window.GM || {});
