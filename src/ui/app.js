const $ = (id) => document.getElementById(id);
const cassette = new Cassette($('still'), $('moving'));
const mechanics = new Mechanics();
const HOLD_MS = 320; // shorter presses of rewind / fast forward latch the key

const state = {
  albums: [], album: null, starts: [], total: 0,
  mode: 'stop',     // stop | play | wind
  index: 0,
  position: 0,      // seconds from the start of the tape
  wind: null,       // { dir, target, resume, elapsed, from, latched }
  speed: 0,         // reel speed, 1 = playback; eased so the reels have inertia
  scrubbing: false,
  hold: false,      // paused with the play key still down
  ejected: null,    // id of the tape that was taken out
};
let audio = new Audio();
let spare = new Audio(); // holds the next track, so tracks run on without a gap

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const time = (s) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor(t / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`;
};
const track = () => state.album.tracks[state.index];
const albumFile = (album, file) => `tape://app/albums/${encodeURIComponent(album.id)}/${encodeURIComponent(file)}`;
const indexAt = (pos) => {
  let i = state.starts.length - 1;
  while (i > 0 && state.starts[i] > pos) i--;
  return i;
};

// ---------- audio ----------
function cue(element, index) {
  const url = albumFile(state.album, state.album.tracks[index].file);
  if (element.dataset.url === url) return;
  element.dataset.url = url;
  element.preload = 'auto';
  element.src = url;
}

// Point the audio at the current tape position.
function loadPosition() {
  state.index = indexAt(state.position);
  const url = albumFile(state.album, track().file);
  if (audio.dataset.url !== url && spare.dataset.url === url) [audio, spare] = [spare, audio];
  spare.pause();
  cue(audio, state.index);
  const offset = clamp(state.position - state.starts[state.index], 0, Math.max(0, track().duration - 0.05));
  if (Math.abs(audio.currentTime - offset) > 0.05) audio.currentTime = offset;
  if (state.index + 1 < state.album.tracks.length) cue(spare, state.index + 1);
  audio.volume = spare.volume = $('volume').value ** 2;
  showTrack();
}

function startAudio() {
  const playing = audio;
  playing.play().catch((err) => {
    if (err.name === 'AbortError' || playing !== audio) return; // stopped before it began
    setMode('stop');
    $('now-count').textContent = 'This track could not be played';
    console.error(err);
  });
}

function trackEnded(event) {
  if (event.target !== audio || state.mode !== 'play') return;
  if (state.index + 1 < state.album.tracks.length) {
    state.position = state.starts[state.index + 1];
    loadPosition();
    startAudio();
  } else {
    state.position = state.total;
    stop(); // auto-stop: the play key pops up at the end of the tape
  }
}
function audioFailed(event) {
  if (event.target !== audio || state.mode !== 'play') return;
  setMode('stop');
  $('now-count').textContent = 'This track could not be played';
}
for (const el of [audio, spare]) {
  el.addEventListener('ended', trackEnded);
  el.addEventListener('error', audioFailed);
}

// ---------- transport ----------
function setHold(on) {
  state.hold = on;
  setKey('pause', on);
  $('led').classList.toggle('on', state.mode === 'play' && !on);
}

function pause() {
  if (state.mode !== 'play') return;
  setHold(!state.hold);
  if (state.hold) audio.pause(); else startAudio();
  save();
}

// Eject takes the tape out; pressing it again puts the next tape in.
async function eject() {
  if (state.ejected) {
    const at = state.albums.findIndex((a) => a.id === state.ejected);
    await insertTape(state.albums[(at + 1) % state.albums.length].id);
    return;
  }
  if (!state.album) return;
  setMode('stop');
  mechanics.whirr(0);
  state.ejected = state.album.id;
  state.album = null;
  $('tape').classList.add('out');
  $('now-title').textContent = 'No tape';
  $('now-count').textContent = state.albums.length > 1 ? 'Eject loads the next' : 'Play puts it back';
  enableControls(false);
}

function setMode(mode) {
  state.mode = mode;
  setHold(false);
  if (mode !== 'play') audio.pause();
  if (mode !== 'wind') state.wind = null;
  const w = state.wind;
  setKey('play', mode === 'play' || (!!w && w.resume));
  setKey('rew', !!w && w.target == null && w.dir < 0);
  setKey('ff', !!w && w.target == null && w.dir > 0);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = mode === 'stop' ? 'paused' : 'playing';
  save();
}

async function play() {
  if (state.ejected) {
    await insertTape(state.ejected);
    await new Promise((done) => setTimeout(done, 380)); // let the tape drop in first
  }
  if (!state.album || state.mode !== 'stop') return;
  if (state.position >= state.total - 0.2) { // end of tape: run it back first
    windTo(0, true);
    return;
  }
  loadPosition();
  setMode('play');
  startAudio();
}

// Play pressed while winding: drop straight into playback from here.
function playFromWind() {
  state.wind.resume = true;
  endWind();
}

function stop() {
  if (state.mode === 'stop') return;
  if (state.wind) loadPosition();
  mechanics.release();
  setMode('stop');
}

const toggle = () => {
  if (!state.album && !state.ejected) return;
  if (state.hold) { mechanics.press(); pause(); } else if (state.mode === 'stop') { mechanics.press(); play(); } else stop();
};

// Rewind or fast forward until told otherwise.
function wind(dir) {
  if (!state.album) return;
  const resume = state.wind ? state.wind.resume : state.mode === 'play';
  state.wind = { dir, target: null, resume, elapsed: 0 };
  setMode('wind');
}

// Spool to an exact spot, taking about the same short time for any distance.
function windTo(target, resume = state.wind ? state.wind.resume : state.mode === 'play') {
  if (!state.album) return;
  const from = state.position;
  const length = clamp(0.45 + Math.abs(target - from) / 2400, 0.45, 1.8);
  state.wind = { dir: target < from ? -1 : 1, target, from, length, resume, elapsed: 0 };
  setMode('wind');
}

function endWind() {
  const resume = state.wind.resume && state.position < state.total - 0.2;
  loadPosition();
  mechanics.release();
  setMode(resume ? 'play' : 'stop');
  if (resume) startAudio();
}

function skip(step) {
  if (!state.album) return;
  // While spooling, count from where the tape is heading so quick presses add up.
  const heading = state.wind?.target ?? state.position;
  const i = indexAt(heading + 0.01);
  const intoTrack = heading - state.starts[i];
  const next = step < 0 && intoTrack > 3 ? i : i + step;
  if (next >= state.album.tracks.length) return;
  windTo(state.starts[Math.max(0, next)]);
}

function advanceWind(dt) {
  const w = state.wind;
  w.elapsed += dt;
  const before = state.position;
  if (w.target != null) {
    const k = clamp(w.elapsed / w.length, 0, 1);
    state.position = w.from + (w.target - w.from) * k * k * (3 - 2 * k);
  } else {
    const rate = 18 + 130 * clamp(w.elapsed / 2.5, 0, 1) ** 2;
    state.position = clamp(state.position + w.dir * rate * dt, 0, state.total);
  }
  const index = indexAt(state.position + 0.01);
  if (index !== state.index) { state.index = index; showTrack(); }
  if (w.target != null ? w.elapsed >= w.length : state.position === before) endWind();
}

// ---------- keys ----------
const keyEl = (name) => document.querySelector(`[data-key=${name}]`);
function setKey(name, down) {
  const el = keyEl(name);
  el.classList.toggle('down', down);
  if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', String(down));
}

const actions = {
  prev: () => skip(-1),
  next: () => skip(1),
  play: () => (state.hold ? pause() : state.mode === 'stop' ? play() : state.mode === 'play' ? stop() : playFromWind()),
  stop,
  eject,
  pause,
};

for (const name of ['prev', 'play', 'stop', 'next', 'eject', 'pause']) {
  const el = keyEl(name);
  const momentary = name !== 'play' && name !== 'pause';
  const lift = () => { if (momentary) setKey(name, false); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); // keep focus off the key, so Space still means play / stop
    mechanics.press();
    if (momentary) setKey(name, true);
    actions[name]();
  });
  el.addEventListener('pointerup', lift);
  el.addEventListener('pointerleave', lift);
  el.addEventListener('click', (e) => { // keyboard and assistive technology
    if (e.detail !== 0) return;
    mechanics.press();
    actions[name]();
  });
}

