// Prototype: one chest, a prize drawn by weight, shown on a horizontal reel under a marker.
// Query params for review: ?motion=1 forces full animation (ignores prefers-reduced-motion), ?win=N forces prize N.
'use strict';

const params = new URLSearchParams(location.search);
const reducedMotion = params.get('motion') !== '1' && matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.toggle('rm', reducedMotion);
const KEY = 'proto:lootbox-single';

// test campaign: in the app this comes from /api/public/:slug, weight is the new admin field
const CAMPAIGN = {
  title: 'Ваш подарок внутри',
  subtitle: 'Откройте сундук — внутри один из бонусов ниже. Приз закрепляется за вами сразу.',
  accent: '#8b5cf6',
  terms: 'Бонус активируется промокодом при депозите от 10 €. Вейджер x35. Один сундук на номер телефона.',
  bonuses: [
    { label: '100 фриспинов', note: 'в Book of Gold', code: 'CHEST100FS', color: '#f59e0b', weight: 5 },
    { label: '+50% к депозиту', note: 'до 300 €', code: 'CHEST50', color: '#ec4899', weight: 20 },
    { label: '25 фриспинов', note: 'без депозита', code: 'CHEST25FS', color: '#06b6d4', weight: 45 },
    { label: '10 € кэшбэк', note: 'на баланс', code: 'CHEST10CB', color: '#22c55e', weight: 30 },
  ],
};

let confetti = null;
// the module needs http(s); opened from disk it simply has no confetti
import('../app/public/vendor/confetti.module.mjs')
  .then((m) => { confetti = m.create(null, { resize: true, useWorker: false, disableForReducedMotion: !(params.get('motion') === '1') }); })
  .catch(() => {});

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== ''));
  return e;
}

// ---- copied from app/public/landing.js: prize icons and the case artwork ----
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
  /фрис|спин|spin|giro|rodada|freispiel|\bfs\b/i.test(b.label) ? 'spins'
    : /%|депоз|deposit|depósito/i.test(b.label) ? 'percent'
      : /кэшб|кешб|cash|reembolso|€|\$|₽|руб|eur|usd|деньг|бал/i.test(b.label) ? 'coins' : 'gift'];
const caseSvg = (id) => `<svg viewBox="0 0 120 110" aria-hidden="true"><defs>
  <linearGradient id="cb${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb,var(--c) 80%,#fff)"/><stop offset="1" style="stop-color:color-mix(in srgb,var(--c) 45%,#000)"/></linearGradient>
  <linearGradient id="cl${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb,var(--c) 55%,#fff)"/><stop offset="1" style="stop-color:color-mix(in srgb,var(--c) 85%,#000)"/></linearGradient></defs>
  <rect x="14" y="48" width="92" height="56" rx="11" fill="url(#cb${id})"/>
  <rect x="22" y="56" width="76" height="40" rx="8" fill="#0000002e" stroke="#ffffff38"/>
  <circle cx="22" cy="97" r="2.4" fill="#ffffff80"/><circle cx="98" cy="97" r="2.4" fill="#ffffff80"/>
  <rect x="14" y="45.5" width="92" height="5" rx="2.5" fill="#fff" style="filter:drop-shadow(0 0 5px var(--c)) drop-shadow(0 0 2px #fff)"/>
  <g class="lid"><rect x="9" y="25" width="102" height="24" rx="10" fill="url(#cl${id})"/>
    <rect x="18" y="29.5" width="84" height="4" rx="2" fill="#ffffff66"/>
    <rect x="45" y="15" width="30" height="13" rx="6" fill="none" style="stroke:color-mix(in srgb,var(--c) 40%,#fff)" stroke-width="4.5"/></g></svg>`;
// ?chest=treasure|neon|gift|classic picks the artwork (CHESTS from chests.js; classic = current landing case)
const CHEST = CHESTS[params.get('chest')] ? params.get('chest') : params.get('chest') === 'classic' ? 'classic' : 'treasure';
function caseArt(id) {
  const art = el('div', { className: 'case' });
  art.insertAdjacentHTML('beforeend', CHEST === 'classic' ? caseSvg(id) : CHESTS[CHEST](id));
  if (CHEST === 'classic') art.append(el('img', { className: 'emblem', src: ICONS.gift, alt: '' }));
  return art;
}
// ---- end of copy ----

// Weighted draw. In the real app the server should draw and store it, so a reload can't re-roll.
function draw(bonuses) {
  const total = bonuses.reduce((s, b) => s + b.weight, 0);
  let r = Math.random() * total;
  return bonuses.findIndex((b) => (r -= b.weight) < 0);
}

// Reel contents: filler drawn with the same weights; the cards right next to the winner are never
// rarer than the winner, so the stop can't read as "the jackpot was one card away" (no near-miss).
const REEL_LEN = 40, WIN_AT = 34;
function reelItems(bonuses, win) {
  const items = Array.from({ length: REEL_LEN }, () => draw(bonuses));
  const notRarer = bonuses.map((_, i) => i).filter((i) => i !== win && bonuses[i].weight >= bonuses[win].weight);
  const safe = () => (notRarer.length ? notRarer[Math.floor(Math.random() * notRarer.length)] : win);
  items[WIN_AT] = win;
  items[WIN_AT - 1] = safe();
  items[WIN_AT + 1] = safe();
  return items;
}

const chance = (b, all) => `${Math.round((b.weight / all.reduce((s, x) => s + x.weight, 0)) * 100)}%`;

