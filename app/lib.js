'use strict';

const SLUG = /^[a-z0-9][a-z0-9-]{1,39}$/;
const CODE = /^[A-Za-z0-9_]{1,30}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
// svg excluded on purpose: it can carry scripts
const IMG_DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MECHANICS = ['wheel', 'boxes', 'choice'];
const FONTS = ['heavy', 'condensed', 'serif', 'system'];
const RESERVED = ['admin', 'api', 'static', 'healthz', 'rest'];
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

function validateCampaign(input, slug) {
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

  const rawBonuses = Array.isArray(o.bonuses) ? o.bonuses : [];
  if (rawBonuses.length < 2 || rawBonuses.length > 12) errors.push('Бонусов должно быть от 2 до 12');
  const bonuses = rawBonuses.slice(0, 12).map((raw, i) => {
    const b = raw && typeof raw === 'object' ? raw : {};
    const n = `Бонус ${i + 1}`;
    const code = typeof b.code === 'string' ? b.code.trim() : '';
    if (!CODE.test(code)) errors.push(`${n}: код — латиница, цифры, _ (до 30)`);
    const url = typeof b.url === 'string' && httpUrl(b.url.trim());
    if (!url) errors.push(`${n}: ссылка на проект должна быть http(s)`);
    const weight = Number(b.weight);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1000) errors.push(`${n}: вес 0–1000`);
    if (b.color && !COLOR.test(b.color)) errors.push(`${n}: цвет сектора в формате #rrggbb`);
    return {
      code,
      color: b.color || '',
      label: text(b, 'label', 60, `${n}: название`, { required: true }),
      url: url || '',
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
    bonuses,
  };
  return { campaign, errors };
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

module.exports = { validateCampaign, bonusSlug, usedSlugs, upsertShortUrl, visitCount };
