import { create as createConfetti } from '/static/vendor/confetti.module.mjs';

// no worker: the page CSP does not allow blob: workers
const confetti = createConfetti(null, { resize: true, useWorker: false, disableForReducedMotion: true });
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.toggle('rm', reducedMotion);

const slug = location.pathname.split('/')[2];
const KEY = `bonus:${slug}`;
const app = document.getElementById('app');
// default prize colours, in order; a colour from the admin wins
const PALETTE = ['#8b5cf6', '#06b6d4', '#f59e0b', '#ec4899', '#22c55e', '#3b82f6'];

// Interface texts per campaign language; campaign texts themselves come from the admin.
const I18N = {
  ru: {
    openChest: 'Открыть сундук', mayDrop: 'Что может выпасть', prizesInfo: 'Призы и шансы', close: 'Закрыть', chance: 'шанс',
    youGot: 'Вам выпало', yours: 'Ваш бонус', claim: 'Забрать бонус', terms: 'Условия акции',
    foot: '18+ · Играйте ответственно', opening: 'Открываем…', code: 'Промокод', copy: 'копировать', copied: 'скопировано ✓',
    reserved: 'Бонус закреплён за вами', unavailable: 'Акция недоступна', error: 'Не получилось открыть, попробуйте ещё раз',
  },
  en: {
    openChest: 'Open the chest', mayDrop: 'What you can win', prizesInfo: 'Prizes and odds', close: 'Close', chance: 'chance',
    youGot: 'You got', yours: 'Your bonus', claim: 'Claim bonus', terms: 'Terms and conditions',
    foot: '18+ · Play responsibly', opening: 'Opening…', code: 'Promo code', copy: 'copy', copied: 'copied ✓',
    reserved: 'This bonus is reserved for you', unavailable: 'This offer is not available', error: 'Couldn’t open the chest, please try again',
  },
  pt: {
    openChest: 'Abrir o baú', mayDrop: 'O que pode sair', prizesInfo: 'Prêmios e chances', close: 'Fechar', chance: 'chance',
    youGot: 'Você ganhou', yours: 'Seu bônus', claim: 'Resgatar bônus', terms: 'Termos e condições',
    foot: '18+ · Jogue com responsabilidade', opening: 'Abrindo…', code: 'Código promocional', copy: 'copiar', copied: 'copiado ✓',
    reserved: 'Este bônus está reservado para você', unavailable: 'Oferta indisponível', error: 'Não foi possível abrir, tente novamente',
  },
  de: {
    openChest: 'Truhe öffnen', mayDrop: 'Das kannst du gewinnen', prizesInfo: 'Preise und Chancen', close: 'Schließen', chance: 'Chance',
    youGot: 'Du hast gewonnen', yours: 'Dein Bonus', claim: 'Bonus holen', terms: 'Teilnahmebedingungen',
    foot: '18+ · Spiele verantwortungsbewusst', opening: 'Wird geöffnet…', code: 'Promocode', copy: 'kopieren', copied: 'kopiert ✓',
    reserved: 'Dieser Bonus ist für dich reserviert', unavailable: 'Dieses Angebot ist nicht verfügbar', error: 'Öffnen fehlgeschlagen, bitte versuche es erneut',
  },
};
// before the campaign is loaded (e.g. "not available") the phone language is the best guess
let t = I18N[(navigator.language || '').slice(0, 2)] || I18N.ru;
// button texts saved before the single chest: they say just "Open", the chest wording replaces them
const OLD_OPEN = ['Открыть', 'Open', 'Abrir', 'Öffnen'];

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== ''));
  return e;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Pass mailing params (recipient, campaign) on, without overriding ones the link already has, e.g. the bonus code.
function goUrl(b) {
  const u = new URL(b.go);
  new URLSearchParams(location.search).forEach((v, k) => { if (k !== 'lang' && !u.searchParams.has(k)) u.searchParams.set(k, v); });
  return u.href;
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
  /фрис|спин|spin|giro|rodada|freispiel|\bfs\b/i.test(b.label) ? 'spins'
    : /%|депоз|deposit|depósito/i.test(b.label) ? 'percent'
      : /кэшб|кешб|cash|reembolso|€|\$|₽|руб|eur|usd|деньг|бал/i.test(b.label) ? 'coins' : 'gift'];

