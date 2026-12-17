'use strict';

const crypto = require('node:crypto');

const SLUG = /^[a-z0-9][a-z0-9-]{1,39}$/;
const CODE = /^[A-Za-z0-9_]{1,30}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
// svg excluded on purpose: it can carry scripts
const IMG_DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const RESERVED = ['admin', 'api', 'static', 'healthz', 'rest'];
// Landing languages and their default button texts; the rest of the interface is translated in landing.js.
const LANG_DEFAULTS = {
  ru: { openText: 'Открыть сундук', buttonText: 'Забрать бонус' },
  en: { openText: 'Open the chest', buttonText: 'Claim bonus' },
  pt: { openText: 'Abrir o baú', buttonText: 'Resgatar bônus' },
  de: { openText: 'Truhe öffnen', buttonText: 'Bonus holen' },
};
const MAX_IMG = 1_500_000; // base64 length, ~1.1 MB file
const BONUS_TYPES = ['fs', 'percent', 'money'];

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

// Project link: template with {code} + UTM tags; utm_content is the promo code in lower case unless utm brings its own.
function buildUrl(template, code, utm) {
  const href = httpUrl(template.replaceAll('{code}', encodeURIComponent(code)));
  if (!href) return '';
  const url = new URL(href);
  for (const [k, v] of Object.entries({ ...utm, utm_content: utm.utm_content ?? code.toLowerCase() })) if (v) url.searchParams.set(k, v);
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
  // optional landing theme of the project; empty = the standard theme
  const color = (field, label) => {
    const v = typeof o[field] === 'string' ? o[field].trim() : '';
    if (v && !COLOR.test(v)) errors.push(`${label}: цвет в формате #rrggbb`);
    return v;
  };
  const accent = color('accent', 'Акцентный цвет');
  const bg = color('bg', 'Цвет фона');
  const logo = typeof o.logo === 'string' ? o.logo : '';
  if (logo && !(logo.length <= MAX_IMG && IMG_DATA.test(logo)) && !(!logo.startsWith('data:') && httpUrl(logo))) errors.push('Логотип: png/jpg/webp/gif до ~1 МБ или http(s)-ссылка');
  return { project: { id, name, template, accent, bg, logo }, errors };
}

