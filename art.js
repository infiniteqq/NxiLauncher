// Original artwork, shown while a publisher thumbnail loads or when there is none.
const ART_W = 1280, ART_H = 720;

function mix(a, b, t) {
  const read = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const x = read(a), y = read(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function drawCover(canvas, game, width = ART_W) {
  const ctx = canvas.getContext('2d');
  // Drawn in a 1280x720 space, scaled so small placements do not hold large bitmaps.
  canvas.width = width; canvas.height = width * ART_H / ART_W;
  ctx.scale(width / ART_W, width / ART_W);
  let seed = Array.from(game.id).reduce((v, ch) => (Math.imul(v, 31) + ch.charCodeAt(0)) >>> 0, 17);
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const tint = /^#[0-9a-f]{6}$/i.test(game.color) ? game.color : ['#6366f1', '#0ea5e9', '#ec4899', '#14b8a6'][Math.floor(random() * 4)];
  const night = '#0b0c18';

  function fill(color) { ctx.fillStyle = color; }
  function shape(points, color) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath(); fill(color); ctx.fill();
  }
  function disc(x, y, r, color) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fill(color); ctx.fill(); }
  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color + 'aa'); g.addColorStop(1, color + '00');
    fill(g); ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function ridge(base, height, step, color) {
    const points = [[0, ART_H]];
    for (let x = 0; x <= ART_W + step; x += step) points.push([x, base - random() * height]);
    points.push([ART_W, ART_H]);
    shape(points, color);
  }

  const sky = ctx.createLinearGradient(0, 0, 0, ART_H);
  sky.addColorStop(0, mix(tint, night, .82));
  sky.addColorStop(.68, mix(tint, night, .3));
  sky.addColorStop(1, mix(tint, night, .7));
  fill(sky); ctx.fillRect(0, 0, ART_W, ART_H);
  for (let i = 0; i < 80; i++) disc(random() * ART_W, random() * ART_H * .45, random() * 1.6 + .4, 'rgba(255,255,255,.45)');

  const genre = String(game.genre || '').toLowerCase();
  if (genre === 'racing') {
    const sx = 880, sy = 340;
    glow(sx, sy, 380, '#ffd27a');
    disc(sx, sy, 150, '#ffd98a');
    for (let i = 0; i < 6; i++) { fill(mix(tint, night, .35)); ctx.fillRect(sx - 160, sy + 18 + i * 24, 320, 3 + i * 2); }
    ridge(470, 130, 140, mix(tint, night, .55));
    ridge(500, 60, 90, mix(tint, night, .72));
    fill(mix(tint, night, .8)); ctx.fillRect(0, 470, ART_W, ART_H - 470);
    shape([[850, 470], [910, 470], [1240, 720], [380, 720]], '#171827');
    shape([[850, 470], [853, 470], [420, 720], [380, 720]], '#ffcf70');
    shape([[907, 470], [910, 470], [1240, 720], [1200, 720]], '#ffcf70');
    for (let t = .08; t < 1; t += .22) {
      const lerp = u => [880 - 70 * u, 470 + 250 * u];
      const [x1, y1] = lerp(t), [x2, y2] = lerp(Math.min(1, t + .1)), w = 2 + t * 12;
      shape([[x1 - w / 3, y1], [x1 + w / 3, y1], [x2 + w / 2, y2], [x2 - w / 2, y2]], 'rgba(255,255,255,.85)');
    }
  } else if (genre === 'sandbox') {
    glow(960, 220, 330, '#e9ffb0');
    fill('#f4ffd0'); ctx.fillRect(900, 160, 120, 120);
    ridge(500, 120, 110, mix(tint, night, .62));
    const s = 52;
    function cube(x, y, top) {
      shape([[x, y], [x + s, y - s / 2], [x + s * 2, y], [x + s, y + s / 2]], top);
      shape([[x, y], [x + s, y + s / 2], [x + s, y + s * 1.5], [x, y + s]], mix(top, night, .35));
      shape([[x + s, y + s / 2], [x + s * 2, y], [x + s * 2, y + s], [x + s, y + s * 1.5]], mix(top, night, .55));
    }
    for (let row = 0; row < 11; row++) {
      for (let col = -1; col < 14; col++) {
        const x = col * s * 2 + (row % 2) * s, y = 430 + row * s / 2;
        const rise = Math.max(0, Math.round(Math.sin(col * .75) * 1.4 + (col - 6) * .35 + random() * 1.2 - row * .22));
        for (let level = 0; level <= rise; level++) {
          const top = level === rise ? mix(tint, '#eaffc2', random() * .35) : '#8a6546';
          cube(x, y - level * s, top);
        }
      }
    }
  } else if (genre === 'roguelike') {
    glow(900, 230, 330, '#e6d4ff');
    disc(900, 230, 105, '#efe4ff');
    disc(862, 205, 22, '#d9c8f2'); disc(935, 270, 32, '#d9c8f2'); disc(945, 185, 13, '#d9c8f2');
    for (const [base, color, lit] of [[520, mix(tint, night, .55), false], [610, mix(tint, night, .78), true], [700, '#0d0b18', true]]) {
      for (let x = -20; x < ART_W;) {
        const w = 60 + random() * 100, top = base - 60 - random() * 200;
        shape([[x, ART_H], [x, top], [x + w * .35, top + random() * 34], [x + w * .55, top - random() * 24], [x + w, top + random() * 20], [x + w, ART_H]], color);
        if (lit) for (let wy = top + 45; wy < base + 20; wy += 30) {
          for (let wx = x + 14; wx < x + w - 16; wx += 24) if (random() > .9) { fill('#ffd37a'); ctx.fillRect(wx, wy, 9, 12); }
        }
        x += w + random() * 18;
      }
    }
  } else {
    const sx = 780 + random() * 300;
    glow(sx, 260, 320, '#fff1d0');
    disc(sx, 260, 90, '#fff1d0');
    ridge(500, 200, 180, mix(tint, night, .4));
    ridge(580, 130, 130, mix(tint, night, .62));
    ridge(660, 90, 90, mix(tint, night, .82));
  }
}

const covers = new Map();
const https = url => typeof url === 'string' && /^https:\/\//i.test(url);
const ART_SIZES = { icon: 96, row: 384, transfer: 384, capsule: 480, side: 640, now: 640, favorite: 640,
  'bp-recent': 640, 'bp-library': 640, 'bp-store': 640, 'bp-grid': 640, 'bp-now': 640, 'bp-queue': 384, 'bp-past': 384 };

// One element per game and placement, reused between renders so images never flicker.
function coverFor(game, art, placement) {
  const sources = (placement === 'hero' || placement === 'bp-hero'
    ? [art?.hero, game.image, art?.image, art?.alternateImage]
    : [game.image, art?.image, art?.alternateImage]).filter(https);
  const cacheKey = [placement, game.id, ...sources].join('|');
  if (covers.has(cacheKey)) return covers.get(cacheKey);
  const frame = document.createElement('div');
  frame.className = 'cover';
  frame.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  drawCover(canvas, game, ART_SIZES[placement]);
  frame.append(canvas);
  if (sources.length) {
    const img = document.createElement('img');
    img.alt = ''; img.referrerPolicy = 'no-referrer';
    img.onload = () => img.classList.add('loaded');
    img.onerror = () => { if (sources.length) img.src = sources.shift(); else img.remove(); };
    img.src = sources.shift();
    frame.append(img);
  }
  covers.set(cacheKey, frame);
  return frame;
}
