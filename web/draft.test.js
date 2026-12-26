'use strict';

// The transitions of the ingredient box, and the invariants that must hold
// after every one of them. The page is wired to these functions, so what is
// proven here is what the page does.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createChecker } = require('../js/engine.js');
const D = require('./draft.js');

const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules.json'), 'utf8'));
const engine = createChecker(RULES);

// The page writes a review's text once the box has settled, not on every keystroke, so a
// test that types says so explicitly with the transition the page makes when typing stops.
const settle = (state) => D.commit(state, { settle: true });

// The page's verdict, with the checker counted so a review that never should
// have reached it is visible rather than implied.
function check(state) {
  if (!D.mayCheck(state)) return { calls: 0, verdict: null };
  if (state.kind === 'barcode') {
    const meta = state.product
      ? { labels: state.product.labels, additives: state.product.additives, tags: state.product.tags }
      : undefined;
    return { calls: 1, verdict: engine.check(state.text, meta).verdict };
  }
  if (!state.text.trim()) return { calls: 0, verdict: null };
  return { calls: 1, verdict: engine.check(state.text).verdict };
}

const PHOTO = { text: 'sugar, pork gelatin', kind: 'photoPending', photo: true, fromPhoto: true };

// One row per event: what happens, and what must be true afterwards.
const TABLE = [
  {
    event: 'nothing has happened yet',
    run: (s) => s,
    expect: { kind: 'empty', text: '', photo: false, checkable: true, calls: 0, verdict: null, share: null },
  },
  {
    event: 'the reader types a list',
    run: (s) => D.edit(s, 'sugar, pork gelatin'),
    expect: { kind: 'typed', photo: false, checkable: true, calls: 1, verdict: 'haram', share: 'sugar, pork gelatin' },
  },
  {
    event: 'a photo is read',
    run: (s) => D.commit(s, PHOTO),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null, pending: 'sugar, pork gelatin' },
  },
  {
    event: 'the reader edits the unconfirmed text',
    run: (s) => D.edit(s, 'sugar, pork gelatln'),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null, pending: 'sugar, pork gelatln' },
  },
  {
    event: 'the reader clears it',
    run: (s) => D.edit(s, ''),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, share: null, pending: '' },
  },
  {
    event: 'an empty box is confirmed',
    run: (s) => D.confirm(s) || s,
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, share: null },
  },
  {
    event: 'an Undo restores the photo text',
    run: (s) => D.edit(s, 'sugar, pork gelatin'),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null },
  },
  {
    event: 'the reader confirms it',
    run: (s) => D.confirm(s),
    expect: { kind: 'photoConfirmed', photo: true, checkable: true, calls: 1, verdict: 'haram', share: 'sugar, pork gelatin', sharedPhoto: true },
  },
  {
    event: 'the reader edits confirmed photo text',
    run: (s) => D.edit(s, 'sugar, pork gelatin, salt'),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null },
  },
  {
    event: 'the reader cancels',
    run: (s) => D.cancel(s),
    expect: { kind: 'empty', text: '', photo: false, checkable: true, calls: 0, verdict: null, share: null },
  },
  {
    event: 'the discarded text comes back through an undo',
    run: (s) => D.edit(s, 'sugar, pork gelatin'),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null },
  },
  {
    event: 'after a discard the reader types something else instead',
    run: (s) => D.edit(D.cancel(s), 'sugar, citric acid'),
    expect: { kind: 'typed', photo: false, checkable: true, calls: 1, verdict: 'no_forbidden' },
  },
  {
    event: 'a barcode answer arrives',
    run: (s) => D.adopt(s, 'sugar, gelatin', 'barcode', {
      product: { name: 'Gummies', labels: [], additives: [], tags: [] },
    }),
    expect: { kind: 'barcode', photo: false, checkable: true, calls: 1, product: 'Gummies' },
  },
  {
    event: 'the reader edits a barcode answer',
    run: (s) => D.edit(s, 'sugar'),
    expect: { kind: 'typed', photo: false, checkable: true, product: null },
  },
  {
    event: 'an example is chosen',
    run: (s) => D.adopt(s, 'water, red wine vinegar, sugar, salt', 'example'),
    expect: { kind: 'example', photo: false, checkable: true, calls: 1, verdict: 'no_forbidden' },
  },
  {
    event: 'a shared link arrives',
    run: (s) => D.adopt(s, 'sugar, gelatin', 'shared'),
    expect: { kind: 'shared', photo: false, checkable: true, calls: 1 },
  },
  {
    event: 'a shared link from a confirmed photo arrives',
    run: (s) => D.adopt(s, 'gelatin, sugar, rhum', 'shared', { photo: true }),
    expect: { kind: 'shared', photo: true, checkable: true, calls: 1, verdict: 'haram', sharedPhoto: true },
  },
  {
    // The marker says a photo produced this text; the page knows this exact text
    // was a photo's and was discarded here. The page's memory wins.
    event: 'a link marked as a confirmed photo carries the text this box discarded',
    run: (s) => D.adopt(s, 'sugar, pork gelatin', 'shared', { photo: true }),
    expect: { kind: 'photoPending', photo: true, checkable: false, calls: 0, verdict: null, share: null },
  },
];

test('every transition leaves the box in a state that can be checked, or refuses to', () => {
  let state = D.createDraft();
  for (const row of TABLE) {
    state = row.run(state);
    const result = check(state);
    const share = D.shareFragment(state);
    const seen = {
      kind: state.kind,
      text: state.text,
      photo: state.photo,
      checkable: D.mayCheck(state),
      calls: result.calls,
      verdict: result.verdict,
      share: share ? share.text : null,
      sharedPhoto: share ? share.photo : false,
      pending: state.pending,
      product: state.product ? state.product.name : null,
    };
    for (const key of Object.keys(row.expect)) {
      assert.deepEqual(seen[key], row.expect[key], `${row.event}: ${key} should be ${JSON.stringify(row.expect[key])}, was ${JSON.stringify(seen[key])}`);
    }
    // The invariants that must hold whatever the event was.
    if (state.kind === 'photoPending') {
      assert.equal(result.calls, 0, `${row.event}: an unconfirmed photo must not reach the checker`);
      assert.equal(result.verdict, null, `${row.event}: an unconfirmed photo must not produce a verdict`);
      assert.equal(share, null, `${row.event}: an unconfirmed photo must not reach the address bar`);
    }
    if (state.kind !== 'barcode') assert.equal(state.product, null, `${row.event}: only a barcode answer carries product metadata`);
    if (state.photo) assert.ok(['photoPending', 'photoConfirmed', 'shared'].includes(state.kind), `${row.event}: photo provenance on an unexpected kind`);
  }
});

