'use strict';
// node test.js
const test = require('node:test');
const assert = require('node:assert');
const {
  countryCounts, serviceAllowed, grafikaLinkOf, slugOfVisit, validateLink, validateCampaign, validateProject, buildUrl, aggregateVisits, osOf, bonusSlug, languageCopy, drawPrize,
  phoneCountry, buildBases, smsParts, verifyVivaSignature, laterStatus,
  encodeDataset, describeColumns, matchRows, cell, projectCountryPairs, pickVersion, validateTemplate, themeOf,
} = require('./lib');

test('templates: text and bonus templates validated, unknown fields dropped', () => {
  const t = validateTemplate({ kind: 'text', name: 'Фриспины RU', lang: 'de', title: 'Hol dir', evil: '<x>' }, 'a1');
  assert.deepStrictEqual(t.errors, []);
  assert.deepStrictEqual(Object.keys(t.template.langs), ['de']); // old one-language shape converted
  assert.strictEqual(t.template.langs.de.title, 'Hol dir');
  assert.strictEqual(t.template.evil, undefined);
  const multi = validateTemplate({ kind: 'text', name: 'Все', langs: { ru: { title: 'Привет' }, en: { title: 'Hi' }, pt: {}, xx: { title: 'x' } } }, 'm1');
  assert.deepStrictEqual(Object.keys(multi.template.langs), ['ru', 'en']);
  assert.strictEqual(validateTemplate({ kind: 'text', name: 'Пусто', langs: {} }, 'e1').errors.length, 1);
  const b = validateTemplate({ kind: 'bonus', name: '25 FS', code: 'GIFT25', label: '25 фриспинов', weight: '3' }, 'b1');
  assert.deepStrictEqual(b.errors, []);
  assert.strictEqual(b.template.weight, 3);
  const bad = validateTemplate({ kind: 'bonus', name: '', code: 'bad code', label: '', weight: 0, color: 'red', image: 'javascript:x' }, '../x');
  assert.strictEqual(bad.errors.length, 7);
});

test('theme: own campaign colours win, standard ones give way to the project, else standard', () => {
  const p = { accent: '#ff0000', bg: '#001100', logo: 'https://x/logo.png' };
  assert.deepStrictEqual(themeOf({ accent: '#8b5cf6', bg: '#0d0b1a', logo: '' }, p), { accent: '#ff0000', bg: '#001100', logo: 'https://x/logo.png' });
  assert.deepStrictEqual(themeOf({ accent: '#123456', bg: '#0d0b1a', logo: 'own' }, p), { accent: '#123456', bg: '#001100', logo: 'own' });
  assert.deepStrictEqual(themeOf({ accent: '#8b5cf6', bg: '#0d0b1a' }, undefined), { accent: '#8b5cf6', bg: '#0d0b1a', logo: '' });
  assert.deepStrictEqual(themeOf({}, { accent: '', bg: '', logo: '' }), { accent: '#8b5cf6', bg: '#0d0b1a', logo: '' });
  const bad = validateProject({ name: 'X', template: 'https://x/?c={code}', accent: 'red', logo: 'javascript:x' }, 'x');
  assert.strictEqual(bad.errors.length, 2);
  assert.deepStrictEqual(validateProject({ name: 'X', template: 'https://x/?c={code}' }, 'x').project, { id: 'x', name: 'X', template: 'https://x/?c={code}', accent: '', bg: '', logo: '' });
});