// Plain short link without a landing: slug -> project link (template + promo code) or an own URL.
function validateLink(input, slug, projects = {}) {
  const errors = [];
  const o = input && typeof input === 'object' ? input : {};
  if (!SLUG.test(slug || '')) errors.push('Адрес: 2–40 символов, латиница в нижнем регистре, цифры, дефис');
  if (RESERVED.includes(slug)) errors.push(`Адрес «${slug}» зарезервирован, выберите другой`);
  const project = typeof o.project === 'string' ? o.project : '';
  const code = typeof o.code === 'string' ? o.code.trim() : '';
  if (code && !CODE.test(code)) errors.push('Промокод: латиница, цифры, _ (до 30)');
  const url = typeof o.url === 'string' && o.url.trim() ? httpUrl(o.url.trim()) : '';
  if (url === null) errors.push('Своя ссылка должна начинаться с http:// или https://');
  const template = projects[project]?.template;
  if (project && !template) errors.push(`Проект «${project}» не найден в справочнике`);
  const utm = {};
  for (const [field, key, max] of [['utmSource', 'utm_source', 60], ['utmMedium', 'utm_medium', 60], ['utmCampaign', 'utm_campaign', 100], ['utmContent', 'utm_content', 100]]) {
    const v = typeof o[field] === 'string' ? o[field].trim() : '';
    if (v.length > max) errors.push(`${key}: до ${max} символов`);
    utm[key] = v.slice(0, max);
  }
  // typed by hand, empty = none; links saved before the field existed keep the promo code there
  if (o.utmContent === undefined) utm.utm_content = code.toLowerCase();
  // UTM go on the own URL too
  const target = url ? buildUrl(url, '', utm) : template ? buildUrl(template, code, utm) : '';
  if (!project && !url && url !== null) errors.push('Выберите проект или укажите свою ссылку');
  const title = typeof o.title === 'string' ? o.title.trim().slice(0, 100) : '';
  return {
    link: { slug, title, project, code, url: url || '', utmSource: utm.utm_source, utmMedium: utm.utm_medium, utmCampaign: utm.utm_campaign, utmContent: utm.utm_content, target },
    errors,
  };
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

  const project = typeof o.project === 'string' ? o.project : '';
  const template = project ? projects[project]?.template : null;
  if (project && !template) errors.push(`Проект «${project}» не найден в справочнике`);
  const utm = {
    utm_source: text(o, 'utmSource', 60, 'utm_source'),
    utm_medium: text(o, 'utmMedium', 60, 'utm_medium'),
    utm_campaign: text(o, 'utmCampaign', 100, 'utm_campaign'),
  };

  const rawBonuses = Array.isArray(o.bonuses) ? o.bonuses : [];
  if (rawBonuses.length < 2 || rawBonuses.length > 6) errors.push('Призов в сундуке должно быть от 2 до 6');
  const bonuses = rawBonuses.slice(0, 6).map((raw, i) => {
    const b = raw && typeof raw === 'object' ? raw : {};
    const n = `Приз ${i + 1}`;
    // weight = drop chance relative to the other prizes; campaigns saved before weights existed get 1
    const weight = b.weight == null || b.weight === '' ? 1 : Number(b.weight);
    if (!Number.isInteger(weight) || weight < 1 || weight > 1000) errors.push(`${n}: вес — целое число от 1 до 1000`);
    const code = typeof b.code === 'string' ? b.code.trim() : '';
    if (!CODE.test(code)) errors.push(`${n}: код — латиница, цифры, _ (до 30)`);
    // own link wins; otherwise the link is built from the project template
    const url = typeof b.url === 'string' && b.url.trim() ? httpUrl(b.url.trim()) : '';
    if (url === null) errors.push(`${n}: своя ссылка должна начинаться с http:// или https://`);
    const own = typeof b.utmContent === 'string' && b.utmContent.trim() ? { utm_content: b.utmContent.trim().slice(0, 100) } : {};
    const target = url || (template && CODE.test(code) ? buildUrl(template, code, { ...utm, ...own }) : '');
    if (!target && url !== null && !(project && !template)) errors.push(`${n}: выберите проект кампании или укажите свою ссылку`);
    if (b.color && !COLOR.test(b.color)) errors.push(`${n}: цвет в формате #rrggbb`);
    // bonus kind from Графика: only the landing icon and text depend on it, the link is the same
    const type = BONUS_TYPES.includes(b.type) ? b.type : '';
    if (b.type && !type) errors.push(`${n}: тип — ${BONUS_TYPES.join(', ')}`);
    return {
      code,
      type,
      value: text(b, 'value', 20, `${n}: значение`),
      utmContent: text(b, 'utmContent', 100, `${n}: utm_content`),
      weight: Number.isInteger(weight) ? weight : 1,
      color: b.color || '',
      label: text(b, 'label', 40, `${n}: название`, { required: true }),
      note: text(b, 'note', 80, `${n}: описание`),
      url: url || '',
      target,
      image: image(b, 'image', `${n}: картинка`),
    };
  });

  const slugs = bonuses.map((b) => bonusSlug(slug || '', b.code));
  if (new Set(slugs).size !== slugs.length) errors.push('Промокоды должны быть уникальны (без учёта регистра)');

  const lang = o.lang || 'ru';
  if (!LANG_DEFAULTS[lang]) errors.push(`Язык: ${Object.keys(LANG_DEFAULTS).join(', ')}`);
  const defaults = LANG_DEFAULTS[lang] || LANG_DEFAULTS.ru;
  // language versions of one campaign share a group: the slug of the first version
  const group = typeof o.group === 'string' && SLUG.test(o.group) ? o.group : slug;

  const campaign = {
    slug,
    lang,
    group,
    active: o.active !== false,
    project,
    utmSource: utm.utm_source,
    utmMedium: utm.utm_medium,
    utmCampaign: utm.utm_campaign,
    title: text(o, 'title', 100, 'Заголовок', { required: true }),
    subtitle: text(o, 'subtitle', 300, 'Подзаголовок'),
    openText: text(o, 'openText', 30, 'Текст кнопки на лутбоксе', { def: defaults.openText }),
    buttonText: text(o, 'buttonText', 40, 'Текст кнопки перехода', { def: defaults.buttonText }),
    terms: text(o, 'terms', 2000, 'Условия'),
    accent: color('accent', '#8b5cf6'),
    bg: color('bg', '#0d0b1a'),
    background: image(o, 'background', 'Фон'),
    logo: image(o, 'logo', 'Логотип'),
    bonuses,
  };
  // made in Графика: the admin shows it read-only
  if (o.grafikaId) campaign.grafikaId = String(o.grafikaId).slice(0, 40);
  // end of the offer (ISO): after it the landing says "offer ended" and the server stops draws and claims
  if (o.endsAt != null && o.endsAt !== '') {
    if (!Number.isFinite(Date.parse(o.endsAt))) errors.push('Срок акции: дата и время в формате ISO');
    else campaign.endsAt = new Date(o.endsAt).toISOString();
  }
  return { campaign, errors };
}

