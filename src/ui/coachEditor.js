(function (GM) {
  'use strict';

  GM.ui = GM.ui || {};

  // The coach editor. A new career opens it to make a coach, the main menu and Club & Career open it to change him.
  // Everything works on a draft; nothing reaches the career until it is saved.

  const TABS = [['details', 'Details'], ['face', 'Face'], ['hair', 'Hair'], ['build', 'Build'], ['clothes', 'Clothes'], ['coaching', 'Coaching']];
  const COUNTRIES = [['USA', 'United States'], ['ARG', 'Argentina'], ['AUS', 'Australia'], ['BIH', 'Bosnia and Herzegovina'], ['BRA', 'Brazil'], ['CMR', 'Cameroon'], ['CAN', 'Canada'], ['CHN', 'China'], ['COD', 'DR Congo'], ['CRO', 'Croatia'], ['CZE', 'Czechia'], ['DOM', 'Dominican Republic'], ['FIN', 'Finland'], ['FRA', 'France'], ['GEO', 'Georgia'], ['GER', 'Germany'], ['GRE', 'Greece'], ['HAI', 'Haiti'], ['IND', 'India'], ['ISR', 'Israel'], ['ITA', 'Italy'], ['CIV', 'Ivory Coast'], ['JAM', 'Jamaica'], ['JPN', 'Japan'], ['LAT', 'Latvia'], ['LTU', 'Lithuania'], ['MEX', 'Mexico'], ['MNE', 'Montenegro'], ['NED', 'Netherlands'], ['NZL', 'New Zealand'], ['NGA', 'Nigeria'], ['PHI', 'Philippines'], ['POL', 'Poland'], ['PUR', 'Puerto Rico'], ['SEN', 'Senegal'], ['SRB', 'Serbia'], ['SLO', 'Slovenia'], ['SSD', 'South Sudan'], ['ESP', 'Spain'], ['TUR', 'Turkey'], ['UKR', 'Ukraine'], ['GBR', 'United Kingdom'], ['VEN', 'Venezuela']];
  const STRONG = 3;

  const esc = text => GM.core.escapeHtml(text);
  const copy = v => JSON.parse(JSON.stringify(v));

  let job = null; // { mode, draft, before, teamId, tab, view, group, man, onSave, onBack, locked }

  const person = (d = job.draft) => ({ isCoach: true, id: 'coach', name: d.name, look: copy(d.look), age: d.age, teamId: job.teamId });

  /** A coach to start from: the last one made, or a new one. */
  function freshCoach() {
    const last = GM.core.lastCoach();
    const background = last && GM.data.MANAGER_BACKGROUNDS[last.background] ? last.background : 'former_pro';
    return {
      name: last ? last.name : '',
      age: last ? last.age : 44,
      nationality: last ? last.nationality : 'USA',
      look: last ? copy(last.look) : GM.core.defaultLook(),
      style: { offense: last?.style?.offense || GM.data.OFFENSE_SETS[0], defense: last?.style?.defense || GM.data.DEF_SHELLS[0] },
      background,
      attrs: { ...GM.data.MANAGER_BACKGROUNDS[background].attrs },
      points: 3
    };
  }

  function fromCareer() {
    const m = GM.core.getState().manager;
    const team = GM.core.getUserTeam();
    return copy({ name: m.name === 'You' ? '' : m.name, age: m.age, nationality: m.nationality, look: m.look, background: m.background, attrs: m.attrs, points: m.points, style: m.style || { offense: team.tactics.offense, defense: team.tactics.defense } });
  }

  /**
   * Opens the editor. `mode` is 'new' (part of a new career), 'career' (the coach being played) or 'menu' (no career yet).
   * onBack and onSave say where to go next.
   */
  function open({ mode, teamId, draft, onBack, onSave }) {
    const underWay = mode === 'career' && GM.sim.coachUnderWay(GM.core.getState());
    const own = draft || (mode === 'career' ? fromCareer() : freshCoach());
    job = { mode, teamId, draft: own, before: JSON.stringify(own), base: { ...own.attrs }, tab: 'details', view: 'full', group: 0, man: null, onBack, onSave, underWay };
    draw();
  }

  function draw() {
    const { mode, teamId, view } = job;
    const title = mode === 'new' ? 'Make your coach' : 'Your coach';
    GM.front.show('page', `
      ${GM.front.head(title, mode === 'new' ? `The new coach of the ${GM.core.escapeHtml(GM.data.TEAM_SEED.find(t => t.id === teamId)?.name || '')}` : 'Change how you look whenever you like', `
        <button class="btn btn-plain btn-big" onclick="GM.coachEditor.shuffle()"><span>Surprise me</span></button>
        <button class="btn btn-primary btn-big" onclick="GM.coachEditor.save()"><span>${mode === 'new' ? 'Start career' : 'Save coach'}</span></button>`)}
      <div class="maker">
        <section class="maker-panel">
          <div id="maker-tabs"></div>
          <div id="maker-body"></div>
        </section>
        <section class="maker-stage">
          ${GM.front.stage(person())}
          <div class="nameplate" id="maker-name"></div>
          <div class="figure-views" role="group" aria-label="View">${[['full', 'Full body'], ['bust', 'Face']].map(([id, label]) => `<button data-view="${id}" class="${id === view ? 'on' : ''}" aria-pressed="${id === view}" onclick="GM.coachEditor.look('${id}')">${label}</button>`).join('')}</div>
        </section>
      </div>`, { teamId, onBack: leave });
    panel();
    const now = job;
    GM.front.standCoach(person(), view).then(man => {
      now.man = man;
      if (man) restyle();
      else document.querySelector('.maker-stage .figure-views')?.remove();
    });
  }

  /** Dresses the model again after a change. */
  function restyle() {
    const d = job.draft;
    const plate = document.getElementById('maker-name');
    if (plate) plate.innerHTML = `<b>${esc(d.name.trim() || 'Your coach')}</b><span>${d.age}, ${COUNTRIES.find(([id]) => id === d.nationality)?.[1] || d.nationality}</span>`;
    if (job.man) job.man.show(person());
  }

  function look(view) {
    job.view = view;
    document.querySelectorAll('.maker-stage [data-view]').forEach(b => {
      b.classList.toggle('on', b.dataset.view === view);
      b.setAttribute('aria-pressed', b.dataset.view === view);
    });
    if (job.man) job.man.look(view);
  }

  function tab(id) {
    job.tab = id;
    panel();
    document.getElementById('maker-body').scrollTop = 0;
    look(['face', 'hair'].includes(id) ? 'bust' : 'full');
  }

  // ---- controls ---------------------------------------------------------------

  const slider = (label, path, value, min, max, step = 0.05, shown = '') => `
    <label class="slide"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" oninput="GM.coachEditor.slide(this, '${path}')" /><output>${shown}</output></label>`;

  const chips = (options, current, path) => `<div class="tabs">${options.map(([id, label]) => `<button class="tab ${id === current ? 'on' : ''}" aria-pressed="${id === current}" onclick="GM.coachEditor.set('${path}', '${id}')"><span>${label}</span></button>`).join('')}</div>`;

  /** Colours as round swatches. The names are read out and shown on hover. */
  const swatches = (options, current, path) => `<div class="swatches">${options.map(([label, value, hex]) => `<button class="${String(value) === String(current) ? 'on' : ''}" aria-pressed="${String(value) === String(current)}" title="${label}" aria-label="${label}" style="--dye:${hex}" onclick="GM.coachEditor.set('${path}', '${value}')"></button>`).join('')}</div>`;

  const part = (title, body, side = '') => `<section class="maker-part"><header><h3>${title}</h3>${side}</header>${body}</section>`;

  /** Swatches for cloth, with the club's own colours filled in. */
  function dyes(list) {
    const [a, b] = GM.data.TEAM_COLORS[job.teamId] || ['#2b3142', '#c9ced8'];
    return list.map(([label, value]) => [label, value, { club: a, club2: b, none: 'linear-gradient(135deg, #3a3a42 46%, #ff6464 47% 53%, #3a3a42 54%)' }[value] || value]);
  }

  // ---- tabs -------------------------------------------------------------------

  const PANELS = {
    details(d) {
      return part('Who you are', `
        ${GM.ui.field('Name', `<input class="control" id="maker-title" maxlength="40" autocomplete="off" spellcheck="false" placeholder="First and last name" value="${esc(d.name)}" oninput="GM.coachEditor.type(this.value)" />`)}
        ${GM.ui.field('Nationality', GM.ui.select(COUNTRIES, d.nationality, "GM.coachEditor.set('nationality', this.value)"))}
        ${slider('Age', 'age', d.age, 28, 75, 1, d.age)}
        <p class="note">You get a year older every season, and it shows.</p>`)
        + part('Start from a face', faces(d));
    },
    face(d) {
      const { FACE, TONES } = GM.data.COACH;
      const [title, genes] = FACE[job.group];
      return part('Skin', swatches(TONES.map((hex, i) => [`Tone ${i + 1}`, i, hex]), d.look.tone, 'look.tone'))
        + part('Shape', `
          <div class="tabs">${FACE.map(([name], i) => `<button class="tab ${i === job.group ? 'on' : ''}" onclick="GM.coachEditor.group(${i})"><span>${name}</span></button>`).join('')}</div>
          <div class="slides" aria-label="${title}">${genes.map(([gene, label]) => slider(label, `look.genes.${gene}`, d.look.genes[gene] || 0, gene === 'chinCleft' ? 0 : -1.15, 1.15)).join('')}</div>`)
        + part('Eyes and expression', `
          ${swatches(GM.data.COACH.IRIS.map(([id, label]) => [label, id, { brown: '#4a2c1a', lightbrown: '#8a6236', blue: '#4f7fae', green: '#5f7f52', grey: '#8b949c' }[id]]), d.look.iris, 'look.iris')}
          ${slider('Smile', 'look.smile', d.look.smile || 0, 0, 1)}`);
    },
    hair(d) {
      const { STYLES, HAIR, BEARDS } = GM.data.COACH;
      const now = GM.core.coachLook(d.look, d.age);
      return part('Cut', chips(STYLES, d.look.hairstyle, 'look.hairstyle'))
        + part('Color', swatches(HAIR.map(([label, hex]) => [label, hex, hex]), d.look.hair, 'look.hair')
          + slider('Gray', 'look.grey', now.grey, 0, 1)
          + (d.look.hairstyle === 'bald' ? '' : slider('Hairline', 'look.hairline', now.hairline, 0, 1)))
        + part('Beard', chips(BEARDS, d.look.beard, 'look.beard'))
        + part('Eyebrows', chips([0, 1, 2, 3, 4, 5].map(i => [String(i), `Shape ${i + 1}`]), String(d.look.brows), 'look.brows'));
    },
    build(d) {
      const now = GM.core.coachLook(d.look, d.age);
      return part('Body', `
        ${slider('Height', 'look.heightCm', d.look.heightCm, 160, 213, 1, GM.core.formatHeight(d.look.heightCm))}
        ${slider('Build', 'look.build', d.look.build, 0, 1, 0.02, GM.core.formatWeight(now.weightKg))}
        <p class="note">Left is slim, right is heavy.</p>`);
    },
    clothes(d) {
      const { OUTFITS, CLOTH, SHIRTS, TIES, SHOES, GLASSES } = GM.data.COACH;
      const c = d.look.clothes;
      const isAth = ['zip', 'polo', 'crew', 'track'].includes(c.type);
      return part('Outfit', chips(OUTFITS, c.type, 'look.clothes.type'))
        + (c.type === 'suit' ? part('Suit', swatches(dyes(CLOTH), c.main, 'look.clothes.main')) : '')
        + (isAth ? part('Top', swatches(dyes(CLOTH), c.zip || 'club', 'look.clothes.zip')) : '')
        + (!isAth ? part('Shirt', swatches(dyes(SHIRTS), c.shirt, 'look.clothes.shirt')) : '')
        + (c.type === 'suit' ? part('Tie', swatches(dyes(TIES), c.tie, 'look.clothes.tie')) : '')
        + (c.type !== 'suit' ? part('Trousers', swatches(dyes(CLOTH.slice(0, -1)), c.trousers, 'look.clothes.trousers')) : '')
        + (!isAth ? part('Shoes', swatches(dyes(SHOES), c.shoes, 'look.clothes.shoes')) : '')
        + part('Glasses', chips(GLASSES, c.glasses, 'look.clothes.glasses'))
        + '<p class="note">Club colors change with you when you take another job.</p>';
    },
    coaching(d) {
      const { MANAGER_ATTRS, MANAGER_BACKGROUNDS, OFFENSE_SETS, DEF_SHELLS } = GM.data;
      const rated = v => GM.core.traitRating(v);
      const best = attrs => Object.entries(attrs).sort((a, b) => b[1] - a[1]).slice(0, STRONG - 1).map(([k]) => MANAGER_ATTRS[k].label).join(' and ');
      return part('Background', job.underWay
        ? `<p class="note">${MANAGER_BACKGROUNDS[d.background].label}. This was settled with your first game.</p>`
        : `<div class="paths">${Object.entries(MANAGER_BACKGROUNDS).map(([id, b]) => `<button class="${id === d.background ? 'on' : ''}" aria-pressed="${id === d.background}" onclick="GM.coachEditor.path('${id}')"><b>${b.label}</b><span>Strong in ${best(b.attrs).toLowerCase()}</span></button>`).join('')}</div>`)
        + part('Attributes', Object.entries(MANAGER_ATTRS).map(([key, a]) => `
          <div class="skill"><span><b>${a.label}</b><small>${a.effect}</small></span>
            <button class="step" onclick="GM.coachEditor.spend('${key}', -1)" aria-label="Lower ${a.label}" ${d.attrs[key] > job.base[key] ? '' : 'disabled'}>&minus;</button>
            ${GM.ui.attr(rated(d.attrs[key]))}
            <button class="step" onclick="GM.coachEditor.spend('${key}', 1)" aria-label="Raise ${a.label}" ${d.points && d.attrs[key] < 20 ? '' : 'disabled'}>+</button>
          </div>`).join(''), `<span>${d.points} point${d.points === 1 ? '' : 's'} left</span>`)
        + part('How your teams play', `
          ${GM.ui.field('Offense', GM.ui.select(OFFENSE_SETS.map(v => [esc(v), esc(v)]), esc(d.style.offense), "GM.coachEditor.set('style.offense', this.value)"))}
          ${GM.ui.field('Defense', GM.ui.select(DEF_SHELLS.map(v => [esc(v), esc(v)]), esc(d.style.defense), "GM.coachEditor.set('style.defense', this.value)"))}
          <p class="note">${job.mode === 'career' ? 'You bring this to your next club. For the team you have now, use Tactics.' : 'Your new team starts out this way. You can change it in Tactics.'}</p>`);
    }
  };

  /** The starting faces, photographed in the same suit so they are only drawn once. */
  function faces(d) {
    return `<div class="faces">${GM.data.COACH.FACES.map(([people, seed, extra], i) => {
      const p = { isCoach: true, id: `face${i}`, name: '', look: GM.core.lookFrom(people, seed, 44, extra), age: 44, teamId: null };
      const on = d.look.people === people && d.look.seed === seed;
      return `<button class="${on ? 'on' : ''}" aria-pressed="${on}" aria-label="Face ${i + 1}" onclick="GM.coachEditor.pickFace(${i})">${GM.ui.portrait(p)}</button>`;
    }).join('')}</div>`;
  }

  function panel() {
    document.getElementById('maker-tabs').innerHTML = GM.ui.tabBar(job.tab, TABS, id => `GM.coachEditor.tab('${id}')`);
    const body = document.getElementById('maker-body');
    const top = body.scrollTop;
    body.innerHTML = PANELS[job.tab](job.draft);
    body.scrollTop = top;
  }

  // ---- changes ----------------------------------------------------------------

  const NUMBERS = ['look.tone', 'look.brows'];

  function put(path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], job.draft)[last] = value;
  }

  /** Grey hair and hairline are set for the age he is now, and the years go on from there. */
  function settleAge() {
    const { look: l, age } = job.draft;
    const now = GM.core.coachLook(l, age);
    Object.assign(l, { grey: now.grey, hairline: now.hairline, bornLook: age });
  }

  function set(path, value) {
    if (path.startsWith('look.hair')) settleAge();
    put(path, NUMBERS.includes(path) ? Number(value) : value);
    const c = job.draft.look.clothes;
    if (path === 'look.clothes.type' && c.type === 'shirt' && c.shirt === 'club2') c.shirt = 'club';
    panel();
    restyle();
  }

  function slide(input, path) {
    const value = Number(input.value);
    if (path === 'look.grey' || path === 'look.hairline') settleAge();
    put(path, value);
    const out = input.parentElement.querySelector('output');
    if (path === 'age') out.textContent = value;
    if (path === 'look.heightCm') {
      out.textContent = GM.core.formatHeight(value);
      panelNote();
    }
    if (path === 'look.build') panelNote();
    restyle();
  }

  /** Height changes the weight that goes with a build. */
  function panelNote() {
    const { look: l, age } = job.draft;
    const out = [...document.querySelectorAll('#maker-body .slide')].find(s => s.querySelector('span').textContent === 'Build')?.querySelector('output');
    if (out) out.textContent = GM.core.formatWeight(GM.core.coachLook(l, age).weightKg);
  }

  function type(name) {
    job.draft.name = name;
    const plate = document.querySelector('#maker-name b');
    if (plate) plate.textContent = name.trim() || 'Your coach';
  }

  function pickFace(i) {
    const [people, seed, extra] = GM.data.COACH.FACES[i];
    const { clothes, heightCm, build } = job.draft.look;
    job.draft.look = { ...GM.core.lookFrom(people, seed, 44, extra), clothes, heightCm, build };
    panel();
    restyle();
  }

  function shuffle() {
    const { clothes } = job.draft.look;
    const next = GM.core.randomLook(job.draft.age);
    job.draft.look = job.tab === 'clothes' ? { ...job.draft.look, clothes: next.clothes } : { ...next, clothes: job.tab === 'details' ? next.clothes : clothes };
    panel();
    restyle();
  }

  function path(id) {
    Object.assign(job.draft, { background: id, attrs: { ...GM.data.MANAGER_BACKGROUNDS[id].attrs }, points: 3 });
    job.base = { ...job.draft.attrs };
    panel();
  }

  function spend(key, by) {
    const d = job.draft;
    if (by > 0 ? !d.points || d.attrs[key] >= 20 : d.attrs[key] <= job.base[key]) return;
    d.attrs[key] += by;
    d.points -= by;
    panel();
  }

  function group(i) {
    job.group = i;
    panel();
  }

  // ---- leaving ----------------------------------------------------------------

  function leave() {
    const { onBack, mode, draft, before } = job;
    if (mode === 'new' || JSON.stringify(draft) === before) return onBack(draft);
    return GM.ui.confirm({ title: 'Leave without saving?', note: 'Your changes to the coach will be lost.', yes: 'Leave', no: 'Keep editing', tone: 'danger', onYes: () => onBack(draft) });
  }

  function save() {
    const d = job.draft;
    d.name = d.name.trim().replace(/\s+/g, ' ');
    if (!d.name) {
      tab('details');
      GM.ui.showToast('Give your coach a name first.');
      return document.getElementById('maker-title').focus();
    }
    return job.onSave(copy(d));
  }

  const summary = d => [['Coach', esc(d.name)], ['Age', d.age], ['Nationality', COUNTRIES.find(([id]) => id === d.nationality)?.[1] || d.nationality], ['Background', GM.data.MANAGER_BACKGROUNDS[d.background].label]];

  GM.coachEditor = { open, tab, set, slide, type, look, pickFace, shuffle, path, spend, group, save, summary, draft: () => job && job.draft };
})(window.GM = window.GM || {});