function render(c) {
  document.documentElement.style.setProperty('--accent', c.accent);
  const step = (n, text) => el('div', { className: 'step' }, el('b', { textContent: String(n) }), el('span', { textContent: text }));
  const open = el('button', { className: 'open', type: 'button', textContent: 'Открыть сундук' });
  const chest = el('section', { className: 'chest' },
    el('div', { className: 'rays' }),
    caseArt('main'),
    el('div', { className: 'odds-title', textContent: 'Что может выпасть' }),
    el('div', { className: 'odds' }, ...c.bonuses.map((b) => {
      const chip = el('span', { className: 'chip' }, el('img', { src: iconFor(b), alt: '' }), b.label);
      chip.style.setProperty('--pc', b.color);
      return chip;
    })),
    open);
  open.addEventListener('click', () => {
    const forced = Number(params.get('win'));
    const win = params.has('win') && c.bonuses[forced] ? forced : draw(c.bonuses);
    try { localStorage.setItem(KEY, String(win)); } catch { /* private mode */ }
    openChest(c, win, true);
  });

  document.getElementById('app').replaceChildren(
    el('div', { className: 'top' }, el('span', { className: 'brand', textContent: 'LuckyBrand' }),
      el('span', { className: 'pill' }, el('span', { className: 'dot' }), 'Персональное предложение')),
    el('header', { className: 'hero' }, el('h1', { textContent: c.title }), el('p', { className: 'sub', textContent: c.subtitle })),
    chest,
    el('section', { className: 'steps' }, el('h2', { textContent: 'Как получить бонус' }),
      step(1, 'Нажмите «Открыть сундук» — бонус выпадет случайно'),
      step(2, 'Скопируйте промокод, он закреплён за вами'),
      step(3, 'Перейдите на сайт и активируйте бонус')),
    el('details', { className: 'info' }, el('summary', { textContent: 'Условия акции и шансы' }),
      el('p', { textContent: c.terms }),
      el('table', {}, ...c.bonuses.map((b) => el('tr', {}, el('td', { textContent: b.label }), el('td', { textContent: chance(b, c.bonuses) }))))),
    el('p', { className: 'foot', textContent: '18+ · Играйте ответственно' }),
    el('p', { className: 'proto' }, 'Прототип · ', el('a', { href: '#', textContent: 'сбросить', onclick: (e) => { e.preventDefault(); localStorage.removeItem(KEY); location.reload(); } })));

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (saved !== null && c.bonuses[saved]) openChest(c, Number(saved), false);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function openChest(c, win, animate) {
  const b = c.bonuses[win];
  document.body.style.overflow = 'hidden';
  const status = el('div', { className: 'status', textContent: 'Открываем…' });
  const strip = el('div', { className: 'strip' }, ...reelItems(c.bonuses, win).map((i, n) => {
    const p = c.bonuses[i];
    const card = el('div', { className: n === WIN_AT ? 'card win' : 'card' }, el('img', { src: iconFor(p), alt: '' }), el('span', { textContent: p.label }));
    card.style.setProperty('--pc', p.color);
    return card;
  }));
  const reel = el('div', { className: 'reel', ariaHidden: 'true' }, strip, el('div', { className: 'marker' }));
  const wrap = el('div', { className: 'wrap' }, status, caseArt('stage'), reel);
  const stage = el('div', { className: 'stage', role: 'dialog', ariaModal: 'true', ariaLabel: 'Ваш бонус' }, el('div', { className: 'flash' }), wrap);
  stage.style.setProperty('--c', c.accent);
  document.body.append(stage);

  if (animate) {
    const cs = getComputedStyle(reel);
    const pitch = parseFloat(cs.getPropertyValue('--card')) + parseFloat(cs.getPropertyValue('--gap'));
    const card = parseFloat(cs.getPropertyValue('--card'));
    const at = (i) => `translateX(${-(i * pitch + card / 2)}px)`; // card i centred under the marker
    strip.style.transform = at(reducedMotion ? WIN_AT : 2);

    if (!reducedMotion) { stage.classList.add('shaking'); await wait(700); }
    stage.classList.add('opened');
    navigator.vibrate?.(20);
    await wait(reducedMotion ? 150 : 350);
    stage.classList.add('rolling');
    status.textContent = '';
    if (!reducedMotion) {
      // one smooth deceleration, landing dead-centre on the winner: no overshoot, no crawl past a neighbour
      await strip.animate([{ transform: at(2) }, { transform: at(WIN_AT) }],
        { duration: 4800, easing: 'cubic-bezier(.12,.72,.16,1)', fill: 'forwards' }).finished;
    }
    stage.classList.add('landed');
    navigator.vibrate?.(40);
    await wait(reducedMotion ? 500 : 900);
  }
  showResult(stage, wrap, b, animate);
}

function showResult(stage, wrap, b, animate) {
  stage.classList.add('result');
  stage.style.setProperty('--c', b.color);
  const code = el('button', { className: 'code', type: 'button' }, el('small', { textContent: 'Промокод' }), el('b', { textContent: b.code }), el('small', { textContent: 'копировать' }));
  code.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.code); code.lastChild.textContent = 'скопировано ✓'; } catch { /* clipboard blocked */ }
  });
  const cta = el('a', { className: 'cta', href: '#claim', textContent: 'Забрать бонус' });
  wrap.append(
    el('div', { className: 'prize' }, el('img', { src: iconFor(b), alt: '' })),
    el('div', { className: 'reveal' },
      el('span', { className: 'kicker', textContent: animate ? 'Вам выпало' : 'Ваш бонус' }),
      el('strong', { textContent: b.label }),
      b.note ? el('span', { className: 'note', textContent: b.note }) : null,
      code, cta,
      el('span', { className: 'fine', textContent: 'Бонус закреплён за вами' })));
  cta.focus({ preventScroll: true });
  if (animate && confetti) confetti({ particleCount: 120, spread: 80, startVelocity: 42, origin: { y: 0.3 }, colors: [b.color, '#ffffff', '#ffc928'] });
}

render(CAMPAIGN);
