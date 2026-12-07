import { Wheel } from '/static/vendor/spin-wheel-esm.js';
import { create as createConfetti } from '/static/vendor/confetti.module.mjs';

// no worker: the page CSP does not allow blob: workers
const confetti = createConfetti(null, { resize: true, useWorker: false, disableForReducedMotion: true });
const FONTS = {
  heavy: '"Arial Black", "Segoe UI Black", "Helvetica Neue", sans-serif',
  condensed: 'Impact, "Arial Narrow", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  system: 'system-ui, sans-serif',
};

const slug = location.pathname.split('/')[2];
const KEY = `bonus:${slug}`;
const app = document.getElementById('app');

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== ''));
  return e;
}
const img = (src, cls) => (src ? el('img', { src, alt: '', className: cls || '' }) : null);

function pick(bonuses) {
  const total = bonuses.reduce((s, b) => s + b.weight, 0);
  let x = Math.random() * total;
  for (const b of bonuses) if ((x -= b.weight) < 0) return b;
  return bonuses[bonuses.length - 1];
}

// Pass mailing params (recipient, campaign) on, without overriding ones the link already has, e.g. the bonus code.
function goUrl(b) {
  const u = new URL(b.go);
  new URLSearchParams(location.search).forEach((v, k) => { if (!u.searchParams.has(k)) u.searchParams.set(k, v); });
  return u.href;
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
  return `rgb(${c.join(',')})`;
}

// ---- prize icons: own SVG set, picked by the bonus label when the bonus has no image ----
const GOLD = "<linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#fff4b8'/><stop offset='.5' stop-color='#ffc928'/><stop offset='1' stop-color='#c98600'/></linearGradient>";
const svgUrl = (body) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' width='128' height='128'><defs>${GOLD}</defs>${body}</svg>`)}`;
const coin = (y) => `<ellipse cx='32' cy='${y + 6}' rx='20' ry='6.5' fill='#a86c00'/><rect x='12' y='${y}' width='40' height='6' fill='#d99400'/><ellipse cx='32' cy='${y}' rx='20' ry='6.5' fill='url(#g)' stroke='#a86c00' stroke-width='1'/>`;
const ICONS = {
  gift: svgUrl(`<linearGradient id='r' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#ff6b6b'/><stop offset='1' stop-color='#b3132a'/></linearGradient>
    <rect x='11' y='29' width='42' height='28' rx='4' fill='url(#r)'/><rect x='7' y='21' width='50' height='12' rx='3' fill='url(#r)' stroke='#7a0b1c' stroke-opacity='.4'/>
    <rect x='28' y='21' width='8' height='36' fill='url(#g)'/><path d='M32 21c-5-11-19-12-17-3 1 5 11 4 17 3zm0 0c5-11 19-12 17-3-1 5-11 4-17 3z' fill='url(#g)' stroke='#a86c00' stroke-width='1'/>`),
  coins: svgUrl(`${coin(44)}${coin(36)}${coin(28)}<circle cx='44' cy='22' r='13' fill='url(#g)' stroke='#a86c00' stroke-width='1.5'/><circle cx='44' cy='22' r='9' fill='none' stroke='#a86c00' stroke-opacity='.6'/><path d='M44 15l2 4.6 5 .5-3.8 3.3 1.1 4.9L44 25.8 39.7 28.3l1.1-4.9-3.8-3.3 5-.5z' fill='#a86c00'/>`),
  spins: svgUrl(`<circle cx='32' cy='32' r='26' fill='url(#g)' stroke='#a86c00' stroke-width='2'/><circle cx='32' cy='32' r='20' fill='none' stroke='#a86c00' stroke-opacity='.5' stroke-width='2' stroke-dasharray='4 3'/>
    <text x='32' y='40' text-anchor='middle' font-family='Arial Black,Arial,sans-serif' font-weight='900' font-size='22' fill='#7a4a00'>FS</text>`),
  percent: svgUrl(`<linearGradient id='p' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#ff7ad9'/><stop offset='1' stop-color='#8b2fd6'/></linearGradient>
    <path d='M32 4l6 7 9-2 2 9 8 5-4 8 4 8-8 5-2 9-9-2-6 7-6-7-9 2-2-9-8-5 4-8-4-8 8-5 2-9 9 2z' fill='url(#p)' stroke='#fff' stroke-opacity='.6' stroke-width='1.5'/>
    <text x='32' y='42' text-anchor='middle' font-family='Arial Black,Arial,sans-serif' font-weight='900' font-size='26' fill='#fff'>%</text>`),
};
const iconFor = (b) => b.image || ICONS[
  /фрис|спин|spin|\bfs\b/i.test(b.label) ? 'spins'
    : /%|депоз|deposit/i.test(b.label) ? 'percent'
      : /кэшб|кешб|cash|€|\$|₽|руб|eur|usd|деньг|бал/i.test(b.label) ? 'coins' : 'gift'];
