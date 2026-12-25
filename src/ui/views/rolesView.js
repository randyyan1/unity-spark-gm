(function (GM) {
  'use strict';

  GM.views = GM.views || {};

  function roleOptions(p, phase) {
    const roles = phase === 'off' ? GM.data.ROLES_OFF : GM.data.ROLES_ON;
    return Object.entries(roles)
      .map(([id, r]) => ({ id, label: r.label, fit: GM.core.roleFit(p, id, phase) }))
      .sort((a, b) => b.fit - a.fit)
      .map(r => [r.id, `${r.label} (${r.fit})`]);
  }

  GM.views.roles = function viewRoles() {
    const { card, page, table, select, stat, meter, chipPlayer, button } = GM.ui;
    const team = GM.core.getUserTeam();
    const chem = GM.core.computeTeamChemistry(team);
    const roster = GM.core.getTeamPlayers(team.id, 'NBA').sort((a, b) => b.overall - a.overall);
    const known = team.tactics.familiarity;
    const fam = (side, active) => Object.entries(known[side]).sort((a, b) => b[1] - a[1]).map(([name, v]) => `
      <div class="space-y-1 text-xs"><div class="flex justify-between"><span class="${name === active ? 'text-white font-bold' : 'text-slate-400'}">${name}${name === active ? ' (in use)' : ''}</span><span>${Math.round(v)}%</span></div>${meter(v)}</div>
    `).join('');

    return page('Roles & Familiarity', 'Each player has one role with the ball and one without it. Numbers show how well the role suits them.', button('Use best roles', 'GM.actions.resetRoles()'), `
      <div class="grid grid-cols-2 lg:grid-cols-3 gap-3">
        ${stat(`${chem.roleFit}`, 'Average role fit, top eight players', 'text-emerald-300')}
        ${stat(`${chem.familiarity}%`, 'Tactical familiarity', 'text-sky-300')}
        ${stat(`${chem.courtOvrBonus >= 0 ? '+' : ''}${chem.courtOvrBonus}`, 'Effect on team rating, with chemistry')}
      </div>
      ${card('Player roles', table(['Player', 'Pos', 'With the ball', 'Without the ball'], roster.map(p => {
        const role = GM.core.roleOf(team, p);
        return [
          chipPlayer(p),
          p.pos,
          select(roleOptions(p, 'on'), role.on, `GM.actions.setPlayerRole('${p.id}', 'on', this.value)`, `aria-label="Offensive role for ${p.name}"`),
          select(roleOptions(p, 'off'), role.off, `GM.actions.setPlayerRole('${p.id}', 'off', this.value)`, `aria-label="Defensive role for ${p.name}"`)
        ];
      })))}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${card('Offense familiarity', fam('offense', team.tactics.offense))}
        ${card('Defense familiarity', fam('defense', team.tactics.defense))}
      </div>
      <p class="text-xs text-slate-400">Games and install sessions build familiarity. A new offense or defense starts at 25%, so change it early in the season.</p>
    `);
  };
})(window.GM = window.GM || {});