// Reusable pieces for campaigns: a text template fills the landing texts, a bonus template adds one prize.
function validateTemplate(input, id) {
  const errors = [];
  const o = input && typeof input === 'object' ? input : {};
  const str = (field, max, label, required = false, src = o) => {
    const v = src[field] ?? '';
    if (typeof v !== 'string' || v.length > max) { errors.push(`${label}: строка до ${max} символов`); return ''; }
    if (required && !v.trim()) errors.push(`${label}: обязательное поле`);
    return v.trim();
  };
  if (!/^[\w-]{1,40}$/.test(id || '')) errors.push('Некорректный id шаблона');
  const kind = o.kind === 'bonus' ? 'bonus' : 'text';
  const lang = LANG_DEFAULTS[o.lang] ? o.lang : 'ru';
  const name = str('name', 60, 'Название шаблона', true);
  if (kind === 'text') {
    // texts per language; an old one-language template { lang, title, … } becomes { langs: { [lang]: … } }
    const given = o.langs && typeof o.langs === 'object' ? o.langs : { [lang]: o };
    const langs = {};
    for (const l of Object.keys(LANG_DEFAULTS)) {
      const src = given[l];
      if (!src || typeof src !== 'object') continue;
      const L = l.toUpperCase();
      const texts = { title: str('title', 100, `${L}: Заголовок`, false, src), subtitle: str('subtitle', 300, `${L}: Подзаголовок`, false, src),
        openText: str('openText', 30, `${L}: Текст кнопки на лутбоксе`, false, src), buttonText: str('buttonText', 40, `${L}: Текст кнопки перехода`, false, src),
        terms: str('terms', 2000, `${L}: Условия`, false, src) };
      if (Object.values(texts).some(Boolean)) langs[l] = texts;
    }
    if (!Object.keys(langs).length) errors.push('Заполните тексты хотя бы на одном языке');
    return { template: { id, kind, name, langs }, errors };
  }
  const base = { id, kind, lang, name };
  const code = str('code', 30, 'Промокод');
  if (code && !CODE.test(code)) errors.push('Промокод: латиница, цифры, _ (до 30)');
  const weight = o.weight == null || o.weight === '' ? 1 : Number(o.weight);
  if (!Number.isInteger(weight) || weight < 1 || weight > 1000) errors.push('Вес — целое число от 1 до 1000');
  const color = o.color || '';
  if (color && !COLOR.test(color)) errors.push('Цвет в формате #rrggbb');
  const image = typeof o.image === 'string' ? o.image : '';
  if (image && !(image.length <= MAX_IMG && IMG_DATA.test(image)) && !(!image.startsWith('data:') && httpUrl(image))) errors.push('Иконка: png/jpg/webp/gif до ~1 МБ или http(s)-ссылка');
  return { template: { ...base, code, label: str('label', 40, 'Название приза', true), note: str('note', 80, 'Описание'),
    weight: Number.isInteger(weight) ? weight : 1, color, image }, errors };
}

// ---------- segments: player bases stored by column, rules over any column ----------

// Minimal RFC 4180 reader (";" by default, quotes, newlines inside quotes); onRow(fields) per record.
function parseCsv(text, onRow, sep = ';') {
  let field = '';
  let row = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      onRow(row); row = [];
    } else field += ch;
  }
  if (field || row.length) { row.push(field); onRow(row); }
}

// Columns that segmentation never needs: dropped on upload so the server keeps less personal data.
const DROP_COLUMNS = new Set(['e-mail', 'email', 'псевдоним', 'имя', 'фамилия', 'год рождения', 'устройства']);
const isEmpty = (v) => v === '' || v === '-';
const COUNTRY_COLUMN = 'Страна по номеру';
// countries we mail to: only these get automatic project × country segments
const MAILED_COUNTRIES = ['RU', 'DE', 'AT', 'PL', 'LV', 'LT', 'BR'];