const loadImage = (src) => new Promise((resolve) => {
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = () => resolve(null);
  im.src = src;
});

fetch(`/api/public/${encodeURIComponent(slug)}`)
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then(render)
  .catch(() => app.replaceChildren(el('p', { className: 'msg', textContent: 'Акция недоступна' })));

const winter = { on: false };

function render(c) {
  document.title = c.title;
  const root = document.documentElement.style;
  root.setProperty('--accent', c.accent);
  winter.on = c.theme === 'winter';
  if (!winter.on) root.setProperty('--bg', c.bg);
  document.body.classList.toggle('winter', winter.on);
  if (c.background) {
    document.body.classList.add('has-image');
    document.body.style.backgroundImage = `url("${c.background}")`;
  }
  if (winter.on) decorateWinter();

  // random mechanics: a bonus with weight 0 can never drop, so it is not shown at all
  const pool = c.mechanic === 'choice' ? c.bonuses : c.bonuses.filter((b) => b.weight > 0);
  const stage = el('section', { className: 'stage' });
  const bar = el('div', { className: 'cta-bar' });
  const total = pool.reduce((s, b) => s + b.weight, 0);
  const odds = c.mechanic === 'choice' ? '' : 'Шансы выпадения:\n'
    + pool.map((b) => `${b.label} — ${(b.weight / total * 100).toFixed(1).replace(/\.0$/, '')}%`).join('\n');
  const infoText = [odds, c.terms].filter(Boolean).join('\n\n');

  app.replaceChildren(...[
    img(c.logo, 'logo'),
    el('h1', { textContent: c.title }),
    c.subtitle ? el('p', { className: 'sub', textContent: c.subtitle }) : null,
    stage,
    infoText ? el('details', { className: 'info' }, el('summary', { textContent: 'Условия акции и шансы' }), el('p', { textContent: infoText })) : null,
  ].filter(Boolean));
  document.body.append(bar);

  const done = (b, celebrateNow = true) => {
    try { localStorage.setItem(KEY, b.code); } catch { /* private mode */ }
    if (celebrateNow) celebrate(c.accent);
    bar.hidden = true;
    showResult(c, b);
  };

  let saved = null;
  try { saved = pool.find((b) => b.code === localStorage.getItem(KEY)); } catch { /* private mode */ }

  ({ wheel, boxes, choice })[c.mechanic](c, pool, stage, bar, done);
  if (saved) done(saved, false);
}

function showResult(c, b) {
  const copy = el('button', { className: 'chip', type: 'button' }, 'Промокод: ', el('b', { textContent: b.code }), el('span', { textContent: '⧉' }));
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.code); copy.lastChild.textContent = '✓'; } catch { /* clipboard blocked */ }
  });
  const go = el('a', { className: 'btn', href: goUrl(b), textContent: c.buttonText });
  const sheet = el('div', { className: 'sheet', role: 'dialog', ariaModal: 'true', ariaLabel: 'Ваш бонус' },
    el('div', { className: 'sheet-panel' },
      el('span', { className: 'kicker', textContent: winter.on ? '🎄 Ваш подарок' : '🎉 Ваш бонус' }),
      el('img', { src: iconFor(b), alt: '', className: 'prize-img' }),
      el('strong', { textContent: b.label }),
      copy,
      go,
      el('small', { textContent: 'Бонус закреплён за вами' })));
  document.body.append(sheet);
  go.focus({ preventScroll: true });
}

