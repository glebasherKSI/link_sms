// Chest landing: the gift comes from the project (issuer in the header), the prize is issued as a certificate whose
// serial number is the promo code. The server draws and keeps the prize (/open), counts claims (/claim beacon).
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.toggle('rm', reducedMotion);

const slug = location.pathname.split('/')[2];
const KEY = `bonus:${slug}`; // promo code already drawn on this device: a return visit shows it at once
const LANG_KEY = `lang:${slug}`; // the language picked by hand wins over the browser one
const app = document.getElementById('app');
const IMG = (name) => `/static/img/${name}.webp`;

const I18N = {
  ru: {
    open: 'Открыть сундук', inside: 'Что внутри', chance: 'шанс', terms: 'Условия акции', until: 'Акция до {date}',
    code: 'Промокод', copy: 'Скопировать', copied: 'Скопировано',
    claim: 'Забрать бонус', reserved: 'Бонус закреплён за вами. Вернуться к нему можно по той же ссылке.',
    vpn: 'Сайт не открывается? Включите VPN и нажмите кнопку ещё раз, промокод сохранится.',
    foot: '18+ · Играйте ответственно', ended: 'Акция закончилась', endedText: 'Срок акции вышел {date}. Новые подарки придут в следующих сообщениях.',
    endedShort: 'Новые подарки придут в следующих сообщениях.', notFound: 'Такой акции нет', notFoundText: 'Проверьте ссылку из сообщения.',
    netError: 'Не получилось открыть. Проверьте интернет и нажмите ещё раз.', loadError: 'Страница не загрузилась', retry: 'Повторить',
    language: 'Язык', opening: 'Открываем сундук', odds: 'Шансы и условия', close: 'Закрыть',
  },
  en: {
    open: 'Open the chest', inside: 'What’s inside', chance: 'chance', terms: 'Terms', until: 'Ends {date}',
    code: 'Promo code', copy: 'Copy', copied: 'Copied',
    claim: 'Claim bonus', reserved: 'This bonus is yours. The same link brings you back to it.',
    vpn: 'Site won’t open? Turn on a VPN and tap the button again. Your code stays saved.',
    foot: '18+ · Play responsibly', ended: 'This offer has ended', endedText: 'It closed on {date}. New gifts will come in our next messages.',
    endedShort: 'New gifts will come in our next messages.', notFound: 'Offer not found', notFoundText: 'Check the link in your message.',
    netError: 'Couldn’t open it. Check your connection and tap again.', loadError: 'The page didn’t load', retry: 'Try again',
    language: 'Language', opening: 'Opening the chest', odds: 'Odds and terms', close: 'Close',
  },
  de: {
    open: 'Truhe öffnen', inside: 'Was drin ist', chance: 'Chance', terms: 'Teilnahmebedingungen', until: 'Gültig bis {date}',
    code: 'Promocode', copy: 'Kopieren', copied: 'Kopiert',
    claim: 'Bonus holen', reserved: 'Dieser Bonus gehört dir. Über denselben Link kommst du zurück.',
    vpn: 'Seite lädt nicht? Schalte ein VPN ein und tippe erneut. Dein Code bleibt gespeichert.',
    foot: '18+ · Spiele verantwortungsbewusst', ended: 'Diese Aktion ist beendet', endedText: 'Sie endete am {date}. Neue Geschenke kommen mit den nächsten Nachrichten.',
    endedShort: 'Neue Geschenke kommen mit den nächsten Nachrichten.', notFound: 'Aktion nicht gefunden', notFoundText: 'Prüfe den Link aus deiner Nachricht.',
    netError: 'Öffnen hat nicht geklappt. Prüfe die Verbindung und tippe erneut.', loadError: 'Seite nicht geladen', retry: 'Erneut versuchen',
    language: 'Sprache', opening: 'Truhe wird geöffnet', odds: 'Chancen und Bedingungen', close: 'Schließen',
  },
  pt: {
    open: 'Abrir o baú', inside: 'O que tem dentro', chance: 'chance', terms: 'Termos', until: 'Válido até {date}',
    code: 'Código promocional', copy: 'Copiar', copied: 'Copiado',
    claim: 'Resgatar bônus', reserved: 'Este bônus é seu. O mesmo link traz você de volta a ele.',
    vpn: 'O site não abre? Ative uma VPN e toque de novo. Seu código fica salvo.',
    foot: '18+ · Jogue com responsabilidade', ended: 'Esta promoção terminou', endedText: 'Ela terminou em {date}. Novos presentes chegam nas próximas mensagens.',
    endedShort: 'Novos presentes chegam nas próximas mensagens.', notFound: 'Promoção não encontrada', notFoundText: 'Confira o link da sua mensagem.',
    netError: 'Não deu para abrir. Verifique a conexão e toque de novo.', loadError: 'A página não carregou', retry: 'Tentar de novo',
    language: 'Idioma', opening: 'Abrindo o baú', odds: 'Chances e termos', close: 'Fechar',
  },
};
const LOCALE = { ru: 'ru-RU', en: 'en-GB', de: 'de-DE', pt: 'pt-BR' };
let lang = (navigator.language || '').slice(0, 2);
const t = (k, vars = {}) => (I18N[lang] || I18N.ru)[k].replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
const when = (iso) => new Date(iso).toLocaleString(LOCALE[lang] || 'ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SVG = 'http://www.w3.org/2000/svg';

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== false && k !== ''));
  return e;
}
function svg(markup, cls, label) {
  const s = new DOMParser().parseFromString(`<svg xmlns="${SVG}" ${markup}</svg>`, 'image/svg+xml').documentElement;
  if (cls) s.setAttribute('class', cls);
  if (label) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); } else s.setAttribute('aria-hidden', 'true');
  return document.importNode(s, true);
}

