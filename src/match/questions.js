(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * What players ask in the huddle. Every question comes out of the game being played: who guards them, what the other
   * side runs, how their night is going. An answer is an order they then play by. Asked often enough, the same answer
   * becomes something they know, and they stop asking.
   *
   * A question is { topic, playerId, text, suggestion, options: [{ id, label, hint, brief, orders, right }] }.
   * `orders` are calls on the match object, so both engines understand them.
   */

  const KNOWN_AFTER = 3;
  const pct = (a, b) => (b ? a / b : 0);
  const poss = name => (/s$/.test(name) ? `${name}'` : `${name}'s`);

  /** The same roll for the same player and moment, so a redraw never changes the question. */
  function rollOf(m, playerId, salt) {
    return [...`${playerId}${salt}${m.q}${Math.round(m.clock)}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) / 4294967296;
  }

  const crucial = m => m.q >= 4 && m.clock < 300 && Math.abs(m.margin(m.userSide)) <= 9;

  /** What this night looks like from one player's shoes. */
  function eyesOf(m, p) {
    const us = m.sides[m.userSide];
    const them = m.sides[1 - m.userSide];
    const box = m.box[p.id];
    const guardOf = m.matchupsFor(them, us);
    const manOf = Object.entries(m.matchupsFor(us, them)).find(([, d]) => d === p.id);
    // An opponent with the surname of one of ours goes by his full name.
    const named = o => o && (Object.values(us.players).some(x => x.last === o.last) ? { ...o, last: o.name } : o);
    return {
      us, them, box,
      guard: named(them.players[guardOf[p.id]]),
      man: named(manOf && them.players[manOf[0]]),
      five: us.lineup.map(id => us.players[id]),
      vision: p.vision,
      iq: p.ratings.shotIq,
      big: p.pos === 'C' || p.pos === 'PF'
    };
  }

  const TOPICS = [
    {
      topic: 'last-shot',
      when: (m, p, e) => (crucial(m) && m.clock < 150 && (GM.core.archetypeFamily(p.archetype) === 'Shot Creator' || p.ratings.clutch >= 78) ? 95 + p.ratings.clutch / 10 : 0),
      suggestion: true,
      make(m, p, e) {
        const mate = e.five.filter(x => x.id !== p.id && x.pos !== p.pos).sort((a, b) => b.ratings.dunk - a.ratings.dunk)[0];
        const other = e.five.filter(x => x.id !== p.id).sort((a, b) => b.overall - a.overall)[0];
        const mine = p.ratings.mid + p.ratings.clutch + p.ratings.handle - (e.guard ? e.guard.ratings.perimD : 70);
        return {
          text: `Give me the ball, coach. ${e.guard ? `${e.guard.last} can't stay in front of me.` : 'I want this one.'}`,
          options: [
            { id: 'yours', label: 'It\'s yours. Go get it.', hint: 'Isolation, first option', brief: 'shoot', orders: [['setFocus', p.id], ['callPlay', 'iso', p.id, true]], right: mine > 165 },
            { id: 'screen', label: `Use ${poss(mate.last)} screen first`, hint: 'Pick and roll, read the switch', brief: 'attack', orders: [['setFocus', p.id], ['callPlay', 'pnr', p.id, true]], right: mine > 145 || mate.ratings.dunk > 80 },
            { id: 'decoy', label: `They expect you. ${other.last} gets it.`, hint: `${other.last} becomes first option`, brief: 'feed', orders: [['setFocus', other.id], ['callPlay', 'auto', null, false]], right: other.overall >= p.overall }
          ]
        };
      }
    },
    {
      topic: 'counter-set',
      when: (m, p, e) => {
        const now = GM.core.counterOf(e.us.tactics.offense, e.them.tactics.defense);
        return (GM.core.archetypeFamily(p.archetype) === 'Floor General' || p.pos === 'PG' || p.ratings.vision >= 85) && now <= 0.1 ? 60 - now * 20 + (crucial(m) ? 25 : 0) : 0;
      },
      suggestion: true,
      make(m, p, e) {
        const sets = GM.core.bestSet('offense', e.five.map(x => x.ratings), e.them.tactics.defense, m.even);
        // A set the coach has already left tonight is not brought up again.
        const ranked = sets.filter(o => !m.ran.includes(o.name));
        if (!ranked.length) return null;
        // A player with a high basketball IQ sees the right set. Others sometimes just want their favourite.
        const sees = rollOf(m, p.id, 'set') < (e.iq + e.vision - 70) / 100;
        const idea = sees ? ranked[0] : ranked[Math.min(ranked.length - 1, 2)];
        const now = sets.find(o => o.name === e.us.tactics.offense);
        const better = !now || idea.worth > now.worth;
        return {
          about: e.them.tactics.defense,
          text: `They're sitting in ${e.them.tactics.defense}. Can I call ${idea.name} instead?`,
          options: [
            { id: 'switch', label: `Good eye. Run ${idea.name}.`, hint: 'Changes the offense', brief: 'feed', orders: [['setTactic', 'offense', idea.name]], right: better },
            { id: 'patience', label: 'Same set, more patience', hint: 'Slower, one more pass', brief: 'feed', orders: [['setTactic', 'pace', '96']], right: !better },
            { id: 'run', label: 'Beat them down the floor instead', hint: 'Push the tempo', brief: 'push', orders: [['setTactic', 'pace', '105']], right: e.five.reduce((s, x) => s + x.energy, 0) / 5 > 78 }
          ]
        };
      }
    },
    {
      topic: 'cold-shooter',
      when: (m, p, e) => (e.box.fga >= 5 && pct(e.box.fgm, e.box.fga) < 0.34 ? 55 + e.box.fga : 0),
      make: (m, p, e) => ({
        text: `I'm ${e.box.fgm} for ${e.box.fga}, coach. You want me to keep shooting?`,
        options: [
          { id: 'shoot', label: 'Keep shooting. They\'ll fall.', hint: 'Lifts confidence, best for real shooters', brief: 'shoot', orders: [], right: Math.max(p.ratings.three, p.ratings.mid) >= 76 },
          { id: 'attack', label: 'Get to the rim first', hint: 'Drives and free throws', brief: 'attack', orders: [], right: p.ratings.layup + p.ratings.dunk >= 148 },
          { id: 'move', label: 'Move it. Find the next man.', hint: 'Fewer shots, more passes', brief: 'feed', orders: [], right: p.ratings.pass >= 78 }
        ]
      })
    },
    {
      topic: 'open-shooter',
      when: (m, p, e) => (p.ratings.three >= 76 && e.box.tpa <= 2 && !e.big ? 44 + (e.guard && e.guard.ratings.help >= 80 ? 8 : 0) : 0),
      suggestion: true,
      make: (m, p, e) => ({
        text: `${e.guard ? e.guard.last : 'My man'} keeps helping off me. I'm open in the corner.`,
        options: [
          { id: 'fire', label: 'Then let it fly', hint: 'Spots up and shoots on the catch', brief: 'space', orders: [], right: p.ratings.three >= 80 },
          { id: 'cut', label: 'Cut behind him when he turns', hint: 'Backdoor cuts', brief: 'attack', orders: [], right: p.ratings.offball >= 80 && p.ratings.three < 84 },
          { id: 'stay', label: 'Stay there. You\'re pulling him out.', hint: 'Keeps the lane open for others', brief: 'feed', orders: [], right: false }
        ]
      })
    },
    {
      topic: 'roll-man',
      when: (m, p, e) => (e.big && p.ratings.dunk >= 72 && ['Drop Coverage', 'Ice Side P&R', '2-3 Zone'].includes(e.them.tactics.defense) ? 42 : 0),
      make: (m, p, e) => ({
        text: 'After I set the screen, do I dive to the rim or stay high?',
        options: [
          { id: 'dive', label: 'Dive hard every time', hint: 'Lobs and layups', brief: 'attack', orders: [['callPlay', 'pnr', p.id, false]], right: e.them.tactics.defense !== 'Drop Coverage' },
          { id: 'pop', label: 'Pop out. Their big won\'t follow.', hint: 'Open jumpers against a deep big', brief: 'space', orders: [], right: e.them.tactics.defense === 'Drop Coverage' && Math.max(p.ratings.mid, p.ratings.three) >= 72 },
          { id: 'seal', label: 'Seal your man and post up', hint: 'Post-ups', brief: 'attack', orders: [['callPlay', 'post', p.id, false]], right: p.ratings.post >= 78 }
        ]
      })
    },
    {
      topic: 'screen-coverage',
      when: (m, p, e) => (e.big && e.vision < 88 ? 40 + (75 - e.vision) * 0.4 : 0),
      make(m, p, e) {
        const shooters = e.them.lineup.map(id => e.them.players[id]).filter(x => x.ratings.three >= 77).length;
        const stay = e.us.tactics.defense;
        return {
          text: 'When they set the ball screen, do I step up or stay by the rim?',
          options: [
            { id: 'home', label: 'Stay home. Make them shoot over you.', hint: 'Protects the rim, gives up pull-ups', brief: 'anchor', orders: stay === 'Drop Coverage' ? [] : [['setTactic', 'defense', 'Drop Coverage']], right: shooters <= 2 },
            { id: 'switch', label: 'Switch it and stay in front', hint: 'Takes away the three', brief: 'clamp', orders: stay === 'Switch Everything' ? [] : [['setTactic', 'defense', 'Switch Everything']], right: shooters >= 3 && p.ratings.perimD >= 66 },
            { id: 'ice', label: 'Push him to the sideline', hint: 'Keeps the ball out of the middle', brief: 'clamp', orders: stay === 'Ice Side P&R' ? [] : [['setTactic', 'defense', 'Ice Side P&R']], right: e.them.tactics.offense === 'Pick & Roll Spread' }
          ]
        };
      }
    },
    {
      topic: 'hot-opponent',
      when: (m, p, e) => (e.man && m.box[e.man.id].pts >= 8 + m.q * 3 ? 58 + m.box[e.man.id].pts * 0.5 : 0),
      make(m, p, e) {
        const stopper = e.five.filter(x => x.id !== p.id).sort((a, b) => b.ratings.perimD - a.ratings.perimD)[0];
        return {
          text: `${e.man.last} has ${m.box[e.man.id].pts} already. How do you want me to play him?`,
          options: [
            { id: 'body', label: 'Get into him. Make him feel you.', hint: 'Tighter, with more risk of fouls', brief: 'clamp', orders: [], right: p.ratings.perimD >= 78 && e.box.pf <= m.q },
            { id: 'double', label: 'Send him to the help. We\'ll double.', hint: 'Someone else will be open', brief: 'clamp', orders: [['setDouble', e.man.id]], right: m.box[e.man.id].pts >= 20 },
            { id: 'swap', label: `${stopper.last} takes him from here`, hint: 'Changes the matchup', brief: 'space', orders: [['setMatchup', e.man.id, stopper.id]], right: stopper.ratings.perimD > p.ratings.perimD + 4 }
          ]
        };
      }
    },
    {
      topic: 'foul-trouble',
      when: (m, p, e) => (e.box.pf >= Math.min(5, m.q + 2) ? 66 + e.box.pf * 3 : 0),
      make(m, p, e) {
        const sub = m.bench(e.us).filter(x => !x.foulsOut).sort((a, b) => (b.pos === p.pos) - (a.pos === p.pos) || b.overall - a.overall)[0];
        return {
          text: `That's ${e.box.pf} fouls on me. Do I back off?`,
          options: [
            { id: 'careful', label: 'Hands up, no reaching', hint: 'Fewer fouls, softer defence', brief: 'safe', orders: [], right: m.q >= 3 },
            { id: 'normal', label: 'Play your game. I need you.', hint: 'Full effort, full risk', brief: 'clamp', orders: [], right: crucial(m) && e.box.pf < 5 },
            ...(sub ? [{ id: 'sit', label: `Sit. ${sub.last}, you're in.`, hint: 'Saves the player for later', brief: '', orders: [['queueSub', p.id, sub.id]], right: m.q < 4 }] : [])
          ]
        };
      }
    },
    {
      topic: 'tired-legs',
      when: (m, p) => (p.energy < 66 ? 50 + (66 - p.energy) : 0),
      make(m, p, e) {
        const sub = m.bench(e.us).filter(x => !x.foulsOut && x.energy > p.energy + 10).sort((a, b) => (b.pos === p.pos) - (a.pos === p.pos) || b.overall - a.overall)[0];
        return {
          text: 'My legs are heavy, coach. What do you need from me?',
          options: [
            { id: 'pick', label: 'Pick your moments', hint: 'Saves energy, plays off the ball', brief: 'rest', orders: [], right: !crucial(m) },
            { id: 'empty', label: 'Empty the tank', hint: 'Full effort, tires faster', brief: 'push', orders: [], right: crucial(m) },
            ...(sub ? [{ id: 'rest', label: `Take a seat. ${sub.last} has it.`, hint: 'Back in when you\'re fresh', brief: '', orders: [['queueSub', p.id, sub.id]], right: !crucial(m) }] : [])
          ]
        };
      }
    },
    {
      topic: 'mismatch',
      when: (m, p, e) => (e.guard && (p.heightCm - e.guard.heightCm >= 9 || p.overall - e.guard.overall >= 7) ? 46 + (crucial(m) ? 20 : 0) : 0),
      suggestion: true,
      make: (m, p, e) => {
        const tall = p.heightCm - e.guard.heightCm >= 9;
        return {
          text: tall ? `They've got ${e.guard.last} on me. He's giving up inches. Let me post him.` : `${e.guard.last} can't guard me. Run it through me.`,
          options: [
            { id: 'go', label: 'Yes. We play through you.', hint: 'First option until they adjust', brief: 'shoot', orders: [['setFocus', p.id], ['callPlay', tall && e.big ? 'post' : 'iso', p.id, true]], right: p.overall >= 78 || p.ratings.post >= 80 },
            { id: 'draw', label: 'Draw the help, then kick it out', hint: 'Passes to shooters', brief: 'feed', orders: [['callPlay', tall ? 'post' : 'pnr', p.id, true]], right: p.ratings.pass >= 76 },
            { id: 'flow', label: 'Only if it comes in the flow', hint: 'Nothing changes', brief: '', orders: [], right: false }
          ]
        };
      }
    },
    {
      topic: 'my-role',
      when: (m, p, e) => (e.vision < 66 ? 30 + (66 - e.vision) * 0.6 : 0),
      make: (m, p, e) => ({
        text: `Coach, in ${e.us.tactics.offense}, where do you want me when I don't have the ball?`,
        options: [
          { id: 'corner', label: 'In the corner, ready to shoot', hint: 'Spacing', brief: 'space', orders: [], right: p.ratings.three >= 74 },
          { id: 'cutting', label: 'Moving. Cut whenever they look away.', hint: 'Cuts to the rim', brief: 'attack', orders: [], right: p.ratings.offball >= 76 || p.ratings.dunk >= 80 },
          { id: 'glass', label: 'On the glass', hint: 'Offensive rebounds', brief: 'crash', orders: [], right: p.ratings.orb >= 70 }
        ]
      })
    },
    {
      topic: 'my-man',
      when: (m, p, e) => (e.man && e.vision < 78 ? 28 + (78 - e.vision) * 0.5 : 0),
      make: (m, p, e) => {
        const shooter = e.man.ratings.three >= 77;
        return {
          text: `Do I crowd ${e.man.last}, or give him space?`,
          options: [
            { id: 'crowd', label: 'Crowd him. No open looks.', hint: 'Best against shooters', brief: 'clamp', orders: [], right: shooter },
            { id: 'sag', label: 'Back up. Let him shoot it.', hint: 'Best against drivers', brief: 'anchor', orders: [], right: !shooter },
            { id: 'help', label: 'Help first, then recover', hint: 'Protects the lane', brief: 'safe', orders: [], right: !shooter && p.ratings.help >= 80 }
          ]
        };
      }
    },
    {
      topic: 'transition-d',
      when: (m, p, e) => (m.margin(m.userSide) < -4 && m.q >= 2 ? 42 : 0),
      make: (m, p, e) => ({
        text: 'They keep beating us down the floor before we get matched up.',
        options: [
          { id: 'sprint', label: 'Two back on every shot. No exceptions.', hint: 'Kills fast breaks', brief: 'anchor', orders: [['setTactic', 'crashBoards', 'Get Back']], right: true },
          { id: 'jam', label: 'Jam the outlet guard immediately', hint: 'Slows the trigger man', brief: 'clamp', orders: [], right: p.ratings.perimD >= 74 },
          { id: 'match', label: 'Cross-match and communicate early', hint: 'Avoids blown assignments', brief: 'safe', orders: [], right: e.vision >= 74 },
          { id: 'runback', label: 'Keep crashing—punish their misses', hint: 'Trades transition risk for boards', brief: 'crash', orders: [['setTactic', 'crashBoards', 'Crash']], right: false },
          { id: 'pace', label: 'Walk it up to catch our breath', hint: 'Reduces total possessions', brief: 'rest', orders: [['setTactic', 'pace', '96']], right: true }
        ]
      })
    },
    {
      topic: 'glass-war',
      when: (m, p, e) => {
        const [mine, theirs] = [m.teamStats(m.userSide), m.teamStats(1 - m.userSide)];
        return (theirs.oreb + theirs.dreb) - (mine.oreb + mine.dreb) >= 4 ? 54 : 0;
      },
      make: (m, p, e) => ({
        text: 'We are getting pushed around on the boards, coach. Adjust the glass?',
        options: [
          { id: 'gang', label: 'All five gang rebound. Hit first.', hint: 'Prioritizes defensive glass', brief: 'crash', orders: [['setTactic', 'crashBoards', 'Crash']], right: true },
          { id: 'seal', label: `Box out ${e.man ? e.man.last : 'their big'}—guards chase misses`, hint: 'Shares the rebound load', brief: 'anchor', orders: [], right: e.big },
          { id: 'leak', label: 'Stay put on the wing and leak out', hint: 'Trades boards for runouts', brief: 'push', orders: [['setTactic', 'pace', '105']], right: false },
          { id: 'balanced', label: 'Keep standard balance', hint: 'No tactical shift', brief: 'safe', orders: [], right: false },
          { id: 'big', label: 'Let bigs fight it, wings hold arc', hint: 'Protects transition lane', brief: 'safe', orders: [], right: !e.big }
        ]
      })
    },
    {
      topic: 'bench-spark',
      when: (m, p, e) => (m.q === 2 || m.q === 3) && m.margin(m.userSide) < 0 ? 38 : 0,
      make: (m, p, e) => ({
        text: 'The energy feels flat out here. Want us to press or speed it up?',
        options: [
          { id: 'tempo', label: 'Push every miss. Make it a track meet.', hint: 'High tempo spark', brief: 'push', orders: [['setTactic', 'pace', '106']], right: true },
          { id: 'press', label: 'Pick them up full court', hint: 'Forces turnovers, costs stamina', brief: 'clamp', orders: [['setTactic', 'defIntensity', 'High']], right: p.energy > 72 },
          { id: 'feed', label: 'Run early cuts and keep it simple', hint: 'Easy buckets restore confidence', brief: 'attack', orders: [['callPlay', 'cut', p.id, false]], right: true },
          { id: 'settle', label: 'No rushing. Execute a halfcourt set.', hint: 'Calm, structured possession', brief: 'feed', orders: [['setTactic', 'pace', '96']], right: false },
          { id: 'iso', label: 'Hunt one mismatch and get a whistle', hint: 'Free throws slow their run', brief: 'shoot', orders: [['callPlay', 'iso', p.id, false]], right: p.overall >= 76 }
        ]
      })
    },
    {
      topic: 'zone-buster',
      when: (m, p, e) => (e.them.tactics.defense === '2-3 Zone' ? 62 : 0),
      make: (m, p, e) => ({
        text: 'Against this 2-3 zone, do I flash the high post or space the corners?',
        options: [
          { id: 'nail', label: 'Flash the nail and playmake', hint: 'Collapses the middle', brief: 'feed', orders: [['callPlay', 'horns', p.id, true]], right: e.vision >= 72 },
          { id: 'corners', label: 'Overload the corner and swing it', hint: 'Creates open threes', brief: 'space', orders: [['setTactic', 'offense', '5-Out Pace']], right: p.ratings.three >= 75 },
          { id: 'short', label: 'Dive the dunker spot behind them', hint: 'Baseline dump-offs', brief: 'attack', orders: [], right: e.big },
          { id: 'skip', label: 'Skip pass across the top quickly', hint: 'Beats zone shifts', brief: 'feed', orders: [], right: p.ratings.pass >= 76 },
          { id: 'attack', label: 'Split the gap off the dribble', hint: 'Splits top two defenders', brief: 'attack', orders: [], right: p.ratings.handle >= 78 }
        ]
      })
    },
    {
      topic: 'turnover-stop',
      when: (m, p, e) => (m.teamStats(m.userSide).to >= 6 + m.q * 2 ? 58 : 0),
      make: (m, p, e) => ({
        text: 'We are coughing the ball up way too much. How do we clean it up?',
        options: [
          { id: 'two', label: 'Jump stops and two-hand passes', hint: 'Cuts live-ball giveaways', brief: 'safe', orders: [['setTactic', 'pace', '95']], right: true },
          { id: 'simple', label: 'No skip passes across the paint', hint: 'Safer angles', brief: 'feed', orders: [], right: true },
          { id: 'post', label: 'Calm it through the post', hint: 'Stabilizes halfcourt offense', brief: 'feed', orders: [['callPlay', 'post', p.id, false]], right: e.big },
          { id: 'push', label: 'Ignore it—stay aggressive', hint: 'High risk, keeps pace', brief: 'push', orders: [], right: false },
          { id: 'guard', label: 'Get it in our lead guard\'s hands', hint: 'Safest decision-maker', brief: 'feed', orders: [], right: true }
        ]
      })
    },
    {
      topic: 'paint-wall',
      when: (m, p, e) => (m.zoneTotals(1 - m.userSide).rim.pct > 0.64 && m.zoneTotals(1 - m.userSide).rim.fga >= 10 ? 56 : 0),
      make: (m, p, e) => ({
        text: 'They are living at the rim right now. Do we shrink the floor?',
        options: [
          { id: 'pack', label: 'Pack the paint, dare them to shoot', hint: 'Limits layups', brief: 'anchor', orders: [['setTactic', 'defense', '2-3 Zone']], right: true },
          { id: 'drop', label: 'Big drops deep to erase lobs', hint: 'Protects restricted area', brief: 'anchor', orders: [['setTactic', 'defense', 'Drop Coverage']], right: true },
          { id: 'foul', label: 'Take tough fouls—no layup lines', hint: 'Stops rhythm, adds PFs', brief: 'clamp', orders: [], right: e.box.pf <= 2 },
          { id: 'switch', label: 'Keep switching out high', hint: 'Riskier at rim', brief: 'clamp', orders: [], right: false },
          { id: 'help', label: 'Tag the roller early from weak side', hint: 'Team rotation fix', brief: 'anchor', orders: [], right: true }
        ]
      })
    },
    {
      topic: 'tempo-control',
      when: (m, p, e) => (m.q === 4 && m.margin(m.userSide) >= 8 && m.clock < 300 ? 64 : 0),
      make: (m, p, e) => ({
        text: 'We are up in the fourth. Drain the clock or keep stepping on the gas?',
        options: [
          { id: 'milk', label: 'Use the clock—get into sets at 10', hint: 'Protects the lead', brief: 'safe', orders: [['setTactic', 'pace', '93']], right: true },
          { id: 'normal', label: 'Keep playing our normal rhythm', hint: 'Avoids playing tight', brief: 'feed', orders: [], right: true },
          { id: 'push', label: 'Keep attacking—put them away', hint: 'Goes for knockout punch', brief: 'push', orders: [['setTactic', 'pace', '104']], right: p.energy >= 74 },
          { id: 'def', label: 'Value stops over risky shots', hint: 'Defense closes games', brief: 'anchor', orders: [['setTactic', 'crashBoards', 'Get Back']], right: true },
          { id: 'iso', label: 'Milk with iso ball screens', hint: 'Low-turnover clock burn', brief: 'safe', orders: [['callPlay', 'pnr', p.id, false]], right: p.ratings.handle >= 75 }
        ]
      })
    },
    {
      topic: 'clutch-stop',
      when: (m, p, e) => (crucial(m) && m.margin(m.userSide) <= 2 && m.margin(m.userSide) >= -3 ? 72 : 0),
      make: (m, p, e) => ({
        text: 'One stop decides this game. How are we guarding the next possession?',
        options: [
          { id: 'switch', label: 'Switch everything—no open three', hint: 'Takes away perimeter looks', brief: 'clamp', orders: [['setTactic', 'defense', 'Switch Everything']], right: true },
          { id: 'trap', label: 'Blitz the ball—get it out of their star\'s hands', hint: 'Forces role player shot', brief: 'clamp', orders: [], right: p.ratings.perimD >= 75 },
          { id: 'wall', label: 'No middle, protect the paint first', hint: 'Eliminates easy twos', brief: 'anchor', orders: [['setTactic', 'defense', 'Drop Coverage']], right: true },
          { id: 'foul', label: 'No fouls—make them earn it clean', hint: 'Keeps clock alive', brief: 'safe', orders: [], right: true },
          { id: 'deny', label: 'Face-guard their top option', hint: 'Denies catch completely', brief: 'clamp', orders: [], right: true }
        ]
      })
    },
    {
      topic: 'free-throw-box',
      when: (m, p, e) => (m.q >= 3 && m.margin(m.userSide) >= -6 && m.margin(m.userSide) <= 6 ? 34 : 0),
      make: (m, p, e) => ({
        text: 'They are stealing points on free-throw misses and loose balls.',
        options: [
          { id: 'wedge', label: 'Wedge their big early, guards swoop in', hint: 'Textbook boxout', brief: 'anchor', orders: [], right: true },
          { id: 'swap', label: 'Crash hard—steal a possession back', hint: 'Adds hustle pressure', brief: 'crash', orders: [['setTactic', 'crashBoards', 'Crash']], right: true },
          { id: 'release', label: 'Release one guard up the sideline', hint: 'Transition threat', brief: 'push', orders: [], right: false },
          { id: 'talk', label: 'Call out assignments before the toss', hint: 'Eliminates confusion', brief: 'safe', orders: [], right: true },
          { id: 'stay', label: 'Stay home and trust your matchup', hint: 'Default shell', brief: 'safe', orders: [], right: false }
        ]
      })
    },
    {
      topic: 'playbook-call',
      when: (m, p, e) => {
        const pb = GM.core && GM.core.userPlaybook ? GM.core.userPlaybook(e.us) : null;
        return (pb && pb.length >= 2 && m.q >= 1 ? 45 : 0);
      },
      suggestion: true,
      make(m, p, e) {
        const pb = (GM.core && GM.core.userPlaybook ? GM.core.userPlaybook(e.us) : []) || [];
        const picks = pb.slice(0, 4).map(id => {
          const def = GM.data && GM.data.PLAYBOOK_PLAYS && GM.data.PLAYBOOK_PLAYS[id];
          return def ? { id: `pb-${id}`, label: `Call ${def.name}`, hint: def.summary || 'Custom playbook set', brief: 'attack', orders: [['callPlay', id, p.id, true]], right: true } : null;
        }).filter(Boolean);
        if (!picks.length) return null;
        picks.push({ id: 'pb-auto', label: 'Stay in flow—read and react', hint: 'Auto play-calling', brief: 'feed', orders: [['callPlay', 'auto', null, false]], right: false });
        return {
          text: 'Coach, which play out of our playbook should we dial up out of this timeout?',
          options: picks
        };
      }
    },
    {
      topic: 'double-team-read',
      when: (m, p, e) => (e.box.pts >= 14 ? 50 : 0),
      make: (m, p, e) => ({
        text: 'They are starting to load up two on me. Where is the outlet?',
        options: [
          { id: 'short', label: 'Hit the short roller right away', hint: 'Beats blitzed ball screens', brief: 'feed', orders: [], right: true },
          { id: 'skip', label: 'Whip it weak-side corner', hint: 'Generates open threes', brief: 'space', orders: [], right: p.ratings.pass >= 74 },
          { id: 'split', label: 'Split early before it traps', hint: 'Aggressive, turnover risk', brief: 'attack', orders: [], right: p.ratings.handle >= 82 },
          { id: 'reset', label: 'Back it out and re-screen', hint: 'Resets cleanly', brief: 'safe', orders: [], right: true },
          { id: 'swing', label: 'Early swing to your nearest wing', hint: 'Fastest safe release', brief: 'feed', orders: [], right: true }
        ]
      })
    },
    {
      topic: 'second-unit',
      when: (m, p, e) => (m.q === 2 || m.q === 4) ? 32 : 0,
      make: (m, p, e) => ({
        text: 'How should we handle this lineup stretch against their rotation?',
        options: [
          { id: 'def', label: 'Win it with defense and rebounds', hint: 'Grind possessions', brief: 'anchor', orders: [['setTactic', 'defIntensity', 'High']], right: true },
          { id: 'share', label: 'Share the sugar—keep everybody moving', hint: 'Balanced scoring', brief: 'feed', orders: [['setTactic', 'offense', 'Motion 2K']], right: true },
          { id: 'hunt', label: 'Feed the hot hand every trip', hint: 'Rides rhythm scorer', brief: 'shoot', orders: [['setFocus', p.id]], right: e.box.pts >= 8 },
          { id: 'run', label: 'Push the pace while fresh', hint: 'Uses bench legs', brief: 'push', orders: [['setTactic', 'pace', '105']], right: p.energy > 74 },
          { id: 'hold', label: 'Keep it tidy until starters return', hint: 'Limits damage', brief: 'safe', orders: [['setTactic', 'pace', '96']], right: true }
        ]
      })
    }
  ];

  /**
   * Questions for this stop in play. New players want to know where to be; players who know the coach bring ideas.
   * When the game is on the line more of them speak up.
   */
  function questions(m) {
    if (m.userSide < 0 || m.over) return { asked: [], known: [] };
    const side = m.sides[m.userSide];
    // Nobody asks the same thing at two stops of one match, answered or not.
    const heard = m.heard || (m.heard = {});
    const stop = `${m.q}:${Math.round(m.clock)}`;
    const ran = m.ran || (m.ran = []);
    if (!ran.includes(side.tactics.offense)) ran.push(side.tactics.offense);
    const asked = [];
    const known = [];
    const list = [];
    side.lineup.map(id => side.players[id]).forEach(p => {
      const eyes = eyesOf(m, p);
      TOPICS.forEach(t => {
        const weight = t.when(m, p, eyes);
        if (!weight || (m.asked || []).includes(`${t.topic}:${p.id}`) || (heard[`${t.topic}:${p.id}`] || stop) !== stop) return;
        const lesson = (m.taught[p.id]?.topics || []).find(x => x.topic === t.topic);
        if (lesson) return;
        list.push({ t, p, eyes, weight: weight + rollOf(m, p.id, t.topic) * 22 });
      });
    });
    const room = crucial(m) ? 3 : 2;
    list.sort((a, b) => b.weight - a.weight).forEach(({ t, p, eyes }) => {
      if (asked.some(q => q.playerId === p.id || q.topic === t.topic)) return;
      const made = t.make(m, p, eyes);
      if (!made) return;
      const q = { topic: t.topic, playerId: p.id, name: p.name, last: p.last, suggestion: !!t.suggestion, ...made };
      // One idea about the whole team is heard once, from one player, until what it answers has changed.
      const idea = q.about && `${t.topic}:${q.about}`;
      if (idea && (heard[idea] || `${stop}:${p.id}`) !== `${stop}:${p.id}`) return;
      // Nor does a team-mate bring up word for word what the coach has heard from somebody else.
      if ((heard[q.text] || stop) !== stop) return;
      const learned = p.lessons[t.topic];
      const same = learned && learned.times >= KNOWN_AFTER && q.options.find(o => o.id === learned.answer);
      // Knows this one by now, and does it without asking. The big moments are still worth a word.
      if (same && !crucial(m)) {
        if (known.length < 2 && !known.some(k => k.playerId === p.id)) known.push({ ...q, answer: same });
        return;
      }
      if (asked.length < room) {
        asked.push(q);
        heard[`${t.topic}:${p.id}`] = heard[q.text] = stop;
        if (idea) heard[idea] = `${stop}:${p.id}`;
      }
    });
    return { asked, known };
  }

  const YES = ['Got it, coach.', 'Say no more.', 'On it.', 'That\'s clear.', 'I see it now.'];
  const UNSURE = ['If you say so.', 'I\'ll try, coach.', 'Okay. Not what I\'d do.', 'Alright.'];

  /** Tells a player what to do. The order takes effect, and the player understands the coach a little better. */
  function answer(m, q, optionId, quiet = false) {
    const option = q.options.find(o => o.id === optionId);
    if (!option) return null;
    const p = m.sides[m.userSide].players[q.playerId];
    // An answer that fits the moment is worth more than a wrong one, but any clear answer beats silence.
    const gain = quiet ? 0.3 : option.right ? 2.4 : 1;
    option.orders.forEach(([name, ...args]) => m[name](...args));
    m.brief(p.id, option.brief || '', option.right ? 1 : 0, gain);
    m.asked = [...(m.asked || []), `${q.topic}:${p.id}`];
    const lesson = m.taught[p.id] || (m.taught[p.id] = { vision: 0, topics: [] });
    lesson.vision += gain;
    if (!quiet) lesson.topics.push({ topic: q.topic, answer: optionId });
    const lines = option.right ? YES : UNSURE;
    return { playerId: p.id, last: p.last, line: lines[Math.floor(rollOf(m, p.id, optionId) * lines.length)], right: !!option.right };
  }

  Object.assign(GM.match, { questions, answerQuestion: answer, crucialMoment: crucial });
})(window.GM = window.GM || {});