// Snow, a light garland on top and a snowdrift at the bottom. Decorative only, skipped with reduced motion where it moves.
function decorateWinter() {
  const W = 1000;
  const colors = ['#ff4d4d', '#ffd34d', '#4dff88', '#59b8ff'];
  const n = 18;
  const pts = Array.from({ length: n }, (_, i) => {
    const x = (i + 0.5) * (W / n);
    return [x, 14 + 12 * Math.sin((x / W) * Math.PI * 4)];
  });
  const wire = `M0 14 ${pts.map(([x, y]) => `L${x.toFixed(0)} ${y.toFixed(1)}`).join(' ')} L${W} 14`;
  const garland = el('div', { className: 'garland', ariaHidden: 'true' });
  garland.innerHTML = `<svg viewBox="0 0 ${W} 46" preserveAspectRatio="none"><path d="${wire}" fill="none" stroke="#0e2a1c" stroke-width="2.5"/>${
    pts.map(([x, y], i) => `<circle cx="${x.toFixed(0)}" cy="${(y + 9).toFixed(1)}" r="6.5" fill="${colors[i % 4]}" style="filter:drop-shadow(0 0 6px ${colors[i % 4]})"/>`).join('')}</svg>`;
  const drift = el('div', { className: 'drift', ariaHidden: 'true' });
  drift.innerHTML = `<svg viewBox="0 0 400 90" preserveAspectRatio="none">
    <path d="M0 52 L14 52 L22 30 L30 52 L26 52 L22 40 L18 52Z M360 50 L372 18 L384 50Z M330 56 L340 32 L350 56Z" fill="#0f3326" opacity=".9"/>
    <path d="M0 60 C60 40 110 70 170 56 C230 42 280 66 330 54 C360 47 385 52 400 50 L400 90 L0 90Z" fill="#e8f1ff"/>
    <path d="M0 72 C70 58 140 80 210 70 C280 60 340 78 400 66 L400 90 L0 90Z" fill="#fff"/></svg>`;
  document.body.append(garland, drift);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) snow();
}