// ---- engraving: guilloche rosette (a few hypotrochoids) and a band for the certificate ----
function rosette(R, r, d, turns, n = 720) {
  let p = '';
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2 * turns;
    const x = 200 + (R - r) * Math.cos(a) + d * Math.cos(((R - r) / r) * a);
    const y = 200 + (R - r) * Math.sin(a) - d * Math.sin(((R - r) / r) * a);
    p += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return p;
}
const GUILLOCHE = `viewBox="0 0 400 400" fill="none" stroke="currentColor">
  <circle cx="200" cy="200" r="196" stroke-width=".8" opacity=".55"/><circle cx="200" cy="200" r="189" stroke-width=".5" opacity=".4"/>
  <path d="${rosette(184, 8, 34, 1, 1800)}" stroke-width=".4" opacity=".3"/>
  <path d="${rosette(184, 8, 24, 1, 1800)}" stroke-width=".4" opacity=".22"/>
  <circle cx="200" cy="200" r="150" stroke-width=".5" opacity=".25"/>`;
const BAND = (() => {
  let a = 'M0 11', b = 'M0 11';
  for (let x = 0; x <= 520; x += 2) {
    a += `L${x} ${(11 + 7 * Math.sin(x / 9)).toFixed(1)}`;
    b += `L${x} ${(11 + 7 * Math.sin(x / 9 + Math.PI)).toFixed(1)}`;
  }
  return `viewBox="0 0 520 22" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width=".7"><path d="${a}"/><path d="${b}"/>`;
})();