let held = null; // the rewind / fast forward press in progress
function windDown(dir) {
  if (!state.album) return;
  const latched = state.wind && state.wind.target == null && state.wind.dir === dir;
  held = { dir, at: performance.now(), unlatch: latched };
  mechanics.press();
  if (!latched) wind(dir);
}
function windUp(canLatch) {
  if (!held) return;
  const { at, unlatch, dir } = held;
  held = null;
  if (!state.wind || state.wind.target != null || state.wind.dir !== dir) return;
  if (unlatch || !canLatch || performance.now() - at > HOLD_MS) endWind();
}
for (const [name, dir] of [['rew', -1], ['ff', 1]]) {
  const el = keyEl(name);
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    windDown(dir);
  });
  el.addEventListener('pointerup', () => windUp(true));
  el.addEventListener('pointercancel', () => windUp(false));
  el.addEventListener('click', (e) => { if (e.detail === 0) { windDown(dir); windUp(true); } });
}

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const on = document.activeElement;
  const usesKeys = on?.matches('button:focus-visible') && (e.key === ' ' || e.key === 'Enter');
  if (usesKeys || (on?.matches('input') && e.key.startsWith('Arrow'))) return;
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat) toggle(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    if (!e.repeat && !held) windDown(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    setVolume(Number($('volume').value) + (e.key === 'ArrowUp' ? 0.05 : -0.05));
  } else if (e.key.toLowerCase() === 't') toggleInlay();
  else if (e.key.toLowerCase() === 'z') toggleClose();
  else if (!e.repeat && e.key.toLowerCase() === 'e' && state.albums.length) { mechanics.press(); eject(); }
  else if (!e.repeat && e.key.toLowerCase() === 'p' && state.mode === 'play') { mechanics.press(); pause(); }
  else if (e.key === 'Escape') toggleInlay(false);
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') windUp(true);
});
window.addEventListener('blur', () => windUp(false));

