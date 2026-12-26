(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const FOCUSES = ['Balanced', 'Shooting', 'Playmaking', 'Defense', 'Conditioning'];

  function scheduleTab(state, team) {
    const { TRAINING_SESSIONS, TRAINING_TEMPLATES } = GM.data;
    const { card, select, table, tabBar } = GM.ui;
    const options = Object.entries(TRAINING_SESSIONS).map(([id, s]) => [id, s.label]);
    const load = team.training.schedule.flat().reduce((s, id) => s + (TRAINING_SESSIONS[id]?.load || 0), 0);
    const next = (state.dayOfYear + 1) % 7;
    const run = state.duties.training ? `<span class="text-amber-300">${GM.staff.voice(team, GM.data.DUTIES.training.by).name} sets this each week</span>` : '';
    return `
      ${card('Weekly schedule', `
        ${tabBar(team.training.template, Object.entries(TRAINING_TEMPLATES).map(([id, t]) => [id, t.label]), id => `GM.actions.applyTrainingTemplate('${id}')`)}
        <div class="week">
          ${team.training.schedule.map((day, d) => `
            <div class="${d === next ? 'today' : ''}">
              <h4>Day ${d + 1}${d === next ? '<small>Next</small>' : ''}</h4>
              ${day.map((id, slot) => select(options, id, `GM.actions.setTrainingSlot(${d}, ${slot}, this.value)`, `aria-label="Day ${d + 1}, session ${slot + 1}" data-load="${TRAINING_SESSIONS[id]?.load > 2 ? 'high' : TRAINING_SESSIONS[id]?.load > 0 ? 'medium' : 'rest'}"`)).join('')}
            </div>`).join('')}
        </div>
        <p class="note">Weekly load: <b class="${load > 12 ? 'text-rose-300' : load > 7 ? 'text-amber-300' : 'text-emerald-300'}">${load > 12 ? 'Heavy' : load > 7 ? 'Medium' : 'Light'}</b>. Heavy weeks drain fitness, which hurts performance and raises injury risk.</p>
      `, run)}
      ${card('Sessions', table(['Session', 'What it does', 'Load'], Object.values(TRAINING_SESSIONS).map(s => [`<b>${s.label}</b>`, s.note, GM.ui.tag(s.load > 2 ? 'High' : s.load > 0 ? 'Medium' : 'Restful', s.load > 2 ? 'bad' : s.load > 0 ? 'warn' : 'good')])))}
    `;
  }

  function playersTab(team) {
    const { card, table, playerCell, chipPlayer, select, button, row, tag, empty, ovr } = GM.ui;
    const { formatHeight } = GM.core;
    const roster = GM.core.getTeamPlayers(team.id);
    const injured = roster.filter(p => p.injury);
    return `
      ${card('Weekly Training & Badges', table(['Rating', 'Player', 'Height', 'Focus', 'Badges', 'Tokens', 'Training', 'Gains'], roster.map(p => [
        ovr(p.overall),
        playerCell(p, `${p.pos}, ${p.league === 'NBA' ? 'NBA' : 'G League'}`),
        `<span class="nowrap" data-sort="${p.heightCm}">${formatHeight(p.heightCm).split(' (')[0]}</span>`,
        select(FOCUSES.map(f => [f, f]), p.trainingFocus, `GM.actions.setTrainingFocus('${p.id}', this.value)`, `aria-label="Focus for ${p.name}"`),
        `<div data-sort="${p.badges.reduce((n, b) => n + b.tier, 0)}">${GM.ui.badgeStrip(p, true)}</div>`,
        `<span class="nowrap" data-sort="${p.badgeTokens || 0}">${button(`Upgrade (${p.badgeTokens || 0})`, `GM.actions.upgradePlayerBadge('${p.id}')`, 'primary', !(p.badgeTokens > 0))}</span>`,
        `<b class="${p.trainRating >= 7 ? 'text-emerald-300' : p.trainRating < 6 ? 'text-rose-300' : ''}">${(p.trainRating || 6.6).toFixed(1)}</b>`,
        `<span data-sort="${p.seasonGain || 0}">${p.seasonGain ? tag(`+${p.seasonGain}`, 'good') : '<span class="text-slate-400">None</span>'}</span>`
      ])))}
      ${card(`Active Injury & Load Ledger (${injured.length})`, injured.map(p => row(`${chipPlayer(p)} <small>${formatHeight(p.heightCm)}</small>`, `<b class="text-rose-300">${p.injury.name}, ${p.injury.daysLeft} days left</b>`)).join('') || empty('No active injuries on your NBA or G League roster.'))}
    `;
  }

  function mentoringTab(team) {
    const { card, table, playerCell, select, attr } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id);
    const mentors = roster.filter(p => p.age >= 27).sort((a, b) => b.personality.leadership - a.personality.leadership);
    const young = roster.filter(p => p.age <= 24);
    const options = [['', 'No mentor'], ...mentors.map(m => [m.id, `${m.name} (${GM.core.personalityLabel(m)})`])];
    return card('Mentoring', `
      <p class="note">Young players slowly pick up their mentor's professionalism, determination, temperament and leadership. A poor role model does harm.</p>
      ${table(['Young player', 'Personality', 'Professionalism', 'Determination', 'Mentor'], young.map(p => {
        const group = team.training.mentoring.find(g => g.menteeIds.includes(p.id));
        return [playerCell(p, `${p.pos}, age ${Math.floor(p.age)}`), GM.core.personalityLabel(p), attr(GM.core.traitRating(p.personality.professionalism)), attr(GM.core.traitRating(p.personality.determination)), select(options, group?.mentorId || '', `GM.actions.setMentor(this.value, '${p.id}')`, `aria-label="Mentor for ${p.name}"`)];
      }), 'You have no players aged 24 or younger.')}
    `);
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
    const body = tab === 'badges' ? GM.tabs.badges(team) : tab === 'schedule' ? scheduleTab(state, team) : tab === 'mentoring' ? mentoringTab(team) : tab === 'medical' ? medicalTab(team) : playersTab(team);
    const practice = ['players', 'schedule'].includes(tab) ? GM.ui.practiceCard(state) : '';
    return GM.ui.page('Training & Med', '', GM.ui.tabs('trainTab', tab, [['players', 'Training'], ['badges', 'Badges'], ['schedule', 'Weekly Schedule'], ['mentoring', 'Mentoring'], ['medical', 'Injury Risk']]), practice + body);
  };
})(window.GM = window.GM || {});
