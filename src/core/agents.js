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

  /** What a player wears when it isn't the club's uniform. */
  function ownClothes(p) {
    const { CLOTH } = GM.data.COACH;
    const main = pick(CLOTH.slice(0, 5), `${p.id}:suit`)[1];
    const type = pick(['suit', 'suit', 'shirt'], `${p.id}:dress`);
    const shirt = type === 'suit' ? pick(['#eceef2', '#17181c', '#a9c1de'], `${p.id}:shirt`) : pick(['#e6e4de', '#22304e', '#17181c', '#a7abb3'], `${p.id}:shirt`);
    return { clothes: { type, main: main === "#25345a" ? "#1c2540" : main, trousers: type === 'suit' ? main : '#1e1f24', shirt, tie: 'none', shoes: '#121214', glasses: 'none' } };
  }

  /** A line from GM.data.CONTRACT_LINES with its blanks filled in. A word with a capital in the blank gets one in the line. */
  function contractLine(kind, say, code) {
    return pick(GM.data.CONTRACT_LINES[kind], `${code}:${kind}`).replace(/\{(\w)(\w*)\}/g, (_, a, rest) => {
      const words = String(say[a.toLowerCase() + rest]);
      return a === a.toUpperCase() ? words[0].toUpperCase() + words.slice(1) : words;
    });
  }

  Object.assign(GM.core, { agentOf, ownClothes, contractLine });
})(window.GM = window.GM || {});