// ---- "Treasure" chest from design/chests.js: .lid flies off, .beam shines out, .spark twinkles; colour via --c ----
const mix = (p, w) => `color-mix(in srgb,var(--c) ${p}%,${w})`;
const stop = (o, color, op = 1) => `<stop offset="${o}" style="stop-color:${color};stop-opacity:${op}"/>`;
const star = (x, y, r) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z"/>`;
const chestSvg = (id) => `<svg viewBox="0 0 160 150" aria-hidden="true"><defs>
  <linearGradient id="b${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(75, '#fff'))}${stop(1, mix(45, '#000'))}</linearGradient>
  <linearGradient id="l${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(55, '#fff'))}${stop(1, mix(70, '#000'))}</linearGradient>
  <linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, '#fff4b8')}${stop(0.45, '#ffc928')}${stop(1, '#b97a00')}</linearGradient>
  <linearGradient id="gm${id}" x1="0" y1="0" x2="1" y2="1">${stop(0, '#fff')}${stop(0.35, mix(60, '#fff'))}${stop(1, mix(60, '#000'))}</linearGradient>
  <linearGradient id="bm${id}" x1="0" y1="1" x2="0" y2="0">${stop(0, mix(40, '#fff'), 0.95)}${stop(1, 'var(--c)', 0)}</linearGradient>
  <clipPath id="lc${id}"><path d="M18 72V54C18 28 142 28 142 54V72Z"/></clipPath></defs>
  <ellipse cx="80" cy="140" rx="60" ry="7" fill="#000" opacity=".45"/>
  <path class="beam" d="M26 76L-8 -40H168L134 76Z" fill="url(#bm${id})"/>
  <rect x="20" y="74" width="120" height="58" rx="6" fill="url(#b${id})"/>
  <path d="M20 93H140M20 112H140" stroke="#00000055" stroke-width="1.5"/>
  <rect x="30" y="74" width="12" height="58" fill="url(#g${id})"/><rect x="118" y="74" width="12" height="58" fill="url(#g${id})"/>
  <g fill="#7a4a00"><circle cx="36" cy="84" r="1.8"/><circle cx="36" cy="122" r="1.8"/><circle cx="124" cy="84" r="1.8"/><circle cx="124" cy="122" r="1.8"/></g>
  <rect x="15" y="127" width="130" height="9" rx="3" fill="url(#g${id})" stroke="#8a5a00"/>
  <rect x="20" y="71.5" width="120" height="3.5" rx="1.75" fill="#fff" style="filter:drop-shadow(0 0 6px var(--c)) drop-shadow(0 0 2px #fff)"/>
  <g class="lid">
    <path d="M18 72V54C18 28 142 28 142 54V72Z" fill="url(#l${id})"/>
    <g clip-path="url(#lc${id})"><rect x="30" y="20" width="12" height="60" fill="url(#g${id})"/><rect x="118" y="20" width="12" height="60" fill="url(#g${id})"/></g>
    <path d="M44 41C62 35 98 35 116 41" stroke="#ffffff66" stroke-width="3" stroke-linecap="round" fill="none"/>
    <rect x="15" y="63" width="130" height="9" rx="3" fill="url(#g${id})" stroke="#8a5a00"/>
    <path d="M64 60H96V84Q96 97 80 104Q64 97 64 84Z" fill="url(#g${id})" stroke="#8a5a00" stroke-width="1.2"/>
    <path d="M80 66L90 76L80 88L70 76Z" fill="url(#gm${id})" stroke="#ffffffaa"/>
    <path d="M80 66L84 76L80 88" fill="#ffffff2e"/>
    <circle cx="80" cy="94" r="2.6" fill="#5a3600"/><rect x="79" y="94" width="2" height="5" fill="#5a3600"/>
  </g><g class="spark" fill="#fff">${star(18, 40, 6)}${star(146, 30, 5)}${star(150, 96, 4)}${star(10, 104, 3.5)}</g></svg>`;

function chestArt(id) {
  const art = el('div', { className: 'case' });
  art.insertAdjacentHTML('beforeend', chestSvg(id));
  return art;
}

// Reel filler is drawn with the prize weights; the cards right next to the winner are never rarer
// than the winner, so the stop can't read as "the big prize was one card away" (no near-miss).
const REEL_LEN = 40;
const WIN_AT = 34;
function drawLocal(bonuses) {
  const total = bonuses.reduce((s, b) => s + b.weight, 0);
  let r = Math.random() * total;
  const i = bonuses.findIndex((b) => (r -= b.weight) < 0);
  return i < 0 ? bonuses.length - 1 : i;
}
function reelItems(bonuses, win) {
  const items = Array.from({ length: REEL_LEN }, () => drawLocal(bonuses));
  const notRarer = bonuses.map((_, i) => i).filter((i) => i !== win && bonuses[i].weight >= bonuses[win].weight);
  const safe = () => (notRarer.length ? notRarer[Math.floor(Math.random() * notRarer.length)] : win);
  items[WIN_AT] = win;
  items[WIN_AT - 1] = safe();
  items[WIN_AT + 1] = safe();
  return items;
}

