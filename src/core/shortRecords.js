(function (GM) {
  'use strict';

  // Hundreds of players each carry a few years of records, which make up a large part of a saved career.
  // They are kept in a short form here. Everyone else reads and writes them through GM.records.
  // Careers saved before this keep the long form until they are opened, see shorten().
  // The short forms have names of their own (moveBook, seasons), so an older copy of the game does not trip over them:
  // it sees players without moves or past seasons, starts new ones, and hands ours back untouched.

  const KINDS = ['dribble', 'shot', 'finish', 'pass'];
  const LOOKS = ['handle', 'form'];
  const SEASON = ['season', 'team', 'gp', 'pts', 'reb', 'ast', 'ovr'];
  const SEASONS_KEPT = 15;
  // What only matters until a prospect has a club.
  const PROSPECT_ONLY = ['seenOvr', 'stock', 'lastRank', 'openRank', 'measured', 'worked', 'ovr', 'pa'];

  // ---- the moves a player has learned -----------------------------------------
  // "2061|20|8d2,7d0|3 -21.9 120,0 -1.9 109|||" is: the favourites at the end of last season, the two looks, what changed
  // in which season, and then for each kind of move the gain and the tries. A move is its place in GM.data.MOVES,
  // so new moves go at the end of their list there.

  const LETTER = { dribble: 'd', shot: 's', finish: 'f', pass: 'p', handle: 'h', form: 'j' };
  const kindOf = Object.fromEntries(Object.entries(LETTER).map(([kind, letter]) => [letter, kind]));
  const code = (kind, id) => {
    const at = GM.data.MOVES[kind].findIndex(m => m.id === id);
    return at < 0 ? '-' : at.toString(36);
  };
  const idOf = (kind, at) => GM.data.MOVES[kind][parseInt(at, 36)]?.id;
  const split = (text, by) => (text ? text.split(by) : []);

  /** What a player has learned, as { was, look, log, dribble, shot, finish, pass }, or null for someone who has learned nothing yet. */
  function openMoves(p) {
    if (!p.moveBook) return null;
    const [was, look, log, ...rows] = p.moveBook.split('|');
    const moves = {
      was: Object.fromEntries(KINDS.map((kind, i) => [kind, idOf(kind, was[i])])),
      log: split(log, ',').map(entry => {
        const [, season, letter, at] = entry.match(/^(\d+)(\D)(.+)$/);
        return [Number(season), kindOf[letter], idOf(kindOf[letter], at)];
      })
    };
    if (look) moves.look = Object.fromEntries(LOOKS.map((kind, i) => [kind, idOf(kind, look[i])]));
    KINDS.forEach((kind, i) => {
      if (!rows[i]) return;
      moves[kind] = Object.fromEntries(rows[i].split(',').map(row => {
        const [at, gain, tried] = row.split(' ');
        return [idOf(kind, at), [Number(gain), Number(tried)]];
      }));
    });
    return moves;
  }

  function keepMoves(p, moves) {
    const known = (kind, id) => code(kind, id) !== '-';
    p.moveBook = [
      KINDS.map(kind => code(kind, moves.was[kind])).join(''),
      moves.look ? LOOKS.map(kind => code(kind, moves.look[kind])).join('') : '',
      moves.log.filter(([, kind, id]) => known(kind, id)).map(([season, kind, id]) => season + LETTER[kind] + code(kind, id)).join(','),
      ...KINDS.map(kind => Object.entries(moves[kind] || {}).filter(([id]) => known(kind, id)).map(([id, row]) => [code(kind, id), ...row].join(' ')).join(','))
    ].join('|');
  }

  // ---- the seasons a player has behind them -----------------------------------

  /** Past seasons, the last one first, each as { season, team, gp, pts, reb, ast, ovr }. */
  const seasonsOf = p => (p.seasons || []).map(row => Object.fromEntries(SEASON.map((key, i) => [key, row[i]])));

  function addSeason(p, season) {
    p.seasons = [SEASON.map(key => season[key]), ...(p.seasons || [])].slice(0, SEASONS_KEPT);
  }

  // ---- how a player came into the league --------------------------------------

  /** Once the draft is over, only the pick, the club and the media rank are still shown. */
  function closeDraftFile(p) {
    PROSPECT_ONLY.forEach(key => { delete p.draft[key]; });
  }

  // ---- careers saved in the long form -----------------------------------------

  const isLong = state => (state.players || []).some(p => p.moves || p.history);

  function shorten(state) {
    const running = state.draft && state.draft.stage !== 'done' ? state.draft.year : null;
    (state.players || []).forEach(p => {
      // With both forms, the career was played in an older copy in between: its seasons are the newest, its moves began from nothing.
      if (p.moves && !p.moveBook) keepMoves(p, p.moves);
      [...(p.history || [])].reverse().forEach(season => addSeason(p, season));
      delete p.moves;
      delete p.history;
      if (p.draft && p.draft.year !== running) closeDraftFile(p);
    });
  }

  GM.records = { openMoves, keepMoves, seasonsOf, addSeason, closeDraftFile, isLong, shorten };
})(window.GM = window.GM || {});
