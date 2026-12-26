(function (GM) {
  'use strict';

  // Players choose their own shoes. What suits a kind of player is learned by the whole league and kept with the career's
  // network; what a player has worn, and how it felt, is the player's own. The past and money pull on the choice as well.

  const FEEL_RATE = 0.06;
  const TRUST = 2; // seasons in a shoe before a player's own feet count as much as the league's guess
  const SWITCH = 0.08; // how much better another pair must look before a player changes
  // How each feel suits: nobody in particular, the quick, the jumpers, the tall and heavy, the old, the hurt.
  const START = [[0.1, 0.5, 0.1, -0.5, -0.2, -0.1], [0.25, 0.4, 0, 0.1, 0, 0], [0.1, -0.1, 0.4, 0.5, 0.3, 0.2], [0, -0.2, 0, 0.35, 0.4, 0.6]];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const hash = (p, what) => GM.core.hash01(`${p.id}:shoes:${what}`);
  const all = () => GM.data.SHOES.BRANDS.flatMap(brand => brand.models.map(model => ({ brand, model })));
  const find = id => all().find(s => s.model.id === id);

  function fit() {
    const net = GM.neural.ensureNet();
    if (!net.shoes) net.shoes = { fit: START.map(row => [...row]) };
    return net.shoes.fit;
  }

  function traitsOf(p) {
    const rated = GM.core.attributesFor(p);
    const near = key => clamp(((rated[key] || 75) - 75) / 15, -1.5, 1.5);
    return [1, near('agility'), near('dunk'), clamp(((p.heightCm || 200) - 200) / 10, -1.5, 1.5), clamp(((p.age || 25) - 27) / 7, -1, 1.5), p.injury ? 1 : 0];
  }

  const suits = (weights, traits, model) => model.feel.reduce((sum, v, f) => sum + (v - 0.5) * traits.reduce((s, x, i) => s + x * weights[f][i], 0), 0);

  /** How much a player wants each shoe, best first. */
  function ranked(p) {
    const weights = GM.neural && GM.neural.ensureNet ? fit() : START;
    const traits = traitsOf(p);
    const past = (GM.story && GM.story.gear && p.buckets && GM.story.gear(p).shoe) || {};
    const money = 0.5 + 0.5 * ((GM.story && GM.story.needs && p.buckets && GM.story.needs(p).contract) || 0);
    const star = clamp(((p.overall || 72) - 74) / 14, 0, 1.4);
    const mine = p.shoes || {};
    const first = GM.data.SHOES.BRANDS[Math.floor(hash(p, 'first') * GM.data.SHOES.BRANDS.length)].id;
    return all().map(({ brand, model }) => {
      let want = suits(weights, traits, model) + (hash(p, model.id) - 0.5) * 0.9;
      // Who signed young stays with the brand that came first. Who paid for every pair has no such ties, and looks at the price.
      if (brand.id === first) want += past.brands === 'early' ? 0.7 : past.brands === 'late' ? 0 : 0.3;
      if (past.brands === 'late') want += (1 - brand.pays) * 0.25 * (1 - star);
      want += (brand.pays - 1) * star * money * 0.8; // brands pay for the best
      if (past.cut) want += past.cut === model.cut ? 0.4 : 0;
      if (past.taste) want += past.taste === model.style ? 0.4 : 0;
      const [felt, worn] = (mine.felt && mine.felt[model.id]) || [0, 0];
      want += (felt * worn) / (worn + TRUST);
      return { brand, model, want };
    }).sort((a, b) => b.want - a.want);
  }

  /** The pair a player has on: { brand, model }. The first choice is kept, so a knock or a birthday doesn't swap it overnight. */
  function of(p) {
    const now = p.shoes && find(p.shoes.id);
    if (now) return now;
    const first = ranked(p)[0];
    p.shoes = { id: first.model.id, felt: {} };
    return first;
  }

  const COLOURS = [['white', 'team', 'white'], ['black', 'team', 'white'], ['team', 'white', 'white'], ['white', 'black', 'gum'], ['black', 'white', 'white'], ['team', 'second', 'white'], ['second', 'team', 'white'], ['white', 'second', 'black'], ['black', 'black', 'black'], ['white', 'white', 'white']];
  const LOUD = [['#e0457b', '#f6c945', 'white'], ['#22b8c4', '#ff6a3d', 'white'], ['#b6e03a', 'black', 'white'], ['#ff7a2f', '#2b2f77', 'white'], ['#7c4ddb', '#4be0b0', 'white']];

  /** What the drawing needs: which picture, the colours of the upper, the accents and the sole, the collar, and the socks. */
  function worn(p) {
    const { brand, model } = of(p);
    const loud = model.style === 'loud' && hash(p, 'loud') < 0.45;
    const set = loud ? LOUD : COLOURS;
    const sock = hash(p, 'sock');
    return {
      model: model.id, look: brand.look, cut: model.cut,
      colours: set[Math.floor(hash(p, `colour:${model.id}`) * set.length)],
      sock: sock < 0.55 ? 'white' : sock < 0.85 ? 'black' : 'team',
      tall: hash(p, 'tall') < 0.3
    };
  }

  /** How a season in a shoe really felt. Every player has feet of their own, and only wearing a pair tells. */
  const comfort = (p, model) => (GM.core.hash01(`${p.id}:${model.id}:feet`) - 0.5) * 1.6 - (p.injury ? 0.4 : 0) + (Math.random() - 0.5) * 0.3;

  /** After a season players know how their shoes felt. The league learns from it, and some change. */
  function endSeason(state) {
    const news = [];
    const weights = fit();
    state.players.forEach(p => {
      const now = of(p);
      const mine = (p.shoes = p.shoes || { id: now.model.id, felt: {} });
      const felt = comfort(p, now.model);
      const [was, years] = mine.felt[now.model.id] || [0, 0];
      mine.felt[now.model.id] = [Number(((was * years + felt) / (years + 1)).toFixed(2)), Math.min(years + 1, 6)];
      const traits = traitsOf(p);
      const miss = clamp(felt - suits(weights, traits, now.model), -1, 1);
      weights.forEach((row, f) => row.forEach((w, i) => { row[i] = Number(clamp(w + (FEEL_RATE / 20) * miss * (now.model.feel[f] - 0.5) * traits[i], -1.2, 1.2).toFixed(5)); }));
      const list = ranked(p);
      const past = (GM.story && GM.story.gear && p.buckets && GM.story.gear(p).shoe) || {};
      const need = SWITCH * (past.taste === 'worn' ? 3 : past.taste === 'loud' ? 0.6 : 1);
      if (list[0].model.id === now.model.id || list[0].want - list.find(s => s.model.id === now.model.id).want < need) return;
      mine.id = list[0].model.id;
      if (p.teamId && p.teamId === state.userTeamId && p.league === 'NBA') news.push([p, list[0], now]);
    });
    if (!news.length) return;
    GM.core.pushInbox({
      category: 'squad',
      title: `${GM.core.plural(news.length, 'player')} ${news.length === 1 ? 'has' : 'have'} new shoes`,
      body: news.slice(0, 5).map(([p, to, from]) => `${p.name} moved from the ${from.model.label} to the ${to.model.label}${to.brand === from.brand ? '' : `, leaving ${from.brand.name}`}.`).join(' ')
    });
  }

  GM.shoes = { of, worn, ranked, endSeason };
})(window.GM = window.GM || {});