// ?lang= forces a version (admin preview); otherwise the server picks it by the browser language
const forcedLang = new URLSearchParams(location.search).get('lang');
fetch(`/api/public/${encodeURIComponent(slug)}${forcedLang ? `?lang=${encodeURIComponent(forcedLang)}` : ''}`)
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then(render)
  .catch(() => app.replaceChildren(el('p', { className: 'msg', textContent: t.unavailable })));

function render(c) {
  t = I18N[c.lang] || I18N.ru;
  document.documentElement.lang = c.lang === 'pt' ? 'pt-BR' : c.lang || 'ru';
  document.title = c.title;
  const root = document.documentElement.style;
  root.setProperty('--accent', c.accent);
  root.setProperty('--bg', c.bg);
  if (c.background) {
    document.body.classList.add('has-image');
    document.body.style.backgroundImage = `url("${c.background}")`;
  }
  c.bonuses.forEach((b, i) => { b.color ||= PALETTE[i % PALETTE.length]; b.weight ||= 1; });
  const total = c.bonuses.reduce((s, b) => s + b.weight, 0);
  const chance = (b) => `${Math.round((b.weight / total) * 100)}%`;

  const open = el('button', { className: 'open', type: 'button', textContent: !c.openText || OLD_OPEN.includes(c.openText) ? t.openChest : c.openText });
  const error = el('p', { className: 'error', hidden: true, textContent: t.error });
  open.addEventListener('click', async () => {
    open.disabled = true;
    error.hidden = true;
    try {
      // the server draws and remembers the prize for this recipient; r comes from the mailing link
      const r = new URLSearchParams(location.search).get('r');
      const res = await fetch(`/api/public/${encodeURIComponent(c.slug)}/open${r ? `?r=${encodeURIComponent(r)}` : ''}`, { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const { index } = await res.json();
      if (!c.bonuses[index]) throw new Error('bad index');
      try { localStorage.setItem(KEY, c.bonuses[index].code); } catch { /* private mode */ }
      openChest(c, index, true);
    } catch {
      error.hidden = false;
      open.disabled = false;
    }
  });

  const infoBtn = el('button', { className: 'info-btn', type: 'button', textContent: 'i', ariaLabel: t.prizesInfo, ariaHasPopup: 'dialog' });
  infoBtn.addEventListener('click', () => openPrizes(c, chance, infoBtn));
  const chest = el('section', { className: 'chest' },
    el('div', { className: 'rays' }),
    infoBtn,
    chestArt('main'),
    open, error);

  // language switch: a link per language version, other params (r, utm) kept; the prize stays the same
  const langs = (c.langs || []).length > 1 ? el('nav', { className: 'langs', ariaLabel: 'Language' }, ...c.langs.map((l) => {
    const u = new URL(location.href);
    u.searchParams.set('lang', l);
    const a = el('a', { href: u.pathname + u.search, textContent: l.toUpperCase(), lang: l });
    if (l === c.lang) a.setAttribute('aria-current', 'true');
    return a;
  })) : null;

  app.replaceChildren(...[
    c.logo || langs ? el('div', { className: 'top' }, el('span'), c.logo ? el('img', { className: 'logo', src: c.logo, alt: '' }) : el('span'), langs || el('span')) : null,
    el('header', { className: 'hero' },
      el('h1', { textContent: c.title }),
      c.subtitle ? el('p', { className: 'sub', textContent: c.subtitle }) : null),
    chest,
    el('p', { className: 'foot', textContent: t.foot }),
  ].filter(Boolean));

  // shown again right away on a return visit from the same device
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  const i = c.bonuses.findIndex((b) => b.code === saved);
  if (i >= 0) openChest(c, i, false);
}

// Bottom sheet with every prize and its chance; closes on ✕, the backdrop, a swipe down or Esc.
function openPrizes(c, chance, opener) {
  const close = el('button', { className: 'sheet-close', type: 'button', textContent: '✕', ariaLabel: t.close });
  const panel = el('div', { className: 'sheet-panel' },
    el('span', { className: 'grip', ariaHidden: 'true' }),
    el('div', { className: 'sheet-head' }, el('h2', { textContent: t.mayDrop }), close),
    el('ul', { className: 'prizes' }, ...c.bonuses.map((b) => {
      const row = el('li', {},
        el('img', { src: iconFor(b), alt: '' }),
        el('span', { className: 'what' }, el('b', { textContent: b.label }), b.note ? el('small', { textContent: b.note }) : null),
        el('span', { className: 'pct' }, el('b', { textContent: chance(b) }), el('small', { textContent: t.chance })));
      row.style.setProperty('--pc', b.color);
      return row;
    })),
    // campaign terms live here now that the page has no terms link
    c.terms ? el('div', { className: 'terms' }, el('h3', { textContent: t.terms }), el('p', { textContent: c.terms })) : null);
  const sheet = el('div', { className: 'sheet', role: 'dialog', ariaModal: 'true', ariaLabel: t.mayDrop }, panel);
  const shut = () => {
    sheet.classList.add('closing');
    setTimeout(() => { sheet.remove(); document.body.style.overflow = ''; opener.focus({ preventScroll: true }); }, reducedMotion ? 0 : 220);
    removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') shut(); };
  close.addEventListener('click', shut);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) shut(); });
  // swipe down on the panel to dismiss
  let y0 = null;
  panel.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  panel.addEventListener('touchend', (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 70) shut(); y0 = null; });
  addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  document.body.append(sheet);
  close.focus({ preventScroll: true });
}

