'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  LANG_DEFAULTS, languageCopy, drawPrize, validateCampaign, validateProject, buildUrl, aggregateVisits, fetchVisits, bonusSlug, usedSlugs, upsertShortUrl, visitCount,
} = require('./lib');

const {
  PORT = 3000,
  ADMIN_USER = 'admin',
  ADMIN_PASS,
  SHLINK_URL,
  SHLINK_API_KEY,
  LANDING_BASE = `http://localhost:${PORT}`,
  DATA_DIR = path.join(__dirname, 'data'),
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
// shortcut: one JSON map "campaign:recipient" -> prize code, rewritten on every new draw; move to a DB past ~100k opens
const draws = load('draws.json');
function persist(name = 'campaigns.json', data = campaigns) {
  const f = path.join(DATA_DIR, name);
  fs.writeFileSync(f + '.tmp', JSON.stringify(data));
  fs.renameSync(f + '.tmp', f);
}

const expected = crypto.createHash('sha256').update(`${ADMIN_USER}:${ADMIN_PASS}`).digest();
function authed(req) {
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
const CSP = "default-src 'self'; img-src 'self' data: https: http:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'";

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJson(req, limit = 12_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
      catch { reject(Object.assign(new Error('Некорректный JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function withStats(c) {
  const stat = (s) => (shlink ? visitCount(shlink, s) : null);
  const [visits, ...bonusVisits] = await Promise.all([stat(c.slug), ...c.bonuses.map((b) => stat(bonusSlug(c.slug, b.code)))]);
  return { ...c, visits, bonuses: c.bonuses.map((b, i) => ({ ...b, visits: bonusVisits[i] })) };
}

async function saveCampaign(slug, body) {
  const { campaign, errors } = validateCampaign(body, slug, projects);
  const taken = new Set(Object.values(campaigns).filter((c) => c.slug !== slug).flatMap(usedSlugs));
  const clash = usedSlugs(campaign).filter((s) => taken.has(s));
  if (clash.length) errors.push(`Адреса уже заняты другой кампанией: ${clash.join(', ')}`);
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

// A changed template must reach Shlink, so links already sent in SMS lead to the new address.
async function saveProject(id, body) {
  const { project, errors } = validateProject(body, id);
  if (errors.length) return [422, { errors }];
  projects[id] = project;
  persist('projects.json', projects);
  const resynced = [];
  const failed = [];
  for (const c of Object.values(campaigns).filter((x) => x.project === id)) {
    const [status, out] = await saveCampaign(c.slug, c);
    (status === 200 ? resynced : failed).push(status === 200 ? c.slug : `${c.slug}: ${out.errors.join('; ')}`);
  }
  return [failed.length ? 207 : 200, { project, resynced, failed }];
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

    m = pathname.match(/^\/api\/public\/([a-z0-9-]+)$/);
    if (m && req.method === 'GET') {
      const c = campaigns[m[1]];
      if (!c || !c.active) return send(res, 404, { error: 'not found' });
      const { shortUrl, project, utmSource, utmMedium, utmCampaign, ...rest } = c;
      return send(res, 200, {
        ...rest,
        // the bonus click goes through Shlink so it is counted; direct URL only when Shlink is off
        bonuses: c.bonuses.map(({ url: u, target: t, shortUrl: s, ...b }) => ({ ...b, go: s || t || u })),
      });
    }

    // The chest is drawn here, not in the browser, and the prize is kept for the recipient:
    // the mailing's r parameter when present, otherwise a cookie, so a reload never re-rolls.
    m = pathname.match(/^\/api\/public\/([a-z0-9-]+)\/open$/);
    if (m && req.method === 'POST') {
      const c = campaigns[m[1]];
      if (!c || !c.active) return send(res, 404, { error: 'not found' });
      const r = new URL(req.url, 'http://x').searchParams.get('r');
      let who = r && /^[\w.-]{1,128}$/.test(r) ? `r:${r}` : null;
      if (!who) {
        let id = (req.headers.cookie || '').match(/(?:^|;\s*)lb=([\w-]{36})/)?.[1];
        if (!id) {
          id = crypto.randomUUID();
          const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
          res.setHeader('Set-Cookie', `lb=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`);
        }
        who = `c:${id}`;
      }
      const key = `${c.slug}:${who}`;
      let index = c.bonuses.findIndex((b) => b.code === draws[key]);
      if (index < 0) { // first open, or the prize was removed from the campaign since
        index = drawPrize(c.bonuses);
        draws[key] = c.bonuses[index].code;
        persist('draws.json', draws);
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

    m = pathname.match(/^\/api\/campaigns\/([^/]+)\/stats$/);
    if (m && req.method === 'GET') {
      if (!authed(req)) return unauthorized(res);
      const c = campaigns[decodeURIComponent(m[1])];
      if (!c) return send(res, 404, { errors: ['Кампания не найдена'] });
      if (!shlink) return send(res, 503, { errors: ['Shlink не подключён: статистики нет'] });
      const days = [7, 30, 90].includes(Number(new URL(req.url, 'http://x').searchParams.get('days')))
        ? Number(new URL(req.url, 'http://x').searchParams.get('days')) : 30;
      const since = new Date(Date.now() - (days - 1) * 86400000);
      since.setUTCHours(0, 0, 0, 0);
      const [landing, ...bonusVisits] = await Promise.all([
        fetchVisits(shlink, c.slug, since),
        ...c.bonuses.map((b) => fetchVisits(shlink, bonusSlug(c.slug, b.code), since)),
      ]);
      return send(res, 200, aggregateVisits({
        landing, days, bonuses: c.bonuses.map((b, i) => ({ code: b.code, label: b.label, visits: bonusVisits[i] })),
      }));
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
        const users = Object.values(campaigns).filter((c) => c.project === id).map((c) => c.slug);
        if (users.length) return send(res, 409, { errors: [`Проект используется в кампаниях: ${users.join(', ')}`] });
        delete projects[id];
        persist('projects.json', projects);
        return send(res, 200, { ok: true });
      }
    }

    if (pathname.startsWith('/api/campaigns')) {
      if (!authed(req)) return unauthorized(res);
      if (pathname === '/api/campaigns' && req.method === 'GET') {
        return send(res, 200, await Promise.all(Object.values(campaigns).map(withStats)));
      }
      const tr = pathname.match(/^\/api\/campaigns\/([^/]+)\/translations$/);
      if (tr && req.method === 'POST') {
        const [status, body] = await createLanguageCopies(decodeURIComponent(tr[1]), (await readJson(req, 10_000)).langs);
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

function unauthorized(res) {
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="admin", charset="UTF-8"' });
  res.end();
}

server.listen(PORT, () => console.log(`Админка: http://localhost:${PORT}/admin`));
