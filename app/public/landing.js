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
    reserved: 'Бонус закреплён за вами', vpn: 'Сайт не открывается? Включите VPN и нажмите кнопку ещё раз — промокод сохранится.', ended: 'Акция закончилась', endedText: 'Спасибо, что заглянули. Новые подарки — в следующих рассылках.', unavailable: 'Акция недоступна', error: 'Не получилось открыть, попробуйте ещё раз',
  },
  en: {
    openChest: 'Open the chest', mayDrop: 'What you can win', prizesInfo: 'Prizes and odds', close: 'Close', chance: 'chance',
    youGot: 'You got', yours: 'Your bonus', claim: 'Claim bonus', terms: 'Terms and conditions',
    foot: '18+ · Play responsibly', opening: 'Opening…', code: 'Promo code', copy: 'copy', copied: 'copied ✓',
    reserved: 'This bonus is reserved for you', vpn: 'Site not opening? Turn on a VPN and tap the button again — your promo code is saved.', ended: 'This offer has ended', endedText: 'Thanks for stopping by. New gifts are on the way in our next messages.', unavailable: 'This offer is not available', error: 'Couldn’t open the chest, please try again',
  },
  pt: {
    openChest: 'Abrir o baú', mayDrop: 'O que pode sair', prizesInfo: 'Prêmios e chances', close: 'Fechar', chance: 'chance',
    youGot: 'Você ganhou', yours: 'Seu bônus', claim: 'Resgatar bônus', terms: 'Termos e condições',
    foot: '18+ · Jogue com responsabilidade', opening: 'Abrindo…', code: 'Código promocional', copy: 'copiar', copied: 'copiado ✓',
    reserved: 'Este bônus está reservado para você', vpn: 'O site não abre? Ative uma VPN e toque no botão novamente — seu código fica salvo.', ended: 'Esta promoção terminou', endedText: 'Obrigado pela visita. Novos presentes chegam nas próximas mensagens.', unavailable: 'Oferta indisponível', error: 'Não foi possível abrir, tente novamente',
  },
  de: {
    openChest: 'Truhe öffnen', mayDrop: 'Das kannst du gewinnen', prizesInfo: 'Preise und Chancen', close: 'Schließen', chance: 'Chance',
    youGot: 'Du hast gewonnen', yours: 'Dein Bonus', claim: 'Bonus holen', terms: 'Teilnahmebedingungen',
    foot: '18+ · Spiele verantwortungsbewusst', opening: 'Wird geöffnet…', code: 'Promocode', copy: 'kopieren', copied: 'kopiert ✓',
    reserved: 'Dieser Bonus ist für dich reserviert', vpn: 'Seite lädt nicht? Aktiviere ein VPN und tippe erneut auf den Button – dein Promocode bleibt gespeichert.', ended: 'Diese Aktion ist beendet', endedText: 'Danke fürs Vorbeischauen. Neue Geschenke kommen mit den nächsten Nachrichten.', unavailable: 'Dieses Angebot ist nicht verfügbar', error: 'Öffnen fehlgeschlagen, bitte versuche es erneut',
  },
};
// before the campaign is loaded (e.g. "not available") the phone language is the best guess
let t = I18N[(navigator.language || '').slice(0, 2)] || I18N.ru;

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
  spins: '/static/img/coin_fs.webp',
  percent: svgUrl(`<linearGradient id='p' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#ff7ad9'/><stop offset='1' stop-color='#8b2fd6'/></linearGradient>
    <path d='M32 4l6 7 9-2 2 9 8 5-4 8 4 8-8 5-2 9-9-2-6 7-6-7-9 2-2-9-8-5 4-8-4-8 8-5 2-9 9 2z' fill='url(#p)' stroke='#fff' stroke-opacity='.6' stroke-width='1.5'/>
    <text x='32' y='42' text-anchor='middle' font-family='Arial Black,Arial,sans-serif' font-weight='900' font-size='26' fill='#fff'>%</text>`),
};
// the bonus type from Графика decides; older campaigns are guessed from the label
const TYPE_ICON = { fs: 'spins', percent: 'percent', money: 'coins' };
const iconFor = (b) => b.image || ICONS[TYPE_ICON[b.type]
  || (/фрис|спин|spin|giro|rodada|freispiel|\bfs\b/i.test(b.label) ? 'spins'
    : /%|депоз|deposit|depósito/i.test(b.label) ? 'percent'
      : /кэшб|кешб|cash|reembolso|€|\$|₽|руб|eur|usd|деньг|бал/i.test(b.label) ? 'coins' : 'gift')];

// ---- chest pictures (public/img): one New Year chest, closed and open; c — the glow behind it (its crimson lacquer) ----
const IMG = (name) => `/static/img/${name}.webp`;
const CHEST = { closed: 'chest_closed', open: 'chest_open', c: '#d6286e' };
const star = (x, y, r) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z"/>`;
const SPARKS = `<svg viewBox="0 0 160 160" aria-hidden="true"><g class="spark" fill="#fff">${star(16, 34, 6)}${star(146, 26, 5)}${star(150, 100, 4)}${star(10, 108, 3.5)}</g></svg>`;

