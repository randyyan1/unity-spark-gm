(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};
  const first = p => p.name.split(' ')[0];

  const OPENERS = [
    [p => (p.morale || 75) < 55, 'Keeps eyes on the floor. "Gaffer, you wanted a word?"'],
    [p => (p.form || 74) >= 80, 'Grins as he sits down. "Things are going well, coach."'],
    [p => (p.form || 74) <= 66, 'Shifts in the seat. "I know I haven\'t been great lately."'],
    [() => true, 'Takes a seat. "What\'s on your mind, coach?"']
  ];

  const REPLIES = {
    good: {
      soft: ['"Thanks, that means a lot. I needed to hear it."', '"I appreciate you saying that. I\'ll keep working."'],
      harsh: ['"Fair enough. I won\'t let it happen again."', '"Hard to hear, but you\'re right. Watch me."']
    },
    bad: {
      soft: ['"Hmm. Easy to say, coach."', '"I\'m not sure you really mean that."'],
      harsh: ['"That\'s not fair, and you know it."', '"I give everything for this club. This stings."']
    }
  };

  const pick = (list, seed) => list[Math.abs(seed) % list.length];

  function frame(p, body, line) {
    return `${GM.ui.modalHead(`Chat with ${p.name}`, p.position || '')}
      <div class="player-talk">
        <p class="talk-line"><strong>${first(p)}</strong> ${line}</p>
        ${body}
      </div>`;
  }

  function draw(playerId, step = {}) {
    const p = GM.core.getState().players.find(x => x.id === playerId);
    if (!p) return;
    const { TALK_TOPICS, TALK_TONES } = GM.data;
    const page = { key: `talk:${playerId}`, label: `${first(p)}'s chat`, draw: () => draw(playerId), turn: true };
    let body;
    let line;
    if (step.result) {
      line = step.result.ok ? pick(REPLIES[step.result.good ? 'good' : 'bad'][step.harsh ? 'harsh' : 'soft'], p.name.length + (p.age || 0)) : step.result.message;
      body = `<p class="muted">${step.result.ok ? step.result.message : ''}</p>
        <div class="form-line"><button class="btn" onclick="GM.actions.closeModal()">Finish</button></div>`;
    } else if (step.topic) {
      line = 'Waits for you to speak.';
      body = `<p>How do you say it?</p><div class="form-line">${Object.entries(TALK_TONES).map(([id, label]) =>
        `<button class="btn" onclick="GM.ui.playerTalkSay('${playerId}','${step.topic}','${id}')">${label}</button>`).join('')}</div>`;
    } else {
      line = OPENERS.find(o => o[0](p))[1];
      const topics = Object.entries(TALK_TOPICS).filter(([, t]) => !t.when || t.when(p));
      body = `<p>Choose what to talk about:</p><div class="form-line">${topics.map(([id, t]) =>
        `<button class="btn" onclick="GM.ui.playerTalkTopic('${playerId}','${id}')">${t.label}</button>`).join('')}</div>`;
    }
    GM.ui.showModal(frame(p, body, line), page);
  }

  function say(playerId, topic, tone) {
    const result = GM.sim.talkToPlayer(playerId, topic, tone);
    draw(playerId, { result, harsh: !!GM.data.TALK_TOPICS[topic].harsh });
    if (GM.ui.renderAll) GM.ui.renderAll();
  }

  GM.ui.openPlayerTalk = id => draw(id);
  GM.ui.playerTalkTopic = (id, topic) => draw(id, { topic });
  GM.ui.playerTalkSay = say;
  GM.actions = GM.actions || {};
  GM.actions.openPlayerTalk = id => draw(id);
})(window.GM = window.GM || {});
