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

function render(c) {
  document.title = c.title;
  const root = document.documentElement.style;
  root.setProperty('--accent', c.accent);
  root.setProperty('--bg', c.bg);
  if (c.background) document.body.style.backgroundImage = `url("${c.background}")`;

  // random mechanics: a bonus with weight 0 can never drop, so it is not shown at all
  const pool = c.mechanic === 'choice' ? c.bonuses : c.bonuses.filter((b) => b.weight > 0);
  const stage = el('section');
  const result = el('section');
  const total = pool.reduce((s, b) => s + b.weight, 0);
  const odds = c.mechanic === 'choice' ? null : el('p', {
    className: 'odds',
    textContent: 'Шансы выпадения:\n' + pool.map((b) => `${b.label} — ${(b.weight / total * 100).toFixed(1).replace(/\.0$/, '')}%`).join('\n'),
  });

  app.replaceChildren(...[
    img(c.logo, 'logo'),
    el('h1', { textContent: c.title }),
    c.subtitle ? el('p', { className: 'sub', textContent: c.subtitle }) : null,
    stage, result, odds,
    c.terms ? el('p', { className: 'terms', textContent: c.terms }) : null,
  ].filter(Boolean));

  const done = (b) => {
    try { localStorage.setItem(KEY, b.code); } catch { /* private mode */ }
    result.replaceChildren(el('div', { className: 'result' },
      el('span', { textContent: 'Ваш бонус' }),
      img(b.image),
      el('strong', { textContent: b.label }),
      el('a', { className: 'btn', href: goUrl(b), textContent: c.buttonText }),
    ));
    result.querySelector('.btn').focus({ preventScroll: true });
    result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  let saved = null;
  try { saved = pool.find((b) => b.code === localStorage.getItem(KEY)); } catch { /* private mode */ }
  if (saved) return done(saved);

  ({ wheel, boxes, choice })[c.mechanic](c, pool, stage, done);
}

const POINTER_SVG = `<svg viewBox="0 0 60 84" aria-hidden="true">
  <defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--dark)"/></linearGradient></defs>
  <path d="M30 82 L6 30 A26 26 0 1 1 54 30 Z" fill="url(#pg)" stroke="#0007" stroke-width="2"/>
  <circle cx="30" cy="26" r="9" fill="#fff" opacity=".85"/></svg>`;

const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);

function wheel(c, pool, stage, done) {
  const n = pool.length;
  const dark = shade(c.accent, 0.32);
  // auto colours alternate; an odd count gets a third tone so neighbours never match
  const autoColor = (k) => (k === n - 1 && n % 2 ? shade(c.accent, 0.62) : k % 2 ? dark : c.accent);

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
  stage.replaceChildren(wrap, el('p', {}, btn));

  let target = null;
  const w = new Wheel(disc, {
    items: pool.map((b, k) => ({ label: b.label, backgroundColor: b.color || autoColor(k), labelColor: '#fff' })),
    radius: 1,
    itemLabelRadius: 0.9,
    itemLabelRadiusMax: 0.3,
    itemLabelAlign: 'right',
    itemLabelFont: FONTS[c.labelFont] || FONTS.heavy,
    itemLabelFontSizeMax: 42,
    itemLabelStrokeColor: '#0009',
    itemLabelStrokeWidth: 4,
    lineColor: '#ffffff66',
    lineWidth: 2,
    borderWidth: 0,
    isInteractive: false,
    rotation: Math.random() * 360,
    onRest: () => {
      if (!target) return;
      wrap.classList.remove('spinning');
      wrap.classList.add('won');
      celebrate(c.accent);
      done(target);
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
  const colors = [accent, '#ffffff', '#ffd34d'];
  confetti({ particleCount: 90, spread: 75, origin: { y: 0.45 }, colors });
  setTimeout(() => confetti({ particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.6 }, colors }), 200);
  setTimeout(() => confetti({ particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.6 }, colors }), 350);
}

function boxes(c, pool, stage, done) {
  const items = [0, 1, 2].map(() => {
    const box = el('button', { className: 'box', type: 'button', ariaLabel: c.spinText },
      c.boxImage ? img(c.boxImage) : '🎁');
    box.addEventListener('click', () => {
      const b = pick(pool);
      items.forEach((x) => { x.disabled = true; if (x !== box) x.classList.add('dim'); });
      box.classList.add('open');
      box.replaceChildren(...[img(b.image), el('span', { textContent: b.label })].filter(Boolean));
      setTimeout(() => { celebrate(c.accent); done(b); }, 900);
    });
    return box;
  });
  stage.replaceChildren(el('p', { className: 'sub', textContent: c.spinText }), el('div', { className: 'boxes' }, ...items));
}

function choice(c, pool, stage, done) {
  stage.replaceChildren(el('div', { className: 'cards' }, ...pool.map((b) => {
    const card = el('button', { className: 'card', type: 'button' }, img(b.image), el('span', { textContent: b.label }));
    card.addEventListener('click', () => done(b));
    return card;
  })));
}
