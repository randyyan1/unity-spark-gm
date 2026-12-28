(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  /** What he works on, the rating behind it, and what the work has added so far. */
  function workCell(p) {
    const work = GM.sim.workOf(p);
    if (!work) return '<span data-sort="0" class="text-slate-400">–</span>';
    const key = GM.sim.workRating(work);
    const now = GM.core.attributesFor(p)[key];
    const up = Math.floor(p.skill?.[key] || 0);
    return `<span class="nowrap" data-sort="${now}">${GM.ui.attr(now)}${up ? ` <small class="text-emerald-300">+${up}</small>` : ''}</span>`;
  }

  function playersTab(team) {
    const { card, table, playerCell, chipPlayer, button, row, tag, empty, ovr } = GM.ui;
    const { formatHeight } = GM.core;
    const roster = GM.core.getTeamPlayers(team.id);
    const injured = roster.filter(p => p.injury);
    return `<div class="split wide-left fit-fill">
      ${card('Weekly Training & Badges', table(['OVR', 'Player', 'Works on', 'Rating', 'Badges', 'Tok', 'Trn', 'Gain'], roster.map(p => [
        ovr(GM.ui.knownRating(p)),
        playerCell(p, `${GM.core.posLabel(p)}, ${p.league === 'NBA' ? 'NBA' : 'GL'}`),
        GM.ui.workButton(p),
        workCell(p),
        `<div data-sort="${p.badges.reduce((n, b) => n + b.tier, 0)}">${GM.ui.badgeStrip(p, true)}</div>`,
        `<span class="nowrap" data-sort="${p.badgeTokens || 0}">${button(`+${p.badgeTokens || 0}`, `GM.actions.upgradePlayerBadge('${p.id}')`, 'primary', !(p.badgeTokens > 0))}</span>`,
        `<b class="${p.trainRating >= 7 ? 'text-emerald-300' : p.trainRating < 6 ? 'text-rose-300' : ''}">${(p.trainRating || 6.6).toFixed(1)}</b>`,
        `<span data-sort="${p.seasonGain || 0}">${p.seasonGain ? tag(`+${p.seasonGain}`, 'good') : '<span class="text-slate-400">–</span>'}</span>`
      ])), button('Use recommendations', 'GM.actions.takeWorkAdvice()'))}
      ${card(`Injuries (${injured.length})`, injured.map(p => row(`${chipPlayer(p)} <small>${formatHeight(p.heightCm).split(' (')[0]}</small>`, `<b class="text-rose-300">${p.injury.name}, ${p.injury.daysLeft}d</b>`)).join('') || empty('No active injuries.'))}
    </div>`;
  }

  /** Who the staff would give him, and why. One click makes the pair. */
  function advised(p, advice, group) {
    if (!advice) return '<span class="text-slate-400">Nobody suitable</span>';
    const name = GM.core.findPlayerById(advice.mentorId).name;
    const who = group?.mentorId === advice.mentorId ? `<b>${name}</b>` : `<button class="link mentor-advice" onclick="GM.actions.setMentor('${advice.mentorId}', '${p.id}')" aria-label="Make ${name} the mentor of ${p.name}">${name}</button>`;
    return `${who}<br><small>${advice.why}</small>`;
  }

  function mentoringTab(team) {
    const { card, table, playerCell, select, attr, button } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id);
    const mentors = roster.filter(GM.sim.isMentor).sort((a, b) => b.personality.leadership - a.personality.leadership);
    const young = roster.filter(GM.sim.isPupil);
    const advice = GM.sim.mentorAdvice(team);
    const options = [['', 'No mentor'], ...mentors.map(m => [m.id, `${m.name} (${GM.core.personalityLabel(m)})`])];
    return card('Mentoring', `
      <p class="note">Young players take on their mentor's habits, good and bad.</p>
      ${table(['Young player', 'Personality', 'Professionalism', 'Determination', 'Recommended', 'Mentor'], young.map(p => {
        const group = team.training.mentoring.find(g => g.menteeIds.includes(p.id));
        return [playerCell(p, `${GM.core.posLabel(p)}, age ${Math.floor(p.age)}`), GM.core.personalityLabel(p), attr(GM.core.traitRating(p.personality.professionalism)), attr(GM.core.traitRating(p.personality.determination)), advised(p, advice[p.id], group), select(options, group?.mentorId || '', `GM.actions.setMentor(this.value, '${p.id}')`, `aria-label="Mentor for ${p.name}"`)];
      }), 'You have no players aged 24 or younger.')}
    `, Object.keys(advice).length ? button('Use recommendations', 'GM.actions.takeMentorAdvice()') : '');
  }

  function medicalTab(team) {
    const { card, table, playerCell, tag, meter } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id);
    const fit = roster.filter(p => !p.injury && p.league === 'NBA').map(p => ({ p, risk: GM.sim.injuryRisk(p) })).sort((a, b) => b.risk.value - a.risk.value);
    return card('Injury risk', table(['Player', 'Risk', 'Fitness', 'Minutes', 'Age'], fit.map(({ p, risk }) => [playerCell(p), `<span data-sort="${risk.value}">${tag(risk.label, risk.label === 'High' ? 'bad' : risk.label === 'Low' ? 'good' : 'warn')}</span>`, `${Math.round(p.fitness)}${meter(p.fitness)}`, Math.round(p.avgMin || 0), Math.floor(p.age)])), `<span>Assessed by ${team.staff.trainer.name}</span>`);
  }

  GM.views.training = function viewTraining() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.trainTab || 'players';
    const body = tab === 'badges' ? GM.tabs.badges(team) : tab === 'schedule' ? GM.ui.planTab(state, team) : tab === 'weights' ? GM.ui.weightsTab(state, team) : tab === 'mentoring' ? mentoringTab(team) : tab === 'medical' ? medicalTab(team) : playersTab(team);
    const today = tab === 'players' ? GM.ui.todayCard(state) : '';
    return GM.ui.page('Training & Med', '', GM.ui.tabs('trainTab', tab, [['players', 'Training'], ['schedule', 'Plan'], ['weights', 'Weight Room'], ['badges', 'Badges'], ['mentoring', 'Mentoring'], ['medical', 'Injury Risk']]), today + body);
  };
})(window.GM = window.GM || {});
