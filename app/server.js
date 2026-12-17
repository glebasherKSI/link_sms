'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  offerEnded, chestVersions, chestOpens, countryCounts, serviceAllowed, grafikaLinkOf, COUNTRY_COLUMN, projectCountryPairs, encodeDataset, describeColumns, matchRows, phoneCountry, buildBases, smsParts, verifyVivaSignature, laterStatus,
  fetchAllVisits, validateLink, allVisitCounts, LANG_DEFAULTS, languageCopy, pickVersion, themeOf, validateTemplate, drawPrize, validateCampaign, validateProject, buildUrl, aggregateVisits, fetchVisits, bonusSlug, usedSlugs, upsertShortUrl, visitCount,
} = require('./lib');
const { openDraws } = require('./draws');

const {
  PORT = 3000,
  ADMIN_USER = 'admin',
  ADMIN_PASS,
  SHLINK_URL,
  SHLINK_API_KEY,
  LANDING_BASE = `http://localhost:${PORT}`,
  DATA_DIR = path.join(__dirname, 'data'),
  VIVASEND_API_KEY,
  VIVASEND_URL = 'https://api.world.viva-send.com',
  GRAFIKA_TOKEN,
} = process.env;

if (!ADMIN_PASS || ADMIN_PASS.length < 10) {
  console.error('Задайте ADMIN_PASS (не короче 10 символов)');
  process.exit(1);
}
const shlink = SHLINK_URL && SHLINK_API_KEY ? { base: SHLINK_URL.replace(/\/$/, ''), apiKey: SHLINK_API_KEY } : null;
if (!shlink) console.warn('SHLINK_URL/SHLINK_API_KEY не заданы: короткие ссылки не создаются, лендинг ведёт напрямую на проекты');

// shortcut: JSON files, fine for a small admin team; move to a DB if several servers write at once
fs.mkdirSync(DATA_DIR, { recursive: true });
const load = (name) => {
  const f = path.join(DATA_DIR, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
};
const campaigns = load('campaigns.json');
const projects = load('projects.json');
const links = load('links.json'); // plain short links: slug -> project or own URL, no landing
const templates = load('templates.json'); // reusable landing texts and prizes, applied in the campaign form
for (const t of Object.values(templates)) if (t.kind === 'text' && !t.langs) templates[t.id] = validateTemplate(t, t.id).template;
// "campaign:recipient" -> prize code, in SQLite (the old draws.json is imported once)
const draws = openDraws(path.join(DATA_DIR, 'draws.sqlite'), path.join(DATA_DIR, 'draws.json'));
// mailings created in VivaSend (no phone numbers are kept, only counts), the stop-list, processed webhook ids
const mailings = load('mailings.json');
const stoplist = new Set(load('stoplist.json').phones || []);
const webhookSeen = load('webhook-events.json').ids || [];
// player bases (column summaries here, the data itself in datasets/<id>.json.gz) and segments over them
const datasets = load('datasets.json');
const segments = load('segments.json');
fs.mkdirSync(path.join(DATA_DIR, 'datasets'), { recursive: true });
const zlib = require('node:zlib');
const dsFile = (id) => path.join(DATA_DIR, 'datasets', `${id}.json.gz`);
const dsCache = new Map(); // id -> decoded dataset; at most 2 kept, ~150 MB each for a 120k-row export
function loadDataset(id) {
  if (dsCache.has(id)) return dsCache.get(id);
  if (!datasets[id] || !fs.existsSync(dsFile(id))) throw Object.assign(new Error('База не найдена'), { status: 404 });
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(dsFile(id))).toString());
  const ds = { rows: raw.rows, columns: raw.columns.map((c) => ({ ...c, codes: Uint32Array.from(c.codes) })) };
  dsCache.set(id, ds);
  if (dsCache.size > 2) dsCache.delete(dsCache.keys().next().value);
  return ds;
}
// the columns a mailing needs, read once per call instead of per row
function mailingRows(ds, rowIdx) {
  const col = (name) => ds.columns.find((c) => c.name.toLowerCase() === name);
  const cols = ['проект', 'телефон', 'отключен', 'аттрибуты'].map(col);
  return rowIdx.map((r) => cols.map((c) => (c ? c.dict[c.codes[r]] : '')));
}
// project and country breakdown of matching rows, for the segment editor
function segmentSummary(ds, rowIdx) {
  const [project, phone] = ['проект', 'телефон'].map((n) => ds.columns.find((c) => c.name.toLowerCase() === n));
  const byProject = {};
  const byCountry = {};
  for (const r of rowIdx) {
    if (project) { const p = project.dict[project.codes[r]] || '—'; byProject[p] = (byProject[p] || 0) + 1; }
    if (phone) { const k = phoneCountry(phone.dict[phone.codes[r]])?.country || 'без номера'; byCountry[k] = (byCountry[k] || 0) + 1; }
  }
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return { count: rowIdx.length, byProject: top(byProject), byCountry: top(byCountry) };
}
// Counted once and kept with the segment: a base is never changed after upload, and recounting all segments
// on every admin load blocked the whole app (landing included) for tens of seconds.
// shortcut: rules relative to today (last N days) keep the count of the day they were saved; the wave itself always reads live rows
function segmentRowsCount(s) {
  if (s.count == null) {
    try { s.count = matchRows(loadDataset(s.datasetId), s.rules).length; } catch { return null; }
    persist('segments.json', segments);
  }
  return s.count;
}
function persist(name = 'campaigns.json', data = campaigns) {
  const f = path.join(DATA_DIR, name);
  fs.writeFileSync(f + '.tmp', JSON.stringify(data));
  fs.renameSync(f + '.tmp', f);
}

const expected = crypto.createHash('sha256').update(`${ADMIN_USER}:${ADMIN_PASS}`).digest();
function authed(req) {
  if (serviceAllowed(req.method, new URL(req.url, 'http://x').pathname, req.headers.authorization, GRAFIKA_TOKEN)) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const got = crypto.createHash('sha256').update(Buffer.from(h.slice(6), 'base64').toString()).digest();
  return crypto.timingSafeEqual(got, expected);
}