function snow() {
  const canvas = el('canvas', { id: 'snow', ariaHidden: 'true' });
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let flakes = [];
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(90, Math.round((innerWidth * innerHeight) / 9000));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight,
      r: 1 + Math.random() * 2.6, v: 0.4 + Math.random() * 1.1, drift: Math.random() * Math.PI * 2,
    }));
  };
  resize();
  addEventListener('resize', resize);
  const frame = () => {
    if (!document.hidden) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.fillStyle = '#ffffffd0';
      for (const f of flakes) {
        f.y += f.v;
        f.drift += 0.01;
        f.x += Math.sin(f.drift) * 0.4;
        if (f.y > innerHeight + 4) { f.y = -4; f.x = Math.random() * innerWidth; }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const POINTER_SVG = `<svg viewBox="0 0 60 84" aria-hidden="true">
  <defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--dark)"/></linearGradient></defs>
  <path d="M30 82 L6 30 A26 26 0 1 1 54 30 Z" fill="url(#pg)" stroke="#0007" stroke-width="2"/>
  <circle cx="30" cy="26" r="9" fill="#fff" opacity=".85"/></svg>`;

const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);

// winter sectors: red, snow, pine, ice; text on the snow sector is red for contrast
const WINTER_SECTORS = ['#c62828', '#f4f8fd', '#16704a', '#1f56b0'];

// classic sectors: royal purple pair; a third tone when the count is odd so neighbours never match
const CLASSIC_SECTORS = ['#4a1d8f', '#6b34c4', '#5a28a8'];

async function wheel(c, pool, stage, bar, done) {
  // Each bonus is repeated the same number of times to fill at least 8 sectors: the wheel looks
  // richer while every bonus keeps the same visual share; the drop odds stay the weights shown in the terms.
  const reps = Math.ceil(8 / pool.length);
  const segs = Array.from({ length: pool.length * reps }, (_, k) => pool[k % pool.length]);
  const n = segs.length;
  const classicColor = (k) => CLASSIC_SECTORS[k === n - 1 && n % 2 ? 2 : k % 2];
  // with n % 4 === 1 the cycle would put red next to red at the seam, so the last one takes the third colour
  const winterColor = (k) => WINTER_SECTORS[k === n - 1 && n % 4 === 1 ? 2 : k % 4];
  const autoColor = winter.on ? winterColor : classicColor;
  const labelColor = (bg) => (bg === WINTER_SECTORS[1] ? '#b71c1c' : '#fff');

  const wrap = el('div', { className: 'wheel' });
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', 'Колесо бонусов: ' + pool.map((b) => b.label).join(', '));
  if (c.wheelFrame) {
    wrap.append(el('img', { className: 'frame', src: c.wheelFrame, alt: '' }));
  } else {
    const rim = el('div', { className: 'rim' });
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * 2 * Math.PI;
      const bulb = el('i', { className: 'bulb' });
      bulb.style.left = `${50 + 46.4 * Math.sin(a)}%`;
      bulb.style.top = `${50 - 46.4 * Math.cos(a)}%`;
      rim.append(bulb);
    }
    wrap.append(rim);
  }
  const disc = el('div', { className: 'disc' });
  // A layer that turns together with the canvas: pegs on the sector borders and the labels.
  // Labels are HTML rather than canvas text so they can run along the arc and wrap to two lines.
  const pegs = el('div', { className: 'pegs' });
  pegs.style.setProperty('--label-font', FONTS[c.labelFont] || FONTS.heavy);
  const arcWidth = (2 * Math.PI * 0.58 * 50) / n; // % of the layer width available at the label radius
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 2 * Math.PI;
    const peg = el('i');
    peg.style.left = `${50 + 48.2 * Math.sin(a)}%`;
    peg.style.top = `${50 - 48.2 * Math.cos(a)}%`;
    const mid = ((k + 0.5) / n) * 2 * Math.PI;
    const bg = segs[k].color || autoColor(k);
    const label = el('span', { className: 'seg-label', textContent: segs[k].label });
    label.style.left = `${50 + 29 * Math.sin(mid)}%`;
    label.style.top = `${50 - 29 * Math.cos(mid)}%`;
    label.style.width = `${arcWidth * 0.9}%`;
    label.style.rotate = `${(mid * 180) / Math.PI}deg`;
    label.style.color = labelColor(bg);
    if (bg === WINTER_SECTORS[1]) label.classList.add('on-light');
    pegs.append(peg, label);
  }
  const pointer = el('div', { className: 'pointer' });
  if (c.wheelPointer) pointer.append(el('img', { src: c.wheelPointer, alt: '' }));
  else pointer.innerHTML = POINTER_SVG; // static markup, no user data
  const hub = el('button', { className: 'hub', type: 'button', ariaLabel: c.spinText },
    c.wheelCenter ? img(c.wheelCenter) : el('span', { className: 'hub-text', textContent: c.spinText }));
  wrap.append(disc, pegs, el('div', { className: 'ring-inner' }), el('div', { className: 'shine' }), hub, pointer);

  const btn = el('button', { className: 'btn pulse', type: 'button', textContent: c.spinText });
  stage.replaceChildren(wrap);
  bar.replaceChildren(btn);
  const fitAll = () => [...pegs.querySelectorAll('.seg-label'), ...hub.querySelectorAll('.hub-text')].forEach(fitText);
  requestAnimationFrame(fitAll);
  addEventListener('resize', fitAll);

  const icons = new Map(await Promise.all(pool.map(async (b) => [b, await loadImage(iconFor(b))])));
  let target = null;
  const w = new Wheel(disc, {
    items: segs.map((b, k) => {
      const bg = b.color || autoColor(k);
      const icon = icons.get(b);
      return { backgroundColor: bg, image: icon, imageRadius: 0.8, imageScale: icon ? 58 / icon.width : 1 };
    }),
    radius: 1,
    lineColor: winter.on ? '#ffffffaa' : '#ffd77a99',
    lineWidth: 2,
    borderWidth: 0,
    isInteractive: false,
    rotation: Math.random() * 360,
    onCurrentIndexChange: () => {
      if (!target) return;
      pointer.classList.remove('flick');
      void pointer.offsetWidth; // restart the CSS animation
      pointer.classList.add('flick');
    },
    onRest: () => {
      if (!target) return;
      wrap.classList.remove('spinning');
      wrap.classList.add('won');
      pegs.style.rotate = `${w.rotation}deg`;
      // a short pause so the stopped wheel is seen before the result sheet covers it
      setTimeout(() => done(target), 800);
    },
  });
  const syncPegs = () => {
    pegs.style.rotate = `${w.rotation}deg`;
    if (wrap.classList.contains('spinning')) requestAnimationFrame(syncPegs);
  };
  syncPegs();

  const spin = () => {
    if (target) return;
    btn.disabled = true;
    hub.disabled = true;
    btn.classList.remove('pulse');
    target = pick(pool);
    const copies = segs.map((b, k) => (b === target ? k : -1)).filter((k) => k >= 0);
    wrap.classList.add('spinning');
    syncPegs();
    w.spinToItem(copies[Math.floor(Math.random() * copies.length)], 6500, true, 7, 1, easeOutQuart);
  };
  btn.addEventListener('click', spin);
  hub.addEventListener('click', spin);
}