// ---- bonus medals: our FS coin; percent and money engraved in the same gold ----
const GOLD = "<radialGradient id='g' cx='.38' cy='.32' r='.8'><stop offset='0' stop-color='#fbe7ad'/><stop offset='.55' stop-color='#d4a64a'/><stop offset='1' stop-color='#7e5a1e'/></radialGradient>";
const medal = (glyph) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns='${SVG}' viewBox='0 0 64 64' width='128' height='128'><defs>${GOLD}</defs>
  <circle cx='32' cy='33' r='27' fill='#5c3f12'/><circle cx='32' cy='31' r='27' fill='url(#g)'/>
  <circle cx='32' cy='31' r='22.5' fill='none' stroke='#8a6420' stroke-width='1'/>
  <circle cx='32' cy='31' r='20' fill='none' stroke='#fff1c4' stroke-opacity='.55' stroke-width='.6' stroke-dasharray='.6 2.2'/>
  <g fill='none' stroke='#6e4d14' stroke-width='2.6' stroke-linecap='round'>${glyph}</g></svg>`)}`;
const ICONS = {
  fs: IMG('coin_fs'),
  percent: medal("<circle cx='25' cy='24' r='4'/><circle cx='39' cy='38' r='4'/><path d='M40 21 24 41'/>"),
  money: medal("<rect x='18' y='23' width='28' height='17' rx='2' stroke-width='2.2'/><circle cx='32' cy='31.5' r='4' stroke-width='2'/>"),
};
// type from Графика; older campaigns are guessed from the label
const kindOf = (b) => b.type || (/фрис|спин|spin|giro|rodada|freispiel|\bfs\b/i.test(b.label) ? 'fs' : /%|депоз|deposit|depósito/i.test(b.label) ? 'percent' : 'money');
const iconFor = (b) => b.image || ICONS[kindOf(b)];
const icon = (b, cls = '') => el('img', { src: iconFor(b), alt: '', width: 128, height: 128, className: cls, decoding: 'async' });

const CHECK = 'viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="7"/><path d="m5 8.2 2 2 4-4.4"/>';
const SHIELD = 'viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 1.5 2.5 3.6v4.1c0 3.2 2.3 5.6 5.5 6.8 3.2-1.2 5.5-3.6 5.5-6.8V3.6Z"/><path d="m5.6 8 1.7 1.7 3.2-3.4" stroke-linecap="round"/>';
const INFO = 'viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="10" cy="10" r="8.5"/><path d="M10 9v5" stroke-linecap="round"/><circle cx="10" cy="6.3" r=".9" fill="currentColor" stroke="none"/>';
const CROSS = 'viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/>';
const COPY = 'viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5"/>';

// Pass mailing params (recipient, campaign) on, without overriding ones the link already has, e.g. the bonus code.
function goUrl(b) {
  const u = new URL(b.go);
  new URLSearchParams(location.search).forEach((v, k) => { if (k !== 'lang' && !u.searchParams.has(k)) u.searchParams.set(k, v); });
  return u.href;
}
const recipient = () => new URLSearchParams(location.search).get('r');
const rq = () => (recipient() ? `?r=${encodeURIComponent(recipient())}` : '');

// ---- loading: ?lang= (a shared link) first, then the language picked by hand, then the server's browser choice ----
let current = null;
async function load(forced) {
  const want = forced || new URLSearchParams(location.search).get('lang') || store.get(LANG_KEY);
  let res;
  try {
    res = await fetch(`/api/public/${encodeURIComponent(slug)}${want ? `?lang=${encodeURIComponent(want)}` : ''}`);
  } catch {
    return renderNotice('loadError', null, true);
  }
  if (res.status === 404) return renderNotice('notFound');
  if (!res.ok) return renderNotice('loadError', null, true);
  current = await res.json();
  lang = I18N[current.lang] ? current.lang : 'ru';
  theme(current);
  if (current.ended) return renderEnded(current);
  const kept = current.bonuses.findIndex((b) => b.code === store.get(KEY));
  return kept >= 0 ? renderResult(current, kept, false) : renderStart(current);
}