const PUB = path.join(__dirname, 'public');
const STATIC = {
  '/admin': ['admin.html', 'text/html; charset=utf-8', true],
  '/static/admin.js': ['admin.js', 'text/javascript; charset=utf-8', true],
  '/static/landing.js': ['landing.js', 'text/javascript; charset=utf-8', false],
  '/static/vendor/confetti.module.mjs': ['vendor/confetti.module.mjs', 'text/javascript; charset=utf-8', false],
};
// landing pictures (chests, prize icons): every .webp in public/img
for (const f of fs.readdirSync(path.join(PUB, 'img'))) if (/^[\w-]+\.webp$/.test(f)) STATIC[`/static/img/${f}`] = [`img/${f}`, 'image/webp', false];
// pixelfx effects for the landing (MIT, public/vendor/pixelfx): ES modules, only the copied files
for (const f of fs.readdirSync(path.join(PUB, 'vendor', 'pixelfx'), { recursive: true })) {
  const rel = String(f).replace(/\\/g, '/');
  if (/^[\w/-]+\.js$/.test(rel)) STATIC[`/static/vendor/pixelfx/${rel}`] = [`vendor/pixelfx/${rel}`, 'text/javascript; charset=utf-8', false];
}
// landing faces (OFL, self-hosted: the page CSP allows only 'self')
for (const f of fs.readdirSync(path.join(PUB, 'fonts'))) if (/^[\w-]+\.woff2$/.test(f)) STATIC[`/static/fonts/${f}`] = [`fonts/${f}`, 'font/woff2', false];
const CSP = "default-src 'self'; img-src 'self' data: https: http:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'";

function send(res, status, body, type = 'application/json; charset=utf-8') {
  // pictures are cached by the phone for a day: ~60 KB each, the same for every visit
  const cache = type.startsWith('image/') || type.startsWith('font/') ? 'public, max-age=86400' : 'no-store';
  res.writeHead(status, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

async function readJson(req, limit = 12_000_000) {
  const raw = await readRaw(req, limit);
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('Некорректный JSON'), { status: 400 }); }
}

// ---------- mailings: player base -> scheduled VivaSend campaigns ----------

