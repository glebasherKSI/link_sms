'use strict';
// node test.js
const test = require('node:test');
const assert = require('node:assert');
const { validateCampaign, bonusSlug } = require('./lib');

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
    [(c) => { c.bonuses[0].url = 'javascript:alert(1)'; }, 'http(s)'],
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
