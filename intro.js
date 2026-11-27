// The animations shown when Big Picture opens. Any button, key or click skips them.
// Uses ui.js, brands.js, intro-sounds.js and `state` from renderer.js.
const INTRO_FADE_MS = 450;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let intro = null;

/* ---------- drawing on a canvas ---------- */

// Calls draw(context, width, height, seconds, step) every frame until the returned function is called.
function animate(canvas, draw) {
  const context = canvas.getContext('2d'), started = performance.now();
  let frame, before = started;
  const next = now => {
    const width = canvas.clientWidth, height = canvas.clientHeight, ratio = Math.min(devicePixelRatio, 1.5);
    // The window changes size while it goes full screen.
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(context, width, height, (now - started) / 1000, Math.min(.05, (now - before) / 1000));
    before = now;
    frame = requestAnimationFrame(next);
  };
  frame = requestAnimationFrame(next);
  return () => cancelAnimationFrame(frame);
}
const between = (low, high) => low + Math.random() * (high - low);
const TINTS = ['#22d3ff', '#8a6bff', '#f044ff', '#ffffff'];
const pick = list => list[Math.floor(Math.random() * list.length)];

// Stars rushing past: slow, then a jump, then calm again.
function warpStars(canvas) {
  const stars = Array.from({ length: 650 }, () => ({ x: between(-1, 1), y: between(-1, 1), z: between(.05, 1), tint: pick(TINTS) }));
  return animate(canvas, (g, width, height, time, step) => {
    // The jump lands on the loudest part of the sound.
    const speed = time < 2 ? .07 + Math.pow(time / 2, 3) * 2 : Math.max(.05, 2.07 * Math.exp(-(time - 2) * 3.4));
    g.fillStyle = 'rgba(3, 4, 12, ' + (speed > .5 ? .32 : .75) + ')';
    g.fillRect(0, 0, width, height);
    const reach = Math.max(width, height) * .32;
    g.lineCap = 'round';
    for (const star of stars) {
      star.z -= speed * step;
      if (star.z <= .04) Object.assign(star, { x: between(-1, 1), y: between(-1, 1), z: 1 });
      // The streak runs from where the star was a moment ago to where it is now.
      const tail = star.z + .006 + speed * .05;
      g.strokeStyle = star.tint;
      g.globalAlpha = Math.min(1, (1 - star.z) * 1.4);
      g.lineWidth = .6 + (1 - star.z) * 2.2;
      g.beginPath();
      g.moveTo(width / 2 + star.x / tail * reach, height / 2 + star.y / tail * reach);
      g.lineTo(width / 2 + star.x / star.z * reach, height / 2 + star.y / star.z * reach);
      g.stroke();
    }
    g.globalAlpha = 1;
  });
}

// The bright points of the logo, from 0 to 1 across it. A ring stands in if they cannot be read.
function logoPoints(image) {
  const size = 92, surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const g = surface.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, size, size);
  try {
    const data = g.getImageData(0, 0, size, size).data, points = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4, [red, green, blue, alpha] = data.subarray(at, at + 4);
      if (alpha > 200 && Math.max(red, green, blue) > 105) points.push({ x: (x + .5) / size, y: (y + .5) / size, tint: `rgb(${red}, ${green}, ${blue})` });
    }
    if (points.length > 200) return points;
  } catch (error) { console.warn('Could not read the logo:', error.message); }
  return Array.from({ length: 900 }, (_, index) => {
    const angle = index / 900 * Math.PI * 2, radius = between(.42, .49);
    return { x: .5 + Math.cos(angle) * radius, y: .5 + Math.sin(angle) * radius, tint: Math.cos(angle) < 0 ? '#22d3ff' : '#f044ff' };
  });
}
// Sparks fly in from all around and settle into the shape of the logo.
function assembleSparks(canvas, mark, image) {
  let stop = null, over = false;
  image.decode().catch(() => {}).then(() => {
    if (over) return;
    const sparks = logoPoints(image).map(point => ({ ...point, angle: between(0, Math.PI * 2), far: between(.45, 1.1), wait: between(0, .65), turn: between(.8, 2.4) }));
    stop = animate(canvas, (g, width, height, time) => {
      g.clearRect(0, 0, width, height);
      const box = mark.getBoundingClientRect(), dot = Math.max(1.5, box.width / 92 * .95), spread = Math.max(width, height);
      g.globalCompositeOperation = 'lighter';
      for (const spark of sparks) {
        const progress = Math.max(0, Math.min(1, (time - spark.wait) / 1.45)), left = Math.pow(1 - progress, 3);
        const swirl = spark.angle + left * spark.turn;
        const x = box.left + spark.x * box.width + Math.cos(swirl) * spark.far * spread * left;
        const y = box.top + spark.y * box.height + Math.sin(swirl) * spark.far * spread * left;
        g.globalAlpha = .25 + progress * .75;
        g.fillStyle = spark.tint;
        g.fillRect(x - dot / 2, y - dot / 2, dot, dot);
      }
    });
  });
  return () => { over = true; stop?.(); };
}