const vivasend = (method, apiPath, body) => fetch(`${VIVASEND_URL.replace(/\/$/, '')}${apiPath}`, {
  method,
  headers: { 'X-Api-Key': VIVASEND_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => {
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) throw new Error(`VivaSend ${r.status}: ${(json?.message || json?.error || text).toString().slice(0, 300)}`);
  return json?.data ?? json ?? {};
});

const groupOf = (c) => c.group || c.slug;
const versionsOf = (lead) => Object.values(campaigns).filter((c) => groupOf(c) === groupOf(lead));
const linkOf = (v) => v.shortUrl || `${LANDING_BASE.replace(/\/$/, '')}/c/${v.slug}`;

// Shared by the preview and the real run: the wave's bases with their final texts, plus the problems found.
function planWave(body) {
  const errors = [];
  const leads = (Array.isArray(body.campaigns) ? body.campaigns : []).map((slug) => campaigns[slug]).filter(Boolean);
  if (!leads.length) errors.push('Выберите хотя бы одну кампанию');
  for (const c of leads) if (!c.project) errors.push(`У кампании «${c.title}» не выбран проект: базу не с чем сопоставить`);
  let rows = Array.isArray(body.rows) ? body.rows : [];
  // several segments are merged; a player in two overlapping segments of the same base is taken once
  const segIds = [...new Set([...(Array.isArray(body.segmentIds) ? body.segmentIds : []), ...(body.segmentId ? [body.segmentId] : [])])];
  if (segIds.length) {
    const picked = new Map(); // datasetId -> Set of row numbers
    for (const id of segIds) {
      const seg = segments[id];
      if (!seg) { errors.push('Один из сегментов не найден — обновите страницу'); continue; }
      try {
        const set = picked.get(seg.datasetId) || new Set();
        for (const r of matchRows(loadDataset(seg.datasetId), seg.rules)) set.add(r);
        picked.set(seg.datasetId, set);
      } catch (e) { errors.push(`Сегмент «${seg.name}»: ${e.message}`); }
    }
    rows = [...picked].flatMap(([dsId, set]) => mailingRows(loadDataset(dsId), [...set]));
  }
  if (!rows.length && !errors.length) errors.push(segIds.length ? 'В выбранных сегментах нет игроков' : 'Загрузите CSV с базой игроков или выберите сегменты');
  const { bases, report } = buildBases(rows, leads, versionsOf, stoplist);
  const texts = body.texts || {};
  const senders = body.senders || {};
  const planned = bases.map((b) => {
    const template = String(texts[b.lang] || '');
    const text = template.replaceAll('{link}', linkOf(b.version)).replaceAll('{brand}', projects[b.campaign.project]?.name || '');
    const problems = [];
    if (!template.trim()) problems.push(`нет текста SMS для языка ${b.lang.toUpperCase()}`);
    else if (!template.includes('{link}')) problems.push('в тексте нет {link}');
    return {
      slug: b.version.slug, title: b.version.title, project: b.campaign.project, lang: b.lang, count: b.phones.length,
      link: linkOf(b.version), text, senderId: String(senders[b.lang] || '').trim(), sms: smsParts(text), problems, phones: b.phones,
    };
  });
  return { errors, report, planned };
}

const publicPlan = (p) => p.map(({ phones, ...rest }) => rest);

async function createWave(body) {
  const { errors, report, planned } = planWave(body);
  const when = new Date(body.scheduledAt);
  if (!(when > new Date(Date.now() + 2 * 60_000))) errors.push('Время отправки должно быть хотя бы на 2 минуты позже текущего');
  for (const p of planned) for (const pr of p.problems) errors.push(`${p.slug}: ${pr}`);
  if (!planned.length && !errors.length) {
    // the usual cause: segments of one project, campaigns of another; name both so it is obvious
    const players = Object.entries(report.otherProjects).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} (${k})`).join(', ');
    const wave = [...new Set((body.campaigns || []).map((s) => campaigns[s]?.project).filter(Boolean))].join(', ');
    errors.push(report.otherProject && report.otherProject >= report.rows - report.disabled - report.flagged - report.noPhone - report.stoplist
      ? `Игроки выбранной базы из проектов: ${players}, а кампании волны — для проектов: ${wave || '—'}. Отметьте кампанию нужного проекта или выберите сегменты этого проекта.`
      : 'После фильтров не осталось ни одного номера');
  }
  if (!body.dryRun && !VIVASEND_API_KEY) errors.push('На сервере не задан VIVASEND_API_KEY');
  if (errors.length) return [422, { errors, report, bases: publicPlan(planned) }];
  if (body.dryRun) return [200, { dryRun: true, report, bases: publicPlan(planned) }];

  const wave = String(body.wave || '').trim().slice(0, 60) || when.toISOString().slice(0, 16);
  const results = [];
  for (const [i, p] of planned.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 1100)); // VivaSend: at most 1 campaign per second
    const record = {
      id: crypto.randomUUID(), wave, createdAt: new Date().toISOString(), scheduledAt: when.toISOString(),
      slug: p.slug, title: p.title, project: p.project, lang: p.lang, count: p.count, text: p.text, parts: p.sms.parts, senderId: p.senderId,
      status: 'creating', counters: null, vivasendId: null, error: null,
    };
    try {
      const created = await vivasend('POST', '/api/v1/campaigns', {
        type: 'scheduled', scheduled_at: record.scheduledAt, text: p.text, recipients: p.phones,
        ...(p.senderId ? { sender_id: p.senderId } : {}),
        metadata: { mailing: record.id, campaign: p.slug, project: p.project, lang: p.lang, wave },
      });
      record.vivasendId = created.id ?? created.campaign_id ?? null;
      record.status = created.status || 'moderation';
    } catch (e) {
      record.status = 'error';
      record.error = e.message;
    }
    mailings[record.id] = record;
    persist('mailings.json', mailings);
    results.push(record);
  }
  return [200, { report, mailings: results }];
}

const FINAL = new Set(['delivered', 'failed', 'cancelled', 'error']);

function applyVivaStatus(record, data) {
  if (data.status) record.status = laterStatus(record.status, data.status);
  const counters = data.counters || data.stats || data.statistics;
  if (counters) record.counters = counters;
  if (data.failure_reason) record.error = data.failure_reason;
  record.updatedAt = new Date().toISOString();
}

async function refreshMailings() {
  for (const m of Object.values(mailings)) {
    if (!m.vivasendId || FINAL.has(m.status)) continue;
    try { applyVivaStatus(m, await vivasend('GET', `/api/v1/campaigns/${encodeURIComponent(m.vivasendId)}`)); }
    catch (e) { m.error = e.message; }
    await new Promise((r) => setTimeout(r, 150)); // GET limit is 10/s
  }
  persist('mailings.json', mailings);
}

// Visit counts for the campaign list. Shlink takes seconds to count, so the list is served with the last
// known counts and a refresh runs in the background (older than 30 s); right after a restart the list comes without counts.
let countsCache = { at: 0, counts: new Map() };
let countsRefresh = null;
function visitCounts() {
  if (!shlink) return new Map();
  if (Date.now() - countsCache.at > 30_000 && !countsRefresh) {
    countsRefresh = allVisitCounts(shlink)
      .then((counts) => { countsCache = { at: Date.now(), counts }; })
      .catch((e) => console.error('Shlink visits:', e.message))
      .finally(() => { countsRefresh = null; });
  }
  return countsCache.counts;
}

function withStats(c, counts) {
  const stat = (s) => counts.get(s) ?? null;
  return { ...c, visits: stat(c.slug), bonuses: c.bonuses.map((b) => ({ ...b, visits: stat(bonusSlug(c.slug, b.code)) })) };
}

async function saveCampaign(slug, body) {
  const { campaign, errors } = validateCampaign(body, slug, projects);
  const taken = new Set([...Object.values(campaigns).filter((c) => c.slug !== slug).flatMap(usedSlugs), ...Object.keys(links)]);
  const clash = usedSlugs(campaign).filter((s) => taken.has(s));
  if (clash.length) errors.push(`Адреса уже заняты другой кампанией или ссылкой: ${clash.join(', ')}`);
  if (errors.length) return [422, { errors }];

  if (shlink) {
    try {
      campaign.shortUrl = await upsertShortUrl(shlink, slug, `${LANDING_BASE.replace(/\/$/, '')}/c/${slug}`, campaign.title);
      for (const b of campaign.bonuses) {
        b.shortUrl = await upsertShortUrl(shlink, bonusSlug(slug, b.code), b.target, `${campaign.title} — ${b.label}`);
      }
    } catch (e) {
      return [502, { errors: [e.message] }];
    }
  }
  campaign.updatedAt = new Date().toISOString();
  campaigns[slug] = campaign;
  persist();
  return [200, campaign];
}

// A chest campaign from Графика: a landing per project with its language versions, short links in Shlink.
// Everything is validated before the first write, so a bad request changes nothing. Versions this campaign made
// before and no longer sends (a project or language removed) are switched off, not deleted: links already went out.
async function saveChestCampaign(slug, body) {
  const { versions, errors } = chestVersions(slug, body);
  if (errors.length) return [422, { errors }];
  const grafikaId = String(body.grafikaId).slice(0, 40);
  const mine = (c) => c.grafikaId === grafikaId;
  const missing = [...new Set(versions.map((v) => v.body.project))].filter((p) => !projects[p]);
  if (missing.length) return [422, { errors: [`Проектов нет в сервисе ссылок: ${missing.join(', ')}`] }];
  const taken = new Set([...Object.values(campaigns).filter((c) => !mine(c)).flatMap(usedSlugs), ...Object.keys(links)]);
  for (const v of versions) {
    const { campaign, errors: own } = validateCampaign(v.body, v.slug, projects);
    errors.push(...own);
    const clash = usedSlugs(campaign).filter((s) => taken.has(s));
    if (clash.length) errors.push(`Адреса уже заняты в сервисе ссылок: ${clash.join(', ')}`);
  }
  if (errors.length) return [422, { errors: [...new Set(errors)] }];
  for (const v of versions) {
    const [status, out] = await saveCampaign(v.slug, v.body);
    if (status !== 200) return [status, out];
  }
  const keep = new Set(versions.map((v) => v.slug));
  for (const c of Object.values(campaigns)) if (mine(c) && !keep.has(c.slug)) c.active = false;
  persist();
  const leads = versions.filter((v) => v.slug === v.body.group).map((v) => campaigns[v.slug]);
  return [200, {
    landings: leads.map((c) => ({
      project: c.project, slug: c.slug, shortUrl: linkOf(c), title: c.title,
      bonuses: c.bonuses.map((b) => ({ code: b.code, target: b.target, shortUrl: b.shortUrl || '' })),
    })),
  }];
}

// Bitly-style address for a link saved without one: 6 chars of a-z0-9 (~2 billion), free in our lists.
// shortcut: a deleted link stays in Shlink and is not checked here; a clash is ~1 in 2 billion per deleted link
function randomLinkSlug() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const taken = new Set([...Object.keys(links), ...Object.values(campaigns).flatMap(usedSlugs)]);
  for (;;) {
    const s = Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join('');
    if (!taken.has(s)) return s;
  }
}

async function saveLink(slug, body) {
  slug ||= randomLinkSlug();
  const { link, errors } = validateLink(body, slug, projects);
  if (Object.values(campaigns).flatMap(usedSlugs).includes(slug)) errors.push(`Адрес «${slug}» уже занят кампанией`);
  if (errors.length) return [422, { errors }];
  if (shlink) {
    try {
      link.shortUrl = await upsertShortUrl(shlink, slug, link.target, link.title || slug);
    } catch (e) {
      return [502, { errors: [e.message] }];
    }
  }
  // the Графика campaign this link belongs to; an edit in the admin (no field) keeps it
  const grafikaId = body.grafikaId ?? links[slug]?.grafikaId;
  if (grafikaId) link.grafikaId = String(grafikaId).slice(0, 40);
  link.updatedAt = new Date().toISOString();
  links[slug] = link;
  persist('links.json', links);
  return [200, link];
}

// One link per picked project, random addresses, shared title and UTM; each project brings its own promo code.
async function createLinksForProjects(body) {
  const rows = (Array.isArray(body.projects) ? body.projects : []).filter((r) => projects[r?.id]);
  if (!rows.length) return [422, { errors: ['Выберите хотя бы один проект'] }];
  if (rows.length > 200) return [422, { errors: ['Не больше 200 проектов за раз'] }];
  const created = [];
  const failed = [];
  for (const r of rows) {
    const name = projects[r.id].name;
    const title = body.title ? `${name} — ${body.title}` : name;
    const own = grafikaLinkOf(links, body.grafikaId, r.id);
    const [status, out] = await saveLink(own ? own.slug : '', { ...body, title: own?.title || title, project: r.id, code: r.code, url: '' });
    if (status === 200) created.push({ project: name, projectId: r.id, slug: out.slug, code: out.code, shortUrl: out.shortUrl || out.slug, target: out.target, title: out.title, updated: !!own });
    else failed.push(`${name}: ${out.errors.join('; ')}`);
  }
  return [200, { created, failed }];
}

// Copies a campaign into the languages it does not have yet; every copy gets its own short links.
async function createLanguageCopies(slug, langs) {
  const src = campaigns[slug];
  if (!src) return [404, { errors: ['Кампания не найдена'] }];
  const group = src.group || src.slug;
  if (!src.group) { src.group = group; persist(); }
  const have = new Set(Object.values(campaigns).filter((c) => (c.group || c.slug) === group).map((c) => c.lang || 'ru'));
  const created = [];
  const failed = [];
  for (const lang of new Set(Array.isArray(langs) ? langs : [])) {
    if (!LANG_DEFAULTS[lang] || have.has(lang)) continue;
    const copy = languageCopy(src, lang);
    if (campaigns[copy.slug]) { failed.push(`${copy.slug}: адрес уже занят`); continue; }
    const [status, out] = await saveCampaign(copy.slug, copy.body);
    if (status === 200) created.push(copy.slug);
    else failed.push(`${copy.slug}: ${out.errors.join('; ')}`);
  }
  return [200, { created, failed }];
}

// A text template into every language version of the campaign: missing versions it has texts for are
// created first, then each version gets the texts of its language.
async function applyTextTemplate(slug, id, keepOwn = false) {
  const t = templates[id];
  if (!campaigns[slug]) return [404, { errors: ['Кампания не найдена'] }];
  if (!t || t.kind !== 'text') return [404, { errors: ['Шаблон текста не найден'] }];
  const [, made] = await createLanguageCopies(slug, Object.keys(t.langs));
  const updated = [];
  const failed = [...made.failed];
  for (const v of versionsOf(campaigns[slug])) {
    const texts = t.langs[v.lang || 'ru'];
    if (!texts || (keepOwn && v.slug === slug)) continue; // keepOwn: the form already saved its own texts
    const filled = Object.fromEntries(Object.entries(texts).filter(([, s]) => s)); // empty fields keep the campaign's own
    const [status, out] = await saveCampaign(v.slug, { ...v, ...filled });
    if (status === 200) updated.push(v.lang || 'ru');
    else failed.push(`${v.slug}: ${out.errors.join('; ')}`);
  }
  return [200, { updated, created: made.created, failed }];
}

// One campaign per project from a template campaign, with the same language versions as the template:
// one link per project, the landing picks the language. The lead (first) version gets the base address.
async function createForProjects(body) {
  const src = campaigns[body.from];
  if (!src) return [404, { errors: ['Кампания-образец не найдена'] }];
  const ids = [...new Set(Array.isArray(body.projects) ? body.projects : [])].filter((id) => projects[id]);
  const suffix = String(body.suffix || '').trim().toLowerCase();
  if (!ids.length) return [422, { errors: ['Выберите хотя бы один проект'] }];
  if (!/^[a-z0-9-]{0,20}$/.test(suffix)) return [422, { errors: ['Окончание адреса: латиница, цифры, дефис (до 20)'] }];
  const lead = versionsOf(src).find((v) => v.slug === groupOf(src)) || src;
  const template = Object.fromEntries(versionsOf(src).map((v) => [v.lang || 'ru', v]));
  const leadLang = lead.lang || 'ru';
  const langs = [leadLang, ...Object.keys(LANG_DEFAULTS).filter((l) => l !== leadLang && template[l])];
  const created = [];
  const failed = [];
  const links = [];
  for (const pid of ids) {
    const base = suffix ? `${pid}-${suffix}` : pid;
    if (Object.values(campaigns).some((c) => groupOf(c) === base)) { failed.push(`${base}: такая кампания уже есть`); continue; }
    for (const [i, lang] of langs.entries()) {
      const slug = i ? `${base}-${lang}` : base;
      if (campaigns[slug]) { failed.push(`${slug}: адрес уже занят`); continue; }
      const { body: copy } = languageCopy(template[lang] || lead, lang);
      // "Rox: бонусы" in the template becomes "Izzi: бонусы" for Izzi
      const from = projects[src.project]?.name;
      const rename = (s) => (from && s ? s.replaceAll(from, projects[pid].name) : s);
      const [status, out] = await saveCampaign(slug, {
        ...copy, lang, group: base, project: pid, active: true,
        title: rename(copy.title), subtitle: rename(copy.subtitle), terms: rename(copy.terms),
        bonuses: copy.bonuses.map((b) => ({ ...b, url: '' })), // own links belong to the template's project
        logo: pid === src.project ? copy.logo : '', // a logo is the template project's; others get their project theme
      });
      if (status === 200) created.push(slug);
      else failed.push(`${slug}: ${out.errors.join('; ')}`);
      if (status === 200 && !i) links.push(linkOf(out)); // the one link of the project, for all its languages
    }
  }
  return [200, { created, failed, links }];
}

// A changed template must reach Shlink, so links already sent in SMS lead to the new address.
async function saveProject(id, body) {
  const { project, errors } = validateProject(body, id);
  if (errors.length) return [422, { errors }];
  const sameLinks = projects[id]?.template === project.template; // a theme change needs no Shlink resync
  projects[id] = project;
  persist('projects.json', projects);
  const resynced = [];
  const failed = [];
  for (const c of sameLinks ? [] : Object.values(campaigns).filter((x) => x.project === id)) {
    const [status, out] = await saveCampaign(c.slug, c);
    (status === 200 ? resynced : failed).push(status === 200 ? c.slug : `${c.slug}: ${out.errors.join('; ')}`);
  }
  for (const l of sameLinks ? [] : Object.values(links).filter((x) => x.project === id)) {
    const [status, out] = await saveLink(l.slug, l);
    (status === 200 ? resynced : failed).push(status === 200 ? l.slug : `${l.slug}: ${out.errors.join('; ')}`);
  }
  return [failed.length ? 207 : 200, { project, resynced, failed }];
}

// Report for the Analytics tab: plain links (visits) or campaigns (landing visits -> bonus picks).
// All visits come in one call; an old Shlink without visitedUrl is read per address, 8 at a time.
async function analytics(body, period) {
  const isCampaigns = body.kind === 'campaigns';
  // landings of Графика chests are counted like plain links: visits of their address
  const pool = isCampaigns ? campaigns : { ...campaigns, ...links };
  const slugs = [...new Set(Array.isArray(body.slugs) ? body.slugs : [])].filter((s) => typeof s === 'string' && pool[s]);
  if (!slugs.length) return [422, { errors: [`Нет ${isCampaigns ? 'кампаний' : 'ссылок'} для отчёта: выберите их или проекты`] }];
  if (slugs.length > 1000) return [422, { errors: ['Не больше 1000 адресов в одном отчёте'] }];
  const bonusAddr = (c) => c.bonuses.map((b) => ({ ...b, addr: bonusSlug(c.slug, b.code) }));
  const addrs = isCampaigns ? slugs.flatMap((s) => [s, ...bonusAddr(campaigns[s]).map((b) => b.addr)]) : slugs;

  const grouped = await fetchAllVisits(shlink, period.since);
  const visitsOf = grouped ? Object.fromEntries(addrs.map((s) => [s, grouped[s] || []])) : {};
  for (let i = 0; !grouped && i < addrs.length; i += 8) {
    const part = addrs.slice(i, i + 8);
    const got = await Promise.all(part.map((s) => fetchVisits(shlink, s, period.since)));
    part.forEach((s, j) => { visitsOf[s] = got[j]; });
  }
  const people = (list) => list.filter((v) => !v.potentialBot).length;
  const landing = slugs.flatMap((s) => visitsOf[s]);

  if (!isCampaigns) {
    const bySlug = Object.fromEntries(slugs.map((s) => [s, people(visitsOf[s])]));
    const countriesBySlug = Object.fromEntries(slugs.map((s) => [s, countryCounts(visitsOf[s])]));
    return [200, { ...aggregateVisits({ landing, bonuses: [], days: period.days }), bySlug, countriesBySlug, from: period.since.toISOString() }];
  }
  // the same prize in several campaigns is one row: grouped by its name
  const prizes = {};
  for (const s of slugs) for (const b of bonusAddr(campaigns[s])) {
    const p = (prizes[b.label] ||= { label: b.label, code: b.code, visits: [] });
    p.visits.push(...visitsOf[b.addr]);
  }
  const bySlug = Object.fromEntries(slugs.map((s) => [s, {
    landing: people(visitsOf[s]),
    bonus: bonusAddr(campaigns[s]).reduce((n, b) => n + people(visitsOf[b.addr]), 0),
  }]));
  return [200, { ...aggregateVisits({ landing, bonuses: Object.values(prizes), days: period.days }), bySlug, from: period.since.toISOString() }];
}

// ?days=7|30|90 (default 30) -> start of the first day, UTC
function statsPeriod(req) {
  const asked = Number(new URL(req.url, 'http://x').searchParams.get('days'));
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  const since = new Date(Date.now() - (days - 1) * 86400000);
  since.setUTCHours(0, 0, 0, 0);
  return { days, since };
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');

    if (pathname === '/healthz') return send(res, 200, { ok: true });
    if (pathname === '/') { res.writeHead(302, { Location: '/admin' }); return res.end(); }

    const stat = STATIC[pathname];
    if (stat && req.method === 'GET') {
      if (stat[2] && !authed(req)) return unauthorized(res);
      return send(res, 200, fs.readFileSync(path.join(PUB, stat[0])), stat[1]);
    }

    let m = pathname.match(/^\/c\/([a-z0-9-]+)\/?$/);
    if (m && req.method === 'GET') {
      const c = campaigns[m[1]];
      if (!c || !c.active) return send(res, 404, 'Акция не найдена или завершена', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(path.join(PUB, 'landing.html')), 'text/html; charset=utf-8');
    }

    // one link serves every language version of the campaign: the visitor's browser language picks it
    m = pathname.match(/^\/api\/public\/([a-z0-9-]+)$/);
    if (m && req.method === 'GET') {
      const linked = campaigns[m[1]];
      if (!linked || !linked.active) return send(res, 404, { error: 'not found' });
      const c = pickVersion(linked, versionsOf(linked), req.headers['accept-language'], new URL(req.url, 'http://x').searchParams.get('lang'));
      const { shortUrl, project, utmSource, utmMedium, utmCampaign, grafikaId, ...rest } = c;
      const live = new Set(versionsOf(linked).filter((v) => v.active).map((v) => v.lang || 'ru'));
      // the offer is over: the look and the texts stay, the chest and its prizes go
      if (offerEnded(c)) {
        return send(res, 200, {
          ended: true, slug: c.slug, lang: c.lang, title: c.title, endsAt: c.endsAt, background: c.background, projectName: projects[project]?.name || '',
          ...themeOf(c, projects[project]), langs: Object.keys(LANG_DEFAULTS).filter((l) => live.has(l)),
        });
      }
      return send(res, 200, {
        ...rest,
        ...themeOf(c, projects[project]),
        projectName: projects[project]?.name || '', // the issuer of the gift, shown in the page header
        langs: Object.keys(LANG_DEFAULTS).filter((l) => live.has(l)), // for the language switch on the page
        // the bonus click goes through Shlink so it is counted; direct URL only when Shlink is off
        bonuses: c.bonuses.map(({ url: u, target: t, shortUrl: s, utmContent, ...b }) => ({ ...b, go: s || t || u })),
      });
    }

    // "Claim bonus" pressed: marks the draw of this recipient (the landing sends it as a beacon before leaving)
    m = pathname.match(/^\/api\/public\/([a-z0-9-]+)\/claim$/);
    if (m && req.method === 'POST') {
      const c = campaigns[m[1]];
      if (c && offerEnded(c)) return send(res, 410, { error: 'ended' });
      const who = c && recipientOf(req);
      if (who) draws.claim(`${groupOf(c)}:${who}`);
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }

    // The chest is drawn here, not in the browser, and the prize is kept for the recipient:
    // the mailing's r parameter when present, otherwise a cookie, so a reload never re-rolls.
    m = pathname.match(/^\/api\/public\/([a-z0-9-]+)\/open$/);
    if (m && req.method === 'POST') {
      const c = campaigns[m[1]];
      if (!c || !c.active) return send(res, 404, { error: 'not found' });
      if (offerEnded(c)) return send(res, 410, { error: 'ended' });
      let who = recipientOf(req);
      if (!who) {
        const id = crypto.randomUUID();
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        res.setHeader('Set-Cookie', `lb=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`);
        who = `c:${id}`;
      }
      // keyed by the campaign, not its language version: switching the language must not re-roll the prize
      const key = `${groupOf(c)}:${who}`;
      let index = c.bonuses.findIndex((b) => b.code === draws.get(key));
      if (index < 0) { // first open, or the prize was removed from the campaign since
        index = drawPrize(c.bonuses);
        draws.set(key, c.bonuses[index].code);
      }
      return send(res, 200, { index });
    }

    // live preview of bonus links while the campaign form is being edited
    if (pathname === '/api/preview' && req.method === 'POST') {
      if (!authed(req)) return unauthorized(res);
      const b = await readJson(req, 100_000);
      const tpl = projects[b.project]?.template;
      const utm = { utm_source: b.utmSource, utm_medium: b.utmMedium, utm_campaign: b.utmCampaign };
      const codes = Array.isArray(b.codes) ? b.codes.slice(0, 12) : [];
      return send(res, 200, { targets: codes.map((c) => (tpl && /^[A-Za-z0-9_]{1,30}$/.test(c) ? buildUrl(tpl, c, utm) : '')) });
    }

    if (pathname === '/api/analytics' && req.method === 'POST') {
      if (!authed(req)) return unauthorized(res);
      if (!shlink) return send(res, 503, { errors: ['Shlink не подключён: статистики нет'] });
      const [status, body] = await analytics(await readJson(req, 200_000), statsPeriod(req));
      return send(res, status, body);
    }

    m = pathname.match(/^\/api\/links\/([^/]+)\/stats$/);
    if (m && req.method === 'GET') {
      if (!authed(req)) return unauthorized(res);
      const l = links[decodeURIComponent(m[1])];
      if (!l) return send(res, 404, { errors: ['Ссылка не найдена'] });
      if (!shlink) return send(res, 503, { errors: ['Shlink не подключён: статистики нет'] });
      const { days, since } = statsPeriod(req);
      return send(res, 200, aggregateVisits({ landing: await fetchVisits(shlink, l.slug, since), bonuses: [], days }));
    }

    m = pathname.match(/^\/api\/campaigns\/([^/]+)\/stats$/);
    if (m && req.method === 'GET') {
      if (!authed(req)) return unauthorized(res);
      const c = campaigns[decodeURIComponent(m[1])];
      if (!c) return send(res, 404, { errors: ['Кампания не найдена'] });
      if (!shlink) return send(res, 503, { errors: ['Shlink не подключён: статистики нет'] });
      const { days, since } = statsPeriod(req);
      const [landing, ...bonusVisits] = await Promise.all([
        fetchVisits(shlink, c.slug, since),
        ...c.bonuses.map((b) => fetchVisits(shlink, bonusSlug(c.slug, b.code), since)),
      ]);
      return send(res, 200, aggregateVisits({
        landing, days, bonuses: c.bonuses.map((b, i) => ({ code: b.code, label: b.label, visits: bonusVisits[i] })),
      }));
    }

    // VivaSend webhooks: public URL, trusted only through the HMAC signature made with our API key
    if (pathname === '/api/vivasend/webhook' && req.method === 'POST') {
      const raw = await readRaw(req, 1_000_000);
      if (!verifyVivaSignature(VIVASEND_API_KEY, req.headers['x-viva-timestamp'], raw, req.headers['x-viva-signature'])) {
        return send(res, 401, { error: 'bad signature' });
      }
      const eventId = req.headers['x-viva-event-id'];
      if (eventId && webhookSeen.includes(eventId)) return send(res, 200, { ok: true, duplicate: true });
      let data;
      try { data = JSON.parse(raw); } catch { return send(res, 400, { error: 'bad json' }); }
      data = data.data ?? data;
      const vid = data.id ?? data.campaign_id;
      const record = mailings[data.metadata?.mailing] || Object.values(mailings).find((x) => x.vivasendId != null && String(x.vivasendId) === String(vid));
      if (record && String(req.headers['x-viva-event'] || '').startsWith('campaign')) {
        applyVivaStatus(record, data);
        persist('mailings.json', mailings);
      }
      if (eventId) {
        webhookSeen.push(eventId);
        if (webhookSeen.length > 5000) webhookSeen.splice(0, webhookSeen.length - 5000);
        persist('webhook-events.json', { ids: webhookSeen });
      }
      return send(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/datasets') || pathname.startsWith('/api/segments')) {
      if (!authed(req)) return unauthorized(res);
      if (pathname === '/api/datasets' && req.method === 'GET') {
        return send(res, 200, Object.values(datasets).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)));
      }
      // the CSV comes as the raw request body; personal columns are dropped while it is encoded
      if (pathname === '/api/datasets' && req.method === 'POST') {
        const name = String(new URL(req.url, 'http://x').searchParams.get('name') || '').trim().slice(0, 80) || 'База';
        let ds;
        try { ds = encodeDataset(await readRaw(req, 400_000_000)); } catch (e) { return send(res, e.status || 422, { errors: [e.message] }); }
        if (!ds.rows) return send(res, 422, { errors: ['В файле нет строк с данными'] });
        const id = crypto.randomUUID();
        fs.writeFileSync(dsFile(id), zlib.gzipSync(JSON.stringify({
          rows: ds.rows, columns: ds.columns.map((c) => ({ name: c.name, type: c.type, dict: c.dict, codes: Array.from(c.codes) })),
        })));
        datasets[id] = { id, name, uploadedAt: new Date().toISOString(), rows: ds.rows, columns: describeColumns(ds) };
        persist('datasets.json', datasets);
        dsCache.set(id, ds);
        // ready-made segments: every project split by the countries we mail to; finer splits are made by hand
        const now = new Date().toISOString();
        const auto = projectCountryPairs(ds);
        for (const { project, country } of auto) {
          const sid = crypto.randomUUID();
          segments[sid] = { id: sid, name: `${project} · ${country}`, datasetId: id, auto: true, createdAt: now,
            rules: [{ column: 'Проект', op: 'eq', value: project }, { column: COUNTRY_COLUMN, op: 'eq', value: country }] };
        }
        persist('segments.json', segments);
        return send(res, 200, { ...datasets[id], autoSegments: auto.length });
      }
      const md = pathname.match(/^\/api\/datasets\/([\w-]+)$/);
      if (md && req.method === 'DELETE') {
        if (!datasets[md[1]]) return send(res, 404, { errors: ['База не найдена'] });
        // a base takes its segments with it (the admin confirms with their count first)
        for (const s of Object.values(segments)) if (s.datasetId === md[1]) delete segments[s.id];
        persist('segments.json', segments);
        delete datasets[md[1]];
        dsCache.delete(md[1]);
        fs.rmSync(dsFile(md[1]), { force: true });
        persist('datasets.json', datasets);
        return send(res, 200, { ok: true });
      }

      if (pathname === '/api/segments' && req.method === 'GET') {
        for (const s of Object.values(segments)) segmentRowsCount(s);
        return send(res, 200, Object.values(segments)
          .sort((a, b) => a.name.localeCompare(b.name)));
      }
      if (pathname === '/api/segments/preview' && req.method === 'POST') {
        const b = await readJson(req, 1_000_000);
        try {
          const ds = loadDataset(b.datasetId);
          return send(res, 200, segmentSummary(ds, matchRows(ds, b.rules)));
        } catch (e) { return send(res, e.status || 422, { errors: [e.message] }); }
      }
      // one segment per value of a column (e.g. per project), up to 60 values
      if (pathname === '/api/segments/split' && req.method === 'POST') {
        const b = await readJson(req, 100_000);
        const meta = datasets[b.datasetId];
        const col = meta?.columns.find((c) => c.name === b.column);
        if (!col?.values) return send(res, 422, { errors: ['Разбить можно по текстовой колонке, где не больше 60 разных значений'] });
        const base = Array.isArray(b.rules) ? b.rules : [];
        const created = col.values.map(([value]) => {
          const id = crypto.randomUUID();
          segments[id] = { id, name: `${b.prefix ? `${String(b.prefix).slice(0, 40)} · ` : ''}${value}`, datasetId: b.datasetId,
            rules: [...base, { column: col.name, op: 'eq', value }], createdAt: new Date().toISOString() };
          return segments[id].name;
        });
        persist('segments.json', segments);
        return send(res, 200, { created });
      }
      const ms = pathname.match(/^\/api\/segments\/([\w-]+)$/);
      if (ms && req.method === 'PUT') {
        const b = await readJson(req, 1_000_000);
        const name = String(b.name || '').trim().slice(0, 80);
        if (!name) return send(res, 422, { errors: ['Введите название сегмента'] });
        if (!datasets[b.datasetId]) return send(res, 422, { errors: ['Выберите базу'] });
        const rules = Array.isArray(b.rules) ? b.rules.map((r) => ({ column: String(r.column), op: String(r.op), value: r.value })) : [];
        try { matchRows(loadDataset(b.datasetId), rules); } catch (e) { return send(res, 422, { errors: [e.message] }); }
        segments[ms[1]] = { id: ms[1], name, datasetId: b.datasetId, rules, createdAt: segments[ms[1]]?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
        persist('segments.json', segments);
        return send(res, 200, { ...segments[ms[1]], count: segmentRowsCount(segments[ms[1]]) });
      }
      if (ms && req.method === 'DELETE') {
        delete segments[ms[1]];
        persist('segments.json', segments);
        return send(res, 200, { ok: true });
      }
    }

    if (pathname.startsWith('/api/mailings') || pathname === '/api/stoplist') {
      if (!authed(req)) return unauthorized(res);
      const byNewest = () => Object.values(mailings).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (pathname === '/api/mailings' && req.method === 'GET') return send(res, 200, { vivasend: !!VIVASEND_API_KEY, mailings: byNewest() });
      if (pathname === '/api/mailings/preview' && req.method === 'POST') {
        const { errors, report, planned } = planWave(await readJson(req, 40_000_000));
        return send(res, 200, { errors, report, bases: publicPlan(planned) });
      }
      if (pathname === '/api/mailings' && req.method === 'POST') {
        const [status, body] = await createWave(await readJson(req, 40_000_000));
        return send(res, status, body);
      }
      if (pathname === '/api/mailings/refresh' && req.method === 'POST') {
        if (!VIVASEND_API_KEY) return send(res, 503, { errors: ['На сервере не задан VIVASEND_API_KEY'] });
        await refreshMailings();
        return send(res, 200, { vivasend: true, mailings: byNewest() });
      }
      const mc = pathname.match(/^\/api\/mailings\/([\w-]+)\/cancel$/);
      if (mc && req.method === 'POST') {
        const m = mailings[mc[1]];
        if (!m) return send(res, 404, { errors: ['Рассылка не найдена'] });
        if (!m.vivasendId) return send(res, 409, { errors: ['Рассылка не была создана в VivaSend'] });
        try {
          const out = await vivasend('POST', `/api/v1/campaigns/${encodeURIComponent(m.vivasendId)}/cancel`);
          applyVivaStatus(m, { ...out, status: out.status || 'cancelled' });
        } catch (e) {
          return send(res, 502, { errors: [e.message] });
        }
        persist('mailings.json', mailings);
        return send(res, 200, m);
      }
      if (pathname === '/api/stoplist' && req.method === 'GET') return send(res, 200, { count: stoplist.size });
      if (pathname === '/api/stoplist' && req.method === 'PUT') {
        const b = await readJson(req, 20_000_000);
        const phones = String(b.text || '').split(/[\s,;]+/).map((s) => s.replace(/\D/g, '')).filter((p) => p.length >= 10);
        if (b.mode === 'replace') stoplist.clear();
        for (const p of phones) stoplist.add(p);
        persist('stoplist.json', { phones: [...stoplist] });
        return send(res, 200, { count: stoplist.size, added: phones.length });
      }
    }

    if (pathname.startsWith('/api/templates')) {
      if (!authed(req)) return unauthorized(res);
      if (pathname === '/api/templates' && req.method === 'GET') {
        return send(res, 200, Object.values(templates).sort((a, b) => a.name.localeCompare(b.name)));
      }
      m = pathname.match(/^\/api\/templates\/([\w-]+)$/);
      if (m && req.method === 'PUT') {
        const { template, errors } = validateTemplate(await readJson(req, 2_000_000), m[1]);
        if (errors.length) return send(res, 422, { errors });
        templates[m[1]] = template;
        persist('templates.json', templates);
        return send(res, 200, template);
      }
      if (m && req.method === 'DELETE') {
        delete templates[m[1]];
        persist('templates.json', templates);
        return send(res, 200, { ok: true });
      }
    }

    if (pathname.startsWith('/api/projects')) {
      if (!authed(req)) return unauthorized(res);
      if (pathname === '/api/projects' && req.method === 'GET') {
        const used = (id) => Object.values(campaigns).filter((c) => c.project === id).length;
        return send(res, 200, Object.values(projects).map((p) => ({ ...p, campaigns: used(p.id) })));
      }
      m = pathname.match(/^\/api\/projects\/([^/]+)$/);
      const id = m && decodeURIComponent(m[1]);
      if (m && req.method === 'PUT') {
        const [status, body] = await saveProject(id, await readJson(req));
        return send(res, status, body);
      }
      if (m && req.method === 'DELETE') {
        const users = [...Object.values(campaigns), ...Object.values(links)].filter((c) => c.project === id).map((c) => c.slug);
        if (users.length) return send(res, 409, { errors: [`Проект используется в кампаниях или ссылках: ${users.join(', ')}`] });
        delete projects[id];
        persist('projects.json', projects);
        return send(res, 200, { ok: true });
      }
    }

    if (pathname.startsWith('/api/links')) {
      if (!authed(req)) return unauthorized(res);
      if (pathname === '/api/links' && req.method === 'GET') {
        const counts = visitCounts();
        return send(res, 200, Object.values(links).map((l) => ({ ...l, visits: counts.get(l.slug) ?? null })));
      }
      if (pathname === '/api/links/bulk' && req.method === 'POST') {
        const [status, body] = await createLinksForProjects(await readJson(req, 100_000));
        return send(res, status, body);
      }
      m = pathname.match(/^\/api\/links\/([^/]*)$/); // empty slug on PUT = generate one
      if (m && req.method === 'PUT') {
        const [status, body] = await saveLink(decodeURIComponent(m[1]), await readJson(req, 10_000));
        return send(res, status, body);
      }
      // like campaigns: the Shlink link stays (it keeps redirecting and keeps its visit history)
      if (m && req.method === 'DELETE') {
        delete links[decodeURIComponent(m[1])];
        persist('links.json', links);
        return send(res, 200, { ok: true });
      }
    }

    if (pathname.startsWith('/api/chest-campaigns/')) {
      if (!authed(req)) return unauthorized(res);
      m = pathname.match(/^\/api\/chest-campaigns\/([a-z0-9-]+)$/);
      if (m && req.method === 'PUT') {
        const [status, body] = await saveChestCampaign(m[1], await readJson(req));
        return send(res, status, body);
      }
      m = pathname.match(/^\/api\/chest-campaigns\/([a-z0-9-]+)\/opens$/);
      if (m && req.method === 'GET') {
        // lead versions of this chest campaign: their group is "<slug>-<project>"
        const leads = Object.values(campaigns).filter((c) => c.grafikaId && c.slug === groupOf(c) && c.slug === `${m[1]}-${c.project}`);
        const { days, since } = statsPeriod(req);
        const groups = Object.fromEntries(leads.map((c) => [c.slug, c]));
        return send(res, 200, { ...chestOpens(draws.stats(Object.keys(groups), since.toISOString()), groups, days), from: since.toISOString() });
      }
    }

    if (pathname.startsWith('/api/campaigns')) {
      if (!authed(req)) return unauthorized(res);
      // campaigns made in Графика change only there: the admin would be overwritten by the next save
      const own = pathname.match(/^\/api\/campaigns\/([^/]+)/);
      if (own && req.method !== 'GET' && campaigns[decodeURIComponent(own[1])]?.grafikaId) {
        return send(res, 409, { errors: ['Кампания сделана в Графике: меняйте её там'] });
      }
      if (pathname === '/api/campaigns' && req.method === 'GET') {
        const counts = visitCounts();
        return send(res, 200, Object.values(campaigns).map((c) => withStats(c, counts)));
      }
      const tr = pathname.match(/^\/api\/campaigns\/([^/]+)\/translations$/);
      if (tr && req.method === 'POST') {
        const [status, body] = await createLanguageCopies(decodeURIComponent(tr[1]), (await readJson(req, 10_000)).langs);
        return send(res, status, body);
      }
      const at = pathname.match(/^\/api\/campaigns\/([^/]+)\/text-template$/);
      if (at && req.method === 'POST') {
        const { id, keepOwn } = await readJson(req, 10_000);
        const [status, body] = await applyTextTemplate(decodeURIComponent(at[1]), id, !!keepOwn);
        return send(res, status, body);
      }
      if (pathname === '/api/campaigns/for-projects' && req.method === 'POST') {
        const [status, body] = await createForProjects(await readJson(req, 100_000));
        return send(res, status, body);
      }
      m = pathname.match(/^\/api\/campaigns\/([^/]+)$/);
      if (m && req.method === 'PUT') {
        const [status, body] = await saveCampaign(decodeURIComponent(m[1]), await readJson(req));
        return send(res, status, body);
      }
      // Shlink links are kept on delete so the visit history stays
      if (m && req.method === 'DELETE') {
        delete campaigns[decodeURIComponent(m[1])];
        persist();
        return send(res, 200, { ok: true });
      }
    }

    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { errors: [e.status ? e.message : 'Внутренняя ошибка'] });
  }
});

// The mailing's r parameter when present, otherwise the landing cookie; null — neither (a first visit)
function recipientOf(req) {
  const r = new URL(req.url, 'http://x').searchParams.get('r');
  if (r && /^[\w.-]{1,128}$/.test(r)) return `r:${r}`;
  const id = (req.headers.cookie || '').match(/(?:^|;\s*)lb=([\w-]{36})/)?.[1];
  return id ? `c:${id}` : null;
}

function unauthorized(res) {
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="admin", charset="UTF-8"' });
  res.end();
}

server.listen(PORT, () => console.log(`Админка: http://localhost:${PORT}/admin`));
