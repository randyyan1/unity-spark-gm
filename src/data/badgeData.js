(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  // Badges work like traits: they describe how someone plays and show up in matches.
  // `needs` lists the ratings for Bronze. Higher tiers need BADGE_STEPS more on each of them.
  // `watch` is what a coach sees on the floor. Flaws have one tier and can be coached away.
  const BADGE_CATALOG = [
    { id: 'limitless_range', label: 'Limitless Range', cat: 'Shooting', needs: { three: 82 }, watch: 'Pulls up from well behind the arc.' },
    { id: 'deadeye', label: 'Deadeye', cat: 'Shooting', needs: { mid: 78, shotIq: 74 }, watch: 'Hits jump shots with a hand in the face.' },
    { id: 'catch_shoot', label: 'Catch & Shoot', cat: 'Shooting', needs: { three: 76, offball: 76 }, watch: 'Shoots better straight off a pass.' },
    { id: 'ice_veins', label: 'Ice Veins', cat: 'Shooting', needs: { ft: 76, clutch: 66 }, watch: 'Stays calm at the line late in games.' },
    { id: 'clutch_shooter', label: 'Clutch Shooter', cat: 'Shooting', needs: { clutch: 71, shotIq: 74 }, watch: 'Wants the ball, and scores, in close finishes.' },
    { id: 'posterizer', label: 'Posterizer', cat: 'Finishing', needs: { dunk: 80 }, minHeightCm: 190, watch: 'Dunks on whoever is under the rim.' },
    { id: 'acrobat', label: 'Acrobat', cat: 'Finishing', needs: { layup: 80, agility: 74 }, watch: 'Finishes twisting layups through contact.' },
    { id: 'post_technician', label: 'Post Technician', cat: 'Finishing', needs: { post: 80 }, minHeightCm: 198, watch: 'Beats defenders with footwork on the block.' },
    { id: 'putback_boss', label: 'Putback Boss', cat: 'Finishing', needs: { orb: 78, standDunk: 74 }, minHeightCm: 198, watch: 'Scores off teammates\' misses.' },
    { id: 'ankle_breaker', label: 'Ankle Breaker', cat: 'Playmaking', needs: { handle: 80 }, maxHeightCm: 211, watch: 'Drops defenders with the dribble.' },
    { id: 'dime_dropper', label: 'Dime Dropper', cat: 'Playmaking', needs: { pass: 78 }, watch: 'Sets teammates up for easier shots.' },
    { id: 'floor_general', label: 'Floor Commander', cat: 'Playmaking', needs: { vision: 82, pass: 78 }, watch: 'Everyone on the floor shoots a little better.' },
    { id: 'break_starter', label: 'Break Starter', cat: 'Playmaking', needs: { drb: 74, pass: 74 }, watch: 'Throws long outlets after a rebound.' },
    { id: 'challenger', label: 'Challenger', cat: 'Defense', needs: { perimD: 78 }, watch: 'Gets a hand up on every jump shot.' },
    { id: 'clamps', label: 'Clamps', cat: 'Defense', needs: { perimD: 82, agility: 76 }, watch: 'Cuts off drives before they start.' },
    { id: 'pick_pocket', label: 'Pick Pocket', cat: 'Defense', needs: { steal: 80 }, watch: 'Strips careless ball handlers.' },
    { id: 'anchor_rim', label: 'Paint Protector', cat: 'Defense', needs: { block: 80, interiorD: 76 }, minHeightCm: 203, watch: 'Blocks and alters shots at the rim.' },
    { id: 'rebound_chaser', label: 'Rebound Chaser', cat: 'Defense', needs: { drb: 78 }, minHeightCm: 198, watch: 'Tracks down boards outside their area.' },
    { id: 'brick_wall', label: 'Brick Wall', cat: 'Defense', needs: { strength: 82 }, minHeightCm: 198, watch: 'Flattens defenders with screens.' },
    { id: 'microwave', label: 'Microwave', cat: 'Mentality', needs: { swagger: 72, shotIq: 68 }, watch: 'Heats up after a couple of makes.' },
    { id: 'iron_man', label: 'Iron Man', cat: 'Mentality', needs: { stamina: 76, motor: 70 }, watch: 'Still fresh in the fourth quarter.' },
    { id: 'vocal_leader', label: 'Vocal Leader', cat: 'Mentality', needs: { leadership: 76 }, watch: 'Settles the team after an opponent\'s run.' },
    { id: 'quick_trigger', label: 'Quick Trigger', cat: 'Flaw', flaw: true, below: { shotIq: 70 }, needs: { swagger: 66 }, watch: 'Takes bad shots early in the clock.' },
    { id: 'ball_stopper', label: 'Ball Stopper', cat: 'Flaw', flaw: true, below: { vision: 68 }, needs: { swagger: 72 }, watch: 'Holds the ball while teammates stand open.' },
    { id: 'reaches_in', label: 'Reaches In', cat: 'Flaw', flaw: true, below: { discipline: 48 }, watch: 'Gives away cheap fouls.' },
    { id: 'disappears_late', label: 'Disappears Late', cat: 'Flaw', flaw: true, below: { clutch: 60 }, watch: 'Goes quiet in close fourth quarters.' }
  ].map(b => ({ minHeightCm: 0, maxHeightCm: 999, needs: {}, ...b, minAttr: Object.values(b.needs || {})[0] || 0 }));

  const BADGE_TIERS = ['None', 'Bronze', 'Silver', 'Gold', 'HOF'];
  const BADGE_STEPS = [0, 0, 5, 10, 15];

  // Badge categories a training focus speeds up.
  const FOCUS_BADGES = { Shooting: ['Shooting'], Playmaking: ['Playmaking'], Defense: ['Defense'], Conditioning: ['Finishing', 'Mentality'] };

  Object.assign(GM.data, { BADGE_CATALOG, BADGE_TIERS, BADGE_STEPS, FOCUS_BADGES });
})(window.GM = window.GM || {});