// Project × country pairs with their player counts, for the segments created on upload.
function projectCountryPairs(ds) {
  const project = ds.columns.find((c) => c.name.toLowerCase() === 'проект');
  const country = ds.columns.find((c) => c.name === COUNTRY_COLUMN);
  if (!project || !country) return [];
  const counts = new Map();
  for (let r = 0; r < ds.rows; r++) {
    const key = `${project.codes[r]}:${country.codes[r]}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts].map(([key, count]) => {
    const [p, c] = key.split(':').map(Number);
    return { project: project.dict[p], country: country.dict[c], count };
  }).filter((x) => x.project && !isEmpty(x.project) && MAILED_COUNTRIES.includes(x.country))
    .sort((a, b) => a.project.localeCompare(b.project) || MAILED_COUNTRIES.indexOf(a.country) - MAILED_COUNTRIES.indexOf(b.country));
}
const toNumber = (v) => (isEmpty(v) ? NaN : Number(String(v).replace(/\s/g, '').replace(',', '.')));
const toDate = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(`${v.slice(0, 10)}T${(v.slice(11, 19) || '00:00:00').padEnd(8, ':00')}Z`) : NaN);

// CSV text -> { columns: [{ name, type, dict, codes }], rows }: every distinct value is stored once per column.
function encodeDataset(text) {
  text = text.replace(/^﻿/, '');
  const first = text.slice(0, text.indexOf('\n'));
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  let cols = null;
  let keep = null;
  let rows = 0;
  parseCsv(text, (r) => {
    if (!cols) {
      keep = r.map((h, i) => [h.trim(), i]).filter(([h]) => h && !DROP_COLUMNS.has(h.toLowerCase()));
      cols = keep.map(([name]) => ({ name, dict: [], index: new Map(), codes: [] }));
      return;
    }
    if (r.length < 2) return;
    rows++;
    keep.forEach(([, i], k) => {
      const c = cols[k];
      const v = (r[i] ?? '').trim();
      let code = c.index.get(v);
      if (code === undefined) { code = c.dict.length; c.dict.push(v); c.index.set(v, code); }
      c.codes.push(code);
    });
  }, sep);
  if (!cols) throw new Error('Пустой файл');
  // derived column: country by the phone's dialling code, the same rule the mailing uses for the language
  const phone = cols.find((c) => c.name.toLowerCase() === 'телефон');
  if (phone) {
    const dict = [];
    const index = new Map();
    const map = phone.dict.map((v) => {
      const country = phoneCountry(v.replace(/\D/g, ''))?.country || 'нет номера';
      if (!index.has(country)) { index.set(country, dict.length); dict.push(country); }
      return index.get(country);
    });
    cols.push({ name: COUNTRY_COLUMN, dict, codes: phone.codes.map((code) => map[code]) });
  }
  for (const c of cols) {
    const filled = c.dict.filter((v) => !isEmpty(v));
    c.type = filled.length && filled.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v)) ? 'date'
      : filled.length && filled.filter((v) => Number.isFinite(toNumber(v))).length >= filled.length * 0.98 ? 'number' : 'text';
    delete c.index;
    c.codes = Uint32Array.from(c.codes);
  }
  return { columns: cols, rows };
}

// Column summary for the admin: fill rate, distinct count, value counts for short lists, min/max for numbers and dates.
function describeColumns(ds) {
  return ds.columns.map((c, i) => {
    const counts = new Array(c.dict.length).fill(0);
    for (const code of c.codes) counts[code]++;
    const filled = c.dict.reduce((s, v, k) => s + (isEmpty(v) ? 0 : counts[k]), 0);
    const out = { i, name: c.name, type: c.type, filled, distinct: c.dict.filter((v) => !isEmpty(v)).length };
    if (out.distinct <= 60 && c.type === 'text') {
      out.values = c.dict.map((v, k) => [v, counts[k]]).filter(([v]) => !isEmpty(v)).sort((a, b) => b[1] - a[1]);
    }
    if (c.type !== 'text') {
      // a loop, not Math.min(...xs): a column can have 100k+ distinct values
      for (const v of c.dict) {
        const x = c.type === 'date' ? toDate(v) : toNumber(v);
        if (!Number.isFinite(x)) continue;
        if (!(x >= out.min)) out.min = x;
        if (!(x <= out.max)) out.max = x;
      }
    }
    return out;
  });
}

const DAY = 86_400_000;
const OPS = {
  text: ['eq', 'neq', 'in', 'nin', 'contains', 'empty', 'notempty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notempty'],
  date: ['before', 'after', 'lastdays', 'olderdays', 'empty', 'notempty'],
};

// One rule -> 0/1 per dictionary value of its column; rows then test their code, so 100k rows cost one array lookup each.
function ruleMask(col, rule, now) {
  const { op } = rule;
  if (!OPS[col.type].includes(op)) throw new Error(`Условие «${op}» не подходит для колонки «${col.name}»`);
  const val = rule.value;
  const list = Array.isArray(val) ? val.map(String) : String(val ?? '').split(/\s*[,;\n]\s*/).filter(Boolean);
  const lower = String(val ?? '').toLowerCase();
  const n = (x) => toNumber(String(x ?? ''));
  const test = {
    empty: (v) => isEmpty(v),
    notempty: (v) => !isEmpty(v),
    eq: (v) => (col.type === 'number' ? toNumber(v) === n(val) : v === String(val ?? '')),
    neq: (v) => (col.type === 'number' ? toNumber(v) !== n(val) : v !== String(val ?? '')),
    in: (v) => list.includes(v),
    nin: (v) => !list.includes(v),
    contains: (v) => v.toLowerCase().includes(lower),
    gt: (v) => toNumber(v) > n(val),
    gte: (v) => toNumber(v) >= n(val),
    lt: (v) => toNumber(v) < n(val),
    lte: (v) => toNumber(v) <= n(val),
    between: (v) => { const x = toNumber(v); return x >= n(val?.[0]) && x <= n(val?.[1]); },
    before: (v) => toDate(v) < toDate(String(val)),
    after: (v) => toDate(v) >= toDate(String(val)),
    lastdays: (v) => toDate(v) >= now - n(val) * DAY,
    olderdays: (v) => toDate(v) < now - n(val) * DAY,
  }[op];
  return Uint8Array.from(col.dict, (v) => (test(v) ? 1 : 0));
}

// Rows matching every rule (AND), as an array of row numbers.
function matchRows(ds, rules, now = Date.now()) {
  const byName = new Map(ds.columns.map((c) => [c.name, c]));
  const checks = (rules || []).map((r) => {
    const col = byName.get(r.column);
    if (!col) throw new Error(`Колонки «${r.column}» нет в этой базе`);
    return [ruleMask(col, r, now), col.codes];
  });
  const out = [];
  for (let row = 0; row < ds.rows; row++) if (checks.every(([mask, codes]) => mask[codes[row]])) out.push(row);
  return out;
}

const cell = (ds, name, row) => {
  const col = ds.columns.find((c) => c.name === name);
  return col ? col.dict[col.codes[row]] : '';
};

// ---------- mailings (VivaSend) ----------

// Country by the number's dialling code (the CSV profile country is less reliable) and the landing
// language it gets: Austria takes the German version, Poland and the Baltics the English one.
// Numbers are digits only, E.164 without "+".
const DIAL = [
  ['76', 'KZ', null], ['77', 'KZ', null], ['7', 'RU', 'ru'],
  ['49', 'DE', 'de'], ['43', 'AT', 'de'], ['48', 'PL', 'en'], ['371', 'LV', 'en'], ['370', 'LT', 'en'], ['55', 'BR', 'pt'],
];
function phoneCountry(phone) {
  if (!/^\d{10,15}$/.test(phone || '')) return null;
  const hit = DIAL.find(([code]) => phone.startsWith(code));
  return hit ? { country: hit[1], lang: hit[2] } : { country: 'другая', lang: null };
}

const EXCLUDE_ATTRS = /fraud|gambling_addict|complaints/i;

// rows: [project, phone, disabled, attributes] from the player CSV; campaigns: campaigns of the wave in priority order,
// each with its language versions. One SMS per number per wave: the first campaign that takes a number keeps it.
function buildBases(rows, waveCampaigns, versionsOf, stoplist = new Set()) {
  const report = { rows: rows.length, noPhone: 0, disabled: 0, flagged: 0, stoplist: 0, otherCountry: 0, noVersion: 0, otherProject: 0, otherProjects: {}, duplicates: 0, byCountry: {} };
  const priority = new Map(waveCampaigns.map((c, i) => [c.project, i]));
  // pass 1: drop rows that can't be sent; keep [priority, phone, country, version] for the rest
  const candidates = [];
  for (const [projectRaw, phoneRaw, disabled, attrs] of rows) {
    const phone = String(phoneRaw || '').replace(/\D/g, '');
    const where = phoneCountry(phone);
    if (!where) { report.noPhone++; continue; }
    if (/^(да|yes|true|1)$/i.test(String(disabled || '').trim())) { report.disabled++; continue; }
    if (EXCLUDE_ATTRS.test(attrs || '')) { report.flagged++; continue; }
    if (stoplist.has(phone)) { report.stoplist++; continue; }
    const p = priority.get(String(projectRaw || '').trim().toLowerCase());
    if (p == null) {
      report.otherProject++;
      const name = String(projectRaw || '').trim() || '—';
      report.otherProjects[name] = (report.otherProjects[name] || 0) + 1;
      continue;
    }
    if (!where.lang) { report.otherCountry++; continue; }
    const version = versionsOf(waveCampaigns[p]).find((v) => (v.lang || 'ru') === where.lang && v.active);
    if (!version) { report.noVersion++; continue; }
    candidates.push([p, phone, where.country, version]);
  }
  // pass 2, in the wave's campaign order: a number already taken by an earlier campaign is a duplicate
  candidates.sort((a, b) => a[0] - b[0]);
  const bases = new Map(); // slug -> { campaign, version, lang, phones: [] }
  const taken = new Set();
  for (const [p, phone, country, version] of candidates) {
    if (taken.has(phone)) { report.duplicates++; continue; }
    taken.add(phone);
    report.byCountry[country] = (report.byCountry[country] || 0) + 1;
    if (!bases.has(version.slug)) bases.set(version.slug, { campaign: waveCampaigns[p], version, lang: version.lang || 'ru', phones: [] });
    bases.get(version.slug).phones.push(phone);
  }
  return { bases: [...bases.values()], report };
}

// SMS length: GSM-7 160 per SMS (153 per part when split), otherwise UCS-2 70 (67).
// shortcut: GSM extension characters (€ [ ] { } ~ ^ \ |) are counted as one, not two
const GSM7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà€[\]{}~^\\|]*$/;
function smsParts(text) {
  const gsm = GSM7.test(text);
  const length = [...text].length;
  const [one, part] = gsm ? [160, 153] : [70, 67];
  return { encoding: gsm ? 'GSM-7' : 'UCS-2', length, parts: length <= one ? 1 : Math.ceil(length / part) };
}

// VivaSend webhook: X-Viva-Signature = "sha256=" + HMAC-SHA256(api key, "{timestamp}." + raw body)
function verifyVivaSignature(apiKey, timestamp, rawBody, signature) {
  if (!apiKey || !timestamp || !signature) return false;
  const expected = `sha256=${require('node:crypto').createHmac('sha256', apiKey).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && require('node:crypto').timingSafeEqual(a, b);
}

// Webhooks may come twice or out of order: a final status is never replaced by an earlier one.
const STATUS_RANK = { moderation: 1, scheduled: 2, queued: 3, sending: 4, sent: 5, partially_sent: 6, delivered: 7, failed: 7, cancelled: 7 };
const laterStatus = (current, incoming) => ((STATUS_RANK[incoming] || 0) >= (STATUS_RANK[current] || 0) ? incoming : current);

// Weighted draw of a prize index; rnd is injectable for tests.
function drawPrize(bonuses, rnd = Math.random) {
  const total = bonuses.reduce((s, b) => s + b.weight, 0);
  let r = rnd() * total;
  for (let i = 0; i < bonuses.length; i++) if ((r -= bonuses[i].weight) < 0) return i;
  return bonuses.length - 1;
}

// Body and slug for a language copy: same bonuses, links, design and texts (to be translated by hand);
// button texts switch to the target language unless they were customised.
function languageCopy(source, lang) {
  const base = (source.group || source.slug).replace(/-(ru|en|pt|de)$/, '');
  const from = LANG_DEFAULTS[source.lang || 'ru'];
  const to = LANG_DEFAULTS[lang];
  const { shortUrl, updatedAt, visits, ...rest } = source;
  return {
    slug: `${base}-${lang}`,
    body: {
      ...rest,
      lang,
      group: source.group || source.slug,
      openText: !source.openText || source.openText === from.openText ? to.openText : source.openText,
      buttonText: !source.buttonText || source.buttonText === from.buttonText ? to.buttonText : source.buttonText,
      bonuses: source.bonuses.map(({ shortUrl: s, visits: v, ...b }) => b),
    },
  };
}

// Landing look: the campaign's own colours and logo win; standard colours left as they are mean
// "no own choice", so the project's theme shows; with neither, the standard theme.
const THEME_DEFAULTS = { accent: '#8b5cf6', bg: '#0d0b1a' };
function themeOf(c, project = {}) {
  const pick = (f) => (c[f] && c[f].toLowerCase() !== THEME_DEFAULTS[f] ? c[f] : project[f] || THEME_DEFAULTS[f]);
  return { accent: pick('accent'), bg: pick('bg'), logo: c.logo || project.logo || '' };
}

// The language version a visitor sees: an explicit ?lang= first, then the browser languages in their
// Accept-Language order, then Russian, then English, then the version the link points to.
function pickVersion(linked, versions, acceptLanguage = '', forced = '') {
  const byLang = Object.fromEntries(versions.filter((v) => v.active).map((v) => [v.lang || 'ru', v]));
  const wanted = String(acceptLanguage).split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';');
      const q = Number(params.find((p) => p.trim().startsWith('q='))?.trim().slice(2) ?? 1);
      return { lang: tag.trim().toLowerCase().split('-')[0], q: Number.isFinite(q) ? q : 0, i };
    })
    .filter((x) => x.lang && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((x) => x.lang);
  for (const lang of [forced, ...wanted, 'ru', 'en']) if (byLang[lang]) return byLang[lang];
  return linked;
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

// People's visits by ISO country code ({DE: 12}); '' = country unknown (no geo database or private IP).
function countryCounts(visits) {
  const out = {};
  for (const v of visits) {
    if (v.potentialBot) continue;
    const code = /^[A-Z]{2}$/.test(v.visitLocation?.countryCode || '') ? v.visitLocation.countryCode : '';
    out[code] = (out[code] || 0) + 1;
  }
  return out;
}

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

// Every visit to any short URL since a date, grouped by address: one paged call instead of one per link.
// null when a visit has no visitedUrl (Shlink before 4.x did not store it), so the caller reads per link.
// shortcut: reads at most 20 pages x 5000 visits; aggregate in the DB when traffic gets larger
async function fetchAllVisits(cfg, since) {
  const bySlug = {};
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ startDate: since.toISOString(), itemsPerPage: '5000', page: String(page) });
    const r = await fetch(`${cfg.base}/rest/v3/visits/non-orphan?${q}`, { headers: { 'X-Api-Key': cfg.apiKey, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Shlink ${r.status}`);
    const { visits } = await r.json();
    for (const v of visits.data) {
      const slug = slugOfVisit(v);
      if (slug == null) return null;
      (bySlug[slug] ||= []).push(v);
    }
    if (page >= (visits.pagination?.pagesCount || 1)) break;
  }
  return bySlug;
}

function slugOfVisit(v) {
  try {
    return decodeURIComponent(new URL(v.visitedUrl).pathname.slice(1));
  } catch {
    return null;
  }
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

// Visits of every short URL in a few paged calls (one call per short URL took ~40 s for 76 campaigns):
// Map shortCode -> non-bot visits. Throws when Shlink fails, so the caller can fall back.
async function allVisitCounts(cfg) {
  const counts = new Map();
  for (let page = 1, pages = 1; page <= pages; page++) {
    const r = await fetch(`${cfg.base}/rest/v3/short-urls?itemsPerPage=500&page=${page}`, {
      headers: { 'X-Api-Key': cfg.apiKey, Accept: 'application/json' },
    });
    if (!r.ok) throw new Error(`Shlink ${r.status}`);
    const { shortUrls } = await r.json();
    for (const u of shortUrls.data) counts.set(u.shortCode, u.visitsSummary?.nonBots ?? u.visitsSummary?.total ?? u.visitsCount ?? null);
    pages = shortUrls.pagination?.pagesCount || 1;
  }
  return counts;
}

// Service access for Графика (server-to-server): a Bearer token from .env, only for the methods it needs.
// The admin login keeps working as before; the token never opens the admin pages.
const SERVICE_ROUTES = [
  ['GET', '/api/projects'],
  ['GET', '/api/links'],
  ['POST', '/api/links/bulk'],
  ['POST', '/api/analytics'],
  ['PUT', /^\/api\/chest-campaigns\/[a-z0-9-]+$/],
  ['GET', /^\/api\/chest-campaigns\/[a-z0-9-]+\/opens$/],
];
function serviceAllowed(method, pathname, header, token) {
  const fits = (p) => (typeof p === 'string' ? p === pathname : p.test(pathname));
  if (!token || token.length < 24 || !SERVICE_ROUTES.some(([m, p]) => m === method && fits(p))) return false;
  const got = String(header || '');
  if (!got.startsWith('Bearer ')) return false;
  const a = crypto.createHash('sha256').update(got.slice(7)).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- chests from Графика ----------

// Графика's chest campaign -> the landing versions to save: one landing per project ("<slug>-<project>"),
// a version per language in its group; the first language is the lead and gets the base address.
// body: { grafikaId, projects: [id], langs: { ru: { title, subtitle, openText, buttonText, terms } }, bonuses,
//         utmSource, utmMedium, utmCampaign, accent, bg, logo, background }
function chestVersions(slug, body) {
  const errors = [];
  const o = body && typeof body === 'object' ? body : {};
  if (!SLUG.test(slug || '')) errors.push('Адрес лендинга: латиница в нижнем регистре, цифры, дефис');
  if (!o.grafikaId) errors.push('Нет id кампании Графики');
  const projects = [...new Set(Array.isArray(o.projects) ? o.projects.map(String) : [])];
  if (!projects.length) errors.push('Выберите хотя бы один проект');
  const given = o.langs && typeof o.langs === 'object' ? o.langs : {};
  const unknown = Object.keys(given).filter((l) => !LANG_DEFAULTS[l]);
  if (unknown.length) errors.push(`Лендинг не поддерживает языки: ${unknown.join(', ')} (есть ${Object.keys(LANG_DEFAULTS).join(', ')})`);
  const langs = Object.keys(given).filter((l) => LANG_DEFAULTS[l]);
  if (!langs.length) errors.push('Заполните тексты лендинга хотя бы на одном языке');
  const common = {
    grafikaId: o.grafikaId, endsAt: o.endsAt, bonuses: o.bonuses, utmSource: o.utmSource, utmMedium: o.utmMedium, utmCampaign: o.utmCampaign,
    accent: o.accent, bg: o.bg, logo: o.logo, background: o.background, active: true,
  };
  const versions = projects.flatMap((project) => {
    const base = `${slug}-${project}`;
    return langs.map((lang, i) => ({ slug: i ? `${base}-${lang}` : base, body: { ...common, ...given[lang], lang, group: base, project } }));
  });
  return { versions, errors };
}

// The offer is over: the landing shows "ended", draws and claims are refused
const offerEnded = (c, now = Date.now()) => !!c.endsAt && Date.parse(c.endsAt) <= now;

// Opens and claims of a chest campaign from the draws rows ([{ grp, day, code, opens, claims }]):
// totals, per project, per bonus slot (the bonus list of the lead version) and per day for the last `days` days.
function chestOpens(rows, groups, days, now = new Date()) {
  const totals = { opens: 0, claims: 0 };
  const byProject = {};
  const byDay = {};
  const lead = Object.values(groups)[0]?.bonuses || [];
  const bonuses = lead.map((b) => ({ code: b.code, label: b.label, type: b.type || '', value: b.value || '', opens: 0, claims: 0 }));
  for (const r of rows) {
    const g = groups[r.grp];
    if (!g) continue;
    totals.opens += r.opens;
    totals.claims += r.claims;
    const p = (byProject[g.project] ||= { opens: 0, claims: 0 });
    p.opens += r.opens;
    p.claims += r.claims;
    const d = (byDay[r.day] ||= { opens: 0, claims: 0 });
    d.opens += r.opens;
    d.claims += r.claims;
    const b = bonuses.find((x) => x.code === r.code);
    if (b) { b.opens += r.opens; b.claims += r.claims; }
  }
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
    daily.push({ date, ...(byDay[date] || { opens: 0, claims: 0 }) });
  }
  return { totals, byProject, bonuses, daily };
}

// The link Графика already made for this campaign and project: a repeated call updates it instead of adding a copy.
const grafikaLinkOf = (links, grafikaId, project) =>
  grafikaId ? Object.values(links).find((l) => l.grafikaId === grafikaId && l.project === project) : undefined;

module.exports = { offerEnded, chestVersions, chestOpens, BONUS_TYPES, countryCounts, serviceAllowed, grafikaLinkOf, fetchAllVisits, slugOfVisit, validateLink, allVisitCounts, COUNTRY_COLUMN, projectCountryPairs, parseCsv, encodeDataset, describeColumns, matchRows, cell, OPS, phoneCountry, buildBases, smsParts, verifyVivaSignature, laterStatus, LANG_DEFAULTS, languageCopy, pickVersion, themeOf, validateTemplate, drawPrize, validateCampaign, validateProject, buildUrl, aggregateVisits, fetchVisits, osOf, bonusSlug, usedSlugs, upsertShortUrl, visitCount };