// ---------- seek and volume ----------
const seek = $('seek');
seek.addEventListener('input', () => {
  if (!state.scrubbing) {
    state.scrubbing = true;
    if (state.wind) setMode(state.wind.resume ? 'play' : 'stop');
    state.resumeAfterScrub = state.mode === 'play' && !state.hold;
    audio.pause();
  }
  // Stay just inside the track, so dragging to the end does not jump tracks mid-drag.
  state.position = state.starts[state.index] + clamp(Number(seek.value), 0, track().duration - 0.1);
});
seek.addEventListener('change', () => {
  if (!state.scrubbing) return;
  state.scrubbing = false;
  loadPosition();
  if (state.resumeAfterScrub) startAudio();
  save();
  if (!seek.matches(':focus-visible')) seek.blur();
});
seek.addEventListener('pointerup', () => seek.blur());

function setVolume(v) {
  $('volume').value = clamp(v, 0, 1);
  audio.volume = spare.volume = $('volume').value ** 2;
  localStorage.setItem('volume', $('volume').value);
}
$('volume').addEventListener('input', () => setVolume(Number($('volume').value)));
$('volume').addEventListener('pointerup', () => $('volume').blur());

// ---------- inlay and close-up ----------
const listing = () => document.body.classList.contains('listing');
function toggleInlay(open = !listing()) {
  document.body.classList.toggle('listing', open);
  $('inlay').inert = !open;
  $('tracks-toggle').setAttribute('aria-expanded', String(open));
}
function toggleClose(close = !$('player').classList.contains('close')) {
  $('player').classList.toggle('close', close);
  $('door').setAttribute('aria-pressed', String(close));
  localStorage.setItem('close', close ? '1' : '');
}
$('door').addEventListener('pointerdown', (e) => e.preventDefault());
$('door').addEventListener('click', () => toggleClose());

// Follow the window edge exactly while it is dragged; ease only for deliberate changes.
let resizeTimer;
window.addEventListener('resize', () => {
  document.body.classList.add('resizing');
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => document.body.classList.remove('resizing'), 150);
});

$('tracks-toggle').addEventListener('click', () => toggleInlay());
$('tracks-toggle').addEventListener('pointerdown', (e) => e.preventDefault());

function buildInlay() {
  const { album } = state;
  $('inlay-title').textContent = album.title;
  $('inlay-artist').textContent = album.artist;
  $('inlay-count').textContent = `${album.tracks.length} ${album.tracks.length === 1 ? 'track' : 'tracks'}`;
  $('inlay-total').textContent = time(state.total);
  const cover = $('cover');
  cover.hidden = !album.cover;
  cover.alt = `Cover of ${album.title}`;
  if (album.cover) cover.src = albumFile(album, album.cover);
  else cover.removeAttribute('src');
  $('tracks').replaceChildren(...album.tracks.map((t, i) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    for (const text of [i + 1, t.title, time(t.duration)]) {
      const span = document.createElement('span');
      span.textContent = text;
      button.append(span);
    }
    button.addEventListener('pointerdown', (e) => e.preventDefault());
    button.addEventListener('click', () => { mechanics.press(); windTo(state.starts[i], true); });
    li.append(button);
    return li;
  }));
}

