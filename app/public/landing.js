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
      b.image ? img(b.image) : el('span', { className: 'gift', textContent: '🎁', ariaHidden: 'true' }),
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

function wheel(c, pool, stage, bar, done) {
  const n = pool.length;
  const dark = shade(c.accent, 0.32);
  // auto colours alternate; an odd count gets a third tone so neighbours never match
  const classicColor = (k) => (k === n - 1 && n % 2 ? shade(c.accent, 0.62) : k % 2 ? dark : c.accent);
  // with 5 sectors the cycle would put red next to red at the seam, so the last one takes the third colour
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
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * 2 * Math.PI;
      const bulb = el('i', { className: 'bulb' });
      bulb.style.left = `${50 + 46.4 * Math.sin(a)}%`;
      bulb.style.top = `${50 - 46.4 * Math.cos(a)}%`;
      rim.append(bulb);
    }
    wrap.append(rim);
  }
  const disc = el('div', { className: 'disc' });
  const pointer = el('div', { className: 'pointer' });
  if (c.wheelPointer) pointer.append(el('img', { src: c.wheelPointer, alt: '' }));
  else pointer.innerHTML = POINTER_SVG; // static markup, no user data
  const hub = el('div', { className: 'hub' }, img(c.wheelCenter));
  wrap.append(disc, el('div', { className: 'shine' }), hub, pointer);

  const btn = el('button', { className: 'btn pulse', type: 'button', textContent: c.spinText });
  stage.replaceChildren(wrap);
  bar.replaceChildren(btn);

  let target = null;
  const w = new Wheel(disc, {
    items: pool.map((b, k) => {
      const bg = b.color || autoColor(k);
      return { label: b.label, backgroundColor: bg, labelColor: labelColor(bg) };
    }),
    radius: 1,
    itemLabelRadius: 0.9,
    itemLabelRadiusMax: 0.3,
    itemLabelAlign: 'right',
    itemLabelFont: FONTS[c.labelFont] || FONTS.heavy,
    itemLabelFontSizeMax: 42,
    itemLabelStrokeColor: winter.on ? '#00000040' : '#0009',
    itemLabelStrokeWidth: winter.on ? 2 : 4,
    lineColor: '#ffffff66',
    lineWidth: 2,
    borderWidth: 0,
    isInteractive: false,
    rotation: Math.random() * 360,
    onRest: () => {
      if (!target) return;
      wrap.classList.remove('spinning');
      wrap.classList.add('won');
      // a short pause so the stopped wheel is seen before the result sheet covers it
      setTimeout(() => done(target), 700);
    },
  });

  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.classList.remove('pulse');
    target = pick(pool);
    wrap.classList.add('spinning');
    w.spinToItem(pool.indexOf(target), 6000, true, 6, 1, easeOutQuart);
  });
}

function celebrate(accent) {
  const colors = winter.on ? ['#ffffff', '#d6e7ff', '#ff4d4d', '#ffd34d', '#4dff88'] : [accent, '#ffffff', '#ffd34d'];
  confetti({ particleCount: 90, spread: 75, origin: { y: 0.45 }, colors });
  setTimeout(() => confetti({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.6 }, colors }), 200);
  setTimeout(() => confetti({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.6 }, colors }), 350);
}

function boxes(c, pool, stage, bar, done) {
  bar.hidden = true;
  const items = [0, 1, 2].map(() => {
    const box = el('button', { className: 'box', type: 'button', ariaLabel: c.spinText },
      c.boxImage ? img(c.boxImage) : '🎁');
    box.addEventListener('click', () => {
      const b = pick(pool);
      items.forEach((x) => { x.disabled = true; if (x !== box) x.classList.add('dim'); });
      box.classList.add('open');
      box.replaceChildren(...[img(b.image), el('span', { textContent: b.label })].filter(Boolean));
      setTimeout(() => done(b), 1000);
    });
    return box;
  });
  stage.replaceChildren(el('p', { className: 'hint', textContent: `${c.spinText}: выберите любой подарок` }), el('div', { className: 'boxes' }, ...items));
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