// both pictures are in the page from the start, so the open one is already loaded when the chest opens
function chestArt() {
  const art = el('div', { className: 'case' },
    el('img', { className: 'c-closed', src: IMG(CHEST.closed), alt: '' }),
    el('img', { className: 'c-open', src: IMG(CHEST.open), alt: '' }));
  art.style.setProperty('--c', CHEST.c);
  art.insertAdjacentHTML('beforeend', SPARKS);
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
  if (c.ended) return renderEnded(c);
  document.documentElement.lang = c.lang === 'pt' ? 'pt-BR' : c.lang || 'ru';
  document.title = c.title;
  const root = document.documentElement.style;
  root.setProperty('--accent', c.accent);
  root.setProperty('--bg', c.bg);
  if (c.background) {
    document.body.classList.add('has-image');
    document.body.style.backgroundImage = `url("${c.background}")`;
  }
  // prizes from Графика (they have a type) take the campaign accent: one palette with the chest; older ones keep the rainbow
  c.bonuses.forEach((b, i) => { b.color ||= b.type ? c.accent : PALETTE[i % PALETTE.length]; b.weight ||= 1; });
  const total = c.bonuses.reduce((s, b) => s + b.weight, 0);
  const chance = (b) => `${Math.round((b.weight / total) * 100)}%`;

  const open = el('button', { className: 'open', type: 'button', textContent: c.openText || t.openChest });
  const error = el('p', { className: 'error', hidden: true, textContent: t.error });
  open.addEventListener('click', async () => {
    open.disabled = true;
    error.hidden = true;
    try {
      // the server draws and remembers the prize for this recipient; r comes from the mailing link
      const r = new URLSearchParams(location.search).get('r');
      const res = await fetch(`/api/public/${encodeURIComponent(c.slug)}/open${r ? `?r=${encodeURIComponent(r)}` : ''}`, { method: 'POST' });
      if (res.status === 410) return renderEnded(c); // ended while the page was open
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
    chestArt(),
    open, error);

  // language switch: a link per language version, other params (r, utm) kept; the prize stays the same
  const langs = langSwitch(c);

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

// The offer is over: same look and title, a short note instead of the chest; a kept prize is forgotten.
function renderEnded(c) {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  document.title = c.title;
  const root = document.documentElement.style;
  root.setProperty('--accent', c.accent);
  root.setProperty('--bg', c.bg);
  if (c.background) {
    document.body.classList.add('has-image');
    document.body.style.backgroundImage = `url("${c.background}")`;
  }
  app.replaceChildren(...[
    langSwitch(c) ? el('div', { className: 'top' }, el('span'), c.logo ? el('img', { className: 'logo', src: c.logo, alt: '' }) : el('span'), langSwitch(c)) : null,
    el('header', { className: 'hero' }, el('h1', { textContent: c.title })),
    el('section', { className: 'chest ended' },
      el('img', { className: 'ended-art', src: '/static/img/coin_fs.webp', alt: '' }),
      el('h2', { textContent: t.ended }),
      el('p', { textContent: t.endedText })),
    el('p', { className: 'foot', textContent: t.foot }),
  ].filter(Boolean));
}

// language switch: a link per language version, other params (r, utm) kept
function langSwitch(c) {
  if ((c.langs || []).length < 2) return null;
  return el('nav', { className: 'langs', ariaLabel: 'Language' }, ...c.langs.map((l) => {
    const u = new URL(location.href);
    u.searchParams.set('lang', l);
    const a = el('a', { href: u.pathname + u.search, textContent: l.toUpperCase(), lang: l });
    if (l === c.lang) a.setAttribute('aria-current', 'true');
    return a;
  }));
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
  const wrap = el('div', { className: 'wrap' }, status, chestArt(), reel);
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
  // counted as "claimed" for the report; a beacon survives the page leaving for the casino
  cta.addEventListener('click', () => {
    const r = new URLSearchParams(location.search).get('r');
    navigator.sendBeacon?.(`/api/public/${encodeURIComponent(c.slug)}/claim${r ? `?r=${encodeURIComponent(r)}` : ''}`);
  });
  wrap.append(
    el('div', { className: 'prize' }, el('img', { src: iconFor(b), alt: '' })),
    el('div', { className: 'reveal' },
      el('span', { className: 'kicker', textContent: animate ? t.youGot : t.yours }),
      el('strong', { textContent: b.label }),
      b.note ? el('span', { className: 'note', textContent: b.note }) : null,
      code, cta,
      el('span', { className: 'fine', textContent: t.reserved }),
      // casino domains are blocked in some countries; the link itself stays the same
      el('p', { className: 'vpn', textContent: t.vpn })));
  cta.focus({ preventScroll: true });
  if (animate) confetti({ particleCount: 120, spread: 80, startVelocity: 42, origin: { y: 0.3 }, colors: [b.color, '#ffffff', '#ffc928'] });
}
