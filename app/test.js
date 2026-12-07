'use strict';
// node test.js
const test = require('node:test');
const assert = require('node:assert');
const { validateCampaign, validateProject, buildUrl, bonusSlug } = require('./lib');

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
    mechanic: 'choice', title: 'T', project: 'rox', utmSource: 'tm', utmMedium: 'sms', utmCampaign: 'freespins',
    bonuses: [{ code: 'GIFT11', label: 'A', weight: 1 }, { code: 'X2', label: 'B', weight: 1, url: 'https://other.example/' }],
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
  mechanic: 'wheel',
  title: 'Весенние бонусы',
  bonuses: [
    { code: 'FS100', label: '100 FS', url: 'https://casino.example/?bonus=FS100', weight: 3 },
    { code: 'DEP_50', label: '+50%', url: 'https://casino.example/?bonus=DEP50', weight: 1 },
  ],
});

test('valid campaign passes with defaults', () => {
  const { campaign, errors } = validateCampaign(ok(), 'spring-de');
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(campaign.buttonText, 'Забрать бонус');
  assert.strictEqual(campaign.accent, '#ffb800');
});

test('bonus slug is lowercase with dashes', () => {
  assert.strictEqual(bonusSlug('spring-de', 'DEP_50'), 'spring-de-dep-50');
});

test('rejects unsafe or broken input', () => {
  const cases = [
    [(c) => { c.bonuses[0].url = 'javascript:alert(1)'; }, 'http://'],
    [(c) => { c.background = 'data:image/svg+xml;base64,PHN2Zz4='; }, 'Фон'],
    [(c) => { c.bonuses[1].code = 'fs100'; }, 'уникальны'],
    [(c) => { c.bonuses.forEach((b) => { b.weight = 0; }); }, 'вес'],
    [(c) => { c.bonuses.pop(); }, 'от 2 до 12'],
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

test('choice mechanic allows zero weights', () => {
  const c = ok();
  c.mechanic = 'choice';
  c.bonuses.forEach((b) => { b.weight = 0; });
  assert.deepStrictEqual(validateCampaign(c, 'spring-de').errors, []);
});