// Shrinks the font until the longest word fits the box (labels wrap only between words).
function fitText(node) {
  node.style.fontSize = '';
  let size = parseFloat(getComputedStyle(node).fontSize);
  while ((node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > size * 2.3) && size > 8) {
    size -= 0.5;
    node.style.fontSize = `${size}px`;
  }
}

function celebrate(accent) {
  const colors = winter.on ? ['#ffffff', '#d6e7ff', '#ff4d4d', '#ffd34d', '#4dff88'] : [accent, '#ffffff', '#ffd34d'];
  confetti({ particleCount: 90, spread: 75, origin: { y: 0.45 }, colors });
  setTimeout(() => confetti({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.6 }, colors }), 200);
  setTimeout(() => confetti({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.6 }, colors }), 350);
}

// Chest art, static markup (no user data). Classic: treasure chest; winter: gift boxes with snow caps.
const treasureChest = (i) => `<svg viewBox="0 0 120 112" aria-hidden="true"><defs>
  <linearGradient id="wd${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a5526"/><stop offset="1" stop-color="#5a2b0e"/></linearGradient>
  <linearGradient id="gd${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#ffc21f"/><stop offset="1" stop-color="#b37400"/></linearGradient></defs>
  <g class="body"><rect x="14" y="54" width="92" height="50" rx="6" fill="url(#wd${i})"/>
    <rect x="14" y="54" width="92" height="7" fill="url(#gd${i})"/><rect x="14" y="96" width="92" height="8" rx="3" fill="url(#gd${i})"/>
    <rect x="24" y="54" width="8" height="50" fill="url(#gd${i})"/><rect x="88" y="54" width="8" height="50" fill="url(#gd${i})"/>
    <rect x="51" y="58" width="18" height="22" rx="4" fill="url(#gd${i})" stroke="#8a5a00"/><circle cx="60" cy="66" r="3" fill="#4a2508"/><rect x="58.8" y="66" width="2.4" height="7" fill="#4a2508"/></g>
  <g class="lid"><path d="M12 56 V40 Q12 16 60 16 Q108 16 108 40 V56 Z" fill="url(#wd${i})"/>
    <path d="M12 56 V48 H108 V56 Z" fill="url(#gd${i})"/><path d="M22 52 V36 Q22 20 28 19 V52 Z M98 52 V36 Q98 20 92 19 V52 Z" fill="url(#gd${i})"/>
    <path d="M30 22 Q60 12 90 22" stroke="#fff6" stroke-width="3" fill="none" stroke-linecap="round"/></g></svg>`;
const WINTER_BOXES = [
  { box: '#d62839', dark: '#8f1022', ribbon: '#ffd34d' },
  { box: '#1d8a57', dark: '#0e5233', ribbon: '#ff5468' },
  { box: '#2a63c9', dark: '#163c86', ribbon: '#f4f8ff' },
];
const giftBox = (i) => {
  const p = WINTER_BOXES[i % 3];
  return `<svg viewBox="0 0 120 112" aria-hidden="true"><defs>
  <linearGradient id="bx${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.box}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient></defs>
  <g class="body"><rect x="17" y="52" width="86" height="52" rx="5" fill="url(#bx${i})"/>
    <rect x="54" y="52" width="12" height="52" fill="${p.ribbon}"/><rect x="17" y="52" width="86" height="5" fill="#0003"/></g>
  <g class="lid"><rect x="11" y="36" width="98" height="20" rx="5" fill="url(#bx${i})"/><rect x="54" y="36" width="12" height="20" fill="${p.ribbon}"/>
    <path d="M60 37 C50 18 30 16 34 30 C36 37 52 37 60 37 Z M60 37 C70 18 90 16 86 30 C84 37 68 37 60 37 Z" fill="${p.ribbon}" stroke="#0002"/>
    <circle cx="60" cy="36" r="5.5" fill="${p.ribbon}" stroke="#0002"/>
    <path d="M11 41 C11 34 19 32 24 35 C29 30 38 31 42 35 C48 31 54 33 54 37 L54 42 C44 45 30 44 11 45 Z M66 37 C67 32 76 31 80 35 C85 30 95 31 98 35 C104 33 109 36 109 41 L109 45 C92 44 78 45 66 42 Z" fill="#fff"/>
    <circle cx="22" cy="47" r="2.2" fill="#fff"/><circle cx="96" cy="48" r="2.6" fill="#fff"/></g></svg>`;
};

