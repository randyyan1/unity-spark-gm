(function (GM) {
  'use strict';

  GM.sim = GM.sim || {};

  // What happened on a day, worked out by comparing the league before and after it. The day screen shows this.

  const LABEL = { result: 'Result', injury: 'Medical', offer: 'Offer', squad: 'Squad', board: 'Board', scout: 'Scouting', finance: 'Finance', contract: 'Contract', awards: 'Award', draft: 'Draft' };

  const cashOf = () => GM.core.getUserTeam().finances?.cash || 0;
  const mine = (state, g) => g.homeId === state.userTeamId || g.awayId === state.userTeamId;

  /** Every playoff game so far, whichever round it was in. */
  function playoffGames(state) {
    const po = state.playoffs;
    return po ? [...(po.past || []).flatMap(r => r.series), ...po.series].flatMap(s => s.games || []) : [];
  }

  function dayBefore(state) {
    return {
      season: state.season,
      day: state.dayOfYear,
      gamesPlayed: state.gamesPlayed,
      playoffGames: new Set(playoffGames(state)),
      cash: cashOf(),
      match: state.lastMatch,
      report: (state.scoutReports || [])[0],
      inbox: new Set((state.inbox || []).map(m => m.id))
    };
  }

  /** All results of the day. The regular season keeps them per round, the playoffs per series. */
  function resultsOf(state, before) {
    if (state.season !== before.season) return [];
    const round = state.gamesPlayed > before.gamesPlayed ? GM.sim.getRound(state, state.gamesPlayed) : null;
    if (round) return round.games.filter(g => g.hScore != null);
    return playoffGames(state).filter(g => !before.playoffGames.has(g));
  }

  function trainingLine(state) {
    const team = GM.core.getUserTeam();
    const practice = GM.sim.practiceToday(state, team);
    const plan = practice ? practice.sessions : GM.sim.dayPlan(state, state.dayOfYear).sessions;
    const names = [...new Set(plan)].map(id => GM.data.TRAINING_SESSIONS[id]?.label.toLowerCase()).filter(Boolean);
    const text = names.join(' and ');
    if (practice) return `${practice.how === 'led' ? 'You led' : 'The staff led'} practice, graded ${practice.grade}: ${text}`;
    return text ? `${text[0].toUpperCase()}${text.slice(1)}` : 'No session today';
  }

  function medicalLine(state, news) {
    const today = news.filter(m => m.category === 'injury');
    if (today.length) return today.map(m => m.title).join(', ');
    const out = GM.core.getTeamPlayers(state.userTeamId).filter(p => p.injury).length;
    return out ? `${GM.core.plural(out, 'player')} still out` : 'Everyone is fit';
  }

  function scoutingLine(state, before) {
    const report = (state.scoutReports || [])[0];
    if (report && report !== before.report) return `New report on ${GM.core.findPlayerById(report.playerId)?.name || 'a target'}`;
    const busy = state.scouts.filter(s => s.targetId);
    const scout = busy[state.dayOfYear % Math.max(1, busy.length)];
    const target = scout && GM.core.findPlayerById(scout.targetId);
    return target ? `${scout.name} is watching ${target.name}, ${Math.round(target.scoutKnowledge || 0)}% scouted` : 'No scouts on the road';
  }

  function moneyLine(before) {
    const cash = cashOf();
    const change = cash - before.cash;
    const now = `$${Math.round(cash)}M in cash`;
    return Math.abs(change) < 0.05 ? now : `${change > 0 ? '+' : '-'}$${Math.abs(change).toFixed(1)}M today, ${now}`;
  }

  /** The turn of the year has no games, so it tells you what the new season starts with. */
  function seasonLines(state) {
    const squad = GM.core.getTeamPlayers(state.userTeamId, 'NBA');
    const better = squad.filter(p => p.lastDelta > 0).length;
    const worse = squad.filter(p => p.lastDelta < 0).length;
    const first = GM.sim.nextUserMatch(state);
    const rival = first && GM.core.getTeam(first.homeId === state.userTeamId ? first.awayId : first.homeId);
    return [
      ['Squad', `${GM.core.plural(squad.length, 'player')} under contract`],
      ['Over the summer', `${better} improved, ${worse} declined`],
      ['Finances', `$${Math.round(cashOf())}M in cash`],
      ['The board wants', (state.board?.objectives || [])[0]?.title || 'A better season'],
      ['Opening night', rival ? `${first.homeId === state.userTeamId ? 'At home to' : 'Away at'} the ${rival.name}` : 'To be decided']
    ];
  }

  /** What the first fan to text said about today, when there was something to talk about. */
  function fanLine(state) {
    const chat = GM.fans.today(state);
    const [first] = chat ? GM.fans.messages(chat) : [];
    return first ? [['Fans', `“${first.text}” ${first.name}`]] : [];
  }

  function dayReport(state, before) {
    const played = state.lastMatch && state.lastMatch !== before.match ? state.lastMatch : null;
    const news = (state.inbox || []).filter(m => !before.inbox.has(m.id));
    const post = news.filter(m => m.category !== 'result');
    const newSeason = state.season !== before.season;
    return {
      newSeason,
      day: state.dayOfYear,
      from: before.day,
      match: played,
      won: !!played && (played.homeId === state.userTeamId) === (played.hScore > played.aScore),
      matchNote: news.find(m => m.category === 'result')?.body || '',
      results: resultsOf(state, before).filter(g => !mine(state, g)),
      news: post.map(m => ({ kind: LABEL[m.category] || 'News', title: m.title })),
      lines: newSeason ? seasonLines(state) : [
        ['Training', trainingLine(state)],
        ...(GM.sim.filmToday(state, GM.core.getUserTeam()) ? [['Film', `${state.film.how === 'led' ? 'You led the session' : 'The staff led the session'}, graded ${state.film.grade}`]] : []),
        ['Medical', medicalLine(state, news)],
        ['Scouting', scoutingLine(state, before)],
        ['Finances', moneyLine(before)],
        ['Inbox', post.length ? `${GM.core.plural(post.length, 'new message')}: ${post[0].title}` : 'Nothing new'],
        ...fanLine(state)
      ]
    };
  }

  /** The user's games in order, played ones and those on the book, with the next playoff game at the end. */
  function userGames(state) {
    const season = GM.sim.ensureSchedule(state).flatMap(r => r.games.filter(g => mine(state, g)).map(g => ({ ...g, no: r.round })));
    // A play-in game can come up before the playoff rounds exist, and it belongs on the list too.
    const next = GM.sim.nextUserMatch(state);
    if ((state.phaseIndex < 5 || !state.playoffs) && !next?.series) return season;
    return [...season, ...GM.sim.userPlayoffGames(state), ...(next?.series ? [{ ...next, no: next.series.aw + next.series.bw + 1 }] : [])];
  }

  Object.assign(GM.sim, { dayBefore, dayReport, userGames });
})(window.GM = window.GM || {});