/* ---------- the styles ---------- */

const layer = (className, ...children) => h('div', { class: className }, ...children);
// back: drawn behind the logo. around: beside it, in its box. below: after it.
// start: begins any canvas drawing and returns how to stop it.
const INTROS = {
  orbit: {
    name: 'Orbit', about: 'The logo spins in with rings of light.', length: 4900,
    around: () => [layer('intro-glow'), layer('intro-ring early'), layer('intro-ring one'), layer('intro-ring two')],
    below: () => [layer('intro-flare')]
  },
  warp: {
    name: 'Warp', about: 'A jump through the stars.', length: 4100,
    back: () => [h('canvas', { class: 'intro-canvas' }), layer('warp-flash')],
    start: node => warpStars(node.querySelector('canvas'))
  },
  grid: {
    name: 'Synthwave', about: 'The logo rises over a neon horizon.', length: 3900,
    back: () => [layer('sw-sky'), layer('sw-floor', layer('sw-lines')), layer('sw-horizon')]
  },
  glitch: {
    name: 'Glitch', about: 'A digital signal locking on.', length: 3200,
    back: () => [layer('gl-bars', Array.from({ length: 6 }, () => h('i'))), layer('gl-scan')],
    around: () => ['a', 'b'].map(side => h('img', { class: 'gl-copy ' + side, src: 'assets/logo.png', alt: '' })),
    below: () => [],
    after: () => [layer('gl-ready', h('span', {}, '> system ready_'))]
  },
  assemble: {
    name: 'Assemble', about: 'Thousands of sparks form the logo.', length: 3900,
    back: () => [h('canvas', { class: 'intro-canvas over' }), layer('as-burst')],
    start: node => assembleSparks(node.querySelector('canvas'), node.querySelector('.intro-mark'), node.querySelector('.intro-logo'))
  },
  minimal: {
    name: 'Minimal', about: 'Quick and quiet.', length: 1800,
    after: () => [layer('min-bar', h('i'))]
  }
};
const INTRO_CHOICES = [
  ...Object.entries(INTROS).map(([id, style]) => [id, style.name, style.about]),
  ['random', 'Random', 'A different one each time.'],
  ['off', 'Off', 'Go straight in.']
];

// Settings arrive with the account; before that, the ones read at start-up are used.
const introPreference = name => state.settings[name] ?? state.boot?.[name];
const introChoice = () => INTRO_CHOICES.some(([id]) => id === introPreference('startupStyle')) ? introPreference('startupStyle') : 'orbit';
const introChoiceName = () => INTRO_CHOICES.find(([id]) => id === introChoice())[1];

function randomStyle() {
  let last = null;
  try { last = localStorage.getItem('last-intro'); } catch {}
  const next = pick(Object.keys(INTROS).filter(id => id !== last));
  try { localStorage.setItem('last-intro', next); } catch {}
  return next;
}

