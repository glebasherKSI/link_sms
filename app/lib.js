'use strict';

const SLUG = /^[a-z0-9][a-z0-9-]{1,39}$/;
const CODE = /^[A-Za-z0-9_]{1,30}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
// svg excluded on purpose: it can carry scripts
const IMG_DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MECHANICS = ['wheel', 'boxes', 'choice'];
const FONTS = ['heavy', 'condensed', 'serif', 'system'];
const THEMES = ['classic', 'winter'];
const RESERVED =['admin', 'api', 'static', 'healthz', 'rest'];
const MAX_IMG = 1_500_000; // base64 length, ~1.1 MB file

function httpUrl(v) {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

const bonusSlug = (campaignSlug, code) => `${campaignSlug}-${code.toLowerCase().replace(/_/g, '-')}`;

const usedSlugs = (c) => [c.slug, ...c.bonuses.map((b) => bonusSlug(c.slug, b.code))];

// Project link: template with {code} + UTM tags; utm_content is the promo code in lower case.
function buildUrl(template, code, utm) {
  const href = httpUrl(template.replaceAll('{code}', encodeURIComponent(code)));
  if (!href) return '';
  const url = new URL(href);
  for (const [k, v] of Object.entries({ ...utm, utm_content: code.toLowerCase() })) if (v) url.searchParams.set(k, v);
  return url.href;
}

const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,29}$/;

function validateProject(input, id) {
  const errors = [];
  const o = input && typeof input === 'object' ? input : {};
  if (!PROJECT_ID.test(id || '')) errors.push('id: латиница в нижнем регистре, цифры, дефис (до 30)');
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name || name.length > 40) errors.push('Название: от 1 до 40 символов');
  const template = typeof o.template === 'string' ? o.template.trim() : '';
  if (!template.includes('{code}')) errors.push('Шаблон ссылки должен содержать {code} на месте промокода');
  else if (!buildUrl(template, 'TEST', {})) errors.push('Шаблон ссылки должен начинаться с http:// или https://');
  return { project: { id, name, template }, errors };
}

function validateCampaign(input, slug, projects = {}) {
  const errors = [];
  const o = input && typeof input === 'object' ? input : {};

  const text = (obj, field, max, label, { required = false, def = '' } = {}) => {
    const v = obj[field] ?? def;
    if (typeof v !== 'string' || v.length > max) {
      errors.push(`${label}: строка до ${max} символов`);
      return '';
    }
    if (required && !v.trim()) errors.push(`${label}: обязательное поле`);
    return v.trim() || def;
  };
  const image = (obj, field, label) => {
    const v = obj[field];
    if (!v) return '';
    if (typeof v === 'string' && v.startsWith('data:')) {
      if (v.length > MAX_IMG || !IMG_DATA.test(v)) errors.push(`${label}: png/jpg/webp/gif до ~1 МБ`);
      return v;
    }
    const u = typeof v === 'string' && httpUrl(v);
    if (!u) errors.push(`${label}: нужен файл или http(s)-ссылка`);
    return u || '';
  };
  const color = (field, def) => {
    const v = o[field] || def;
    if (!COLOR.test(v)) errors.push(`${field}: цвет в формате #rrggbb`);
    return v;
  };

  if (!SLUG.test(slug || '')) errors.push('slug: 2–40 символов, латиница в нижнем регистре, цифры, дефис');
  // these paths go to the app, not to Shlink (see Caddyfile)
  if (RESERVED.includes(slug)) errors.push(`slug «${slug}» зарезервирован, выберите другой`);
  const mechanic = MECHANICS.includes(o.mechanic) ? o.mechanic : (errors.push('Механика: wheel, boxes или choice'), 'wheel');

  const project = typeof o.project === 'string' ? o.project : '';
  const template = project ? projects[project]?.template : null;
  if (project && !template) errors.push(`Проект «${project}» не найден в справочнике`);
  const utm = {
    utm_source: text(o, 'utmSource', 60, 'utm_source'),
    utm_medium: text(o, 'utmMedium', 60, 'utm_medium'),
    utm_campaign: text(o, 'utmCampaign', 100, 'utm_campaign'),
  };

  const rawBonuses = Array.isArray(o.bonuses) ? o.bonuses : [];
  if (rawBonuses.length < 2 || rawBonuses.length > 12) errors.push('Бонусов должно быть от 2 до 12');
  const bonuses = rawBonuses.slice(0, 12).map((raw, i) => {
    const b = raw && typeof raw === 'object' ? raw : {};
    const n = `Бонус ${i + 1}`;
    const code = typeof b.code === 'string' ? b.code.trim() : '';
    if (!CODE.test(code)) errors.push(`${n}: код — латиница, цифры, _ (до 30)`);
    // own link wins; otherwise the link is built from the project template
    const url = typeof b.url === 'string' && b.url.trim() ? httpUrl(b.url.trim()) : '';
    if (url === null) errors.push(`${n}: своя ссылка должна начинаться с http:// или https://`);
    const target = url || (template && CODE.test(code) ? buildUrl(template, code, utm) : '');
    if (!target && url !== null && !(project && !template)) errors.push(`${n}: выберите проект кампании или укажите свою ссылку`);
    const weight = Number(b.weight);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1000) errors.push(`${n}: вес 0–1000`);
    if (b.color && !COLOR.test(b.color)) errors.push(`${n}: цвет сектора в формате #rrggbb`);
    return {
      code,
      color: b.color || '',
      label: text(b, 'label', 60, `${n}: название`, { required: true }),
      url: url || '',
      target,
      weight: Number.isFinite(weight) ? weight : 0,
      image: image(b, 'image', `${n}: картинка`),
    };
  });

  const slugs = bonuses.map((b) => bonusSlug(slug || '', b.code));
  if (new Set(slugs).size !== slugs.length) errors.push('Коды бонусов должны быть уникальны (без учёта регистра)');
  if (mechanic !== 'choice' && bonuses.length && !bonuses.some((b) => b.weight > 0)) {
    errors.push('Для колеса и сундуков хотя бы у одного бонуса вес должен быть больше 0');
  }

  const campaign = {
    slug,
    active: o.active !== false,
    mechanic,
    project,
    utmSource: utm.utm_source,
    utmMedium: utm.utm_medium,
    utmCampaign: utm.utm_campaign,
    title: text(o, 'title', 100, 'Заголовок', { required: true }),
    subtitle: text(o, 'subtitle', 300, 'Подзаголовок'),
    spinText: text(o, 'spinText', 40, 'Текст кнопки запуска', { def: 'Крутить' }),
    buttonText: text(o, 'buttonText', 40, 'Текст кнопки перехода', { def: 'Забрать бонус' }),
    terms: text(o, 'terms', 2000, 'Условия'),
    accent: color('accent', '#ffb800'),
    bg: color('bg', '#14101f'),
    background: image(o, 'background', 'Фон'),
    logo: image(o, 'logo', 'Логотип'),
    boxImage: image(o, 'boxImage', 'Картинка закрытого сундука'),
    wheelFrame: image(o, 'wheelFrame', 'Рамка колеса'),
    wheelPointer: image(o, 'wheelPointer', 'Указатель колеса'),
    wheelCenter: image(o, 'wheelCenter', 'Центр колеса'),
    labelFont: FONTS.includes(o.labelFont) ? o.labelFont : 'heavy',
    theme: THEMES.includes(o.theme) ? o.theme : 'classic',
    bonuses,
  };
  return { campaign, errors };
}

