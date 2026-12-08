import { create as createConfetti } from '/static/vendor/confetti.module.mjs';

// no worker: the page CSP does not allow blob: workers
const confetti = createConfetti(null, { resize: true, useWorker: false, disableForReducedMotion: true });
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const slug = location.pathname.split('/')[2];
const KEY = `bonus:${slug}`;
const app = document.getElementById('app');
// default lootbox colours, in order; a bonus colour from the admin wins
const PALETTE = ['#8b5cf6', '#06b6d4', '#f59e0b', '#ec4899', '#22c55e', '#3b82f6'];

// Interface texts per campaign language; campaign texts themselves come from the admin.
const I18N = {
  ru: {
    offer: 'Персональное предложение', choose: 'Выберите свой бонус', yours: 'Ваш бонус', open: 'Открыть', claim: 'Забрать бонус',
    how: 'Как получить бонус', step1: 'Выберите лутбокс с бонусом, который нравится', step2: 'Откройте его — промокод появится сразу',
    step3: 'Перейдите на сайт и активируйте бонус', terms: 'Условия акции', foot: '18+ · Играйте ответственно', opening: 'Открываем…',
    code: 'Промокод', copy: 'копировать', copied: 'скопировано ✓', reserved: 'Бонус закреплён за вами', unavailable: 'Акция недоступна',
  },
  en: {
    offer: 'Personal offer', choose: 'Choose your bonus', yours: 'Your bonus', open: 'Open', claim: 'Claim bonus',
    how: 'How to get your bonus', step1: 'Pick the lootbox with the bonus you like', step2: 'Open it — your promo code appears instantly',
    step3: 'Go to the site and activate your bonus', terms: 'Terms and conditions', foot: '18+ · Play responsibly', opening: 'Opening…',
    code: 'Promo code', copy: 'copy', copied: 'copied ✓', reserved: 'This bonus is reserved for you', unavailable: 'This offer is not available',
  },
  pt: {
    offer: 'Oferta exclusiva', choose: 'Escolha seu bônus', yours: 'Seu bônus', open: 'Abrir', claim: 'Resgatar bônus',
    how: 'Como receber seu bônus', step1: 'Escolha a caixa com o bônus que você preferir', step2: 'Abra — o código promocional aparece na hora',
    step3: 'Acesse o site e ative seu bônus', terms: 'Termos e condições', foot: '18+ · Jogue com responsabilidade', opening: 'Abrindo…',
    code: 'Código promocional', copy: 'copiar', copied: 'copiado ✓', reserved: 'Este bônus está reservado para você', unavailable: 'Oferta indisponível',
  },
  de: {
    offer: 'Persönliches Angebot', choose: 'Wähle deinen Bonus', yours: 'Dein Bonus', open: 'Öffnen', claim: 'Bonus holen',
    how: 'So erhältst du deinen Bonus', step1: 'Wähle die Lootbox mit dem Bonus, der dir gefällt', step2: 'Öffne sie – dein Promocode erscheint sofort',
    step3: 'Gehe auf die Website und aktiviere deinen Bonus', terms: 'Teilnahmebedingungen', foot: '18+ · Spiele verantwortungsbewusst', opening: 'Wird geöffnet…',
    code: 'Promocode', copy: 'kopieren', copied: 'kopiert ✓', reserved: 'Dieser Bonus ist für dich reserviert', unavailable: 'Dieses Angebot ist nicht verfügbar',
  },
};
// before the campaign is loaded (e.g. "not available") the phone language is the best guess
let t = I18N[(navigator.language || '').slice(0, 2)] || I18N.en;

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== ''));
  return e;
}

