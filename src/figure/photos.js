(function (GM) {
  'use strict';

  GM.figure = GM.figure || {};

  // Takes the pictures of players used all over the app. A screen prints an <img data-photo> and carries on;
  // this file notices it, and once it scrolls into view shoots the player, one at a time so lists stay smooth.
  // Finished pictures are kept on disk, so a player is only drawn again when his look, club or number changes.

  // Raise this when the models or the lighting change, so old pictures are not reused.
  const EDITION = 18;
  const SIZES = [160, 360, 720];
  const DRAWN_AT = { 160: 480, 360: 900, 720: 1440 };
  const KEEP = 1400;
  const TRIES = 4;

  const photos = new Map();
  const byId = [];
  const queue = [];
  let working = false;
  let broken = false;
  let slow = 0;
  let crawling = 0;
  let pause = 0;
  let lost = 0;
  let resting = null;

  // ---- pictures kept on disk

  let shelf = null;

  function openShelf() {
    if (shelf) return shelf;
    shelf = new Promise(resolve => {
      const ask = indexedDB.open('player-photos', 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore('photos');
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = ask.onblocked = () => resolve(null);
    }).then(async db => {
      if (!db) return null;
      const count = await answer(db.transaction('photos').objectStore('photos').count());
      const edition = await answer(db.transaction('photos').objectStore('photos').get('edition'));
      if (edition !== EDITION || count > 6000) {
        const store = db.transaction('photos', 'readwrite').objectStore('photos');
        store.clear();
        store.put(EDITION, 'edition');
      }
      return db;
    }).catch(() => null);
    return shelf;
  }

  const answer = request => new Promise(resolve => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });

  async function fromShelf(key) {
    const db = await openShelf();
    return db ? answer(db.transaction('photos').objectStore('photos').get(key)) : null;
  }

  async function toShelf(key, blob) {
    const db = await openShelf();
    if (db) db.transaction('photos', 'readwrite').objectStore('photos').put(blob, key);
  }

  // ---- the pictures themselves

  function photoFor(p, age) {
    const look = GM.core.appearanceOf(p, age);
    const key = `${look.key}|${p.teamId || ''}`;
    let photo = photos.get(key);
    if (!photo) {
      photo = { id: byId.length, key, look, kit: GM.figure.kitFor(p, look), url: {}, asked: new Set() };
      byId.push(photo);
      photos.set(key, photo);
      if (photos.size > KEEP) tidy();
    }
    return photo;
  }

  const onScreen = photo => [...document.querySelectorAll(`img[data-photo="${photo.id}"]`)];

  /** Forgets the oldest pictures nobody is looking at. They are still on disk. */
  function tidy() {
    for (const [key, photo] of photos) {
      if (photos.size <= KEEP * 0.75) return;
      if (onScreen(photo).length) continue;
      Object.values(photo.url).forEach(url => URL.revokeObjectURL(url));
      photos.delete(key);
      byId[photo.id] = undefined;
    }
  }

  /** The best picture there is right now, or '' when he has not been photographed yet. */
  function ready(photo, size = SIZES[2]) {
    const have = SIZES.filter(s => photo.url[s]);
    return photo.url[have.find(s => s >= size) || have[have.length - 1]] || '';
  }

  function hang(photo) {
    onScreen(photo).forEach(img => {
      const url = ready(photo, Number(img.dataset.size) || SIZES[0]);
      if (url && img.src !== url) img.src = url;
      img.classList.remove('waiting');
    });
  }

  async function take(photo, size) {
    const key = `${photo.key}|${size}`;
    let blob = await fromShelf(key);
    if (!blob) {
      const model = await GM.figure.load();
      if (!model) return giveUp();
      if (photo.kit.outfit && !(await GM.figure.openWardrobe(model))) throw new Error('no clothes for the coach');
      const figure = GM.figure.create(model, photo.look, photo.kit);
      await GM.figure.ready(figure);
      // Drawn large and scaled down for clean edges, unless this computer struggles with it.
      const side = slow > 2 || GM.figure.noCard ? size : DRAWN_AT[size];
      const began = performance.now();
      const from = GM.figure.shoot(figure, side, side, { ...GM.figure.framing(figure, 'bust'), turn: 0.16 });
      if (from.lost) {
        figure.dispose();
        lost += 1;
        queue.push({ photo, size });
        return new Promise(next => setTimeout(next, Math.min(30000, 1500 * lost)));
      }
      lost = 0;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(from.canvas, 0, from.top, side, side, 0, 0, size, size);
      figure.dispose();
      blob = await new Promise(done => canvas.toBlob(done, 'image/webp', 0.9));
      const spent = performance.now() - began;
      if (spent > 700) slow += 1;
      pause = Math.min(500, spent > 120 ? spent : 0);
      // A computer that draws without a graphics card and cannot keep up gets drawings. One with a card never does. The first few also build the graphics programs, so they do not count alone.
      crawling = GM.figure.noCard && spent > 4000 ? crawling + 1 : 0;
      if (crawling > 2) return giveUp();
      toShelf(key, blob);
    }
    photo.url[size] = URL.createObjectURL(blob);
    return hang(photo);
  }

  /** Only for a computer that cannot draw in 3D at all: everyone becomes a drawing. */
  function giveUp() {
    broken = true;
    queue.length = 0;
    document.querySelectorAll('img[data-photo]').forEach(img => {
      const photo = byId[img.dataset.photo];
      if (photo) img.src = GM.figure.sketch(photo.look, photo.kit);
      img.classList.remove('waiting');
    });
  }

  /** One picture went wrong. It is tried again a little later, and until then his outline stays. */
  function again(photo, size) {
    photo.failed = (photo.failed || 0) + 1;
    if (photo.failed >= TRIES) return;
    setTimeout(() => {
      queue.push({ photo, size });
      work();
    }, 1500 * photo.failed);
  }

  async function work() {
    if (working) return;
    working = true;
    clearTimeout(resting);
    while (queue.length) {
      const { photo, size } = queue.shift();
      if (onScreen(photo).length) {
        try {
          await take(photo, size);
        } catch (err) {
          console.warn('Photo failed:', err);
          again(photo, size);
        }
        // Let clicks and scrolling go first.
        await new Promise(next => requestAnimationFrame(() => setTimeout(next, pause)));
        pause = 0;
      } else {
        photo.asked.delete(size);
      }
    }
    working = false;
    resting = setTimeout(() => GM.figure.rest(), 15000);
  }

  function want(img, width) {
    const photo = byId[img.dataset.photo];
    if (!photo || !width) return;
    const need = width * Math.min(2, window.devicePixelRatio || 1);
    const size = SIZES.find(s => s >= need * 0.85) || SIZES[SIZES.length - 1];
    img.dataset.size = size;
    if (broken) return giveUp();
    const best = SIZES.filter(s => photo.url[s] && s >= size)[0];
    if (best) return hang(photo);
    if (photo.asked.has(size)) return;
    photo.asked.add(size);
    queue.push({ photo, size });
    work();
  }

  let sight = null;

  function watch() {
    if (sight) return;
    sight = new IntersectionObserver(entries => {
      entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top).forEach(e => {
        sight.unobserve(e.target);
        want(e.target, e.boundingClientRect.width);
      });
    }, { rootMargin: '160px' });
    const look = node => {
      if (node.nodeType !== 1) return;
      if (node.matches('img[data-photo]')) sight.observe(node);
      node.querySelectorAll('img[data-photo]').forEach(img => sight.observe(img));
    };
    new MutationObserver(changes => changes.forEach(c => c.addedNodes.forEach(look))).observe(document.body, { childList: true, subtree: true });
    look(document.body);
  }

  const BLANK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g fill="#fff"><ellipse cx="100" cy="84" rx="35" ry="50"/><path d="M82 118h36v28c30 10 76 14 82 54H0c6-40 52-44 82-54Z"/></g></svg>')}`;

  /** The <img> for a player, at his age now or another one. */
  function photoTag(p, age) {
    watch();
    const photo = photoFor(p, age);
    const url = broken ? GM.figure.sketch(photo.look, photo.kit) : ready(photo);
    return `<img class="portrait${url ? '' : ' waiting'}" data-photo="${photo.id}" src="${url || BLANK}" alt="" draggable="false" />`;
  }

  Object.assign(GM.figure, { photoTag, photosLeft: () => queue.length + (working ? 1 : 0) });
})(window.GM = window.GM || {});