function theme(c) {
  document.documentElement.lang = c.lang === 'pt' ? 'pt-BR' : c.lang || 'ru';
  document.title = c.projectName ? `${c.projectName} · ${c.title}` : c.title;
  const root = document.documentElement.style;
  if (c.accent) root.setProperty('--accent', c.accent);
  if (c.bg) { root.setProperty('--bg', c.bg); document.querySelector('meta[name=theme-color]').content = c.bg; }
  document.body.classList.toggle('has-image', !!c.background);
  document.body.style.backgroundImage = c.background ? `url("${c.background}")` : '';
}

// header: the issuer and the language switch; switching keeps the prize (the server keys it by campaign group)
function bar(c) {
  if (!c) return null; // nothing loaded: no issuer to name
  const issuer = el('div', { className: 'issuer' },
    c?.logo ? el('img', { src: c.logo, alt: '', height: 30 }) : null,
    c?.projectName ? el('span', { className: 'issuer-name', textContent: c.projectName }) : null);
  const langs = (c?.langs || []).length > 1
    ? el('nav', { className: 'langs', ariaLabel: t('language') }, ...c.langs.map((l) => {
      const b = el('button', { type: 'button', textContent: l.toUpperCase(), lang: l });
      b.setAttribute('aria-pressed', String(l === c.lang));
      b.addEventListener('click', () => {
        if (l === c.lang) return;
        store.set(LANG_KEY, l);
        const u = new URL(location.href);
        u.searchParams.delete('lang');
        history.replaceState(null, '', u);
        load(l);
      });
      return b;
    }))
    : null;
  return el('header', { className: 'bar' }, issuer, langs);
}

function medalStage(c, open = false) {
  const closed = el('img', { className: 'closed-art', src: IMG('chest_closed'), alt: '', width: 640, height: 640 });
  const opened = el('img', { className: 'open-art', src: IMG('chest_open'), alt: '', width: 640, height: 640 });
  if (open) { closed.style.opacity = '0'; opened.style.opacity = '1'; }
  const art = el('div', { className: 'art' }, closed, opened);
  const chest = el('div', { className: 'chest' }, art);
  const m = el('div', { className: 'medal' }, svg(GUILLOCHE, 'guilloche'), chest);
  return { m, chest, art, closed, opened };
}

function ledger(c) {
  const total = c.bonuses.reduce((s, b) => s + (b.weight || 1), 0);
  return el('section', { className: 'ledger', ariaLabel: t('inside') },
    el('h2', { textContent: t('inside') }),
    el('ol', {}, ...c.bonuses.map((b) => el('li', {},
      icon(b),
      el('span', { className: 'what' }, el('b', { textContent: b.label }), b.note ? el('small', { textContent: b.note }) : null),
      el('span', { className: 'pct' }, el('b', { textContent: `${Math.round(((b.weight || 1) / total) * 100)}%` }), el('small', { textContent: t('chance') }))))));
}
const termsBlock = (c) => (c.terms ? el('details', { className: 'terms' }, el('summary', { textContent: t('terms') }), el('p', { textContent: c.terms })) : null);
const foot = () => el('p', { className: 'foot', textContent: t('foot') });

function renderStart(c) {
  const { m, chest, art, closed, opened } = medalStage(c);
  const btn = el('button', { className: 'cta', type: 'button', textContent: c.openText || t('open') });
  const error = el('p', { className: 'error', hidden: true, role: 'alert', textContent: t('netError') });
  const stage = el('div', { className: 'stage' }, m, btn, error);
  const info = el('button', { className: 'info', type: 'button', ariaLabel: t('odds'), title: t('odds'), ariaHasPopup: 'dialog' }, svg(INFO));
  info.addEventListener('click', () => openSheet(c, info));
  const hero = el('header', { className: 'hero' },
    el('h1', { textContent: c.title }),
    c.subtitle ? el('p', { className: 'sub', textContent: c.subtitle }) : null,
    el('div', { className: 'meta' }, c.endsAt ? el('p', { className: 'until', textContent: t('until', { date: when(c.endsAt) }) }) : null, info));
  app.replaceChildren(bar(c), el('div', { className: 'start enter' }, hero, stage, ledger(c), termsBlock(c)), foot());
  fitChest(m);

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    error.hidden = true;
    let index;
    try {
      const res = await fetch(`/api/public/${encodeURIComponent(c.slug)}/open${rq()}`, { method: 'POST' });
      if (res.status === 410) return load(c.lang); // ended while the page was open
      if (!res.ok) throw new Error(String(res.status));
      ({ index } = await res.json());
      if (!c.bonuses[index]) throw new Error('bad index');
    } catch {
      error.hidden = false;
      btn.disabled = false;
      return;
    }
    store.set(KEY, c.bonuses[index].code);
    btn.setAttribute('aria-label', t('opening'));
    await openSequence({ chest, art, closed, opened }, c, index);
    renderResult(c, index, true);
  });
}