// Pass mailing params (recipient, campaign) on, without overriding ones the link already has, e.g. the bonus code.
function goUrl(b) {
  const u = new URL(b.go);
  new URLSearchParams(location.search).forEach((v, k) => { if (!u.searchParams.has(k)) u.searchParams.set(k, v); });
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

// Loot case artwork, static markup; the colour comes from the --c CSS variable of the parent.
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

function caseArt(b, id) {
  const art = el('div', { className: 'case' });
  art.insertAdjacentHTML('beforeend', caseSvg(id));
  art.append(el('img', { className: 'emblem', src: iconFor(b), alt: '' }));
  return art;
}

fetch(`/api/public/${encodeURIComponent(slug)}`)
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
  const colorOf = (b, i) => b.color || PALETTE[i % PALETTE.length];

  const loots = c.bonuses.map((b, i) => {
    const card = el('button', { className: 'loot', type: 'button' },
      caseArt(b, `l${i}`),
      el('span', { className: 'what' },
        el('span', { className: 'label', textContent: b.label }),
        b.note ? el('span', { className: 'note', textContent: b.note }) : null,
        el('span', { className: 'go', textContent: c.openText || t.open })));
    card.style.setProperty('--c', colorOf(b, i));
    card.addEventListener('click', () => {
      try { localStorage.setItem(KEY, b.code); } catch { /* private mode */ }
      openCase(c, b, colorOf(b, i), true);
    });
    return card;
  });

  const step = (n, text) => el('div', { className: 'step' }, el('b', { textContent: String(n) }), el('span', { textContent: text }));
  app.replaceChildren(...[
    el('div', { className: 'top' },
      c.logo ? el('img', { className: 'logo', src: c.logo, alt: '' }) : el('span'),
      el('span', { className: 'pill' }, el('span', { className: 'dot' }), t.offer)),
    el('header', { className: 'hero' },
      el('h1', { textContent: c.title }),
      c.subtitle ? el('p', { className: 'sub', textContent: c.subtitle }) : null),
    el('div', { className: 'section-title', textContent: loots.length > 1 ? t.choose : t.yours }),
    el('section', { className: 'loots' }, ...loots),
    el('section', { className: 'steps' },
      el('h2', { textContent: t.how }),
      step(1, t.step1),
      step(2, t.step2),
      step(3, t.step3)),
    c.terms ? el('details', { className: 'info' }, el('summary', { textContent: t.terms }), el('p', { textContent: c.terms })) : null,
    el('p', { className: 'foot', textContent: t.foot }),
  ].filter(Boolean));

  // a bonus already chosen on this device is shown again instead of offering a second choice
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  const i = c.bonuses.findIndex((b) => b.code === saved);
  if (i >= 0) openCase(c, c.bonuses[i], colorOf(c.bonuses[i], i), false);
}

function openCase(c, b, color, animate) {
  document.body.style.overflow = 'hidden';
  const art = caseArt(b, 'big');
  const prize = el('img', { className: 'prize', src: iconFor(b), alt: '' });
  const big = el('div', { className: 'big' }, el('div', { className: 'rays' }), art, prize);
  const status = el('div', { className: 'status', textContent: t.opening });

  const code = el('button', { className: 'code', type: 'button' }, el('small', { textContent: t.code }), el('b', { textContent: b.code }), el('small', { textContent: t.copy }));
  code.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.code); code.lastChild.textContent = t.copied; } catch { /* clipboard blocked */ }
  });
  const cta = el('a', { className: 'cta', href: goUrl(b), textContent: c.buttonText || t.claim });
  const reveal = el('div', { className: 'reveal' },
    el('span', { className: 'kicker', textContent: t.yours }),
    el('strong', { textContent: b.label }),
    b.note ? el('span', { className: 'note', textContent: b.note }) : null,
    code, cta,
    el('span', { className: 'fine', textContent: t.reserved }));

  const stage = el('div', { className: 'stagebox', role: 'dialog', ariaModal: 'true', ariaLabel: t.yours },
    el('div', { className: 'flash' }),
    el('div', { className: 'wrap' }, big, status, reveal));
  stage.style.setProperty('--c', color);
  document.body.append(stage);

  const open = () => {
    stage.classList.remove('shaking');
    stage.classList.add('opened');
    status.hidden = true;
    if (animate) {
      const colors = [color, '#ffffff', c.accent];
      confetti({ particleCount: 110, spread: 80, startVelocity: 42, origin: { y: 0.38 }, colors });
      navigator.vibrate?.(30);
    }
    setTimeout(() => { stage.classList.add('revealed'); cta.focus({ preventScroll: true }); }, animate ? 850 : 0);
  };
  if (animate && !reducedMotion) {
    stage.classList.add('shaking');
    setTimeout(open, 1400);
  } else {
    open();
  }
}
