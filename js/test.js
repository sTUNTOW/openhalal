'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { check } = require('./index.js');
const cases = require('../tests/cases.json');

for (const c of cases) {
  test(c.name, () => {
    const r = check(c.ingredients || '', { labels: c.labels || [], additives: c.additives || [], tags: c.tags || [] });
    assert.strictEqual(r.verdict, c.expect, JSON.stringify(r));
    if ('reasons' in c) assert.strictEqual(r.reasons.length, c.reasons, JSON.stringify(r));
    if ('found' in c) assert.deepStrictEqual(r.reasons.map((x) => x.found).sort(), [...c.found].sort(), JSON.stringify(r));
    if ('rules' in c) assert.deepStrictEqual(r.reasons.map((x) => x.rule).sort(), [...c.rules].sort(), JSON.stringify(r));
  });
}

test('empty profile preserves default result', () => {
  assert.deepStrictEqual(check('carmine'), check('carmine', { profile: {} }));
});

test('profile relaxes carmine and preserves finding', () => {
  const result = check('carmine', { profile: { carmine: 'allowed' } });
  assert.strictEqual(result.verdict, 'no_forbidden');
  assert.strictEqual(result.reasons.length, 1);
  assert.deepStrictEqual(
    {
      level: result.reasons[0].level,
      topic: result.reasons[0].topic,
      original_level: result.reasons[0].original_level,
      profile_value: result.reasons[0].profile_value,
    },
    {
      level: 'allowed',
      topic: 'carmine',
      original_level: 'doubtful',
      profile_value: 'allowed',
    }
  );
});

test('profile cannot relax pork', () => {
  const profile = {
    carmine: 'allowed',
    shellfish: 'allowed',
    rennet: 'allowed',
    alcohol_in_flavourings: 'allowed',
  };
  const result = check('pork', { profile });
  assert.strictEqual(result.verdict, 'haram');
  assert.ok(result.reasons.some(r => r.rule === 'pork' && r.level === 'haram'));
});

test('unknown profile topic is rejected', () => {
  assert.throws(() => check('carmine', { profile: { unknown: 'allowed' } }));
});

test('unknown profile value is rejected', () => {
  assert.throws(() => check('carmine', { profile: { carmine: 'maybe' } }));
});

test('profile relaxes rennet and preserves finding', () => {
  const result = check('rennet', { profile: { rennet: 'allowed' } });
  assert.strictEqual(result.verdict, 'no_forbidden');
  const reason = result.reasons.find(r => r.rule === 'rennet');
  assert.ok(reason);
  assert.strictEqual(reason.level, 'allowed');
  assert.strictEqual(reason.topic, 'rennet');
  assert.strictEqual(reason.original_level, 'doubtful');
  assert.strictEqual(reason.profile_value, 'allowed');
});

test('profile relaxes alcohol flavouring and preserves finding', () => {
  const result = check('arome_alcool_vanille', {
    profile: { alcohol_in_flavourings: 'allowed' },
  });
  assert.strictEqual(result.verdict, 'no_forbidden');
  const reason = result.reasons.find(r => r.rule === 'alcohol-flavouring');
  assert.ok(reason);
  assert.strictEqual(reason.level, 'allowed');
  assert.strictEqual(reason.topic, 'alcohol_in_flavourings');
  assert.strictEqual(reason.original_level, 'doubtful');
  assert.strictEqual(reason.profile_value, 'allowed');
});