test('draws: SQLite store imports the old draws.json once, keeps prizes across reopen', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { openDraws } = require('./draws');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draws-'));
  const db = path.join(dir, 'draws.sqlite');
  const json = path.join(dir, 'draws.json');
  fs.writeFileSync(json, JSON.stringify({ 'a:r:1': 'GIFT11', 'a:c:x': 'FS50' }));
  let d = openDraws(db, json);
  assert.strictEqual(d.get('a:r:1'), 'GIFT11');
  assert.strictEqual(d.get('nope'), undefined);
  d.set('a:r:1', 'CASH5'); // prize removed from the campaign -> redrawn
  d.set('b:r:2', 'GIFT11');
  d.close();
  assert.ok(!fs.existsSync(json) && fs.existsSync(`${json}.migrated`));
  d = openDraws(db, json);
  assert.deepStrictEqual([d.get('a:r:1'), d.get('a:c:x'), d.get('b:r:2')], ['CASH5', 'FS50', 'GIFT11']);
  d.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('landing: version by browser language, ?lang= first, then RU, then EN, then the linked one', () => {
  const v = (lang, active = true) => ({ slug: `x-${lang}`, lang, active });
  const all = [v('ru'), v('en'), v('de'), v('pt', false)];
  const pick = (al, forced) => pickVersion(all[0], all, al, forced).slug;
  assert.strictEqual(pick('de-AT,de;q=0.9,en;q=0.8'), 'x-de');
  assert.strictEqual(pick('pl-PL,pl;q=0.9,ru;q=0.8'), 'x-ru');
  assert.strictEqual(pick('pl-PL,pl;q=0.9,en;q=0.8'), 'x-en');
  assert.strictEqual(pick('en;q=0.3, de;q=0.7'), 'x-de');
  assert.strictEqual(pick('lv,lt'), 'x-ru'); // no version for the browser: Russian
  assert.strictEqual(pick('pt-BR'), 'x-ru'); // pt version is off
  assert.strictEqual(pick('de', 'ru'), 'x-ru');
  assert.strictEqual(pick(''), 'x-ru');
  assert.strictEqual(pickVersion(all[1], [all[1], all[2]], 'fr').slug, 'x-en'); // no RU version: EN
  assert.strictEqual(pickVersion(all[2], [all[2]], 'fr').slug, 'x-de');
});

const SAMPLE = '﻿"Проект";"E-mail";"Телефон";"Имя";"Сумма депозитов";"Регистрация";"Сегмент";"Отключен"\n'
  + '"Rox";"a@x.io";"79000000001";"Ann";"1500,5";"2026-11-30 10:00";"VIP СЕГМЕНТ";"Нет"\n'
  + '"Rox";"b@x.io";"79000000002";"Bob";"0";"2025-01-15 08:30";"";"Да"\n'
  + '"Jet";"c@x.io";"4915100000003";"Cid";"250";"2026-12-05 23:59";"Segment C";"Нет"\n'
  + '"Jet";"d@x.io";"48500000004";"Dan";"-";"-";"VIP СЕГМЕНТ";"Нет"\n';

test('segments: dataset encoding drops personal columns and guesses types', () => {
  const ds = encodeDataset(SAMPLE);
  assert.strictEqual(ds.rows, 4);
  assert.deepStrictEqual(ds.columns.map((c) => c.name), ['Проект', 'Телефон', 'Сумма депозитов', 'Регистрация', 'Сегмент', 'Отключен', 'Страна по номеру']);
  assert.deepStrictEqual([0, 1, 2, 3].map((r) => cell(ds, 'Страна по номеру', r)), ['RU', 'RU', 'DE', 'PL']);
  const t = Object.fromEntries(describeColumns(ds).map((c) => [c.name, c]));
  assert.deepStrictEqual([t['Проект'].type, t['Сумма депозитов'].type, t['Регистрация'].type, t['Телефон'].type], ['text', 'number', 'date', 'number']);
  assert.deepStrictEqual(t['Проект'].values, [['Rox', 2], ['Jet', 2]]);
  assert.deepStrictEqual([t['Сумма депозитов'].min, t['Сумма депозитов'].max, t['Сумма депозитов'].filled], [0, 1500.5, 3]);
  assert.strictEqual(cell(ds, 'Телефон', 2), '4915100000003');
});

test('segments: project × country pairs for automatic segments, mailed countries only', () => {
  const ds = encodeDataset(`${SAMPLE}"Jet";"e@x.io";"380500000005";"Eve";"1";"2026-12-01 10:00";"";"Нет"\n"Jet";"f@x.io";"";"Fay";"1";"2026-12-01 10:00";"";"Нет"\n`);
  assert.deepStrictEqual(projectCountryPairs(ds), [
    { project: 'Jet', country: 'DE', count: 1 }, { project: 'Jet', country: 'PL', count: 1 }, { project: 'Rox', country: 'RU', count: 2 },
  ]);
});

test('segments: rules (AND) over text, number and date columns', () => {
  const ds = encodeDataset(SAMPLE);
  const now = Date.parse('2026-12-08T12:00:00Z');
  const m = (...rules) => matchRows(ds, rules, now);
  assert.deepStrictEqual(m({ column: 'Проект', op: 'eq', value: 'Rox' }), [0, 1]);
  assert.deepStrictEqual(m({ column: 'Сегмент', op: 'in', value: ['VIP СЕГМЕНТ', 'Segment C'] }), [0, 2, 3]);
  assert.deepStrictEqual(m({ column: 'Сегмент', op: 'empty' }), [1]);
  assert.deepStrictEqual(m({ column: 'Сумма депозитов', op: 'gt', value: '100' }), [0, 2]);
  assert.deepStrictEqual(m({ column: 'Сумма депозитов', op: 'between', value: ['0', '300'] }), [1, 2]);
  assert.deepStrictEqual(m({ column: 'Регистрация', op: 'lastdays', value: '30' }), [0, 2]);
  assert.deepStrictEqual(m({ column: 'Регистрация', op: 'before', value: '2026-01-01' }), [1]);
  assert.deepStrictEqual(m({ column: 'Проект', op: 'eq', value: 'Jet' }, { column: 'Отключен', op: 'eq', value: 'Нет' }, { column: 'Сумма депозитов', op: 'notempty' }), [2]);
  assert.deepStrictEqual(m(), [0, 1, 2, 3]);
  assert.throws(() => m({ column: 'Регистрация', op: 'gt', value: '1' }), /не подходит/);
  assert.throws(() => m({ column: 'Нет такой', op: 'eq', value: '1' }), /нет в этой базе/);
});

test('mailing: country and landing language by dialling code', () => {
  const lang = (p) => phoneCountry(p)?.lang;
  assert.strictEqual(lang('79001234567'), 'ru');
  assert.strictEqual(lang('77011234567'), null); // Kazakhstan shares +7
  assert.strictEqual(lang('4915112345678'), 'de');
  assert.strictEqual(lang('436641234567'), 'de'); // Austria -> German version
  assert.strictEqual(lang('48501234567'), 'en'); // Poland -> English version
  assert.strictEqual(lang('37120012345'), 'en');
  assert.strictEqual(lang('37060012345'), 'en');
  assert.strictEqual(lang('5511912345678'), 'pt');
  assert.strictEqual(phoneCountry('380501234567').country, 'другая');
  assert.strictEqual(phoneCountry('12345'), null);
});

test('mailing: bases per language version, exclusions, one SMS per number in wave order', () => {
  const v = (slug, lang, active = true) => ({ slug, lang, active });
  const rox = { project: 'rox', versions: [v('rox', 'ru'), v('rox-de', 'de'), v('rox-en', 'en', false)] };
  const jet = { project: 'jet', versions: [v('jet', 'ru')] };
  const rows = [
    ['Jet', '79000000001', 'Нет', ''], // also in Rox below: Rox is first in the wave, so Rox keeps it
    ['Rox', '79000000001', 'Нет', ''],
    ['Rox', '79000000002', 'Да', ''], // disabled
    ['Rox', '79000000003', '', 'gambling_addict'],
    ['Rox', '79000000004', '', ''], // stop-list
    ['Rox', '4915100000005', '', ''],
    ['Rox', '436600000006', '', ''], // Austria -> rox-de
    ['Rox', '48500000007', '', ''], // en version inactive
    ['Rox', '380500000008', '', ''], // country not mailed
    ['Fugu', '79000000009', '', ''], // project not in the wave
    ['Jet', '', '', ''], // no phone
    ['Jet', '+7 (900) 000-00-10', '', ''],
  ];
  const { bases, report } = buildBases(rows, [rox, jet], (c) => c.versions, new Set(['79000000004']));
  const bySlug = Object.fromEntries(bases.map((b) => [b.version.slug, b.phones]));
  assert.deepStrictEqual(bySlug, { rox: ['79000000001'], 'rox-de': ['4915100000005', '436600000006'], jet: ['79000000010'] });
  assert.deepStrictEqual(
    [report.disabled, report.flagged, report.stoplist, report.noVersion, report.otherCountry, report.otherProject, report.noPhone, report.duplicates],
    [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepStrictEqual(report.byCountry, { RU: 2, DE: 1, AT: 1 });
  assert.deepStrictEqual(report.otherProjects, { Fugu: 1 });
});

test('mailing: SMS parts for Latin and Cyrillic', () => {
  assert.deepStrictEqual(smsParts('a'.repeat(160)), { encoding: 'GSM-7', length: 160, parts: 1 });
  assert.strictEqual(smsParts('a'.repeat(161)).parts, 2);
  assert.deepStrictEqual(smsParts('я'.repeat(70)), { encoding: 'UCS-2', length: 70, parts: 1 });
  assert.strictEqual(smsParts('я'.repeat(71)).parts, 2);
  assert.strictEqual(smsParts('я'.repeat(135)).parts, 3);
});

test('mailing: webhook signature and status order', () => {
  const crypto = require('node:crypto');
  const body = '{"id":5,"status":"sent"}';
  const sig = `sha256=${crypto.createHmac('sha256', 'k').update(`1700000000.${body}`).digest('hex')}`;
  assert.ok(verifyVivaSignature('k', '1700000000', body, sig));
  assert.ok(!verifyVivaSignature('k', '1700000001', body, sig));
  assert.ok(!verifyVivaSignature('other', '1700000000', body, sig));
  assert.ok(!verifyVivaSignature('k', '1700000000', body, 'sha256=short'));
  assert.strictEqual(laterStatus('delivered', 'sent'), 'delivered');
  assert.strictEqual(laterStatus('scheduled', 'sent'), 'sent');
});

test('prize draw follows weights; every rnd value maps to a prize', () => {
  const b = [{ weight: 1 }, { weight: 3 }];
  assert.strictEqual(drawPrize(b, () => 0), 0);
  assert.strictEqual(drawPrize(b, () => 0.24), 0);
  assert.strictEqual(drawPrize(b, () => 0.26), 1);
  assert.strictEqual(drawPrize(b, () => 0.999999), 1);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hits = [0, 0];
  for (let i = 0; i < 20000; i++) hits[drawPrize(b, rnd)]++;
  assert.ok(Math.abs(hits[1] / 20000 - 0.75) < 0.02, `share ${hits[1] / 20000}`);
});

test('analytics: bots excluded, daily buckets, conversion, breakdowns', () => {
  const v = (date, country, ua, bot = false) => ({ date, potentialBot: bot, userAgent: ua, visitLocation: country ? { countryCode: 'PL', countryName: country } : null });
  const android = 'Mozilla/5.0 (Linux; Android 14) Mobile';
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
  const s = aggregateVisits({
    days: 3,
    now: new Date('2026-12-07T12:00:00Z'),
    landing: [
      v('2026-12-07T10:00:00+00:00', 'Poland', android),
      v('2026-12-07T11:00:00+00:00', 'Poland', iphone),
      v('2026-12-05T09:00:00+00:00', null, android),
      v('2026-12-06T09:00:00+00:00', 'Poland', 'curl/8', true),
    ],
    bonuses: [
      { code: 'A', label: 'Bonus A', visits: [v('2026-12-07T10:01:00+00:00', 'Poland', android)] },
      { code: 'B', label: 'Bonus B', visits: [v('2026-12-07T10:02:00+00:00', 'Poland', 'bot', true)] },
    ],
  });
  assert.deepStrictEqual(s.totals, { landing: 3, bonus: 1, conversion: 1 / 3, bots: 2 });
  assert.deepStrictEqual(s.daily.map((d) => [d.date, d.landing, d.bonus]),
    [['2026-12-05', 1, 0], ['2026-12-06', 0, 0], ['2026-12-07', 2, 1]]);
  assert.deepStrictEqual(s.countries, [{ code: 'PL', name: 'PL', count: 2 }, { code: '', name: 'Не определена', count: 1 }]);
  assert.deepStrictEqual(s.os, [{ name: 'Android', count: 2 }, { name: 'iOS', count: 1 }]);
  assert.deepStrictEqual(s.bonuses.map((b) => [b.code, b.count]), [['A', 1], ['B', 0]]);
  assert.strictEqual(osOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
});

test('analytics: people by country code per link, unknown as empty key', () => {
  const v = (code, bot = false) => ({ potentialBot: bot, visitLocation: code ? { countryCode: code } : null });
  assert.deepStrictEqual(countryCounts([v('DE'), v('DE'), v('AT'), v(null), v('DE', true), v('Unknown')]), { DE: 2, AT: 1, '': 2 });
});

const UTM = { utm_source: 'tm', utm_medium: 'sms', utm_campaign: 'freespins' };

test('project link: code in query, UTM appended, utm_content = code lower case', () => {
  assert.strictEqual(
    buildUrl('https://a.example.com/vprg/profile/promo?promo-code={code}', 'GIFT11', UTM),
    'https://a.example.com/vprg/profile/promo?promo-code=GIFT11&utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=gift11',
  );
});

test('project link: code in path, extra params kept', () => {
  assert.strictEqual(
    buildUrl('https://b.example.com/whats/promo-code/{code}', 'GIFT11', UTM),
    'https://b.example.com/whats/promo-code/GIFT11?utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=gift11',
  );
  assert.strictEqual(
    buildUrl('https://c.example.com/just/promo?my_account=true&acc_page=acc_my_promo&promo_code={code}', 'GIFT11', UTM),
    'https://c.example.com/just/promo?my_account=true&acc_page=acc_my_promo&promo_code=GIFT11&utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=gift11',
  );
});

test('project template must have {code} and be http(s)', () => {
  assert.deepStrictEqual(validateProject({ name: 'Rox', template: 'https://x.com/?p={code}' }, 'rox').errors, []);
  assert.ok(validateProject({ name: 'Rox', template: 'https://x.com/?p=GIFT11' }, 'rox').errors.length);
  assert.ok(validateProject({ name: 'NoScheme', template: 'x.example.com/?p={code}' }, 'x').errors.length);
});

test('campaign with project builds bonus links; own link overrides', () => {
  const projects = { rox: { template: 'https://rox.example/promo?promo-code={code}' } };
  const c = {
    title: 'T', project: 'rox', utmSource: 'tm', utmMedium: 'sms', utmCampaign: 'freespins',
    bonuses: [{ code: 'GIFT11', label: 'A' }, { code: 'X2', label: 'B', url: 'https://other.example/' }],
  };
  const { campaign, errors } = validateCampaign(c, 'rox-ru', projects);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(campaign.bonuses[0].target,
    'https://rox.example/promo?promo-code=GIFT11&utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=gift11');
  assert.strictEqual(campaign.bonuses[1].target, 'https://other.example/');
  assert.ok(validateCampaign({ ...c, project: 'nope' }, 'rox-ru', projects).errors.some((e) => e.includes('не найден')));
  assert.ok(validateCampaign({ ...c, project: '' }, 'rox-ru', projects).errors.some((e) => e.includes('выберите проект')));
});

const ok = () => ({
  title: 'Весенние бонусы',
  bonuses: [
    { code: 'FS100', label: '100 FS', note: 'в слотах недели', url: 'https://casino.example/?bonus=FS100' },
    { code: 'DEP_50', label: '+50%', url: 'https://casino.example/?bonus=DEP50' },
  ],
});

test('valid campaign passes with defaults', () => {
  const { campaign, errors } = validateCampaign(ok(), 'spring-de');
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(campaign.buttonText, 'Забрать бонус');
  assert.strictEqual(campaign.openText, 'Открыть сундук');
  assert.strictEqual(campaign.bonuses[0].note, 'в слотах недели');
});

test('language: default ru, button texts follow the language, unknown language rejected', () => {
  assert.strictEqual(validateCampaign(ok(), 'spring').campaign.lang, 'ru');
  const de = validateCampaign({ ...ok(), lang: 'de' }, 'spring-de').campaign;
  assert.deepStrictEqual([de.openText, de.buttonText], ['Truhe öffnen', 'Bonus holen']);
  assert.ok(validateCampaign({ ...ok(), lang: 'lv' }, 'spring').errors.some((e) => e.startsWith('Язык')));
});

test('language copy: slug from the group, everything copied, default buttons translated, custom kept', () => {
  const src = { ...validateCampaign({ ...ok(), project: '' }, 'rox-dec').campaign, shortUrl: 'https://x/rox-dec', visits: 5 };
  src.bonuses[0].shortUrl = 'https://x/b';
  const { slug, body } = languageCopy(src, 'en');
  assert.strictEqual(slug, 'rox-dec-en');
  assert.deepStrictEqual([body.lang, body.group, body.openText, body.buttonText], ['en', 'rox-dec', 'Open the chest', 'Claim bonus']);
  assert.strictEqual(body.title, src.title);
  assert.ok(!('shortUrl' in body) && !('visits' in body) && !('shortUrl' in body.bonuses[0]));
  assert.deepStrictEqual(validateCampaign(body, slug).errors, []);
  // copying from a copy keeps one group and one naming scheme
  assert.strictEqual(languageCopy({ ...body, slug }, 'de').slug, 'rox-dec-de');
  assert.strictEqual(languageCopy({ ...src, openText: 'Жми!' }, 'pt').body.openText, 'Жми!');
});

test('old wheel campaigns still validate: unknown fields are dropped', () => {
  const c = { ...ok(), mechanic: 'wheel', theme: 'winter', labelFont: 'heavy', bonuses: ok().bonuses.map((b) => ({ ...b, weight: 3 })) };
  const { campaign, errors } = validateCampaign(c, 'spring-de');
  assert.deepStrictEqual(errors, []);
  assert.ok(!('mechanic' in campaign) && !('theme' in campaign));
  assert.strictEqual(campaign.bonuses[0].weight, 3);
  // saved before weights existed: every prize gets weight 1
  assert.strictEqual(validateCampaign(ok(), 'spring').campaign.bonuses[1].weight, 1);
});

test('bonus slug is lowercase with dashes', () => {
  assert.strictEqual(bonusSlug('spring-de', 'DEP_50'), 'spring-de-dep-50');
});

test('rejects unsafe or broken input', () => {
  const cases = [
    [(c) => { c.bonuses[0].url = 'javascript:alert(1)'; }, 'http://'],
    [(c) => { c.background = 'data:image/svg+xml;base64,PHN2Zz4='; }, 'Фон'],
    [(c) => { c.bonuses[1].code = 'fs100'; }, 'уникальны'],
    [(c) => { c.bonuses.pop(); }, 'от 2 до 6'],
    [(c) => { c.bonuses = Array.from({ length: 7 }, (_, i) => ({ code: `C${i}`, label: 'x', url: 'https://x.example/' })); }, 'от 2 до 6'],
    [(c) => { c.bonuses[0].color = 'red'; }, 'цвет в формате'],
    [(c) => { c.bonuses[0].weight = 0; }, 'вес'],
    [(c) => { c.bonuses[0].weight = 2.5; }, 'вес'],
    [(c) => { c.accent = 'red;}'; }, 'accent'],
  ];
  for (const [mutate, expected] of cases) {
    const c = ok();
    mutate(c);
    const { errors } = validateCampaign(c, 'spring-de');
    assert.ok(errors.some((e) => e.includes(expected)), `expected «${expected}» in ${JSON.stringify(errors)}`);
  }
  assert.ok(validateCampaign(ok(), 'Bad Slug').errors.length);
  assert.ok(validateCampaign(ok(), 'admin').errors.some((e) => e.includes('зарезервирован')));
});

test('analytics: a visit belongs to the address in its visitedUrl', () => {
  assert.strictEqual(slugOfVisit({ visitedUrl: 'http://gotzy.link/tji6ly' }), 'tji6ly');
  assert.strictEqual(slugOfVisit({ visitedUrl: 'https://gotzy.link/rox-fs50?r=1&c=2' }), 'rox-fs50');
  assert.strictEqual(slugOfVisit({ visitedUrl: null }), null);
  assert.strictEqual(slugOfVisit({}), null);
});

test('links: project template + optional code, or an own URL', () => {
  const projects = { rox: { template: 'https://rox.example/?promo={code}' } };
  const p = validateLink({ project: 'rox', code: 'FS50', title: 'Тест' }, 'rox-fs', projects);
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.link.target, 'https://rox.example/?promo=FS50&utm_content=fs50');
  assert.strictEqual(validateLink({ project: 'rox' }, 'rox-main', projects).link.target, 'https://rox.example/?promo=');
  assert.strictEqual(validateLink({ url: 'https://x.example/a' }, 'own').link.target, 'https://x.example/a');
  assert.strictEqual(validateLink({}, 'empty').errors.length, 1);
  assert.strictEqual(validateLink({ url: 'javascript:x', code: 'bad code' }, 'admin').errors.length, 3);
  assert.ok(validateLink({ project: 'nope' }, 'ok-slug', projects).errors[0].includes('не найден'));
  const utm = { utmSource: 'tm', utmMedium: 'sms', utmCampaign: 'freespins' };
  assert.strictEqual(validateLink({ project: 'rox', code: 'GIFT11', ...utm }, 'u1', projects).link.target,
    'https://rox.example/?promo=GIFT11&utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=gift11'); // saved before utm_content existed
  assert.strictEqual(validateLink({ project: 'rox', code: 'GIFT11', ...utm, utmContent: 'tg-post' }, 'u3', projects).link.target,
    'https://rox.example/?promo=GIFT11&utm_source=tm&utm_medium=sms&utm_campaign=freespins&utm_content=tg-post');
  assert.strictEqual(validateLink({ project: 'rox', code: 'GIFT11', utmContent: '' }, 'u4', projects).link.target, 'https://rox.example/?promo=GIFT11');
  assert.strictEqual(validateLink({ url: 'https://x.example/a?z=1', ...utm }, 'u2').link.target,
    'https://x.example/a?z=1&utm_source=tm&utm_medium=sms&utm_campaign=freespins');
});

test('service token: only listed methods, only a long enough token, constant-time compare', () => {
  const token = 'g'.repeat(32);
  const ok = `Bearer ${token}`;
  assert.strictEqual(serviceAllowed('POST', '/api/links/bulk', ok, token), true);
  assert.strictEqual(serviceAllowed('GET', '/api/links', ok, token), true);
  assert.strictEqual(serviceAllowed('DELETE', '/api/links/abc', ok, token), false); // not in the list
  assert.strictEqual(serviceAllowed('GET', '/admin', ok, token), false);
  assert.strictEqual(serviceAllowed('GET', '/api/links', 'Bearer wrong', token), false);
  assert.strictEqual(serviceAllowed('GET', '/api/links', ok, ''), false); // no token in .env = off
  assert.strictEqual(serviceAllowed('GET', '/api/links', 'Bearer short', 'short'), false);
});

test('Графика links: found by campaign and project, so a repeat updates instead of copying', () => {
  const links = { a: { slug: 'a', project: 'jet', grafikaId: '7' }, b: { slug: 'b', project: 'beef', grafikaId: '7' }, c: { slug: 'c', project: 'jet' } };
  assert.strictEqual(grafikaLinkOf(links, '7', 'jet').slug, 'a');
  assert.strictEqual(grafikaLinkOf(links, '8', 'jet'), undefined);
  assert.strictEqual(grafikaLinkOf(links, '', 'jet'), undefined);
});

test('chests from Графика: a landing per project, language versions in its group, lead first', () => {
  const { chestVersions } = require('./lib');
  const body = { grafikaId: 7, projects: ['rox', 'izzi'], langs: { ru: { title: 'Сундук' }, de: { title: 'Truhe' } }, bonuses: [] };
  const { versions, errors } = chestVersions('ny', body);
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(versions.map((v) => [v.slug, v.body.group, v.body.lang, v.body.project]), [
    ['ny-rox', 'ny-rox', 'ru', 'rox'], ['ny-rox-de', 'ny-rox', 'de', 'rox'], ['ny-izzi', 'ny-izzi', 'ru', 'izzi'], ['ny-izzi-de', 'ny-izzi', 'de', 'izzi']]);
  assert.strictEqual(versions[1].body.title, 'Truhe');
  assert.strictEqual(chestVersions('ny', { ...body, langs: { xx: {} } }).errors.length, 2); // unknown language, none left
  assert.strictEqual(chestVersions('NY', { projects: [], langs: {} }).errors.length, 4);
});

test('chest bonus: type and value kept, own utm_content per bonus, Графика id', () => {
  const projects = { rox: { template: 'https://rox.example/?promo={code}' } };
  const { campaign, errors } = validateCampaign({
    grafikaId: 5, project: 'rox', title: 'T', utmSource: 'sms', utmContent: 'x',
    bonuses: [{ code: 'FS100', label: '100 FS', type: 'fs', value: '100', utmContent: 'ny_fs' }, { code: 'P150', label: '150%', type: 'percent', value: '150' }],
  }, 'ny-rox', projects);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(campaign.grafikaId, '5');
  assert.strictEqual(campaign.bonuses[0].type, 'fs');
  assert.strictEqual(campaign.bonuses[0].value, '100');
  assert.match(campaign.bonuses[0].target, /utm_content=ny_fs/);
  assert.match(campaign.bonuses[1].target, /utm_content=p150/); // no own one: the promo code
  assert.strictEqual(validateCampaign({ title: 'T', bonuses: [{ code: 'A', label: 'a', type: 'gold', url: 'https://x' }, { code: 'B', label: 'b', url: 'https://x' }] }, 'abc').errors.length, 1);
});

test('chest opens: totals, per project, per bonus and per day from draws rows', () => {
  const { chestOpens } = require('./lib');
  const groups = { 'ny-rox': { project: 'rox', bonuses: [{ code: 'FS100', label: '100 FS', type: 'fs', value: '100' }, { code: 'P150', label: '150%' }] }, 'ny-izzi': { project: 'izzi', bonuses: [] } };
  const rows = [
    { grp: 'ny-rox', day: '2026-12-17', code: 'FS100', opens: 3, claims: 2 },
    { grp: 'ny-izzi', day: '2026-12-16', code: 'P150', opens: 1, claims: 0 },
    { grp: 'other', day: '2026-12-17', code: 'FS100', opens: 9, claims: 9 },
  ];
  const out = chestOpens(rows, groups, 2, new Date('2026-12-17T10:00:00Z'));
  assert.deepStrictEqual(out.totals, { opens: 4, claims: 2 });
  assert.deepStrictEqual(out.byProject, { rox: { opens: 3, claims: 2 }, izzi: { opens: 1, claims: 0 } });
  assert.deepStrictEqual(out.bonuses.map((b) => [b.code, b.opens, b.claims, b.type]), [['FS100', 3, 2, 'fs'], ['P150', 1, 0, '']]);
  assert.deepStrictEqual(out.daily, [{ date: '2026-12-16', opens: 1, claims: 0 }, { date: '2026-12-17', opens: 3, claims: 2 }]);
});

test('draws: group from the key, claim once, stats by day and code', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const { openDraws } = require('./draws');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draws-'));
  const file = path.join(dir, 'draws.sqlite');
  const old = new DatabaseSync(file); // a store from before the group column
  old.exec("CREATE TABLE draws (key TEXT PRIMARY KEY, code TEXT NOT NULL, at TEXT NOT NULL); INSERT INTO draws VALUES ('ny-rox:r:abc', 'FS100', '2026-12-16T10:00:00.000Z')");
  old.close();
  const d = openDraws(file);
  d.set('ny-rox:c:x', 'P150');
  assert.strictEqual(d.claim('ny-rox:r:abc'), true);
  assert.strictEqual(d.claim('ny-rox:r:abc'), false); // second press is not a second claim
  assert.strictEqual(d.claim('ny-rox:r:nobody'), false);
  const stats = d.stats(['ny-rox'], '2026-12-01');
  assert.deepStrictEqual(stats.find((r) => r.code === 'FS100'), { grp: 'ny-rox', day: '2026-12-16', code: 'FS100', opens: 1, claims: 1 });
  assert.strictEqual(stats.find((r) => r.code === 'P150').claims, 0);
  d.set('ny-rox:r:abc', 'P150'); // redraw drops the claim of the old prize
  assert.strictEqual(d.stats(['ny-rox'], '2026-12-01').reduce((n, r) => n + r.claims, 0), 0);
  d.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('service token: chest routes by pattern, nothing else under them', () => {
  const token = 'x'.repeat(32);
  const ok = `Bearer ${token}`;
  assert.strictEqual(serviceAllowed('PUT', '/api/chest-campaigns/ny-2027', ok, token), true);
  assert.strictEqual(serviceAllowed('GET', '/api/chest-campaigns/ny-2027/opens', ok, token), true);
  assert.strictEqual(serviceAllowed('DELETE', '/api/chest-campaigns/ny-2027', ok, token), false);
  assert.strictEqual(serviceAllowed('PUT', '/api/chest-campaigns/../campaigns/x', ok, token), false);
  assert.strictEqual(serviceAllowed('PUT', '/api/campaigns/ny-rox', ok, token), false);
});

test('offer end: after endsAt the landing says ended, the server refuses draws and claims', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawn } = require('node:child_process');
  const { offerEnded } = require('./lib');
  assert.strictEqual(offerEnded({}), false);
  assert.strictEqual(offerEnded({ endsAt: '2026-12-17T10:00:00.000Z' }, Date.parse('2026-12-17T09:59:00Z')), false);
  assert.strictEqual(offerEnded({ endsAt: '2026-12-17T10:00:00.000Z' }, Date.parse('2026-12-17T10:00:00Z')), true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-'));
  fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify({ rox: { id: 'rox', name: 'Rox', template: 'https://rox.example/?c={code}' } }));
  const port = 3900 + Math.floor(Math.random() * 90);
  const token = 't'.repeat(32);
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: { ...process.env, PORT: String(port), ADMIN_PASS: 'test-admin-pass', GRAFIKA_TOKEN: token, DATA_DIR: dir, SHLINK_URL: '', SHLINK_API_KEY: '' },
    stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`${base}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const put = (endsAt) => fetch(`${base}/api/chest-campaigns/ny`, {
      method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ grafikaId: 1, projects: ['rox'], endsAt, langs: { en: { title: 'Chest' } },
        bonuses: [{ code: 'A1', label: 'a', type: 'fs', value: '1' }, { code: 'B2', label: 'b', type: 'money', value: '€5' }] }),
    });
    assert.strictEqual((await put(new Date(Date.now() + 3600e3).toISOString())).status, 200);
    assert.strictEqual((await fetch(`${base}/api/public/ny-rox/open?r=abc`, { method: 'POST' })).status, 200);
    assert.strictEqual((await fetch(`${base}/api/public/ny-rox/claim?r=abc`, { method: 'POST' })).status, 204);
    assert.strictEqual((await put(new Date(Date.now() - 1000).toISOString())).status, 200); // shortened after sending
    const pub = await (await fetch(`${base}/api/public/ny-rox`)).json();
    assert.strictEqual(pub.ended, true);
    assert.strictEqual(pub.bonuses, undefined); // no prizes on an ended landing
    assert.strictEqual((await fetch(`${base}/api/public/ny-rox/open?r=new`, { method: 'POST' })).status, 410);
    assert.strictEqual((await fetch(`${base}/api/public/ny-rox/claim?r=abc`, { method: 'POST' })).status, 410);
    assert.strictEqual((await fetch(`${base}/c/ny-rox`)).status, 200); // the page itself stays: it shows "ended", not 404
  } finally {
    srv.kill();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