const TREE_SVG = `<svg viewBox="0 0 200 210" aria-hidden="true"><defs>
  <linearGradient id="tr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#36c27a"/><stop offset="1" stop-color="#0b4a2e"/></linearGradient>
  <radialGradient id="st"><stop offset="0" stop-color="#fffbe0"/><stop offset=".6" stop-color="#ffd34d"/><stop offset="1" stop-color="#e09a00"/></radialGradient></defs>
  <rect x="90" y="188" width="20" height="22" rx="3" fill="#6b3a1a"/>
  <path d="M100 26 L44 98 H70 L28 150 H58 L14 198 H186 L142 150 H172 L130 98 H156 Z" fill="url(#tr)"/>
  <path d="M44 98 Q57 92 70 98 M28 150 Q43 143 58 150 M14 198 Q36 190 58 196 M130 98 Q143 92 156 98 M142 150 Q157 143 172 150 M142 196 Q164 190 186 198" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".9"/>
  <path d="M62 90 Q100 112 140 88 M46 142 Q100 168 156 140 M34 188 Q100 210 168 186" stroke="#ffd34d" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round" fill="none"/>
  <g class="orns"><circle cx="78" cy="98" r="6" fill="#ff4d5e"/><circle cx="120" cy="102" r="6" fill="#59b8ff"/><circle cx="100" cy="70" r="5" fill="#ffd34d"/>
    <circle cx="62" cy="152" r="7" fill="#ffd34d"/><circle cx="104" cy="160" r="7" fill="#ff4d5e"/><circle cx="142" cy="150" r="6" fill="#d77bff"/>
    <circle cx="48" cy="194" r="7" fill="#59b8ff"/><circle cx="90" cy="200" r="6" fill="#ffd34d"/><circle cx="150" cy="196" r="7" fill="#ff4d5e"/></g>
  <path d="M100 4 l6.5 13.5 14.8 2-10.8 10.3 2.6 14.7L100 37.4 86.9 44.5l2.6-14.7L78.7 19.5l14.8-2z" fill="url(#st)" stroke="#fff6" class="star"/></svg>`;

function boxes(c, pool, stage, bar, done) {
  bar.hidden = true;
  const items = [0, 1, 2].map((i) => {
    const chest = el('button', { className: 'chest', type: 'button', ariaLabel: `Открыть подарок ${i + 1}` },
      el('span', { className: 'glow' }), el('span', { className: 'rays' }));
    if (c.boxImage) chest.append(el('img', { className: 'chest-img', src: c.boxImage, alt: '' }));
    else chest.insertAdjacentHTML('beforeend', winter.on ? giftBox(i) : treasureChest(i));
    chest.style.animationDelay = `${i * -0.8}s`;
    chest.addEventListener('click', () => {
      if (items.some((x) => x.disabled)) return;
      const b = pick(pool);
      items.forEach((x) => { x.disabled = true; if (x !== chest) x.classList.add('dim'); });
      chest.classList.add('shake');
      setTimeout(() => {
        chest.classList.remove('shake');
        chest.classList.add('open');
        chest.append(el('span', { className: 'prize' },
          el('img', { src: iconFor(b), alt: '' }), el('span', { textContent: b.label })));
      }, 600);
      setTimeout(() => done(b), 2700);
    });
    return chest;
  });
  const scene = el('div', { className: 'scene' });
  if (winter.on && !c.boxImage) scene.insertAdjacentHTML('beforeend', `<div class="tree">${TREE_SVG}</div>`);
  else scene.append(el('div', { className: 'spot', ariaHidden: 'true' }));
  scene.append(el('div', { className: 'chests' }, ...items));
  stage.replaceChildren(
    el('p', { className: 'hint', textContent: winter.on ? 'Выберите подарок под ёлкой' : 'Выберите один из сундуков' }), scene);
}

function choice(c, pool, stage, bar, done) {
  bar.hidden = true;
  stage.replaceChildren(el('p', { className: 'hint', textContent: 'Выберите свой подарок' }), el('div', { className: 'cards' }, ...pool.map((b) => {
    const pic = img(b.image) || el('span', { className: 'gift', textContent: '🎁', ariaHidden: 'true' });
    const card = el('button', { className: 'card', type: 'button' }, pic, el('span', { textContent: b.label }));
    card.addEventListener('click', () => done(b));
    return card;
  })));
}
