(function (GM) {
  'use strict';

  GM.core = GM.core || {};

  // Every player has an agent, always the same one, and an agent has many players.

  const pick = (list, code) => list[Math.floor(GM.core.hash01(code) * list.length)];

  /** The agent as a person the pictures can draw. */
  function agentOf(p) {
    const [name, [people, seed, own], age, heightCm, main, tie] = pick(GM.data.AGENTS, `${p.id}:agent`);
    const look = GM.core.lookFrom(people, seed, age, own);
    const clothes = { type: 'suit', main, trousers: main, shirt: '#eceef2', tie, shoes: '#121214', glasses: 'none' };
    return { isCoach: true, id: `agent:${name}`, name, age, teamId: null, look: { ...look, heightCm, build: 0.45, clothes } };
  }

  /** What a player wears when it isn't the club's uniform: tailored suits, tunnel streetwear, or team travel fits. */
  function ownClothes(p, teamId) {
    const id = (p && p.id) || 'player';
    const [primary, secondary] = ((teamId || (p && p.teamId)) && GM.data.TEAM_COLORS[teamId || p.teamId]) || ['#1f2937', '#cbd5e1'];
    const type = pick(['suit', 'zip', 'crew', 'track', 'polo', 'shirt'], `${id}:dress:v2`);
    const palettes = {
      suit: [['#191c22', '#eceef2', '#121214'], ['#232a38', '#15171c', '#2c1f16'], ['#2f2b27', '#f1eee8', '#1a1a1d'], ['#1f2f2b', '#e8e6e1', '#141416'], ['#3a3c42', '#d7e1ec', '#121214'], ['#3b2c2a', '#efeae2', '#1b1614']],
      zip: [['#1a1e26', primary, secondary], ['#2c303a', '#e6e8ec', primary], [primary, secondary, '#17191e'], ['#2b2623', '#dfd8cc', '#1d1e22']],
      crew: [['#1e2128', '#e5e7eb', primary], ['#3d3832', '#f0ece3', '#1c1e24'], ['#243447', '#cbd5e1', '#181a1f'], [primary, '#f4f4f2', secondary]],
      track: [[primary, secondary, '#17181c'], ['#1b1e24', primary, secondary], ['#242c3c', '#dbeafe', primary], ['#2d2f34', secondary, '#14161a']],
      polo: [['#f1f1ec', '#1e2128', primary], ['#1e2736', '#e2e8f0', '#23262d'], [primary, '#1c1e24', secondary], ['#36413c', '#e5e2db', '#1e2024']],
      shirt: [['#eceef2', '#1e2026', '#16171a'], ['#1a1c22', '#262930', '#16171a'], ['#a9c1de', '#23262e', '#2a1f18'], ['#dfd9cf', '#25262a', '#1b1a19'], ['#2a3b34', '#1d1f24', '#18181b']]
    };
    const [main, shirt, accent] = pick(palettes[type], `${id}:pal:v2`);
    const casualShoes = ['zip', 'crew', 'track', 'polo'].includes(type);
    const trousers = type === 'suit' ? main : pick(['#191b20', '#24272f', '#2f2d29', '#1e2430'], `${id}:tr:v2`);
    const tie = type === 'suit' ? pick(['none', 'none', primary, '#8c2d2d', '#334155'], `${id}:tie:v2`) : accent;
    return {
      clothes: {
        type,
        main,
        trousers,
        shirt,
        tie,
        shoes: casualShoes ? 'sneaker' : '#121214',
        casualShoes,
        glasses: 'none'
      }
    };
  }

  /** A line from GM.data.CONTRACT_LINES (+ expanded dialogueBank pool) with its blanks filled in. */
  function contractLine(kind, say, code) {
    const base = GM.data.CONTRACT_LINES[kind] || [];
    const extra = GM.data.DIALOGUE_BANK?.CONTRACT_LINES_EXTRA?.[kind] || [];
    const pool = [...base, ...extra];
    const line = pool.length ? pick(pool, `${code}:${kind}`) : '';
    return line.replace(/\{(\w)(\w*)\}/g, (_, a, rest) => {
      const key = a.toLowerCase() + rest;
      const words = say && say[key] != null ? String(say[key]) : '';
      if (!words) return '';
      return a === a.toUpperCase() ? words[0].toUpperCase() + words.slice(1) : words;
    });
  }

  Object.assign(GM.core, { agentOf, ownClothes, contractLine });
})(window.GM = window.GM || {});
