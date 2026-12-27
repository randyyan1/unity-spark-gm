(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  GM.tabs = GM.tabs || {};

  const sorted = p => [...(p.badges || [])].filter(b => GM.core.badgeDef(b.id)).sort((a, b) => !!GM.core.badgeDef(a.id).flaw - !!GM.core.badgeDef(b.id).flaw || b.tier - a.tier);

  /** Each badge with what it looks like on the floor. */
  function badgeList(p) {
    return `<div class="badge-rows">${sorted(p).map(b => `<div>${GM.ui.badge(b)}<p>${GM.core.badgeDef(b.id).watch}</p></div>`).join('')}</div>` + (sorted(p).length ? '' : GM.ui.empty('No badges yet.'));
  }

  /** Small badges in a line, for tables and lists. Icons alone show their name on hover. */
  function badgeStrip(p, iconsOnly) {
    return `<div class="badge-strip ${iconsOnly ? 'icons' : ''}">${sorted(p).map(GM.ui.badge).join('') || GM.ui.empty('No badges')}</div>`;
  }

  function badgeWork(team) {
    const { card, table, playerCell, ovr, select, button, meter } = GM.ui;
    const { BADGE_TIERS } = GM.data;
    const roster = GM.core.getTeamPlayers(team.id).sort((a, b) => b.overall - a.overall);
    return card('Badge workshop', `
      <p class="note">Badges are traits: they change how someone plays, and you can see them in matches. Pick one badge for each player to work on. Minutes, a matching training focus and a mentor who has the badge all speed it up. Ratings set the highest tier, so a badge fades when those ratings drop.</p>
      ${table(['Rating', 'Player', 'Badges', 'Working on', 'Progress', 'Tokens'], roster.map(p => {
        const options = GM.sim.growableBadges(p);
        const next = id => BADGE_TIERS[(p.badges.find(b => b.id === id)?.tier || 0) + 1];
        const flaws = p.badges.map(b => GM.core.badgeDef(b.id)).filter(d => d && d.flaw);
        const focus = GM.core.badgeDef(p.badgeFocus);
        const usable = focus && (options.some(o => o.def.id === focus.id) || flaws.includes(focus));
        const progress = Math.round(p.badgeXp?.[p.badgeFocus] || 0);
        return [
          ovr(GM.ui.knownRating(p)),
          playerCell(p),
          badgeStrip(p),
          select([['', 'Nothing chosen'], ...options.map(o => [o.def.id, `${o.def.label} to ${next(o.def.id)}`]), ...flaws.map(d => [d.id, `Lose ${d.label}`])], usable ? focus.id : '', `GM.actions.setBadgeFocus('${p.id}', this.value)`, `aria-label="Badge for ${p.name} to work on"`),
          usable ? `${progress}%${meter(progress)}` : '',
          button(`Use token (${p.badgeTokens || 0})`, `GM.actions.upgradePlayerBadge('${p.id}'${usable && !focus.flaw ? `, '${focus.id}'` : ''})`, 'primary', !(p.badgeTokens > 0) || !options.length)
        ];
      }))}
    `);
  }

  function badgeGuide() {
    const { card, table } = GM.ui;
    const { BADGE_CATALOG, ATTRIBUTES, INTANGIBLES } = GM.data;
    const name = key => (ATTRIBUTES[key] || INTANGIBLES[key] || { label: { leadership: 'Leadership', discipline: 'Discipline' }[key] }).label;
    return card('Badge guide', table(['Badge', 'In a match', 'Bronze needs', 'Height'], BADGE_CATALOG.map(d => [
      GM.ui.badge({ id: d.id, tier: 3 }).replace(/<small>.*?<\/small>/, `<small>${d.cat}</small>`),
      d.watch,
      [...Object.entries(d.needs).map(([k, v]) => `${name(k)} ${v}`), ...Object.entries(d.below || {}).map(([k, v]) => `${name(k)} ${v} or less`)].join(', '),
      d.minHeightCm ? `${GM.core.formatHeight(d.minHeightCm)} or taller` : d.maxHeightCm < 999 ? `${GM.core.formatHeight(d.maxHeightCm)} or shorter` : 'Any'
    ])) + '<p class="note">Silver needs 5 more on each rating, Gold 10 and HOF 15.</p>');
  }

  Object.assign(GM.ui, { badgeList, badgeStrip });
  GM.tabs.badges = team => badgeWork(team) + badgeGuide();
})(window.GM = window.GM || {});