function showTrack() {
  const { album, index } = state;
  $('now-count').textContent = `Track ${index + 1} of ${album.tracks.length}`;
  $('now-title').textContent = track().title;
  $('duration').textContent = time(track().duration);
  seek.max = track().duration;
  [...$('tracks').querySelectorAll('button')].forEach((b, i) => {
    if (i === index) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  });
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track().title, artist: album.artist, album: album.title });
  }
}

// ---------- frame loop ----------
const wheels = [...document.querySelectorAll('#counter i')];
wheels.forEach((w) => { w.textContent = '01234567890'.split('').join('\n'); });
function showCounter(pos) {
  const count = (pos / 4) % 1000; // about one unit per four seconds
  let carry = count % 10;
  wheels.slice().reverse().forEach((wheel, place) => {
    const digit = Math.floor(count / 10 ** place) % 10;
    // A wheel only rolls while the wheel to its right passes from 9 to 0.
    const roll = place === 0 ? carry % 1 : Math.max(0, carry - 9);
    wheel.style.transform = `translateY(${(-(digit + roll) * 100) / 11}%)`;
    carry = digit + roll;
  });
}

let last = performance.now();
let lastPosition = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.album) {
    if (state.wind) advanceWind(dt);
    else if (state.mode === 'play' && !state.scrubbing) {
      state.position = state.starts[state.index] + Math.min(audio.currentTime, track().duration);
    }
    const moved = dt ? (state.position - lastPosition) / dt : 0;
    lastPosition = state.position;

    let goal = 0;
    if (state.wind) goal = moved;
    else if (state.scrubbing) goal = clamp(moved, -60, 60);
    else if (state.mode === 'play' && !audio.paused && audio.readyState > 2) goal = 1;
    state.speed += (goal - state.speed) * (1 - Math.exp(-dt / 0.09));
    if (Math.abs(state.speed) < 0.002) state.speed = 0;

    const progress = clamp(state.position / state.total, 0, 1);
    cassette.advance(dt, state.speed, progress);
    cassette.draw(progress);
    mechanics.whirr(state.wind ? clamp(Math.abs(state.speed) / 140, 0.15, 1) : 0);

    const inTrack = clamp(state.position - state.starts[state.index], 0, track().duration);
    if (!state.scrubbing) seek.value = inTrack;
    seek.style.setProperty('--fill', `${(inTrack / track().duration) * 100}%`);
    seek.setAttribute('aria-valuetext', `${time(inTrack)} of ${time(track().duration)}`);
    const label = time(inTrack);
    if ($('elapsed').textContent !== label) $('elapsed').textContent = label;
    showCounter(state.position);
  }
  requestAnimationFrame(frame);
}

// ---------- loading ----------
function save() {
  if (state.album) localStorage.setItem(`position:${state.album.id}`, String(state.position));
}
setInterval(save, 5000);
window.addEventListener('pagehide', save);

function notice(title, text, button = true) {
  $('notice-title').textContent = title;
  $('notice-text').textContent = text;
  $('choose').hidden = !button;
  $('notice').hidden = false;
}
$('choose').addEventListener('click', () => window.tape.chooseFolder());

function enableControls(on) {
  document.querySelectorAll('.key, .mini, .bar input').forEach((el) => { el.disabled = !on; });
  // An empty player can still take a tape.
  keyEl('play').disabled = !on && !state.ejected;
  keyEl('eject').disabled = !state.albums.length;
}