async function openChest(c, win, animate) {
  const b = c.bonuses[win];
  document.body.style.overflow = 'hidden';
  const status = el('div', { className: 'status', textContent: t.opening });
  const strip = el('div', { className: 'strip' }, ...reelItems(c.bonuses, win).map((i, n) => {
    const p = c.bonuses[i];
    const card = el('div', { className: n === WIN_AT ? 'card win' : 'card' }, el('img', { src: iconFor(p), alt: '' }), el('span', { textContent: p.label }));
    card.style.setProperty('--pc', p.color);
    return card;
  }));
  const reel = el('div', { className: 'reel', ariaHidden: 'true' }, strip, el('div', { className: 'marker' }));
  const wrap = el('div', { className: 'wrap' }, status, chestArt('stage'), reel);
  const stage = el('div', { className: 'stage', role: 'dialog', ariaModal: 'true', ariaLabel: t.yours }, el('div', { className: 'flash' }), wrap);
  stage.style.setProperty('--c', c.accent);
  document.body.append(stage);

  if (animate) {
    const cs = getComputedStyle(reel);
    const card = parseFloat(cs.getPropertyValue('--card'));
    const pitch = card + parseFloat(cs.getPropertyValue('--gap'));
    const at = (i) => `translateX(${-(i * pitch + card / 2)}px)`; // card i centred under the marker
    strip.style.transform = at(reducedMotion ? WIN_AT : 2);

    if (!reducedMotion) { stage.classList.add('shaking'); await wait(700); }
    stage.classList.add('opened');
    navigator.vibrate?.(20);
    await wait(reducedMotion ? 150 : 350);
    stage.classList.add('rolling');
    status.textContent = '';
    if (!reducedMotion) {
      // one smooth deceleration landing dead-centre on the winner: no overshoot, no crawl past a neighbour
      await strip.animate([{ transform: at(2) }, { transform: at(WIN_AT) }],
        { duration: 4800, easing: 'cubic-bezier(.12,.72,.16,1)', fill: 'forwards' }).finished;
    }
    stage.classList.add('landed');
    navigator.vibrate?.(40);
    await wait(reducedMotion ? 500 : 900);
  }
  showResult(c, stage, wrap, b, animate);
}

function showResult(c, stage, wrap, b, animate) {
  stage.classList.add('result');
  stage.style.setProperty('--c', b.color);
  const code = el('button', { className: 'code', type: 'button' }, el('small', { textContent: t.code }), el('b', { textContent: b.code }), el('small', { textContent: t.copy }));
  code.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.code); code.lastChild.textContent = t.copied; } catch { /* clipboard blocked */ }
  });
  const cta = el('a', { className: 'cta', href: goUrl(b), textContent: c.buttonText || t.claim });
  wrap.append(
    el('div', { className: 'prize' }, el('img', { src: iconFor(b), alt: '' })),
    el('div', { className: 'reveal' },
      el('span', { className: 'kicker', textContent: animate ? t.youGot : t.yours }),
      el('strong', { textContent: b.label }),
      b.note ? el('span', { className: 'note', textContent: b.note }) : null,
      code, cta,
      el('span', { className: 'fine', textContent: t.reserved })));
  cta.focus({ preventScroll: true });
  if (animate) confetti({ particleCount: 120, spread: 80, startVelocity: 42, origin: { y: 0.3 }, colors: [b.color, '#ffffff', '#ffc928'] });
}