function osOf(ua = '') {
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod|iOS/i.test(ua)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Другое';
}

const countBy = (items, key) => {
  const m = new Map();
  for (const it of items) { const k = key(it); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
};

// Shlink visits of the campaign link (landing) and of each bonus link -> numbers for the admin dashboard.
function aggregateVisits({ landing, bonuses, days, now = new Date() }) {
  const human = (v) => !v.potentialBot;
  const land = landing.filter(human);
  const picks = bonuses.map((b) => ({ ...b, visits: b.visits.filter(human) }));
  const allPicks = picks.flatMap((b) => b.visits);
  const day = (v) => v.date.slice(0, 10);
  const byDay = (list) => { const m = {}; for (const v of list) m[day(v)] = (m[day(v)] || 0) + 1; return m; };
  const landDays = byDay(land);
  const pickDays = byDay(allPicks);
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
    daily.push({ date: d, landing: landDays[d] || 0, bonus: pickDays[d] || 0 });
  }
  return {
    totals: {
      landing: land.length,
      bonus: allPicks.length,
      conversion: land.length ? allPicks.length / land.length : null,
      bots: landing.length - land.length + bonuses.reduce((s, b) => s + b.visits.length, 0) - allPicks.length,
    },
    daily,
    // code lets the admin show the country name in Russian
    countries: countBy(land, (v) => v.visitLocation?.countryCode || v.visitLocation?.countryName || '')
      .map(({ name, count }) => ({ code: /^[A-Z]{2}$/.test(name) ? name : '', name: name || 'Не определена', count })),
    os: countBy(land, (v) => osOf(v.userAgent)),
    bonuses: picks.map((b) => ({ name: b.label, code: b.code, count: b.visits.length })).sort((a, b) => b.count - a.count),
  };
}

// shortcut: reads at most 20 pages x 5000 visits per link; aggregate in the DB when campaigns get larger
async function fetchVisits(cfg, slug, since) {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ startDate: since.toISOString(), itemsPerPage: '5000', page: String(page) });
    const r = await fetch(`${cfg.base}/rest/v3/short-urls/${encodeURIComponent(slug)}/visits?${q}`, {
      headers: { 'X-Api-Key': cfg.apiKey, Accept: 'application/json' },
    });
    if (r.status === 404) return out;
    if (!r.ok) throw new Error(`Shlink ${r.status} для «${slug}»`);
    const { visits } = await r.json();
    out.push(...visits.data);
    if (page >= (visits.pagination?.pagesCount || 1)) break;
  }
  return out;
}

// Shlink REST API v3. Update first, create if the slug does not exist yet.
async function upsertShortUrl(cfg, slug, longUrl, title) {
  const headers = { 'X-Api-Key': cfg.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' };
  let r = await fetch(`${cfg.base}/rest/v3/short-urls/${encodeURIComponent(slug)}`, {
    method: 'PATCH', headers, body: JSON.stringify({ longUrl, title, forwardQuery: true }),
  });
  if (r.status === 404) {
    r = await fetch(`${cfg.base}/rest/v3/short-urls`, {
      method: 'POST', headers, body: JSON.stringify({ longUrl, customSlug: slug, title, forwardQuery: true }),
    });
  }
  if (!r.ok) throw new Error(`Shlink ${r.status} для «${slug}»: ${(await r.text()).slice(0, 300)}`);
  return (await r.json()).shortUrl;
}

async function visitCount(cfg, slug) {
  try {
    const r = await fetch(`${cfg.base}/rest/v3/short-urls/${encodeURIComponent(slug)}`, {
      headers: { 'X-Api-Key': cfg.apiKey, Accept: 'application/json' },
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j.visitsSummary?.nonBots ?? j.visitsSummary?.total ?? j.visitsCount ?? null;
  } catch {
    return null;
  }
}

module.exports = { validateCampaign, validateProject, buildUrl, aggregateVisits, fetchVisits, osOf, bonusSlug, usedSlugs, upsertShortUrl, visitCount };