// Colour the stripes from the label: its strongest hue, softened if the label is muted.
// A label with no colour gets the default orange.
function labelColour(image) {
  const { shell } = cassette.layout;
  const W = image.naturalWidth;
  const H = image.naturalHeight;
  const w = shell.right - shell.left;
  const h = shell.bottom - shell.top;
  const size = 64;
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true });
  // The label covers the upper two thirds of the shell.
  c.drawImage(image, (shell.left + w * 0.06) * W, (shell.top + h * 0.08) * H, w * 0.88 * W, h * 0.6 * H, 0, 0, size, size);
  const px = c.getImageData(0, 0, size, size).data;
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, count: 0, a: 0, b: 0 }));
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, bl] = [px[i], px[i + 1], px[i + 2]].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * bl);
    const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * bl);
    const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * bl);
    const a = 1.978 * l - 2.4286 * m + 0.4506 * s;
    const b = 0.0259 * l + 0.7828 * m - 0.8087 * s;
    const chroma = Math.hypot(a, b);
    if (chroma < 0.02) continue; // greys
    const bin = bins[Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * 24)];
    // Squared, so a small patch of real colour beats a lot of yellowish paper.
    bin.weight += chroma ** 2; bin.count++; bin.a += a; bin.b += b;
  }
  const best = bins.reduce((x, y) => (y.weight > x.weight ? y : x));
  if (best.count < size * size * 0.01) return { hue: 40, vivid: 1 };
  return {
    hue: (Math.atan2(best.b, best.a) * 180 / Math.PI + 360) % 360,
    vivid: clamp(Math.hypot(best.a, best.b) / best.count / 0.12, 0.5, 1),
  };
}

async function insertTape(id) {
  save();
  if (state.album) setMode('stop');
  const album = state.albums.find((a) => a.id === id);
  state.album = null;
  state.ejected = null;
  $('notice').hidden = true;
  window.tape.select(id);
  enableControls(false);

  if (!album.tape) {
    notice(`${album.title} has no cassette picture`, 'Put a picture of the cassette in the album folder and name it tape.jpg (or .png or .webp), then choose File > Reload Albums.', false);
    return;
  }
  const image = new Image();
  image.src = albumFile(album, album.tape);
  try {
    await image.decode();
  } catch {
    notice('The cassette image could not be opened', `${album.tape} in ${album.id} may be damaged. Replace it, then choose File > Reload Albums.`, false);
    return;
  }

  let total = 0;
  state.starts = album.tracks.map((t) => { const at = total; total += t.duration; return at; });
  state.total = total;
  state.album = album;
  const saved = Number(localStorage.getItem(`position:${album.id}`)) || 0;
  state.position = lastPosition = clamp(saved, 0, total);
  state.speed = 0;
  cassette.setImage(image, album.layout);
  $('moving').setAttribute('aria-label', `Cassette: ${album.title} by ${album.artist}`);
  document.title = `${album.title} – ${album.artist}`;
  const { hue, vivid } = labelColour(image);
  document.documentElement.style.setProperty('--hue', hue.toFixed(1));
  document.documentElement.style.setProperty('--vivid', vivid.toFixed(2));
  $('tape').classList.remove('out');
  buildInlay();
  loadPosition();
  enableControls(true);
  if (album.warning) $('now-count').textContent = album.warning;
}

window.tape.onCommand((name, value) => {
  if (name === 'album') insertTape(value);
  else if (name === 'sounds') mechanics.enabled = value;
  else if (name === 'toggle') toggle();
  else if (name === 'tracks') toggleInlay();
  else if (name === 'close') toggleClose();
  else if (name === 'prev' || name === 'next') { mechanics.press(); actions[name](); }
});

if ('mediaSession' in navigator) {
  const on = (action, fn) => navigator.mediaSession.setActionHandler(action, fn);
  on('play', () => { if (state.mode === 'stop' || state.hold) toggle(); });
  on('pause', () => { if (!state.hold) pause(); });
  on('previoustrack', () => skip(-1));
  on('nexttrack', () => skip(1));
}

(async () => {
  if (!navigator.userAgent.includes('Mac')) {
    document.querySelectorAll('[title*="⌘"]').forEach((el) => { el.title = el.title.replace('⌘', 'Ctrl+'); });
  }
  $('volume').value = localStorage.getItem('volume') ?? 0.8;
  toggleClose(!!localStorage.getItem('close'));
  if (window.innerWidth >= 860) toggleInlay(true);
  enableControls(false);
  requestAnimationFrame(frame);
  const { root, albums, currentId, sounds, error } = await window.tape.load();
  mechanics.enabled = sounds;
  state.albums = albums;
  if (error) notice('The albums folder could not be read', error);
  else if (!root) notice('No albums folder yet', 'Choose the folder that holds your albums. Each album is its own folder, with MP3s and a cassette picture named tape.jpg inside.');
  else if (!currentId) notice('No tapes in this folder', `Put a folder with MP3s and a cassette picture named tape.jpg inside ${root}, then choose File > Reload Albums.`);
  else await insertTape(currentId);
})();