/* ---------- playing ---------- */

function introRunning() { return !!intro; }

function playIntro(choice = introChoice()) {
  endIntro(true);
  const id = choice === 'random' ? randomStyle() : choice;
  const style = INTROS[id];
  if (!style) return; // Switched off.
  const parts = name => style[name]?.() || [];
  const node = h('div', { id: 'intro', class: 'style-' + id, 'aria-hidden': 'true' },
    parts('back'),
    h('div', { class: 'intro-core' },
      // Anything around the logo sits in the same box, so it stays centred on it.
      h('div', { class: 'intro-mark' }, parts('around'), h('img', { class: 'intro-logo', src: 'assets/logo.png', alt: '' })),
      parts('below'),
      h('div', { class: 'intro-name' }, h('b', {}, 'NXI'), 'Launcher'),
      h('div', { class: 'intro-sub' }, 'Big Picture'),
      parts('after')),
    h('div', { class: 'intro-foot' }));
  node.onpointerdown = () => endIntro();
  document.body.append(node);
  // With animations turned off in Windows nothing is drawn; the logo just appears.
  const stop = !reducedMotion() && style.start?.(node);
  intro = { node, stop, timer: setTimeout(() => endIntro(false, true), style.length) };
  introController(pluggedPad());
  if (introPreference('sound') !== false) introSound(id);
}
// Shows which controller is connected, also when it is first noticed during the animation.
function introController(kind) {
  const foot = intro?.node.querySelector('.intro-foot');
  if (!foot) return;
  foot.replaceChildren(...(kind ? [padLogo(kind), h('span', {}, PAD_NAMES[kind] + ' ready')] : [h('span', {}, 'Press any button to skip')]));
}
// When it finishes by itself the end of the sound is left to ring out; skipping stops it.
function endIntro(now = false, finished = false) {
  if (!intro) return;
  const { node, stop, timer } = intro;
  clearTimeout(timer);
  intro = null;
  if (!finished) stopIntroSound();
  const remove = () => { if (stop) stop(); node.remove(); };
  if (now) return remove();
  node.classList.add('leaving');
  setTimeout(remove, INTRO_FADE_MS);
}
// Keys pressed during the animation only skip it, so nothing underneath is triggered by accident.
addEventListener('keydown', event => {
  if (!intro) return;
  if (event.key === 'F11') return endIntro(true);
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!event.repeat) endIntro();
}, true);

/* ---------- choosing one ---------- */

async function chooseIntro(id) {
  return attempt(async () => { state.settings = await api.setPreferences({ startupStyle: id }); });
}
// The picker on the Settings screen.
function introPicker() {
  const current = introChoice();
  return h('div', { class: 'intro-picker' },
    h('h4', {}, 'Start-up animation'),
    reducedMotion() && h('p', { class: 'note' }, 'Animations are turned off in Windows, so only the logo and the sound are shown.'),
    h('div', { class: 'intro-choices' }, INTRO_CHOICES.map(([id, name, about]) => h('div', { class: 'intro-choice' },
      h('button', { type: 'button', class: 'intro-pick', 'data-key': 'intro:' + id, 'aria-pressed': String(current === id),
        // Only the marks change, so the page does not jump.
        onclick: async event => {
          const choices = event.currentTarget.closest('.intro-choices');
          if (!await chooseIntro(id)) return;
          for (const button of choices.querySelectorAll('.intro-pick')) button.setAttribute('aria-pressed', String(button.dataset.key === 'intro:' + id));
        } },
        h('span', { class: 'intro-thumb thumb-' + id }, id !== 'off' && id !== 'random' && h('img', { src: 'assets/logo.png', alt: '' }), id === 'random' && h('i', {}, '?')),
        h('strong', {}, name), h('small', {}, about)),
      id !== 'off' && h('button', { type: 'button', class: 'link', 'data-key': 'preview:' + id, 'aria-label': 'Preview ' + name, onclick: () => playIntro(id) }, 'Preview')))));
}
