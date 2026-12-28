(function (GM) {
  'use strict';

  /**
   * Every club a player has been with. p.clubLog is a short text, oldest first: "UTA 2019|FA 2023|BOS 2024" means Utah
   * from the 2019-20 season, a year without a club, then Boston. Players who were here before the career began get the
   * years they never played in this save written once, from their draft year, first club and time at the current one.
   */

  const NONE = 'FA';
  const HOPS = [[7, 2], [4, 1]]; // Years between the first club and this one, and how many clubs that leaves room for.

  /** The year the running season started in. A move in the summer counts for the season that comes next. */
  const yearOf = state => state.year - (state.phaseIndex === 6 ? 0 : 1);

  const open = p => (p.clubLog ? p.clubLog.split('|').map(x => x.split(' ')).map(([id, year]) => ({ id, year: Number(year) })) : []);

  function keep(p, log) {
    p.clubLog = log.filter((x, i) => !i || x.id !== log[i - 1].id).map(x => `${x.id} ${x.year}`).join('|');
  }

  function write(state, p) {
    const now = { id: p.teamId || NONE, year: yearOf(state) };
    const played = GM.records.seasonsOf(p).reverse()
      .map(h => ({ id: (state.teams.find(t => t.short === h.team) || {}).id || NONE, year: state.year - 1 - (state.season - h.season) }));
    const first = (p.draft && p.draft.teamId) || GM.story.of(p).first;
    const start = Math.min(p.draft ? p.draft.year : now.year, now.year, played.length ? played[0].year : now.year);
    const next = played[0] || { id: now.id, year: p.teamId ? Math.max(start + 1, now.year - Math.max(0, state.season - (p.joinedSeason || state.season))) : now.year };
    if (!first || first === next.id || start >= next.year) return keep(p, [{ id: next.id, year: Math.min(start, next.year) }, ...played, now]);
    const [, hops] = HOPS.find(([years]) => next.year - start >= years) || [0, 0];
    const others = state.teams.filter(t => t.id !== first && t.id !== next.id).sort((a, b) => GM.core.hash01(`${p.id}:${a.id}`) - GM.core.hash01(`${p.id}:${b.id}`));
    const between = others.slice(0, hops).map((t, i) => ({ id: t.id, year: start + Math.round(((next.year - start) * (i + 1)) / (hops + 1)) }));
    return keep(p, [{ id: first, year: start }, ...between, next, ...played.slice(1), now]);
  }

  /** Writes down who moved. Called every day, and when a career is opened. */
  function note(state) {
    state.players.forEach(p => {
      if (!p.clubLog) return write(state, p);
      const id = p.teamId || NONE;
      const at = p.clubLog.lastIndexOf('|') + 1;
      if (p.clubLog.startsWith(`${id} `, at)) return undefined;
      return keep(p, [...open(p), { id, year: yearOf(state) }]);
    });
  }

  /** The clubs in order, as { id, from, to }. `to` is null for where the player is now. A summer between two clubs is left out. */
  function spans(p) {
    const log = open(p);
    return log.map((x, i) => ({ id: x.id === NONE ? null : x.id, from: x.year, to: log[i + 1] ? log[i + 1].year : null })).filter(s => s.id || s.to !== s.from);
  }

  /** The club where two players were together, and until when, or null. */
  function shared(a, b) {
    const theirs = spans(b);
    const now = GM.core.getState().year;
    return spans(a).filter(s => s.id).flatMap(s => theirs.filter(t => t.id === s.id)
      .map(t => ({ id: s.id, from: Math.max(s.from, t.from), to: Math.min(s.to ?? now, t.to ?? now) })))
      .filter(s => s.to > s.from).pop() || null;
  }

  GM.clubs = { note, spans, shared };
})(window.GM = window.GM || {});
