(function (GM) {
  'use strict';

  GM.match = GM.match || {};

  /**
   * Questions players bring to the coach in a timeout, and what each answer changes on the floor.
   *
   * Each player asks the kind of thing his type of player cares about: a shot creator wants the ball late,
   * a 3&D wing wants the best scorer, an anchor wants to know how to guard the pick and roll. The answer
   * becomes an order the match already understands (tempo, a play, a matchup, a double team), so it works
   * in the Unity match and on the built-in court alike.
   *
   * Players learn the coach's vision. A question answered the same way twice is not asked again, except in
   * crunch time, when players want to hear it once more. Answering the same way builds the team's grasp of
   * the plan, which counts in every game (see tacticsEdge.js); changing your mind sets it back a little.
   */

  const QUOTES_OK = ['Got it, coach.', 'Say no more.', 'We got you.', 'Done. Let\'s go.', 'Heard.'];
  const QUOTES_AGAIN = ['Same as always. We know.', 'That\'s what I figured.', 'Like we drew it up.'];
  const QUOTES_CHANGED = ['Last time you told us different, but okay.', 'Switching it up. Alright.', 'New look. We\'ll adjust.'];
  const QUOTES_OVERRULED = ['If you say so.', 'Alright, your call.', 'Okay. I\'ll do my job.'];

  const pick = (list, seed) => list[Math.abs(seed) % list.length];
  const lastOf = p => p.last || String(p.name).split(' ').slice(1).join(' ') || p.name;

  function hash(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return h;
  }

  /** True late in a close game or in overtime, when players want the plan spelled out again. */
  function isClutch(m, userSide) {
    const margin = Math.abs(m.sides[userSide].score - m.sides[1 - userSide].score);
    return (m.q >= 4 && m.clock <= 180 && margin <= 6) || m.q > 4;
  }

  function topScorer(m, sideIdx) {
    const side = m.sides[sideIdx];
    const pts = id => (m.box[id] && m.box[id].pts) || 0;
    return [...side.lineup].map(id => side.players[id]).sort((a, b) => pts(b.id) - pts(a.id) || b.overall - a.overall)[0];
  }

  /** The questions one player might ask, given his type and the game. Each answer lists orders for the match. */
  function askedBy(p, m, userSide) {
    const mine = m.sides[userSide];
    const them = m.sides[1 - userSide];
    const behind = them.score - mine.score;
    const star = topScorer(m, 1 - userSide);
    const box = m.box[p.id] || {};
    const hot = (box.fgm || 0) >= 4 && (box.fgm || 0) / Math.max(1, box.fga || 0) >= 0.5;
    const name = lastOf(p);
    const out = [];
    switch (p.archetype) {
      case 'Floor General':
        out.push({
          key: 'tempo', suits: behind > 0 ? 'push' : 'slow',
          text: behind > 0 ? `We're down ${behind}. Want me to push it and get easy ones, or slow down and run sets?` : behind < 0 ? `We've got the lead. Do I slow it down and milk the clock, or keep pushing?` : `It's even. What pace do you want from me out there?`,
          answers: [
            { id: 'push', label: 'Push the pace', say: 'Push it. Make them run with us.', orders: [['tactic', 'pace', 106]] },
            { id: 'slow', label: 'Slow it down, run sets', say: 'Walk it up. We get a good look every time.', orders: [['tactic', 'pace', 95]] },
            { id: 'pnr', label: `Pick and roll through ${name}`, say: `Run the pick and roll every trip. You make the read.`, orders: [['play', 'pnr', p.id, true]] }
          ]
        });
        break;
      case 'Shot Creator':
        out.push({
          key: 'creator', suits: 'iso',
          text: hot ? `I've got it going, coach. Clear it out and let me work.` : `Give me the ball. I can get a bucket on anybody they put on me.`,
          answers: [
            { id: 'iso', label: `It's ${name}'s game`, say: 'It\'s your ball. Go get us a bucket.', orders: [['focus', p.id], ['play', 'iso', p.id, true]] },
            { id: 'share', label: 'Move it, find the open man', say: 'They\'re loading up on you. Make the extra pass.', orders: [['focus', null], ['play', 'auto', null, false]] },
            { id: 'decoy', label: `Use ${name} as the decoy`, say: 'Draw two and kick it. The shooter is open.', orders: [['play', 'three', null, true]] }
          ]
        });
        break;
      case '3&D Wing':
        if (star) {
          out.push({
            key: 'stopper', suits: 'take',
            text: `${lastOf(star)} is killing us. Let me take him the rest of the way.`,
            answers: [
              { id: 'take', label: `${name} guards ${lastOf(star)}`, say: `He's yours. Make every catch hard.`, orders: [['matchup', star.id, p.id]] },
              { id: 'double', label: `Send two at ${lastOf(star)}`, say: 'Stay on yours. We send a second man at him.', orders: [['double', star.id]] },
              { id: 'stay', label: 'Stick to the matchups', say: 'Stay home on the shooters. We live with his tough twos.', orders: [['double', null]] }
            ]
          });
        }
        break;
      case 'Rim Runner':
        out.push({
          key: 'glass', suits: 'crash',
          text: `Their bigs aren't boxing out. Should I crash the glass or get back on defense?`,
          answers: [
            { id: 'crash', label: 'Crash the glass', say: 'Go get it. Second chances win this.', orders: [['tactic', 'crashBoards', 'Crash']] },
            { id: 'back', label: 'Get back first', say: 'One man on the glass, everyone else gets back.', orders: [['tactic', 'crashBoards', 'Get Back']] },
            { id: 'roll', label: `Roll hard, we'll find ${name}`, say: 'Set it and dive. The lob is there.', orders: [['play', 'pnr', null, true]] }
          ]
        });
        break;
      case 'Two-Way Anchor':
        out.push({
          key: 'anchor', suits: 'post',
          text: `I've got a mismatch on the block. Feed me down there, or do you want me out on the screens on defense?`,
          answers: [
            { id: 'post', label: `Feed ${name} in the post`, say: 'Post him every time down until they double.', orders: [['play', 'post', p.id, true], ['focus', p.id]] },
            { id: 'drop', label: 'Drop and protect the rim', say: 'Stay home in the paint. Nothing easy at the rim.', orders: [['tactic', 'defense', 'Drop Coverage']] },
            { id: 'switch', label: 'Switch every screen', say: 'Switch everything. You can guard anyone.', orders: [['tactic', 'defense', 'Switch Everything']] }
          ]
        });
        break;
      default:
        break;
    }
    if (behind >= 8) {
      out.push({
        key: 'comeback', suits: 'press',
        text: `Coach, we're down ${behind}. What do we change?`,
        answers: [
          { id: 'press', label: 'Press full court', say: 'Pick them up full court. Make them work for every inch.', orders: [['tactic', 'defense', 'Full-Court Press'], ['tactic', 'defIntensity', 'Aggressive']] },
          { id: 'threes', label: 'Let it fly from three', say: 'We need threes. Take the open ones without thinking.', orders: [['tactic', 'threeVolume', 'High']] },
          { id: 'course', label: 'Stay the course', say: 'Nothing changes. Trust it, the run is coming.', orders: [] }
        ]
      });
    }
    return out.map(q => ({ ...q, id: `${q.key}:${p.id}`, from: { id: p.id, name: p.name, last: name, archetype: p.archetype, pos: p.pos } }));
  }

  /**
   * Up to three questions for this timeout, best first. vision is the team's record of past answers;
   * a question answered the same way twice is skipped unless it is crunch time.
   */
  function timeoutQuestions(m, userSide, vision = {}) {
    if (userSide < 0) return [];
    const clutch = isClutch(m, userSide);
    const mine = m.sides[userSide];
    const seen = new Set();
    const learned = [];
    const asked = [];
    mine.lineup.map(id => mine.players[id]).sort((a, b) => b.overall - a.overall).forEach(p => {
      askedBy(p, m, userSide).forEach(q => {
        if (seen.has(q.key)) return;
        seen.add(q.key);
        const past = (vision.answers || {})[q.key];
        if (past && past.times >= 2 && !clutch) learned.push({ key: q.key, from: q.from, answer: (q.answers.find(a => a.id === past.id) || {}).label });
        else asked.push({ ...q, past: past ? past.id : null, clutch });
      });
    });
    return { clutch, questions: asked.slice(0, clutch ? 3 : 2), learned };
  }

  /**
   * Records an answer in the team's vision and says how the player takes it.
   * Returns { quote, mood, vision } where mood is 'agree', 'again', 'changed' or 'overruled'.
   */
  function answerQuestion(vision, question, answerId) {
    const v = vision || {};
    v.answers = v.answers || {};
    v.level = v.level || 0;
    const past = v.answers[question.key];
    const seed = hash(question.id + answerId);
    let mood;
    if (past && past.id === answerId) {
      past.times += 1;
      v.level = Math.min(100, v.level + 6);
      mood = 'again';
    } else {
      if (past) v.level = Math.max(0, v.level - 3);
      else v.level = Math.min(100, v.level + 2);
      v.answers[question.key] = { id: answerId, times: 1 };
      mood = past ? 'changed' : answerId === question.suits ? 'agree' : 'overruled';
    }
    const quote = pick({ again: QUOTES_AGAIN, changed: QUOTES_CHANGED, overruled: QUOTES_OVERRULED, agree: QUOTES_OK }[mood], seed);
    return { quote, mood, vision: v };
  }

  Object.assign(GM.match, { timeoutQuestions, answerQuestion, isClutchMoment: isClutch });
})(window.GM = window.GM || {});