// The tombstone is a set with a bound, not a single slot. Two things a slot gets
// wrong: a session can discard more than one photo, and a misread the reader
// corrected before discarding is that photo's text as much as the original was.
test('every photo text this session discarded is remembered, not just the last', () => {
  const photo = (state, text) => D.commit(state, { text: text, kind: 'photoPending', photo: true, fromPhoto: true });
  const first = photo(D.createDraft(), 'sugar, pork gelatin');
  const second = photo(first, 'water, sugar, salt');
  const discarded = D.cancel(second);

  assert.equal(D.edit(discarded, 'sugar, pork gelatin').kind, 'photoPending', 'the first photo is still remembered');
  assert.equal(D.edit(discarded, 'water, sugar, salt').kind, 'photoPending', 'and so is the second');
  assert.ok(second.held.length <= 5, 'and the set is bounded');
});

test('a misread the reader corrected before discarding is remembered too', () => {
  let state = D.commit(D.createDraft(), { text: 'sugar, p0rk gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  state = D.edit(state, 'sugar, pork gelatin');
  state = D.cancel(D.confirm(state));

  assert.equal(D.edit(state, 'sugar, pork gelatin').kind, 'photoPending', 'the corrected text is a photo text');
});

test('the comparison ignores spacing and case, which are not a boundary', () => {
  let state = D.commit(D.createDraft(), { text: 'Sugar, Pork Gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  state = D.cancel(state);

  assert.equal(D.edit(state, '  sugar,   pork gelatin ').kind, 'photoPending', 'a padded, lowercased copy is the same text');
  assert.equal(D.edit(state, 'SUGAR, PORK GELATIN\n').kind, 'photoPending', 'and so is an uppercased one');
});

// The set exists to remember what a photo said, so the reader's own keystrokes
// must not push anything out of it: correcting a misread is the normal use of the
// feature, and six keystrokes of it used to evict the very text being corrected.
test('correcting a misread keystroke by keystroke does not evict the photo text', () => {
  let state = D.commit(D.createDraft(), { text: 'sugar, p0rk gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  const afterPhoto = state.held.length;

  for (const step of ['sugar, pork gelatin', 'sugar, pork gelatin,', 'sugar, pork gelatin, salt',
    'sugar, pork gelatin, salt.', 'sugar, pork gelatin, salt, ', 'sugar, pork gelatin, salt, rhum']) {
    state = D.edit(state, step);
    assert.equal(state.held.length, afterPhoto, 'an edit during review writes no tombstone entry');
  }

  const discarded = D.cancel(state);
  assert.equal(D.edit(discarded, 'sugar, p0rk gelatin').kind, 'photoPending', 'the photo text is still remembered');
  assert.equal(D.edit(discarded, 'sugar, pork gelatin, salt, rhum').kind, 'photoPending', 'and so is the text as discarded');
});

// A review writes two entries, the reading and the correction, so the bound is half as
// many reviews as it has entries. Both numbers are pinned here: a cap that changes, or a
// review that starts writing one entry or three, fails this test.
test('the memory holds twenty-four entries, two for each discarded review', () => {
  const reading = (n) => 'reading number ' + n + ', sucre, sel';
  const correction = (n) => 'correction number ' + n + ', sucre, sel';
  let state = D.createDraft();
  const lengths = [];
  for (let n = 1; n <= 12; n += 1) {
    state = D.commit(state, { text: reading(n), kind: 'photoPending', photo: true, fromPhoto: true });
    state = D.edit(state, correction(n));
    state = D.cancel(state);
    lengths.push(state.held.length);
  }
  assert.deepEqual(lengths, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24], 'each review writes two entries');

  // The thirteenth review evicts the oldest entries, which are the first review's.
  state = D.commit(state, { text: reading(13), kind: 'photoPending', photo: true, fromPhoto: true });
  state = D.edit(state, correction(13));
  state = D.cancel(state);
  assert.equal(state.held.length, 24, 'and the set stays at twenty-four');
  assert.equal(D.edit(state, reading(1)).kind, 'typed', 'the first reading is gone');
  assert.equal(D.edit(state, correction(13)).kind, 'photoPending', 'the newest correction is still remembered');
});

// Every shape of deletion, because the review remembers what it displayed rather than
// deciding what to keep when the box empties. A correction deleted from the end, from
// the middle, from the front, or replaced by a shorter text that happens to be its
// prefix all have to leave the correction remembered.
test('a correction survives every shape of deletion', () => {
  const land = () => D.commit(D.createDraft(), { text: 'selt', kind: 'photoPending', photo: true, fromPhoto: true });
  const steps = {
    'deleted from the end': ['salt', 'sal', 'sa', 's', ''],
    'deleted from the middle': ['salt', 'st'],
    'deleted from the front': ['salt', 'alt'],
    'replaced by a shorter text': ['salted', 'salt'],
  };
  for (const [label, sequence] of Object.entries(steps)) {
    let state = land();
    for (const text of sequence) state = settle(D.edit(state, text));
    const discarded = D.cancel(state);
    assert.equal(D.edit(discarded, 'salt').kind, 'photoPending', label);
  }
});

// None of these wait for the box to settle: the transition that ends the review has to
// carry the text on its own, so the timer is never in the correctness path.
test('a correction cleared or edited without settling is still remembered', () => {
  const land = () => D.commit(D.createDraft(), { text: 'selt', kind: 'photoPending', photo: true, fromPhoto: true });

  // Cleared in one edit, with no settle anywhere.
  const cleared = D.edit(D.edit(land(), 'salt'), '');
  assert.equal(D.edit(D.cancel(cleared), 'salt').kind, 'photoPending', 'cleared in one edit, no settle');

  // Deleted from the middle, with no settle anywhere. Two characters at once is a
  // replacement, so what it replaced is remembered on the way out.
  assert.equal(D.edit(D.cancel(D.edit(D.edit(land(), 'salt'), 'st')), 'salt').kind, 'photoPending', 'deleted from the middle, no settle');

  // A single character deleted at the front is a keystroke, and a keystroke does not add
  // the text it left behind: the review's memory is for texts the box settled on, and
  // adding every intermediate one is what evicts the correction the reader made. The
  // settle that follows the pause is what remembers it.
  const front = D.edit(D.edit(land(), 'salt'), 'alt');
  assert.equal(D.edit(D.cancel(settle(front)), 'salt').kind, 'photoPending', 'deleted from the front, after the box settles');

  // A word changed, with no settle anywhere.
  const changed = D.edit(D.commit(D.createDraft(), { text: 'sugar, pork gelatin, salt', kind: 'photoPending', photo: true, fromPhoto: true }), 'sugar, beef gelatin, salt');
  assert.equal(D.edit(D.cancel(changed), 'sugar, beef gelatin, salt').kind, 'photoPending', 'a word changed, no settle');
});

// A correction typed and reverted inside the settle window is in neither the set nor the
// box when the review ends, so the text an edit replaces is remembered too when the edit is
// neither an extension nor a truncation of it.
test('a correction typed and reverted inside the settle window is still remembered', () => {
  const reading = 'sugar, pork gelatin, salt';
  const correction = 'sugar, beef gelatin, salt';
  const landed = D.commit(D.createDraft(), { text: reading, kind: 'photoPending', photo: true, fromPhoto: true });

  // Typed and reverted with no settle in between: neither text is ever the settled one.
  const typed = D.edit(landed, correction);
  const reverted = D.edit(typed, reading);
  assert.equal(reverted.kind, 'photoPending', 'the review is still open');

  assert.equal(D.edit(D.cancel(reverted), correction).kind, 'photoPending', 'the correction is remembered after the review ends');
  assert.equal(D.adopt(reverted, correction, 'shared').kind, 'photoPending', 'and a link carrying it is caught while it is open');
});

// The persistent memory is consulted while a review is open, not only outside one: a
// review that has just opened knows nothing of the previous review's text.
test('a text from an earlier review is recognised during a later one', () => {
  const first = D.cancel(D.commit(D.createDraft(), { text: 'photo a, sel', kind: 'photoPending', photo: true, fromPhoto: true }));
  const second = D.commit(first, { text: 'photo b, sel', kind: 'photoPending', photo: true, fromPhoto: true });
  assert.equal(second.kind, 'photoPending', 'a second review is open');

  assert.equal(D.adopt(second, 'photo a, sel', 'shared').kind, 'photoPending', 'the first review text is still caught');
});

// One review can show a great many texts, so its own memory is bounded: the reading and
// the seven most recent, and the reading is never the entry that goes. Otherwise a single
// long correction could fill the persistent memory by itself.
test('one review remembers the reading and the seven texts after it', () => {
  const reading = 'gelatln, sucre, sel, arome';
  let state = D.commit(D.createDraft(), { text: reading, kind: 'photoPending', photo: true, fromPhoto: true });
  // A correction typed out a piece at a time, each step a distinct text.
  for (let n = 1; n <= 20; n += 1) {
    state = settle(D.edit(state, 'correction step ' + n + ', sucre, sel, arome'));
    assert.ok(state.shown.length <= 8, 'the review keeps at most eight texts');
  }
  assert.equal(state.shown.length, 8, 'and it fills to eight');

  const discarded = D.cancel(state);
  assert.ok(discarded.held.length <= 8, 'one review writes at most eight entries');
  assert.equal(D.edit(discarded, reading).kind, 'photoPending', 'the reading is still remembered');
  assert.equal(D.edit(discarded, 'correction step 20, sucre, sel, arome').kind, 'photoPending', 'and so is the last correction');
  assert.equal(D.edit(discarded, 'correction step 1, sucre, sel, arome').kind, 'typed', 'the oldest correction is not');
});

// A key that a zero-width space or a different Unicode form walks past is not a// A key that a zero-width space or a different Unicode form walks past is not a
// boundary. The page supports Arabic, so diacritics are in scope rather than
// theoretical.
test('invisible characters and Unicode forms do not make a different text', () => {
  const discard = (text) => D.cancel(D.commit(D.createDraft(), { text: text, kind: 'photoPending', photo: true, fromPhoto: true }));
  const base = 'Sucre, gelatine de porc, arome naturel de rhum.';

  assert.equal(D.edit(discard(base), base.replace('porc', 'porc\u200B')).kind, 'photoPending', 'a zero-width space');
  assert.equal(D.edit(discard(base), base.replace('porc', 'porc\u00AD')).kind, 'photoPending', 'a soft hyphen');
  assert.equal(D.edit(discard(base), base.normalize('NFD')).kind, 'photoPending', 'a decomposed accent');
  assert.equal(D.edit(discard(base), base.replace('porc', 'porc!')).kind, 'photoPending', 'a change of punctuation');
  assert.equal(D.edit(discard('\u0633\u0643\u0631\u060C \u062C\u064A\u0644\u0627\u062A\u064A\u0646 \u062E\u0646\u0632\u064A\u0631'), '\u0633\u0643\u0631\u060C \u062C\u064A\u0644\u0627\u062A\u064A\u0646 \u062E\u0646\u0632\u064A\u0631\u064B').kind, 'photoPending', 'an Arabic diacritic');
});

// Exact keys cannot cover text derived from the discarded text: one more
// ingredient, one line of it, a different separator. A long shared run does.
test('text derived from a discarded photo text comes back into review', () => {
  const photo = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const discard = D.cancel(D.commit(D.createDraft(), { text: photo, kind: 'photoPending', photo: true, fromPhoto: true }));

  assert.equal(D.edit(discard, photo + ' E120.').kind, 'photoPending', 'the same text with one more ingredient');
  assert.equal(D.edit(discard, 'Ingredients : ' + photo).kind, 'photoPending', 'the same text with a prefix');
  assert.equal(D.edit(discard, photo.split(', ').slice(0, 3).join(' / ')).kind, 'photoPending', 'one line of it, with the separators changed');
  assert.equal(D.edit(discard, 'sel, acide citrique').kind, 'typed', 'a short unrelated fragment is still typed');
});

// A key is capped in length so the stored payload cannot fail for size, and the cap is
// the same on both sides of the comparison. A text longer than the cap is kept at both
// ends: comparing against the head alone recognises a line from the start of a long
// label and misses one from the end, which is a photo text arriving as typed text with
// a verdict and no confirmation.
test('a very long photo text is remembered at both ends, not only its head', () => {
  const head = 'sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, ';
  const tailLine = 'gelatine de porc, conservateur: sorbate de potassium.';
  let long = '';
  while (long.length < 430) long += head;
  long = long.trim() + ' ' + tailLine;
  assert.ok(long.length > 400, 'the text is longer than one key');

  const photo = D.commit(D.createDraft(), { text: long, kind: 'photoPending', photo: true, fromPhoto: true });
  assert.equal(photo.held.length, 2, 'a long text costs two entries, its head and its tail');
  assert.ok(photo.held.every((key) => key.length <= 400), 'and each entry is capped');
  assert.notEqual(photo.held[0], photo.held[1], 'they are not the same entry twice');

  const discard = D.cancel(photo);
  assert.equal(D.edit(discard, long).kind, 'photoPending', 'the whole text is still recognised');
  assert.equal(D.edit(discard, tailLine).kind, 'photoPending', 'and so is a line from the end of it');
  assert.equal(D.edit(discard, 'sucre, sirop de glucose').kind, 'photoPending', 'and a line from the start');
});

// A burst of keystrokes at the front of a review used to add every intermediate text to
// the review's memory, so a settled correction was evicted after a few characters and was
// checked as typed when it was pasted back. Only a single-character insertion or deletion
// is exempt: a replacement is still remembered.
test('typing at the front of a review does not evict a correction', () => {
  const reading = 'sucre, gelatine de porc, arome naturel';
  // Neither correction is part of the other: the test is about what the memory keeps, not
  // about what containment would find inside a longer text.
  const correctionA = 'colorant: carmin, acide citrique, sel';
  const correctionB = 'gelatine de porc, sucre, dextrose, sel';
  const landed = D.commit(D.createDraft(), { text: reading, kind: 'photoPending', photo: true, fromPhoto: true });
  const settledA = settle(D.edit(landed, correctionA));
  const settledB = settle(D.edit(settledA, correctionB));

  // Ten keystrokes at the front, none of them a replacement.
  let typed = settledB;
  for (let i = 1; i <= 10; i += 1) typed = D.edit(typed, 'x'.repeat(i) + correctionB);
  const discarded = D.cancel(typed);

  assert.equal(D.edit(discarded, correctionA).kind, 'photoPending', 'the settled correction is still remembered');
  assert.equal(D.edit(discarded, correctionB).kind, 'photoPending', 'and so is the other one');
});

// js/engine.js strips a wider set of invisible characters than the key used to, so
// Arabic text carrying an RLM compared as different words and got a verdict. The two sets
// are held equal here: the engine cannot be imported (js/ is untouched by this change), so
// the test is what keeps them from drifting.
test('the key strips the invisible characters the engine strips', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const literal = /const INVISIBLE = \/(\[[^\]]+\])\/g;/.exec(source);
  assert.ok(literal, 'the engine still declares an INVISIBLE class');
  const engineSet = new RegExp(literal[1], 'g');
  const strips = (pattern, code) => {
    pattern.lastIndex = 0;
    return pattern.test(String.fromCharCode(code));
  };
  const missing = [];
  for (let code = 0; code <= 0x3000; code += 1) {
    if (strips(engineSet, code) && !strips(D.INVISIBLE, code)) missing.push(code.toString(16));
  }
  assert.deepEqual(missing, [], 'every character the engine strips is stripped from the key too');
});

test('Arabic text carrying an RLM comes back into review', () => {
  const base = '\u0633\u0643\u0631\u060C \u062C\u064A\u0644\u0627\u062A\u064A\u0646 \u062E\u0646\u0632\u064A\u0631\u060C \u0645\u0644\u062D';
  const withRlm = '\u0633\u0643\u0631\u060C \u062C\u064A\u0644\u0627\u062A\u064A\u0646 \u200F\u062E\u0646\u0632\u064A\u0631\u060C \u0645\u0644\u062D';
  const photo = D.commit(D.createDraft(), { text: base, kind: 'photoPending', photo: true, fromPhoto: true });
  assert.equal(D.edit(D.cancel(photo), withRlm).kind, 'photoPending', 'the direction mark does not make it typed text');
});

// The exact comparison used to be made against the candidate's first 400 characters, so two
// different long texts that start the same way answered for each other.
test('two different long texts do not answer for each other', () => {
  const head = 'sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, ';
  let stem = '';
  while (stem.length < 430) stem += head;
  const a = stem + 'sel, acide citrique';
  const b = stem + 'colorant: carmin, conservateur: sorbate de potassium';
  assert.equal(D.heldKey(a), D.heldKey(b), 'the two do share their first 400 characters');

  const photo = D.commit(D.createDraft(), { text: a, kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(photo);
  assert.equal(D.adopt(discarded, b, 'example').kind, 'example', 'a different long text is not the one remembered');
  assert.equal(D.adopt(discarded, a, 'example').kind, 'photoPending', 'and the text that was remembered still is');
});

// The persistent memory is ordered by when a text was last seen, so the text that has just
// ended a review is not evicted ahead of entries nobody has seen for longer.
test('the persistent memory is ordered by when a text was last seen', () => {
  const land = (state, text) => D.commit(state, { text: text, kind: 'photoPending', photo: true, fromPhoto: true });
  const word = (n) => 'ingredient number ' + String(n).padStart(2, '0') + ' from the label';
  let state = D.createDraft();
  for (let i = 0; i < 24; i += 1) state = land(state, word(i));
  assert.equal(state.held.length, 24, 'the memory is full');

  state = land(state, word(0));
  state = land(state, word(24));
  const outside = D.cancel(state);
  assert.equal(D.edit(outside, word(0)).kind, 'photoPending', 'the text seen again survives');
  assert.equal(D.edit(outside, word(1)).kind, 'typed', 'and the one nobody has seen since is the one evicted');
});

// A barcode answer is Open Food Facts' own text, not a photo's coming back, and its product
// data is what decides the verdict. Treating it as remembered photo text both asked for a
// confirmation it did not need and dropped the tags.
test('a barcode answer keeps its product data even when the words look like a photo text', () => {
  const photo = D.commit(D.createDraft(), { text: 'sugar, salt', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(photo);
  const product = { name: 'Gummies', labels: [], additives: [], tags: ['en:pork-gelatin'] };

  const answer = D.adopt(discarded, 'sugar, salt', 'barcode', { product: product });
  assert.equal(answer.kind, 'barcode', 'the barcode answer is not put back under review');
  assert.deepEqual(answer.product, product, 'and its product data survives');
});

// A review can end by being replaced rather than discarded: an example, a barcode
// answer or a link arriving over text that was still waiting. That text was a
// photo's, so it has to be remembered on the way out.
test('a review replaced by other text does not lose the text it was holding', () => {
  const photo = D.commit(D.createDraft(), { text: 'sucre, gelatine de porc', kind: 'photoPending', photo: true, fromPhoto: true });
  // A word inserted in the middle, so the corrected text is neither the original nor
  // a piece of it: only the discard write can remember it.
  const corrected = D.edit(photo, 'sucre, sel, gelatine de porc');
  const replaced = D.adopt(corrected, 'water, red wine vinegar, sugar, salt', 'example');

  assert.equal(replaced.kind, 'example', 'the example replaced the review');
  assert.equal(D.edit(replaced, 'sucre, sel, gelatine de porc').kind, 'photoPending', 'the text the review held is still remembered');
});

// The tombstone write is a consequence of the transition, not something each caller
// remembers to do. Two paths used to end a review without it: a replacement that
// carries text already in the set, and a confirmation followed by a replacement.
test('a review replaced by remembered text does not lose its correction', () => {
  const photo = D.commit(D.createDraft(), { text: 'sucre, gelatine de porc', kind: 'photoPending', photo: true, fromPhoto: true });
  const corrected = D.edit(photo, 'sucre, sel, gelatine de porc');
  // The replacement carries the original, which is already in the set, so the
  // adoption takes the remembered branch and used to return before anything was written.
  const replaced = D.adopt(corrected, 'sucre, gelatine de porc', 'example');

  assert.equal(replaced.kind, 'photoPending', 'remembered text comes back under review');
  // Out of the review and into a clean draft, so only the set can recognise it.
  assert.equal(D.edit(D.cancel(replaced), 'sucre, sel, gelatine de porc').kind, 'photoPending', 'and the correction is still remembered');
});

test('a confirmed review replaced by other text does not lose its text', () => {
  const photo = D.commit(D.createDraft(), { text: 'sucre, gelatine de porc', kind: 'photoPending', photo: true, fromPhoto: true });
  const corrected = D.edit(photo, 'sucre, sel, gelatine de porc');
  const confirmed = D.confirm(corrected);
  const replaced = D.adopt(confirmed, 'water, red wine vinegar, sugar, salt', 'example');

  assert.equal(replaced.kind, 'example', 'the example replaced the confirmed text');
  assert.equal(D.edit(replaced, 'sucre, sel, gelatine de porc').kind, 'photoPending', 'the text is still remembered');
});

// A long paste must not hide the remembered text in its tail: the stored key is
// capped, the candidate being compared is not.
test('a long paste carrying the discarded text is still recognised', () => {
  const photo = 'sucre, gelatine de porc, acide citrique, sel, arome naturel de rhum.';
  const discard = D.cancel(D.commit(D.createDraft(), { text: photo, kind: 'photoPending', photo: true, fromPhoto: true }));
  const padding = 'x'.repeat(600) + ' ';
  assert.equal(D.edit(discard, padding + photo).kind, 'photoPending', 'the text is in the tail of a long paste');
});

// Retyping a label without its accents is not a transformation an attacker needs;
// it is what a reader does. NFKD then marks then case folding, plus the case pairs
// folding alone misses.
test('accents, case and script variants of the same text are the same words', () => {
  const discard = (text) => D.cancel(D.commit(D.createDraft(), { text: text, kind: 'photoPending', photo: true, fromPhoto: true }));
  const french = 'Gelatine de porc, arome naturel de rhum, acide citrique.';

  assert.equal(D.edit(discard('Gélatine de porc, arôme naturel de rhum, acide citrique.'), french).kind, 'photoPending', 'retyped without accents');
  assert.equal(D.edit(discard('İSTANBUL, jelatin'), 'istanbul, jelatin').kind, 'photoPending', 'Turkish dotted I');
  assert.equal(D.edit(discard('STRASSE, gelatine'), 'straße, gelatine').kind, 'photoPending', 'sharp s');
  assert.equal(D.edit(discard('سكر، جيلاتين'), 'سكر، جيلاتين\u0640').kind, 'photoPending', 'an Arabic tatweel');
  assert.equal(D.edit(discard('أحمد، سكر'), 'احمد، سكر').kind, 'photoPending', 'an alef form');
});

// An example is the page's own text and the reader chooses it, so it is matched
// exactly; containment stays for everything the reader did not choose.
test('an example is exempt from containment, a paste is not', () => {
  const photo = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const discard = D.cancel(D.commit(D.createDraft(), { text: photo, kind: 'photoPending', photo: true, fromPhoto: true }));
  const line = 'Sucre, sirop de glucose';

  assert.equal(D.adopt(discard, line, 'example').kind, 'example', 'an example containing the photo text is still checked');
  assert.equal(D.edit(discard, line).kind, 'photoPending', 'the same line pasted is not');
  assert.equal(D.adopt(discard, photo, 'example').kind, 'photoPending', 'but the exact text is still remembered, example or not');
  // A barcode answer is not photo text coming back: it is Open Food Facts' own text, and its
  // product data is what decides the verdict, so it is checked as the answer it is.
  const answer = D.adopt(discard, line, 'barcode', { product: { name: 'X', labels: [], additives: [], tags: ['en:pork-gelatin'] } });
  assert.equal(answer.kind, 'barcode', 'a barcode answer is checked, not put back under review');
  assert.deepEqual(answer.product.tags, ['en:pork-gelatin'], 'and it keeps the tags that decide its verdict');
});

// The text a review is holding is matched by its normalised key, so a link carrying the
// same words in another form is the same text: a case variant, a trailing space, an
// invisible character or a decomposed accent each defeat a different part of the
// normalisation, and each has to come back into review rather than being checked.
test('a variant of the review text is still the review text', () => {
  const landed = D.commit(D.createDraft(), { text: 'gelatln', kind: 'photoPending', photo: true, fromPhoto: true });
  const corrected = D.edit(landed, 'gelat\u00EDn');
  assert.equal(corrected.kind, 'photoPending', 'the correction is in review');

  const variants = [
    ['Gelatin', 'a case variant'],
    ['gelatin ', 'a trailing space'],
    ['gela\u200Btin', 'a zero-width space'],
    ['gelati\u0301n', 'a decomposed accent'],
  ];
  for (const [variant, label] of variants) {
    assert.equal(D.adopt(corrected, variant, 'shared', { photo: true }).kind, 'photoPending', label + ', marked link');
    assert.equal(D.adopt(corrected, variant, 'shared').kind, 'photoPending', label + ', unmarked link');
  }
});

// The kind of arriving text is decided from the memory, and the memory has to include
// what the box was holding before that decision: a review's correction is not written
// until the transition that ends the review. Read the memory first and a marked link
// carrying the correction is treated as a confirmed photo's own link and checked.
test('a text arriving whole is judged by what the review was holding', () => {
  const read = '5ucre, ge1atine de pore, arorne de rhurn, acide citrique';
  const corrected = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const landed = D.commit(D.createDraft(), { text: read, kind: 'photoPending', photo: true, fromPhoto: true });
  const edited = D.edit(landed, corrected);
  assert.equal(edited.kind, 'photoPending', 'the correction is still in review');
  // The correction is not a derivation of the misread, so containment cannot catch it:
  // only the exact match against what the box is holding can.
  assert.equal(D.edit(D.cancel(edited), corrected).kind, 'photoPending', 'the correction is written by the transition');

  assert.equal(D.adopt(edited, corrected, 'shared', { photo: true }).kind, 'photoPending', 'a marked link carrying it');
  assert.equal(D.adopt(edited, corrected, 'example').kind, 'photoPending', 'an example carrying it');
  // A barcode answer carrying the same words is still the database's answer, not the
  // review's text: it is checked, with its product data, rather than sent back to review.
  const answer = D.adopt(edited, corrected, 'barcode', { product: { name: 'X', labels: [], additives: [], tags: ['en:pork-gelatin'] } });
  assert.equal(answer.kind, 'barcode', 'a barcode answer carrying the review text');
  assert.deepEqual(answer.product.tags, ['en:pork-gelatin'], 'keeps its product data');
});

// Every way a review can end has to remember the correction it was holding, and the
// correction is held as one value rather than written as it is typed: deleting it one
// character at a time must not take it away, because the text is gone before any
// transition gets to write it.
test('every way a review ends keeps the correction it was holding', () => {
  const land = (text) => D.commit(D.createDraft(), { text: text, kind: 'photoPending', photo: true, fromPhoto: true });
  const correct = (text) => D.edit(land('selt'), text);

  // Deleted one character at a time, then discarded.
  let typed = settle(correct('salt'));
  for (const step of ['sal', 'sa', 's', '']) typed = D.edit(typed, step);
  assert.equal(D.edit(D.cancel(typed), 'salt').kind, 'photoPending', 'deleted a character at a time');

  // Cleared in one edit, then discarded.
  assert.equal(D.edit(D.cancel(D.edit(settle(correct('salt')), '')), 'salt').kind, 'photoPending', 'cleared in one edit');

  // Discarded straight from the review.
  assert.equal(D.edit(D.cancel(settle(correct('salt'))), 'salt').kind, 'photoPending', 'discarded from the review');

  // Replaced by a second photo, which is then discarded.
  const second = D.commit(settle(correct('salt')), { text: 'milk', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(second);
  assert.equal(D.edit(discarded, 'salt').kind, 'photoPending', 'replaced by a second photo');
  assert.equal(D.edit(discarded, 'milk').kind, 'photoPending', 'and the second photo is remembered too');
});

// Clearing the box inside a review is the reader dropping those words, and it happens
// before any discard can write them: the clear itself has to remember what it removed.
test('clearing the box inside a review keeps the correction', () => {
  const landed = D.commit(D.createDraft(), { text: 'selt', kind: 'photoPending', photo: true, fromPhoto: true });
  const corrected = settle(D.edit(landed, 'salt'));
  const cleared = D.edit(corrected, '');
  const discarded = D.cancel(cleared);

  assert.equal(D.edit(discarded, 'salt').kind, 'photoPending', 'the correction is remembered');
  assert.equal(D.edit(discarded, 'selt').kind, 'photoPending', 'and so is the reading it corrected');
});

// A second photo replaces the text a review was holding. Both texts are a photo's, so
// both are remembered: photograph, fix a misread, photograph again, discard, and the
// correction is still recognised when it comes back.
test('a second photo keeps the correction the first one held', () => {
  const first = D.commit(D.createDraft(), { text: 'selt', kind: 'photoPending', photo: true, fromPhoto: true });
  const corrected = D.edit(first, 'salt');
  const second = D.commit(corrected, { text: 'milk', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(second);

  assert.equal(D.edit(discarded, 'salt').kind, 'photoPending', 'the corrected text is still remembered');
  assert.equal(D.edit(discarded, 'milk').kind, 'photoPending', 'and so is the second photo text');
});

// A photo text with nothing to compare in it, punctuation only, has no key. Treating
// that as "not remembered" meant it was checked when it came back.
test('a photo text with nothing in it still comes back into review', () => {
  const landed = D.commit(D.createDraft(), { text: '...', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(landed);

  assert.equal(D.adopt(discarded, '...', 'shared').kind, 'photoPending', 'a link carrying it is not checked');
  assert.equal(D.edit(discarded, '...').kind, 'photoPending', 'nor is it typed in as new');
  assert.equal(D.adopt(discarded, 'sel, sucre', 'shared').kind, 'shared', 'and ordinary text is unaffected');
});

// The transition remembers what a review held when something replaces it, and that
// includes a replacement that lands back in review: the reader's correction must not
// be lost to the text that replaced it.
test('a review replaced by a remembered text keeps the correction it held', () => {
  const photo = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const corrected = photo + ' Dextrose, maltodextrine, proteine de lait, lactose.';
  const line = 'Sucre, sirop de glucose, gelatine de porc';
  const tail = 'Dextrose, maltodextrine, proteine de lait, lactose';

  const landed = D.commit(D.createDraft(), { text: photo, kind: 'photoPending', photo: true, fromPhoto: true });
  const edited = D.edit(landed, corrected);
  assert.equal(edited.kind, 'photoPending', 'a keystroke during review stays in review');

  // A shared link carrying part of the photo text comes back into review, so both the
  // outgoing kind and the incoming one are photo: the commit rule's ordinary clause
  // does not fire, and this is the boundary that has to write the corrected text.
  const replaced = D.adopt(edited, line, 'shared');
  assert.equal(replaced.kind, 'photoPending', 'the link is contained in the photo text');

  // The correction is remembered: a line of it is caught, and that line shares no run
  // with the photo text the review started from.
  assert.equal(D.adopt(replaced, tail, 'shared').kind, 'photoPending', 'the corrected text is remembered too');
});

// A short line of a discarded list is not a long shared run, so containment is
// checked on the whole candidate first, with a floor low enough to catch it.
test('a short line of a remembered text is caught by containment', () => {
  const photo = 'Sucre, sirop de glucose, carmine, beeswax, gelatine de porc, acide citrique, sel.';
  const discard = D.cancel(D.commit(D.createDraft(), { text: photo, kind: 'photoPending', photo: true, fromPhoto: true }));

  assert.equal(D.edit(discard, 'carmine beeswax').kind, 'photoPending', 'a short line taken out of the discarded text');
  assert.equal(D.edit(discard, 'carmine').kind, 'typed', 'one word of it is not enough to be sure');
});

// The reviewer's case: clearing the box empties `pending` on purpose, so the
// hold cannot live there or a discard after a clear would lose it.
test('clearing the box and then discarding still holds the photo text', () => {
  const photo = D.commit(D.createDraft(), { text: 'sugar, pork gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  assert.deepEqual(photo.held, [D.heldKey('sugar, pork gelatin')]);

  const cleared = D.edit(photo, '');
  assert.equal(cleared.kind, 'photoPending', 'a clear stays in review');
  assert.equal(cleared.pending, '', 'and holds nothing, because there is nothing in the box');
  assert.deepEqual(cleared.held, [D.heldKey('sugar, pork gelatin')], 'but the photo text is still remembered');

  const discarded = D.cancel(cleared);
  assert.equal(discarded.kind, 'empty');
  assert.equal(discarded.text, '');
  assert.deepEqual(discarded.held, [D.heldKey('sugar, pork gelatin')], 'a discard does not forget it either');

  // A browser that keeps the field's undo stack puts the text back.
  const undone = D.edit(discarded, 'sugar, pork gelatin');
  assert.equal(undone.kind, 'photoPending', 'the photo text coming back is not ordinary typing');
  assert.equal(undone.photo, true);
  assert.equal(D.mayCheck(undone), false, 'and it cannot be checked');
  assert.equal(D.shareFragment(undone), null, 'and it cannot be shared');

  // Typing something else after a discard is ordinary typing.
  const typed = D.edit(discarded, 'sugar, citric acid');
  assert.equal(typed.kind, 'typed');
  assert.equal(D.mayCheck(typed), true);
});

// The reviewer's case: the browser can restore a field value on a reload or a
// history navigation, and the draft never saw it. Provenance lives in the draft,
// so that value has none, and it must not default to typed text.
test('a field value the draft never wrote is never treated as typed text', () => {
  const empty = D.createDraft();
  const restored = D.reconcile(empty, 'sugar, pork gelatin');
  assert.equal(restored.kind, 'photoPending', 'a value of unknown origin is not typed text');
  assert.equal(restored.photo, true, 'it carries the provenance warning');
  assert.equal(D.mayCheck(restored), false, 'and it cannot be checked');
  assert.equal(D.shareFragment(restored), null, 'and it cannot be shared');
  assert.equal(restored.text, 'sugar, pork gelatin');

  // Once it is in review, the first keystroke is still a photo draft.
  const typed = D.edit(restored, 'sugar, pork gelatin ');
  assert.equal(typed.kind, 'photoPending');
  assert.equal(D.mayCheck(typed), false);

  // A restored empty field changes nothing, and neither does a matching one.
  assert.equal(D.reconcile(empty, ''), empty);
  assert.equal(D.reconcile(empty, '   '), empty);
  const shared = D.adopt(empty, 'water, salt', 'shared');
  assert.equal(D.reconcile(shared, 'water, salt'), shared, 'the draft and the field agree');
});

// Perplexity's case: a link can carry the very text that was waiting to be
// confirmed, and arriving by link does not make it text anybody has read.
test('a link carrying the held photo text does not become shared text', () => {
  const photo = D.commit(D.createDraft(), { text: 'sugar, pork gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(photo);

  const linked = D.adopt(discarded, 'sugar, pork gelatin', 'shared');
  assert.equal(linked.kind, 'photoPending', 'the held text comes back under review, not in as shared');
  assert.equal(linked.photo, true);
  assert.equal(D.mayCheck(linked), false);
  assert.equal(D.shareFragment(linked), null);

  // A link carrying anything else is ordinary shared text.
  const other = D.adopt(discarded, 'water, salt', 'shared');
  assert.equal(other.kind, 'shared');
  assert.equal(D.mayCheck(other), true);
});

// A restoration that lands after the page rendered, against a draft that did not
// author it: the field's text is adopted as photo text, never overwritten and
// never combined with what the draft held.
test('a restored field value is adopted over the draft, and never as typed text', () => {
  const shared = D.adopt(D.createDraft(), 'water, red wine vinegar, salt', 'shared');
  const reconciled = D.reconcile(shared, 'sugar, pork gelatin');
  assert.equal(reconciled.text, 'sugar, pork gelatin', 'the field keeps what the reader can see');
  assert.equal(reconciled.kind, 'photoPending', 'and it has to be confirmed');
  assert.equal(D.mayCheck(reconciled), false);

  // An empty field never wipes what the draft holds.
  assert.equal(D.reconcile(shared, ''), shared);
  assert.equal(D.reconcile(shared, '   '), shared);
  assert.equal(D.reconcile(shared, 'water, red wine vinegar, salt'), shared);
});

// The pre-edit value, not the size of the jump: the field disagreeing with the
// draft before the edit is what makes the incoming value unauthored.
test('an edit is unauthored when the field already disagreed with the draft', () => {
  const empty = D.createDraft();
  const cap = (value, state) => ({ value: value, epoch: state.epoch });
  assert.equal(D.unauthored(empty, cap('', empty), false), false, 'the field agrees, so a paste or a long word is authored');
  assert.equal(D.unauthored(empty, null, false), false, 'where the event does not exist there is nothing to miss');
  assert.equal(D.unauthored(empty, null, true), true, 'where it does, an edit without one is not the reader\'s');
  assert.equal(D.unauthored(empty, cap('', empty), true), false, 'a capture taken in this revision is still valid');

  const typed = D.edit(empty, 'sugar, salt');
  assert.equal(D.unauthored(typed, { value: 'sugar, salt', epoch: typed.epoch }, false), false, 'an ordinary edit agrees');
  assert.equal(D.unauthored(typed, { value: 'sugar, salt', epoch: typed.epoch }, false), false, 'a delete reports the same pre-edit value');
  assert.equal(D.unauthored(typed, { value: 'Sucre, gelatine de porc.', epoch: typed.epoch }, false), true, 'a field that was replaced does not');

  // Shortening and equal-length replacement are caught the same way, which a rule
  // that measured growth could not do.
  const long = D.edit(empty, 'a long typed ingredient list, with several words');
  assert.equal(D.unauthored(long, { value: 'short', epoch: long.epoch }, false), true, 'a shorter field value is still not an edit of the draft');
  assert.equal(D.unauthored(long, { value: 'another text of the very same length!!!', epoch: long.epoch }, false), true, 'nor is an equal-length one');

  // No input type is exempt: a paste is authored when the field agreed with the
  // draft, and not otherwise, which is the same rule as everything else.
  assert.equal(D.unauthored(typed, { value: 'sugar, salt', epoch: typed.epoch }, false), false, 'a paste into an agreeing field is authored');
  assert.equal(D.unauthored(typed, { value: 'other text', epoch: typed.epoch }, false), true, 'a paste into a field that had diverged is not');

// The capture describes a revision, not only a value. A transition between the
// capture and the edit leaves a value that was true once, and comparing it against
// a draft it never described would let an unconfirmed edit pass as the reader's.
test('a capture from before a transition is not trusted', () => {
  const empty = D.createDraft();
  const capture = { value: '', epoch: empty.epoch };
  assert.equal(D.unauthored(empty, capture, true), false, 'in the revision it was taken in, it is valid');

  const photo = D.commit(empty, { text: 'Sucre, gelatine de porc.', kind: 'photoPending', photo: true });
  assert.notEqual(photo.epoch, empty.epoch, 'the transition moved the draft on');
  assert.equal(D.unauthored(photo, { value: 'Sucre, gelatine de porc.', epoch: empty.epoch }, true), true,
    'the same value one revision later decides nothing, even though it matches the draft');
});
});

test('line endings are normalised before anything compares text', () => {
  const pending = D.commit(D.createDraft(), { text: 'sugar\r\npork gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  assert.equal(pending.text, 'sugar\npork gelatin', 'the text is stored with \n');
  assert.equal(pending.pending, 'sugar\npork gelatin', 'the held text is stored with \n');

  // A link carrying the same text with Windows line endings is the same draft,
  // not a different one that could be checked.
  assert.equal(D.mayCheck(pending, 'sugar\r\npork gelatin'), false, 'a CRLF copy of pending text must not be checkable');
  assert.equal(D.mayCheck(pending, 'sugar\npork gelatin'), false, 'an LF copy of pending text must not be checkable');
  assert.equal(D.mayCheck(pending, 'sugar\npork gelatin, salt'), false, 'the review is still pending, whatever the value');

  // And once confirmed, the same text is fine however its line endings arrived.
  const confirmed = D.confirm(pending);
  assert.equal(D.mayCheck(confirmed, 'sugar\r\npork gelatin'), true);
  assert.equal(D.shareFragment(confirmed).photo, true, 'the warning has to survive the share');
});

test('a confirmation only ends the review for text that is there', () => {
  const photo = D.commit(D.createDraft(), { text: 'sugar', kind: 'photoPending', photo: true, fromPhoto: true });
  assert.equal(D.confirm(D.edit(photo, '   ')), null, 'whitespace is not a confirmation');
  assert.equal(D.confirm(photo).kind, 'photoConfirmed');
  assert.equal(D.confirm(D.createDraft()), null, 'there is nothing to confirm outside a review');
});

// Dotu's case: the hold has to survive a later, unrelated edit, or an older
// photo text becomes undoable as typed again.
test('a discard keeps holding the photo text through a later unrelated edit', () => {
  const photo = D.commit(D.createDraft(), { text: 'sugar, pork gelatin', kind: 'photoPending', photo: true, fromPhoto: true });
  const discarded = D.cancel(photo);
  assert.equal(discarded.kind, 'empty');

  const unrelated = D.edit(discarded, 'sugar, citric acid');
  assert.equal(unrelated.kind, 'typed', 'an unrelated edit is ordinary typing');

  // And the field's undo then reaches back to the photo text.
  const undone = D.edit(unrelated, 'sugar, pork gelatin');
  assert.equal(undone.kind, 'photoPending', 'the older photo text still comes back under review');
  assert.equal(D.mayCheck(undone), false);
  assert.equal(D.shareFragment(undone), null);
});

test('a barcode answer without an ingredient list is still a product result', () => {
  const state = D.adopt(D.createDraft(), '', 'barcode', {
    product: { name: 'Gummies', labels: ['en:halal'], additives: [], tags: [] },
  });
  assert.equal(state.kind, 'barcode');
  assert.equal(D.mayCheck(state), true, 'an empty list is still checkable when the product says something');
  assert.equal(check(state).verdict, 'halal_certified', 'the certification comes from the product, not from the text');
  assert.equal(D.shareFragment(state), null, 'there is no text to put in the link');
});