// Phones: the start screen fits one screen, so the chest takes the height that is left (never cropped).
function fitChest(m) {
  const fit = () => {
    if (matchMedia('(min-width: 960px)').matches) { m.style.width = ''; return; }
    m.style.width = '';
    const spare = window.innerHeight - document.documentElement.scrollHeight;
    const size = Math.max(150, Math.min(m.offsetWidth + spare, Math.min(window.innerWidth * 0.84, 360)));
    m.style.width = `${Math.floor(size)}px`;
  };
  fit();
  document.fonts?.ready.then(fit); // the faces change line breaks once they load
  addEventListener('resize', fit, { passive: true });
}

// Odds and terms on phones: a bottom sheet (touch has no hover); closes on the backdrop, Esc, a swipe down or ✕.
function openSheet(c, opener) {
  const close = el('button', { className: 'sheet-close', type: 'button', ariaLabel: t('close') }, svg(CROSS));
  const panel = el('div', { className: 'sheet-panel' },
    el('span', { className: 'grip', ariaHidden: 'true' }), close, ledger(c), termsBlock(c));
  const sheet = el('div', { className: 'sheet', role: 'dialog', ariaModal: 'true', ariaLabel: t('odds') }, el('div', { className: 'scrim' }), panel);
  const terms = panel.querySelector('details');
  if (terms) terms.open = true;
  const drawer = 'cubic-bezier(.32, .72, 0, 1)';
  const shut = async () => {
    removeEventListener('keydown', onKey);
    sheet.querySelector('.scrim').animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion ? 1 : 200, fill: 'forwards' });
    await panel.animate([{ transform: getComputedStyle(panel).transform === 'none' ? 'none' : getComputedStyle(panel).transform }, { transform: 'translateY(100%)' }],
      { duration: reducedMotion ? 1 : 240, easing: 'ease-in', fill: 'forwards' }).finished;
    sheet.remove();
    document.body.style.overflow = '';
    opener.focus({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === 'Escape') shut(); };
  close.addEventListener('click', shut);
  sheet.querySelector('.scrim').addEventListener('click', shut);
  // swipe down: the panel follows the finger, a short flick or a long drag closes it
  let y0 = null; let t0 = 0;
  panel.addEventListener('touchstart', (e) => { if (panel.scrollTop <= 0) { y0 = e.touches[0].clientY; t0 = performance.now(); } }, { passive: true });
  panel.addEventListener('touchmove', (e) => { if (y0 != null) panel.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - y0)}px)`; }, { passive: true });
  panel.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    y0 = null;
    if (dy > 90 || dy / (performance.now() - t0) > 0.5) shut();
    else panel.animate([{ transform: panel.style.transform }, { transform: 'none' }], { duration: 220, easing: drawer }).finished.then(() => { panel.style.transform = ''; });
  });
  addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  document.body.append(sheet);
  if (!reducedMotion) {
    sheet.querySelector('.scrim').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    panel.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: drawer });
  }
  close.focus({ preventScroll: true });
}

// Reel filler: prizes drawn with their weights; the cards right beside the winner are other prizes, so the stop
// reads as "just missed the neighbour". The winner's slot is fixed before the spin starts.
const REEL_LEN = 56;
const WIN_AT = 46;
function reelItems(bonuses, win) {
  const total = bonuses.reduce((s, b) => s + (b.weight || 1), 0);
  const draw = () => { let r = Math.random() * total; const i = bonuses.findIndex((b) => (r -= b.weight || 1) < 0); return i < 0 ? bonuses.length - 1 : i; };
  const items = Array.from({ length: REEL_LEN }, draw);
  const others = bonuses.map((_, i) => i).filter((i) => i !== win);
  const other = () => (others.length ? others[Math.floor(Math.random() * others.length)] : win);
  items[WIN_AT] = win;
  items[WIN_AT - 1] = other();
  items[WIN_AT + 1] = other();
  return items;
}

// Opening in stages: a tremor, the lid, then the reel accelerates and slows for ~4.6 s onto the prize the server
// already drew (/open), overshooting or falling just short of a neighbour first. Transforms and opacity only.
async function openSequence({ chest, art, closed, opened }, c, win) {
  const out = 'cubic-bezier(.23, 1, .32, 1)';
  chest.style.animation = 'none';
  if (!reducedMotion) {
    await art.animate([
      { transform: 'rotate(0)' }, { transform: 'rotate(-2.5deg)' }, { transform: 'rotate(3deg)' }, { transform: 'rotate(-3.5deg) translateY(-2px)' },
      { transform: 'rotate(3deg)' }, { transform: 'rotate(-1.5deg)' }, { transform: 'rotate(0)' },
    ], { duration: 640, easing: 'ease-in-out' }).finished;
    navigator.vibrate?.(18);
  }
  closed.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion ? 120 : 220, fill: 'forwards' });
  await opened.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'scale(1)' }],
    { duration: reducedMotion ? 120 : 420, easing: out, fill: 'forwards' }).finished;

  const items = reelItems(c.bonuses, win);
  const cards = items.map((i, n) => el('div', { className: n === WIN_AT ? 'card win' : 'card' }, icon(c.bonuses[i]), el('span', { textContent: c.bonuses[i].label })));
  const strip = el('div', { className: 'strip' }, ...cards);
  const marker = el('div', { className: 'marker' });
  const reel = el('div', { className: 'reel' }, strip, marker);
  const spin = el('div', { className: 'spin', ariaHidden: 'true' },
    el('img', { className: 'spin-chest', src: IMG('chest_open'), alt: '', width: 640, height: 640 }), reel);
  document.body.append(spin);
  document.body.style.overflow = 'hidden';
  document.body.classList.add('spinning');
  const cs = getComputedStyle(reel);
  const card = parseFloat(cs.getPropertyValue('--card'));
  const pitch = card + parseFloat(cs.getPropertyValue('--gap'));
  const at = (pos) => `translateX(${-(pos * pitch + card / 2)}px)`; // card `pos` centred under the marker

  if (reducedMotion) {
    strip.style.transform = at(WIN_AT);
    spin.classList.add('landed');
    await spin.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 }).finished;
    await wait(700);
  } else {
    strip.style.transform = at(2);
    await spin.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: out }).finished;
    // near miss: either past the winner into the next card and back, or nearly stopping on the one before it
    const past = Math.random() < 0.5;
    const miss = past ? WIN_AT + 0.36 : WIN_AT - 0.42;
    const run = strip.animate([
      { transform: at(2), easing: 'cubic-bezier(.3, 0, .12, 1)' },
      { transform: at(miss), offset: 0.86, easing: past ? 'cubic-bezier(.45, 0, .2, 1)' : 'cubic-bezier(.55, 0, .45, 1)' },
      { transform: at(WIN_AT) },
    ], { duration: 4600, fill: 'forwards' });
    // ticks: the marker nods each time a card edge passes it (visual only)
    let last = -1;
    const tick = () => {
      if (run.playState !== 'running') return;
      const x = new DOMMatrixReadOnly(getComputedStyle(strip).transform).m41;
      const passed = Math.floor((-x - card / 2 + pitch / 2) / pitch);
      if (passed !== last) { last = passed; marker.animate([{ transform: 'translateX(-50%) scaleY(.82)' }, { transform: 'translateX(-50%)' }], { duration: 140, easing: 'ease-out' }); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    await run.finished;
    strip.style.transform = at(WIN_AT);
    run.cancel();
    spin.classList.add('landed');
    navigator.vibrate?.(35);
    await wait(1300);
  }
  await spin.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion ? 120 : 260, fill: 'forwards' }).finished;
  spin.remove();
  document.body.classList.remove('spinning');
  document.body.style.overflow = '';
}

// the serial number resolves sign by sign, like a counter settling
function serialDigits(code, animate) {
  const dd = el('dd', { ariaLabel: code });
  [...code].forEach((ch, i) => {
    const s = el('span', { textContent: ch, ariaHidden: 'true' });
    if (animate && !reducedMotion) s.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 320, delay: 380 + i * 45, easing: 'cubic-bezier(.23, 1, .32, 1)', fill: 'backwards' });
    dd.append(s);
  });
  return dd;
}

function renderResult(c, index, animate) {
  const b = c.bonuses[index];
  const copy = el('button', { className: 'copy', type: 'button', ariaLabel: t('copy'), title: t('copy') }, svg(COPY));
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.code);
      copy.replaceChildren(svg(CHECK));
      copy.ariaLabel = t('copied');
      copy.title = t('copied');
    } catch { /* clipboard blocked */ }
  });
  const cta = el('a', { className: 'cta', href: goUrl(b), textContent: c.buttonText || t('claim') });
  // counted as "claimed"; a beacon survives the page leaving for the project site
  cta.addEventListener('click', () => navigator.sendBeacon?.(`/api/public/${encodeURIComponent(c.slug)}/claim${rq()}`));
  const cert = el('section', { className: 'cert' },
    svg(BAND, 'band'),
    icon(b, 'medal-sm'),
    el('h1', { textContent: b.label }),
    b.note ? el('p', { className: 'note', textContent: b.note }) : null,
    el('dl', { className: 'serial' }, el('dt', { textContent: t('code') }), serialDigits(b.code, animate), copy),
    cta,
    el('p', { className: 'reserved' }, svg(CHECK), el('span', { textContent: t('reserved') })),
    // casino domains are blocked in some countries; the link itself stays the same
    el('p', { className: 'vpn' }, svg(SHIELD), el('span', { textContent: t('vpn') })));
  const side = el('div', { className: 'side' }, medalStage(c, true).m);
  const view = el('div', { className: `result${animate ? ' enter' : ''}` }, side, cert, termsBlock(c));
  app.replaceChildren(bar(c), view, foot());
  if (animate) cta.focus({ preventScroll: true });
}

function notice(title, text, action) {
  return el('div', { className: 'notice enter' }, el('section', { className: 'cert' }, svg(BAND, 'band'),
    el('h1', { textContent: title }), text ? el('p', { textContent: text }) : null, action));
}
function renderEnded(c) {
  store.del(KEY); // the offer is over: a kept prize no longer applies
  app.replaceChildren(bar(c), notice(t('ended'), c.endsAt ? t('endedText', { date: when(c.endsAt) }) : t('endedShort')), foot());
}
function renderNotice(kind, c, retry) {
  const again = retry ? el('button', { className: 'cta', type: 'button', textContent: t('retry') }) : null;
  again?.addEventListener('click', () => load());
  app.replaceChildren(...[bar(c), notice(t(kind), kind === 'notFound' ? t('notFoundText') : null, again), foot()].filter(Boolean));
}

load();
