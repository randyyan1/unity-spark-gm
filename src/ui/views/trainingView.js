(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  const FOCUSES = ['Balanced', 'Shooting', 'Playmaking', 'Defense', 'Conditioning'];

  function scheduleTab(state, team) {
    const { TRAINING_SESSIONS, TRAINING_TEMPLATES } = GM.data;
    const { card, button, select, table } = GM.ui;
    const options = Object.entries(TRAINING_SESSIONS).map(([id, s]) => [id, s.label]);
    const load = team.training.schedule.flat().reduce((s, id) => s + (TRAINING_SESSIONS[id]?.load || 0), 0);
    const today = state.dayOfYear % 7;
    const run = state.duties.training ? `<span class="text-xs text-amber-300">${team.staff.assistant.name} sets this each week</span>` : '';
    return `
      ${card('Weekly schedule', `
        <div class="flex flex-wrap gap-2">${Object.entries(TRAINING_TEMPLATES).map(([id, t]) => button(t.label, `GM.actions.applyTrainingTemplate('${id}')`, team.training.template === id ? 'primary' : 'plain')).join('')}</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          ${team.training.schedule.map((day, d) => `
            <div class="p-2.5 rounded-xl bg-obs-card border ${d === today ? 'border-emerald-500/60' : 'border-obs-border'} space-y-2 min-w-0">
              <div class="text-[11px] font-bold ${d === today ? 'text-emerald-300' : 'text-slate-400'}">Day ${d + 1}${d === today ? ', today' : ''}</div>
              ${day.map((id, slot) => select(options, id, `GM.actions.setTrainingSlot(${d}, ${slot}, this.value)`, `aria-label="Day ${d + 1}, session ${slot + 1}" style="width:100%"`)).join('')}
            </div>`).join('')}
        </div>
        <p class="text-xs text-slate-400">Weekly load: <span class="font-bold ${load > 12 ? 'text-rose-300' : load > 7 ? 'text-amber-300' : 'text-emerald-300'}">${load > 12 ? 'Heavy' : load > 7 ? 'Medium' : 'Light'}</span>. Heavy weeks drain fitness, which hurts performance and raises injury risk.</p>
      `, run)}
      ${card('Sessions', table(['Session', 'What it does', 'Load'], Object.values(TRAINING_SESSIONS).map(s => [`<span class="font-semibold text-white">${s.label}</span>`, s.note, s.load > 2 ? 'High' : s.load > 0 ? 'Medium' : 'Restful'])))}
    `;
  }

  function playersTab(team) {
    const { BADGE_TIERS, BADGE_CATALOG } = GM.data;
    const { card, table, chipPlayer, select, button, row, tag, empty } = GM.ui;
    const { formatHeight } = GM.core;
    const roster = GM.core.getTeamPlayers(team.id);
    const injured = roster.filter(p => p.injury);
    const badgeName = id => (BADGE_CATALOG.find(b => b.id === id) || { label: id }).label;
    return `
      ${card('Weekly Training & Coachable 2K Badges', table(['Player', 'Height', 'Focus', 'Badges', 'Tokens', 'Training rating', 'Gains this season'], roster.map(p => [
        `${chipPlayer(p)} <span class="text-slate-400">(${p.league})</span>`,
        `<span class="whitespace-nowrap">${formatHeight(p.heightCm)}</span>`,
        select(FOCUSES.map(f => [f, f]), p.trainingFocus, `GM.actions.setTrainingFocus('${p.id}', this.value)`, `aria-label="Focus for ${p.name}"`),
        `<span class="text-amber-300">${(p.badges || []).map(b => `${badgeName(b.id)}: ${BADGE_TIERS[b.tier]}`).join(', ')}</span>`,
        button(`Upgrade (${p.badgeTokens || 0})`, `GM.actions.upgradePlayerBadge('${p.id}')`, 'primary', !(p.badgeTokens > 0)),
        `<span class="font-bold ${p.trainRating >= 7 ? 'text-emerald-300' : p.trainRating < 6 ? 'text-rose-300' : 'text-white'}">${(p.trainRating || 6.6).toFixed(1)}</span>`,
        p.seasonGain ? tag(`+${p.seasonGain}`, 'good') : 'None'
      ])))}
      ${card(`Active Injury & Load Ledger (${injured.length})`, injured.map(p => row(`${chipPlayer(p)} <span class="text-slate-400">${formatHeight(p.heightCm)}</span>`, `<span class="text-rose-300 font-semibold">${p.injury.name}, ${p.injury.daysLeft} days left</span>`)).join('') || empty('No active injuries on your NBA or G League roster.'))}
    `;
  }

  function mentoringTab(team) {
    const { card, table, chipPlayer, select } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id);
    const mentors = roster.filter(p => p.age >= 27).sort((a, b) => b.personality.leadership - a.personality.leadership);
    const young = roster.filter(p => p.age <= 24);
    const options = [['', 'No mentor'], ...mentors.map(m => [m.id, `${m.name} (${GM.core.personalityLabel(m)})`])];
    return card('Mentoring', `
      <p class="text-xs text-slate-400">Young players slowly pick up their mentor's professionalism, determination, temperament and leadership. A poor role model does harm.</p>
      ${table(['Young player', 'Personality', 'Professionalism', 'Determination', 'Mentor'], young.map(p => {
        const group = team.training.mentoring.find(g => g.menteeIds.includes(p.id));
        return [chipPlayer(p), GM.core.personalityLabel(p), GM.core.traitRating(p.personality.professionalism), GM.core.traitRating(p.personality.determination), select(options, group?.mentorId || '', `GM.actions.setMentor(this.value, '${p.id}')`, `aria-label="Mentor for ${p.name}"`)];
      }), 'You have no players aged 24 or younger.')}
    `);
  }

  function medicalTab(team) {
    const { card, table, chipPlayer, tag, meter } = GM.ui;
    const roster = GM.core.getTeamPlayers(team.id);
    const fit = roster.filter(p => !p.injury && p.league === 'NBA').map(p => ({ p, risk: GM.sim.injuryRisk(p) })).sort((a, b) => b.risk.value - a.risk.value);
    return `
      ${card('Injury risk', table(['Player', 'Risk', 'Fitness', 'Minutes', 'Age'], fit.map(({ p, risk }) => [chipPlayer(p), tag(risk.label, risk.label === 'High' ? 'bad' : risk.label === 'Low' ? 'good' : 'warn'), `<div class="w-24 space-y-1"><span>${Math.round(p.fitness)}</span>${meter(p.fitness)}</div>`, Math.round(p.avgMin || 0), Math.floor(p.age)])), `<span class="text-xs text-slate-400">Assessed by ${team.staff.trainer.name}</span>`)}
    `;
  }

  GM.views.training = function viewTraining() {
    const state = GM.core.getState();
    const team = GM.core.getUserTeam();
    const tab = state.ui.trainTab || 'players';
    const body = tab === 'badges' ? GM.tabs.badges(team) : tab === 'schedule' ? scheduleTab(state, team) : tab === 'mentoring' ? mentoringTab(team) : tab === 'medical' ? medicalTab(team) : playersTab(team);
    return GM.ui.page('Training & Med', '', GM.ui.tabs('trainTab', tab, [['players', 'Training'], ['badges', 'Badges'], ['schedule', 'Weekly Schedule'], ['mentoring', 'Mentoring'], ['medical', 'Injury Risk']]), body);
  };
})(window.GM = window.GM || {});
