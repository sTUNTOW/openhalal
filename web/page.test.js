'use strict';

// The page's handlers, driven without a browser.
//
// page.js takes the document as an argument, so a small stub is enough to run the
// real listeners, the real transitions and the real rendering. These tests are the
// ones that fail if a fix is reverted; the browser run is extra evidence on top.

const test = require('node:test');
const { afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../js/engine.js');
const draft = require('./draft.js');
const page = require('./page.js');
const { buildTestCase } = require('./testcase.js');

const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules.json'), 'utf8'));

// ---------------------------------------------------------------- the stub

function makeElement(doc, id) {
  const listeners = new Map();
  const element = {
    id: id || '',
    tagName: 'DIV',
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    placeholder: '',
    hidden: false,
    href: '',
    dir: '',
    files: null,
    dataset: {},
    style: {},
    children: [],
    classList: { add() {}, remove() {} },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    // The real method. The one thing added is the DOM's bubbling: the page
    // delegates its editor events to the document, so an event dispatched on an
    // element reaches the document's listeners with the element as its target.
    dispatchEvent(event) {
      if (!event.target) event.target = element;
      for (const fn of listeners.get(event.type) || []) fn(event);
      if (doc && doc.dispatchEvent) doc.dispatchEvent(event);
      return true;
    },
    setAttribute(name, value) { this[name] = value; },
    getAttribute(name) { return this[name]; },
    appendChild(child) {
      this.children.push(child);
      // A script's load event is asynchronous in a browser, so it is asynchronous
      // here too: a synchronous one would hide a race in the code that waits for it.
      if (child.tagName === 'SCRIPT') setTimeout(() => child.onload && child.onload(), 0);
      return child;
    },
    replaceChildren() { this.children = []; },
    cloneNode() {
      // A clone carries the attributes and nothing else: no value, no listeners,
      // which is exactly what makes it a fresh editing history.
      const copy = makeElement(doc, this.id);
      copy.tagName = this.tagName;
      copy.placeholder = this.placeholder;
      copy.dir = this.dir;
      return copy;
    },
    replaceWith(next) { doc._replace(this, next); },
    focus() {},
    select() {},
    click() { this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} }); },
    removeChild(child) {
      this.children = this.children.filter((entry) => entry !== child);
      return child;
    },
  };
  return element;
}

const IDS = [
  'ing', 'ean', 'go', 'lang', 'out', 'photo-btn', 'photo-file', 'photo-status',
  'photo-review', 'photo-warning', 'photo-check', 'photo-cancel', 'photo-hint',
  'tc-panel', 'tc-heading', 'tc-form', 'tc-name', 'tc-name-label', 'tc-name-hint',
  'tc-expect', 'tc-expect-label', 'tc-copy', 'tc-report', 'tc-status', 'tc-fallback',
];

function makeDocument(exampleText) {
  const elements = new Map();
  const listeners = new Map();
  const examples = [];
  const doc = {
    title: 'OpenHalal',
    documentElement: { lang: 'en', dir: 'ltr' },
    head: null,
    body: null,
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) {
      const element = makeElement(doc);
      element.tagName = String(tag).toUpperCase();
      return element;
    },
    // Only the one selector the page uses for examples is answered, and it keeps
    // answering with the same element: the page attaches its listener to what this
    // returns, so a fresh copy each call would be a listener nobody can reach.
    querySelectorAll(selector) {
      if (selector === '[data-x]' && exampleText) {
        if (!examples.length) {
          const link = makeElement(doc, 'example');
          link.dataset = { x: exampleText };
          examples.push(link);
        }
        return examples.slice();
      }
      return [];
    },
    execCommand() { return true; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) fn(event);
      return true;
    },
    // The DOM's own bookkeeping, not part of its API: the harness has to know
    // which element currently answers to an id.
    _replace(old, next) {
      for (const [key, value] of elements) if (value === old) elements.set(key, next);
      if (![...elements.values()].includes(next)) elements.set(next.id, next);
    },
  };
  doc.head = makeElement(doc, 'head');
  doc.body = makeElement(doc, 'body');
  for (const id of IDS) elements.set(id, makeElement(doc, id));
  return doc;
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function makeWindow(doc, options) {
  const settings = options || {};
  const listeners = new Map();
  const location = { hash: settings.hash || '', pathname: '/openhalal/', search: '' };
  const win = {
    document: doc,
    location,
    history: {
      replaceState(_state, _title, url) {
        const hashAt = String(url).indexOf('#');
        location.pathname = hashAt === -1 ? String(url) : String(url).slice(0, hashAt);
        location.hash = hashAt === -1 ? '' : String(url).slice(hashAt);
      },
    },
    navigator: { languages: ['en'], language: 'en' },
    confirm: () => true,
    // A real browser's detection surface: there is no BeforeInputEvent global, the
    // event's interface is InputEvent, and what exists is the onbeforeinput handler
    // attribute. A test removes this one to model an engine that does not fire the
    // event at all.
    onbeforeinput: null,
    URL: URL,
    URLSearchParams: URLSearchParams,
    fetch: settings.fetch || (async (url) => {
      if (String(url).includes('rules.json')) return { json: async () => RULES };
      throw new Error('no network in these tests: ' + url);
    }),
    sessionStorage: memoryStorage(),
    localStorage: memoryStorage(),
    // The real engine, with a counter on the checker itself. A verdict that never
    // appears on screen proves nothing about whether the checker ran: the gate is only
    // proven by counting the calls.
    OpenHalal: {
      createChecker(rules) {
        const checker = engine.createChecker(rules);
        const original = checker.check;
        win.__checks = 0;
        win.__pendingChecks = 0;
        checker.check = function () {
          win.__checks += 1;
          // Every call is counted, and a call made while a review is pending is a
          // failure in whichever test made it: the gate is a checker that does not run,
          // and a test that only looks at what is on screen cannot see this.
          if (win.__kind === 'photoPending') win.__pendingChecks += 1;
          return original.apply(checker, arguments);
        };
        return checker;
      },
    },
    OpenHalalDraft: draft,
    buildTestCase: buildTestCase,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    console: console,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) fn(event);
      return true;
    },
  };
  return win;
}

// One event, delivered through the real dispatchEvent. The object is the harness's
// stand-in for the event the DOM would build: Node has no DOM, and a real Event
// refuses a target, which is the one field the delegated listeners need.
function fire(target, type, props, options) {
  const event = Object.assign({ preventDefault() {}, stopPropagation() {} }, props || {}, { type: type, target: target });
  // A real event's isTrusted is set by the browser and cannot be assigned, so it is
  // defined here the same way: the suite exercises the reader's path by default, and
  // a test that wants an untrusted event asks for one.
  Object.defineProperty(event, 'isTrusted', {
    value: !(options && options.trusted === false),
    enumerable: true,
    configurable: true,
  });
  target.dispatchEvent(event);
  return event;
}

// Every transition entry point, wrapped so the harness knows the kind the page is in at
// the moment the checker is called.
function trackKind(win) {
  const tracked = Object.assign({}, draft);
  for (const name of ['commit', 'edit', 'adopt', 'confirm', 'cancel', 'reconcile']) {
    const original = draft[name];
    tracked[name] = function () {
      const next = original.apply(draft, arguments);
      if (next && next.kind) win.__kind = next.kind;
      return next;
    };
  }
  return tracked;
}

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 5));
}

// ---------------------------------------------------------------- the harness

const PHOTO_TEXT = 'Sucre, gelatine de porc, arome naturel de rhum.';

function makeOcr(text) {
  const api = {
    state: { rejects: false, lastOptions: null },
    copy: (lang) => ({
      loading: 'Loading text recognition…',
      reading: 'Reading the photo…',
      empty: 'No text found in that photo.',
      failed: 'Text recognition failed.',
      missing: 'The recognition files are not in this copy of the demo.',
      hard: 'The photo was hard to read.',
      replace: 'Replace the ingredients already in the box with this photo?',
      busy: 'Still reading the first photo: one moment.',
      emptyConfirm: 'The box is empty: restore the text, then check it.',
    }),
    recognise: async (file, options) => {
      api.state.lastOptions = options;
      if (api.state.rejects) throw new Error('engine');
      return { text: text === undefined ? PHOTO_TEXT : text, confidence: 90 };
    },
  };
  return api;
}

async function open(options) {
  const settings = options || {};
  const doc = makeDocument(settings.exampleText);
  const win = makeWindow(doc, settings);
  if (settings.storage) win.sessionStorage = settings.storage;
  if (settings.noBeforeInput) delete win.onbeforeinput;
  page.start(doc, {
    window: win,
    // The draft the page is using, with one addition: the kind it last moved to, so the
    // checker wrapper can tell a check on confirmed text from a check on a review. Every
    // way into a transition is wrapped, because the page adopts a returned state
    // directly as well as through commit.
    draft: trackKind(win),
    ocr: settings.ocr === null ? null : (settings.ocr || makeOcr(settings.photoText)),
  });
  openPages.push(win);
  if (settings.ocr === null) win.OpenHalalOCR = null;
  await tick();
  const $ = (id) => doc.getElementById(id);
  return {
    doc,
    win,
    $,
    // the reader choosing a photo
    async photo() {
      const input = $('photo-file');
      input.files = [{ name: 'label.jpg', size: 1000 }];
      fire(input, 'change');
      await tick();
      await tick();
    },
    // the reader typing: focus, then the value, then the input event, as a
    // browser does it
    type(value, inputType) {
      const box = $('ing');
      fire(box, 'focusin');
      fire(box, 'beforeinput', { inputType: inputType || 'insertText' });
      box.value = value;
      fire(box, 'input', { inputType: inputType || 'insertText' });
    },
    // typing one character at a time, which is what a reader does and what a
    // keystroke can be
    typeText(text) {
      const box = $('ing');
      fire(box, 'focusin');
      let sofar = '';
      for (const ch of text) {
        fire(box, 'beforeinput', { inputType: 'insertText' });
        sofar += ch;
        box.value = sofar;
        fire(box, 'input', { inputType: 'insertText' });
      }
    },
    // one keystroke in a field that is already focused: no focus event, and the
    // pre-edit value the browser reports on beforeinput
    keystroke(before, value) {
      const box = $('ing');
      fire(box, 'beforeinput', { inputType: 'insertText', value: before });
      box.value = value;
      fire(box, 'input', { inputType: 'insertText' });
    },
    // a paste into the field that is already focused
    paste(value) {
      const box = $('ing');
      fire(box, 'beforeinput', { inputType: 'insertFromPaste' });
      box.value = value;
      fire(box, 'input', { inputType: 'insertFromPaste' });
    },
    // an input event with no beforeinput in front of it: autofill, a script, or a
    // browser that does not fire beforeinput at all
    rawInput(value) {
      const box = $('ing');
      fire(box, 'focusin');
      box.value = value;
      fire(box, 'input', { inputType: 'insertText' });
    },
    // The page writes a review's text once the box has settled, so a test that types has
    // to let that transition happen, exactly as a reader pausing does.
    async settle() { await new Promise((resolve) => setTimeout(resolve, 320)); },
    click(id) { fire($(id), 'click'); },
    clickExample() { fire(doc.querySelectorAll('[data-x]')[0], 'click'); },
    submitForm() { fire($('tc-form'), 'submit'); },
    state() {
      const box = $('ing');
      return {
        text: box.value,
        review: !$('photo-review').hidden,
        verdict: /class="verdict ([a-z_]+)"/.exec($('out').innerHTML || ''),
        warning: (($('out').innerHTML || '').includes('photo-verdict-warning') || ($('photo-warning').textContent || '').length > 0),
        hash: win.location.hash,
        reportHref: $('tc-report').href,
        panel: !$('tc-panel').hidden,
        checks: win.__checks || 0,
      };
    },
  };
}

// Every page a test opens, so a check on pending text fails the test that made it,
// whichever test that was, rather than only the one that thinks to look.
const openPages = [];
afterEach(() => {
  const bad = openPages.filter((win) => win.__pendingChecks);
  openPages.length = 0;
  if (bad.length) {
    throw new Error('the checker was called ' + bad[0].__pendingChecks + ' time(s) while a review was pending');
  }
});

// ---------------------------------------------------------------- the tests

test('discarding a photo replaces the field, so there is no history to undo into', async () => {
  const p = await open();
  await p.photo();
  const boxBefore = p.$('ing');
  assert.equal(p.state().review, true, 'the photo is in review');
  assert.ok(p.state().text.length > 10, 'with the text in the box');
  assert.equal(p.state().hash, '', 'and nothing in the address bar');

  p.click('photo-cancel');

  const boxAfter = p.$('ing');
  assert.notEqual(boxAfter, boxBefore, 'the element is new, which is the guarantee: the undo stack went with the old one');
  assert.equal(boxAfter.value, '', 'the box is empty');
  assert.equal(p.state().review, false, 'the review is over');
  assert.equal(p.state().verdict, null, 'no verdict');
  assert.equal(p.state().hash, '', 'no fragment');
});

// The field coming back is caught here by the reachability rule, which is the
// route a real browser takes; the tombstone that backs it up is proven in
// draft.test.js, where the transition can be driven without a field at all.
test('clear, then discard, then the field comes back: back into review, never checkable', async () => {
  const p = await open();
  await p.photo();
  const photoText = p.state().text;

  p.type('', 'deleteContentBackward');
  assert.equal(p.state().review, true, 'clearing stays in review');
  assert.equal(p.state().verdict, null);

  p.click('photo-cancel');
  assert.equal(p.state().review, false);

  // What a browser's undo would do to the field.
  p.type(photoText);
  assert.equal(p.state().review, true, 'the photo text coming back goes into review');
  assert.equal(p.state().verdict, null, 'and is not checked');
  assert.equal(p.state().hash, '', 'and is not shared');
});

test('discard, then a keystroke, then the field coming back is still not checkable', async () => {
  const p = await open();
  await p.photo();
  const photoText = p.state().text;
  p.click('photo-cancel');

  p.type('s');
  assert.equal(p.state().verdict && p.state().verdict[1], 'no_forbidden', 'one character is ordinary typing');

  p.type(photoText);
  assert.equal(p.state().review, true, 'the older photo text still comes back under review');
  assert.equal(p.state().verdict, null);
});

test('a field value the draft never wrote is not checkable', async () => {
  const p = await open();
  assert.equal(p.state().verdict, null);

  // The browser putting a value in the field, with no input event.
  p.$('ing').value = PHOTO_TEXT;
  fire(p.win, 'pageshow');

  assert.equal(p.state().review, true, 'it is adopted as unconfirmed photo text');
  assert.equal(p.state().verdict, null, 'and never checked as typed text');
  assert.equal(p.state().hash, '');
});

// Dotu's case: the field is replaced while it stays focused, so no focus event
// fires, and the draft is not short, so a rule that measured the draft would call
// the next keystroke ordinary typing.
test('a field replaced while focused, then one keystroke, is not typing', async () => {
  const p = await open();

  // The reader has typed a few characters of their own.
  p.typeText('sugar, salt');
  assert.equal(p.state().verdict && p.state().verdict[1], 'no_forbidden', 'their own text is checked');

  // Something puts photo text in the field without an input event, while the
  // field keeps focus: no focusin fires, so nothing reconciles.
  p.$('ing').value = PHOTO_TEXT;

  // Then one keystroke in the field that is already focused, with no focus event
  // to reconcile anything. The browser reports the pre-edit value, which is the
  // photo text the page never wrote.
  p.keystroke(PHOTO_TEXT, PHOTO_TEXT + 'X');

  assert.equal(p.state().review, true, 'it is unconfirmed photo text, not typing');
  assert.equal(p.state().verdict, null, 'and it is not checked');
  assert.equal(p.state().hash, '', 'and it is not shared');
});

// The direction of the change does not matter: a restoration that shortens the
// field, or replaces it with text of the same length, is caught the same way.
test('a field replaced with shorter text is not typing either', async () => {
  const p = await open();
  p.typeText('a long typed ingredient list with several words in it');
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.$('ing').value = 'short';
  p.keystroke('short', 'shortX');

  assert.equal(p.state().review, true, 'the replaced value goes into review');
  assert.equal(p.state().verdict, null);
});

test('an ordinary multi-character edit is still an ordinary edit', async () => {
  const p = await open();
  p.typeText('sugar');
  // An input method committing several characters at once, with the field and the
  // draft agreeing before it: no false review.
  p.keystroke('sugar', 'sugar, salt');
  assert.equal(p.state().review, false, 'no review is forced');
  assert.equal(p.state().verdict && p.state().verdict[1], 'no_forbidden', 'it is simply checked');
});

// The fail-open branch: on a browser that fires beforeinput, a keystroke always
// reports its pre-edit value, so an input without one did not come from the reader.
test('an input with no pre-edit capture goes into review', async () => {
  const p = await open();
  // The detection surface a real browser actually has. If this ever becomes false
  // in a browser, the rule degrades to the old baseline everywhere, so it is
  // asserted rather than assumed.
  assert.ok('onbeforeinput' in p.win, 'the harness window reports beforeinput support');
  assert.ok(!('BeforeInputEvent' in p.win), 'and does not invent an API that no browser has');
  p.typeText('sugar');
  assert.ok(p.state().verdict, 'ordinary typing is checked');

  // No beforeinput: autofill, a script, or an engine that does not fire it.
  p.rawInput('Sucre, gelatine de porc, rhum.');
  await tick();

  assert.equal(p.state().review, true, 'a value that arrived without a keystroke is not trusted');
  assert.equal(p.state().verdict, null, 'and is not checked');
});

// A script or an extension can dispatch an input event; a reader's keystroke is
// trusted. Only a trusted edit can be the reader's, whatever the field holds.
test('an input the browser did not generate is not the reader\'s', async () => {
  const p = await open();
  p.typeText('sugar');
  const checkedWhileTyping = p.state().checks;
  assert.ok(checkedWhileTyping > 0, 'ordinary typing is checked');

  const box = p.$('ing');
  fire(box, 'focusin');
  // A capture the page would accept: the browser reported the pre-edit value and it
  // matches the draft, so the missing-capture rule cannot catch this one. Only the
  // trust check stands between an untrusted edit and a verdict, which is the point of
  // doing it this way: an untrusted beforeinput as well would let the capture guard
  // mask a missing trust check.
  fire(box, 'beforeinput', { inputType: 'insertText' });
  box.value = 'Sucre, gelatine de porc.';
  fire(box, 'input', { inputType: 'insertText' }, { trusted: false });
  await tick();

  assert.equal(p.state().review, true, 'an untrusted edit goes into review');
  assert.equal(p.state().verdict, null, 'and is not checked');
  assert.equal(p.state().checks, checkedWhileTyping, 'and the checker is not called again');
});

// The gate is a checker that is never called, not a verdict that is not shown. Counted
// on the engine, so a change that runs the check and hides the answer fails here.
test('the checker is not called while a review is pending', async () => {
  const p = await open();
  await p.photo();
  assert.equal(p.state().review, true, 'the photo is in review');
  assert.equal(p.state().checks, 0, 'landing a photo checks nothing');

  p.click('go');
  await tick();
  assert.equal(p.state().checks, 0, 'pressing Check during a review checks nothing');
  assert.equal(p.state().verdict, null, 'and shows nothing');

  p.paste('Sucre, gelatine de porc, rhum.');
  await tick();
  assert.equal(p.state().review, true, 'a paste during the review is still unconfirmed');
  assert.equal(p.state().checks, 0, 'and checks nothing');

  p.click('photo-check');
  await tick();
  assert.equal(p.state().checks, 1, 'confirming is what lets the checker run');
  assert.ok(p.state().verdict, 'and the verdict appears');
});

// Where the browser cannot report a pre-edit value, photo text must not be able to
// enter the box at all, so the control is not offered there.
test('without beforeinput the photo button is not offered', async () => {
  const p = await open({ noBeforeInput: true });
  assert.equal(p.$('photo-btn').hidden, true, 'the button is hidden');
  assert.equal(p.$('photo-hint').hidden, true, 'and so is the line under it');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
});

// The Backspace route through the wired handlers: the correction is deleted one
// character at a time, so by the time the box is empty the text is already gone.
test('a correction deleted one Backspace at a time is still remembered', async () => {
  const p = await open();
  await p.photo();
  p.typeText('salt');

  await p.settle();
  let value = 'salt';
  for (let i = 0; i < 4; i += 1) {
    const before = value;
    value = value.slice(0, -1);
    p.keystroke(before, value);
  }
  assert.equal(p.state().text, '', 'the box is empty');
  assert.equal(p.state().review, true, 'and the review is still pending');
  p.click('photo-cancel');
  const before = p.state().checks;

  p.type('salt', 'insertFromPaste');
  await tick();
  assert.equal(p.state().review, true, 'the correction comes back into review');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
  assert.equal(p.state().checks, before, 'the checker is not called');
});

// The fast clear, at both speeds: the clear lands well inside the settle window, and the
// review still remembers the correction when it ends or when a link arrives.
test('a correction cleared before the box settles is still remembered', async () => {
  for (const settleFirst of [false, true]) {
    const ended = await open();
    await ended.photo();
    ended.typeText('salt');
    if (settleFirst) await ended.settle();
    ended.type('');
    assert.equal(ended.state().text, '', 'the box is empty');
    ended.click('photo-cancel');
    const beforeEnd = ended.state().checks;
    ended.type('salt', 'insertFromPaste');
    await tick();
    assert.equal(ended.state().review, true, 'the correction comes back into review (' + settleFirst + ')');
    assert.equal(ended.state().checks, beforeEnd, 'and the checker is not called');

    const linked = await open();
    await linked.photo();
    linked.typeText('salt');
    if (settleFirst) await linked.settle();
    linked.type('');
    const beforeLink = linked.state().checks;
    linked.win.location.hash = '#text=salt';
    fire(linked.win, 'hashchange');
    await tick();
    assert.equal(linked.state().review, true, 'the link does not get a verdict (' + settleFirst + ')');
    assert.equal(linked.state().checks, beforeLink, 'and the checker is not called');
    assert.equal(linked.state().hash, '', 'and no fragment is published');
  }
});

// The same sequence through the wired handlers: replace the reading, revert it, and then
// either end the review or follow a link carrying the correction. Neither may be checked.
test('a correction reverted before the box settles is still remembered', async () => {
  const reading = 'sugar, pork gelatin, salt';
  const correction = 'sugar, beef gelatin, salt';

  const ended = await open({ photoText: reading });
  await ended.photo();
  ended.type(correction);
  ended.type(reading);
  ended.click('photo-cancel');
  const beforeEnd = ended.state().checks;
  ended.type(correction, 'insertFromPaste');
  await tick();
  assert.equal(ended.state().review, true, 'the correction comes back into review');
  assert.equal(ended.state().checks, beforeEnd, 'and the checker is not called');

  const linked = await open({ photoText: reading });
  await linked.photo();
  linked.type(correction);
  linked.type(reading);
  const beforeLink = linked.state().checks;
  linked.win.location.hash = '#text=' + encodeURIComponent(correction);
  fire(linked.win, 'hashchange');
  await tick();
  assert.equal(linked.state().review, true, 'the link does not get a verdict');
  assert.equal(linked.state().checks, beforeLink, 'and the checker is not called');
  assert.equal(linked.state().hash, '', 'and no fragment is published');
});

// A reload keeps the review's own set, not only its text: a correction that was settled
// before the reload is still remembered after it.
test('a correction survives a reload with the review still pending', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  first.typeText('salt');
  await first.settle();
  first.type('');
  assert.equal(first.state().text, '', 'the box is empty before the reload');

  const second = await open({ storage });
  assert.equal(second.state().review, true, 'the review comes back');
  second.click('photo-cancel');
  const before = second.state().checks;

  second.type('salt', 'insertFromPaste');
  await tick();
  assert.equal(second.state().review, true, 'the correction comes back into review');
  assert.equal(second.state().verdict, null, 'and nothing is checked');
  assert.equal(second.state().checks, before, 'the checker is not called');
});

// A burst of typing is ordinary use, so it must not be able to fill the review's memory
// and push out the correction: the text counts when the box settles, and a settled
// correction is already in the set before the burst starts.
test('a burst of typing does not evict the correction', async () => {
  const p = await open();
  await p.photo();
  p.typeText('salt');
  await p.settle();

  let value = 'salt';
  for (let i = 0; i < 24; i += 1) {
    const before = value;
    value += 'x';
    p.keystroke(before, value);
  }
  p.click('photo-cancel');
  const before = p.state().checks;

  p.type('salt', 'insertFromPaste');
  await tick();
  assert.equal(p.state().review, true, 'the correction is still remembered');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
  assert.equal(p.state().checks, before, 'the checker is not called');
});

// A link carrying the first review's text, arriving while a second review is open: the
// persistent memory is consulted there too, not only outside a review.
test('a link carrying the first review text is caught during the second review', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  const firstText = first.state().text;
  first.click('photo-cancel');

  const second = await open({ storage, photoText: 'milk, sugar, salt' });
  await second.photo();
  assert.equal(second.state().review, true, 'a second review is open');
  const before = second.state().checks;

  second.win.location.hash = '#text=' + encodeURIComponent(firstText);
  fire(second.win, 'hashchange');
  await tick();

  assert.equal(second.state().review, true, 'the first review text is not checked');
  assert.equal(second.state().verdict, null, 'nothing is shown');
  assert.equal(second.state().checks, before, 'the checker is not called');
});

// The clear-then-link route: correct a misread, clear the box, and follow a link that
// carries the correction before discarding. The box is empty, so the review's own set is
// the only thing that can recognise the text.
test('a link carrying the correction after the box is cleared still goes back into review', async () => {
  const p = await open();
  await p.photo();
  p.typeText('salt');
  await p.settle();
  p.type('');
  assert.equal(p.state().text, '', 'the box is empty');
  const before = p.state().checks;

  p.win.location.hash = '#text=salt';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.state().review, true, 'the link does not get a verdict');
  assert.equal(p.state().verdict, null, 'nothing is checked');
  assert.equal(p.state().checks, before, 'the checker is not called');
  assert.equal(p.state().hash, '', 'and no fragment is published');
});

// Codex's sequence, at the page: correct a misread, clear the box, discard, paste the
// correction. The clear is what empties the text the discard would have written.
test('a correction survives clearing the box and discarding', async () => {
  const p = await open();
  await p.photo();
  p.typeText('salt');
  assert.equal(p.state().review, true, 'the correction is in review');
  await p.settle();

  p.type('');
  assert.equal(p.state().text, '', 'the box is empty');
  p.click('photo-cancel');
  const before = p.state().checks;

  // The reader clicks back into the field and pastes. Refocusing is what makes the
  // paste an authored edit rather than a value arriving from nowhere, which is the
  // case that has to be judged by the memory.
  p.type('salt', 'insertFromPaste');
  await tick();
  assert.equal(p.state().review, true, 'the correction comes back into review');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
  assert.equal(p.state().checks, before, 'the checker is not called');
});

// The same four forms through the page: each one arrives as a marked link and as an
// unmarked one, and each has to land in review with nothing checked and no fragment
// left in the address bar.
test('a link carrying a variant of the review text still goes back into review', async () => {
  const variants = [
    ['Gelatin', 'a case variant'],
    ['gelatin ', 'a trailing space'],
    ['gela\u200Btin', 'a zero-width space'],
    ['gelati\u0301n', 'a decomposed accent'],
  ];
  for (const [variant, label] of variants) {
    for (const marked of [true, false]) {
      const p = await open();
      await p.photo();
      p.typeText('gelat\u00EDn');
      assert.equal(p.state().review, true, label + ': the correction is in review');
      const before = p.state().checks;

      p.win.location.hash = '#text=' + encodeURIComponent(variant) + (marked ? '&photo=1' : '');
      fire(p.win, 'hashchange');
      await tick();

      const where = label + (marked ? ', marked link' : ', unmarked link');
      assert.equal(p.state().review, true, where + ': it stays in review');
      assert.equal(p.state().verdict, null, where + ': nothing is checked');
      assert.equal(p.state().checks, before, where + ': the checker is not called');
      assert.equal(p.state().hash, '', where + ': and no fragment is published');
    }
  }
});

// The same ordering, at the page. A link marked photo=1 carrying the text the review is
// holding is a link carrying unconfirmed photo text, whatever the marker says.
test('a marked link carrying the review text goes back into review', async () => {
  const corrected = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const p = await open();
  await p.photo();
  p.typeText(corrected);
  assert.equal(p.state().review, true, 'the correction is still in review');

  p.win.location.hash = '#text=' + encodeURIComponent(corrected) + '&photo=1';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.state().review, true, 'the marked link does not buy a verdict');
  assert.equal(p.state().verdict, null, 'nothing is checked');
  assert.equal(p.state().checks, 0, 'and the checker is not called');
  assert.equal(p.state().hash, '', 'and no fragment is published');
});

// An example is classified from the same memory, and an example is where the ordering
// is visible: it is matched exactly, so it is only caught if the text the review is
// holding was written down before the example was classified.
test('an example carrying the review text goes back into review', async () => {
  const corrected = 'Sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, acide citrique, sel.';
  const p = await open({ exampleText: corrected });
  await p.photo();
  p.typeText(corrected);
  assert.equal(p.state().review, true, 'the correction is still in review');

  p.clickExample();
  await tick();

  assert.equal(p.state().review, true, 'the example does not buy a verdict');
  assert.equal(p.state().verdict, null, 'nothing is checked');
  assert.equal(p.state().checks, 0, 'and the checker is not called');
});

// A link marked photo=1 says a photo produced its text and it was confirmed. Where the
// page cannot report a pre-edit value it has nothing to check that claim with, so it
// does not trust the marker: the text is shown with the warning and needs confirming.
test('without beforeinput a marked link is not trusted', async () => {
  const p = await open({ noBeforeInput: true, hash: '#text=' + encodeURIComponent(PHOTO_TEXT) + '&photo=1' });
  assert.equal(p.state().review, true, 'the marker does not buy a verdict');
  assert.equal(p.state().verdict, null, 'nothing is checked');
  assert.equal(p.state().checks, 0, 'and the checker is not called');
});

// And the text a review was holding there is remembered even though the review is not
// shown: a link carrying it is recognised rather than checked as something new.
test('without beforeinput the text of a dropped review is still remembered', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  assert.equal(first.state().review, true, 'a review was pending');

  const second = await open({ storage, noBeforeInput: true, hash: '#text=' + encodeURIComponent(PHOTO_TEXT) });
  assert.equal(second.state().review, true, 'the link carrying it is not checked');
  assert.equal(second.state().verdict, null, 'nothing is shown');
  assert.equal(second.state().checks, 0, 'and the checker is not called');
});

// Hiding the control mitigates the interface; the handler is where a photo actually
// enters, so the support guard has to be on the handler too.// Hiding the control mitigates the interface; the handler is where a photo actually
// enters, so the support guard has to be on the handler too.
test('without beforeinput a photo cannot be loaded through the handler', async () => {
  const p = await open({ noBeforeInput: true });
  await p.photo();

  assert.equal(p.state().review, false, 'no review is shown');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
  assert.equal(p.$('ing').value, '', 'and no text entered the box');
});

// The same guard on the way back in: a review stored by a browser that can report a
// pre-edit value is not shown by one that cannot, because there the rule behind it
// does not exist.
test('without beforeinput a restored review is dropped rather than shown', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  assert.equal(first.state().review, true, 'a review was pending');

  const second = await open({ storage, noBeforeInput: true });
  assert.equal(second.state().review, false, 'it is not shown where the rule cannot run');
  assert.equal(second.$('ing').value, '', 'and its text is not put in the box');
  assert.equal(second.state().verdict, null, 'and nothing is checked');
});

// A beforeinput whose default action was prevented produced no edit, so the value it
// reported was never replaced and cannot describe the edit that follows it.
test('a cancelled beforeinput hands nothing to the edit after it', async () => {
  const p = await open();
  p.typeText('sugar');
  const box = p.$('ing');

  // A listener of the page's own cancels the edit, which is what an input mask or an
  // extension does: the beforeinput is real, and no edit follows it.
  p.doc.addEventListener('beforeinput', (event) => event.preventDefault());
  fire(box, 'beforeinput', {
    inputType: 'insertText',
    preventDefault() { this.defaultPrevented = true; },
  });
  // In the same task, before any timer could clear the capture, something else
  // writes the field.
  box.value = 'Sucre, gelatine de porc, rhum.';
  fire(box, 'input', { inputType: 'insertText' });

  assert.equal(p.state().review, true, 'the cancelled capture does not make it authored');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
});

// A capture belongs to an edit in a focused field. Leaving the field ends it, so a
// value written after the reader has gone cannot be judged against what was there
// before they left.
test('leaving the field ends the capture it belonged to', async () => {
  const p = await open();
  p.typeText('sugar');
  const box = p.$('ing');

  fire(box, 'beforeinput', { inputType: 'insertText' });
  fire(box, 'focusout');
  fire(box, 'focusin');
  box.value = 'Sucre, gelatine de porc, rhum.';
  fire(box, 'input', { inputType: 'insertText' });

  assert.equal(p.state().review, true, 'the capture did not survive the focus loss');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
});

// A replacement drops the field's focus with it, and no focusout fires for a node
// that is removed, so the page has to say so itself: otherwise the guard that
// needs the reader to have been in the field stops protecting anything.
test('replacing a focused field leaves nothing focused behind', async () => {
  const p = await open();
  await p.photo();
  const box = p.$('ing');
  fire(box, 'focusin');
  assert.equal(p.state().review, true, 'the photo is in review');

  p.click('photo-cancel');
  const fresh = p.$('ing');
  assert.notEqual(fresh, box, 'the element is new');

  // A scripted edit on the new node, with a capture of its own and no reader
  // anywhere near it.
  fire(fresh, 'beforeinput', { inputType: 'insertText' });
  fresh.value = 'sugar, gelatin';
  fire(fresh, 'input', { inputType: 'insertText' });
  await tick();

  assert.equal(p.state().review, true, 'the reader was not in this field, so it is not their text');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
});

// A beforeinput whose edit never happens leaves nothing behind: the capture is only
// good for the dispatch it belongs to, and a later edit must not inherit it.
test('a capture with no edit after it does not decide the next one', async () => {
  const p = await open();
  p.typeText('sugar');
  const box = p.$('ing');

  // A beforeinput that is cancelled: no input event follows it.
  fire(box, 'beforeinput', { inputType: 'insertText' });
  await tick();

  // Then a value arrives on the same node, with no capture of its own.
  box.value = 'Sucre, gelatine de porc, rhum.';
  fire(box, 'input', { inputType: 'insertText' });

  assert.equal(p.state().review, true, 'the stale capture does not make it authored');
  assert.equal(p.state().verdict, null, 'and nothing is checked');
});

// On a browser that never fires beforeinput the capture cannot exist, so the page
// keeps the behaviour it had before this rule rather than failing every edit.
test('without beforeinput an ordinary edit is still authored', async () => {
  const p = await open({ noBeforeInput: true });
  p.rawInput('sugar, gelatin');
  await tick();

  assert.equal(p.state().review, false, 'no review is forced');
  assert.ok(p.state().verdict, 'and the text is checked');
});

// A paste is not a special case: it is authored when the field agreed with the
// draft, and unconfirmed when the field had already been changed by something else.
test('a paste is judged by the same rule as any other edit', async () => {
  const p = await open();
  p.typeText('sugar');

  // A paste into the field the page is still holding.
  p.type('sugar, gelatin', 'insertFromPaste');
  assert.equal(p.state().review, false, 'a paste into an agreeing field is authored');
  assert.ok(p.state().verdict, 'and is checked');

  // A paste after something else changed the field behind the page's back, with
  // the field still focused so nothing reconciles it first.
  p.$('ing').value = 'Sucre, gelatine de porc.';
  p.paste('Sucre, gelatine de porc, rhum.');
  assert.equal(p.state().review, true, 'a paste into a field that had diverged is not trusted');
  assert.equal(p.state().verdict, null);
});

test('a stale request cannot commit after a confirm', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const p = await open({
    fetch: async (url) => {
      if (String(url).includes('rules.json')) return { json: async () => RULES };
      await held;
      return { json: async () => ({ status: 1, product: { product_name: 'Sugar', ingredients_text: 'sugar' } }) };
    },
  });
  await p.photo();
  const photoText = p.state().text;

  // A barcode lookup starts, then the reader confirms the photo.
  p.$('ean').value = '3103220009208';
  p.click('go');
  await tick();
  p.click('photo-check');
  await tick();
  assert.equal(p.state().verdict && p.state().verdict[1], 'haram', 'the photo text is checked');

  // The lookup answers into a draft that has moved on.
  release();
  await tick();
  await tick();
  assert.equal(p.state().text, photoText, 'the barcode did not replace the text');
  assert.equal(p.state().verdict && p.state().verdict[1], 'haram', 'nor the verdict');
  assert.ok(p.state().hash.includes('photo=1'), 'nor the fragment, which still carries the photo marker');
});

test('the report link carries no text while there is no verdict', async () => {
  const p = await open();
  p.typeText('sugar, gelatin');
  await tick();
  assert.ok(p.state().reportHref.includes('ingredients'), 'with a verdict the link carries the text');

  // A photo replaces the text, so there is no verdict to report on.
  await p.photo();
  assert.equal(p.state().review, true);
  assert.ok(!p.state().reportHref.includes('ingredients'), 'a pending photo is not serialised into a GitHub link');
  assert.ok(!p.state().reportHref.includes('gelatine'), 'and none of its text is there');

  // The name handler rebuilds the link directly, which is the route that used to
  // serialise whatever was in the box.
  const name = p.$('tc-name');
  name.value = 'pending photo';
  fire(name, 'input');
  assert.ok(!p.state().reportHref.includes('ingredients'), 'and the name handler does not serialise it either');
  assert.ok(!p.state().reportHref.includes('gelatine'));

  p.click('photo-check');
  await tick();
  assert.ok(p.state().reportHref.includes('ingredients'), 'once confirmed, the link may carry the text');
});

// A barcode answer and a link carrying the same text are not the same draft: the
// barcode has a product behind it and a fresh load of that link has none.
test('a same-text fragment does not leave a barcode answer standing', async () => {
  const p = await open({
    fetch: async (url) => {
      if (String(url).includes('rules.json')) return { json: async () => RULES };
      return {
        json: async () => ({
          status: 1,
          product: { product_name: 'Gummies', ingredients_text: 'sugar, gelatin', labels_tags: ['en:halal'], additives_tags: [], ingredients_tags: [] },
        }),
      };
    },
  });

  p.$('ean').value = '3103220009208';
  p.click('go');
  await tick();
  await tick();
  assert.equal(p.state().verdict && p.state().verdict[1], 'halal_certified', 'the barcode certified it');

  p.win.location.hash = '#text=' + encodeURIComponent('sugar, gelatin');
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.state().verdict && p.state().verdict[1], 'doubtful', 'the link decides, not the barcode');
  assert.ok(!p.state().text.includes('halal'), 'and no certification survives');
});

// A failure ends its request, so a late progress line cannot come back over it.
test('a failed recognition is not overwritten by a late progress line', async () => {
  const ocr = makeOcr();
  ocr.state.rejects = true;
  const p = await open({ ocr });

  await p.photo();
  for (let i = 0; i < 10 && !p.$('photo-status').textContent; i += 1) await tick();
  assert.equal(p.state().review, false, 'nothing to review');

  const late = ocr.state.lastOptions && ocr.state.lastOptions.onProgress;
  if (late) late();
  await tick();

  const status = p.$('photo-status').textContent;
  assert.equal(status, 'Text recognition failed.', 'the failure stands, and a late progress line cannot replace it');
  assert.equal(p.state().review, false, 'and no review opened behind it');
});

// A review restored after a reload keeps its tombstone, so the second line of
// defence still works for that draft: a link supplying the identical words goes
// back into review rather than in as checkable text.
test('a review restored after a reload still knows its photo text', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  const photoText = first.state().text;
  assert.equal(first.state().review, true);

  // A reload: a fresh document, the same storage, and an example link that
  // happens to carry the identical words.
  const second = await open({ storage, exampleText: photoText });
  assert.equal(second.state().review, true, 'the review comes back');
  assert.equal(second.state().text, photoText);

  second.clickExample();
  await tick();

  assert.equal(second.state().review, true, 'the restored review recognises its own text');
  assert.equal(second.state().verdict, null, 'and does not check it');
});

// The same text, one moment apart: on a fragment change the page asks the tombstone
// question, and a fragment the page opens with must get the same answer. Two paths
// to one question, one rule.
test('a link the page opens with is judged by the tombstone too', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  const photoText = first.state().text;
  first.click('photo-cancel');

  const second = await open({ storage, hash: '#text=' + encodeURIComponent(photoText) });
  assert.equal(second.state().review, true, 'the restored tombstone catches it on the first load');
  assert.equal(second.state().verdict, null, 'and nothing is checked');
  assert.equal(second.state().hash, '', 'and the fragment is not left in the address bar');
});

// The tombstone and the pending review are stored apart, so one write failing cannot
// destroy the other.
test('a failed write does not delete the tombstone already stored', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  const photoText = first.state().text;
  first.click('photo-cancel');
  assert.equal(first.state().review, false, 'the photo is discarded');

  let writes = 0;
  const failing = {
    getItem: storage.getItem,
    removeItem: storage.removeItem,
    setItem(key, value) {
      writes += 1;
      if (writes > 2) throw new Error('quota');
      storage.setItem(key, value);
    },
  };
  const second = await open({ storage: failing });
  second.type('sugar');
  await tick();

  const third = await open({ storage });
  third.type(photoText);
  assert.equal(third.state().review, true, 'the tombstone survived the failed write');
});

// The tombstone has to outlive the page: a reader who discards a photo, reloads,
// and then pastes the words they remember is pasting a photo's text.
test('a discarded photo text is still recognised after a reload', async () => {
  const storage = memoryStorage();
  const first = await open({ storage });
  await first.photo();
  const photoText = first.state().text;
  first.click('photo-cancel');
  assert.equal(first.state().review, false, 'the photo is discarded');

  const second = await open({ storage });
  assert.equal(second.state().review, false, 'there is no review to restore');

  second.type(photoText);
  assert.equal(second.state().review, true, 'the discarded text is still a photo text after a reload');
  assert.equal(second.state().verdict, null, 'and is not checked');
});

test('a malformed fragment is stripped and decides nothing', async () => {
  const p = await open();
  await p.photo();
  assert.equal(p.state().review, true);

  p.win.location.hash = '#text=salt&text=%';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.win.location.hash, '', 'the fragment is removed');
  assert.equal(p.state().review, true, 'the review continues');
  assert.equal(p.state().verdict, null, 'and nothing was checked');
});

// The settle transition writes down text the box was already holding. It used to clear the
// status line on its way, which wiped the low-confidence warning 250 ms after the photo
// landed, while the reader was still reading it.
test('a low-confidence warning is not wiped when the box settles', async () => {
  const ocr = makeOcr(PHOTO_TEXT);
  ocr.recognise = async () => ({ text: PHOTO_TEXT, confidence: 30 });
  const p = await open({ ocr });
  await p.photo();

  const shown = p.$('photo-status').textContent;
  assert.ok(shown.trim().length > 0, 'the warning is shown when the photo lands');
  await p.settle();
  assert.equal(p.$('photo-status').textContent, shown, 'and it is still there once the box has settled');
});

// The same settle used to land inside a request that had just started, moving the draft and
// making the request stale: its answer was dropped without a word.
test('a photo chosen during a review is not dropped when the box settles', async () => {
  let release = null;
  let calls = 0;
  const ocr = makeOcr(PHOTO_TEXT);
  const recognise = ocr.recognise;
  ocr.recognise = (file, options) => {
    calls += 1;
    if (calls === 1) return recognise(file, options);
    return new Promise((resolve) => { release = () => resolve({ text: 'sucre, sel', confidence: 90 }); });
  };

  const p = await open({ ocr });
  await p.photo();
  assert.equal(p.state().review, true, 'the first photo is under review');

  const input = p.$('photo-file');
  input.files = [{ name: 'second.jpg', size: 1000 }];
  fire(input, 'change');
  await p.settle();
  assert.ok(release, 'the second read started');
  release();
  await tick();
  await tick();

  assert.equal(p.$('ing').value, 'sucre, sel', 'the second photo landed');
});

// The busy line is shown while the reader is still loading, which is exactly when its copy
// does not exist yet. A second photo chosen then used to say nothing at all.
test('a second photo chosen before the reader has loaded still says it is busy', async () => {
  const p = await open();
  const input = p.$('photo-file');
  input.files = [{ name: 'first.jpg', size: 1000 }];
  fire(input, 'change');
  input.files = [{ name: 'second.jpg', size: 1000 }];
  fire(input, 'change');

  assert.ok(p.$('photo-status').textContent.trim().length > 0, 'the busy line is not blank');
  await tick();
  await tick();
  await tick();
});

// The stamp points at the payload. Written first, a payload write that fails for size leaves
// a new stamp over an old payload, and the whole tombstone is dropped on the next load.
test('the tombstone payload is written before the stamp that points at it', async () => {
  const order = [];
  const base = memoryStorage();
  const storage = {
    getItem: base.getItem,
    removeItem: base.removeItem,
    setItem: (key, value) => { order.push(key); base.setItem(key, value); },
  };
  const p = await open({ storage });
  await p.photo();
  p.click('photo-cancel');

  const tombstone = order.filter((key) => key.indexOf('openhalal-photo-held') === 0);
  assert.deepEqual(tombstone.slice(0, 2), ['openhalal-photo-held', 'openhalal-photo-held-stamp'], 'the payload goes first');
});

test('a tombstone write that fails for size leaves the one already stored alone', async () => {
  const base = memoryStorage();
  let fail = false;
  const storage = {
    getItem: base.getItem,
    removeItem: base.removeItem,
    setItem: (key, value) => {
      if (fail && key === 'openhalal-photo-held') {
        fail = false;
        throw new Error('QuotaExceededError');
      }
      base.setItem(key, value);
    },
  };

  const first = await open({ storage });
  await first.photo();
  first.click('photo-cancel');

  const second = await open({ storage, photoText: 'sucre, sel, colorant: carmin' });
  await second.photo();
  fail = true;
  second.click('photo-cancel');

  // A new page on the same storage, pasting the first photo's text.
  const third = await open({ storage });
  const box = third.$('ing');
  fire(box, 'focusin');
  fire(box, 'beforeinput', { inputType: 'insertFromPaste', value: '' });
  box.value = PHOTO_TEXT;
  fire(box, 'input', { inputType: 'insertFromPaste' });
  await tick();

  assert.equal(third.state().review, true, 'the earlier tombstone survived the failed write');
  assert.equal(third.state().verdict, null, 'and the text is not checked');
});

test('a link carrying the discarded photo text goes back into review', async () => {
  const p = await open();
  await p.photo();
  const photoText = p.state().text;
  p.click('photo-cancel');

  // A back or forward entry, or a pasted link, carrying the same words.
  p.win.location.hash = '#text=' + encodeURIComponent(photoText);
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.state().review, true, 'the held photo text is recognised whatever way it arrives');
  assert.equal(p.state().verdict, null);
});

// The maintainer's first blocking case: an old green verdict must not sit under a barcode
// while its lookup runs, or after it fails.
test('the old verdict is hidden while a barcode lookup runs and stays hidden when it fails', async () => {
  let release = null;
  const pending = new Promise((resolve) => { release = resolve; });
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : pending),
  });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  assert.equal(p.state().verdict, null, 'the old verdict is hidden while the lookup runs');

  release({ json: async () => ({ status: 0 }) });
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'and it stays hidden when the product is not found');
});

test('the old verdict stays hidden when a barcode lookup cannot be reached', async () => {
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.reject(new Error('offline'))),
  });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'the old verdict is not left standing');
});

// The hiding is about the text the panel was computed for, not about the panel staying
// empty forever: a re-render for another reason must not put the hidden verdict back.
// Changing the interface language re-renders every line, so it is the shortest way to
// ask the page to draw itself again after a lookup failed.
test('a language change does not bring a hidden verdict back after a failed lookup', async () => {
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.reject(new Error('offline'))),
  });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'the failed lookup hid the old verdict');

  const lang = p.$('lang');
  lang.value = 'fr';
  fire(lang, 'change');
  await tick();
  assert.equal(p.state().verdict, null, 'and the re-render does not draw it again');
  assert.equal(p.$('out').innerHTML, '', 'the result panel is still empty');
});

// A photo that fails, or that reads nothing, is a request that ends without a new state.
// The verdict that was on screen belongs to the text that is still in the box, but the
// reader is looking at a photo, so it must not be shown for the read that failed.
test('a photo that reads nothing or fails does not leave the previous verdict on screen', async () => {
  const ocr = makeOcr('');
  const p = await open({ ocr: ocr });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  // A blank photo: the reader finds no text at all.
  await p.photo();
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'an empty read leaves no verdict on screen');
  assert.equal(p.state().text, 'water, sugar, salt', 'and the box keeps the text it had');

  // A read that throws: the same rule, by the other door. The verdict is put back on
  // screen first, so the failure has a visible one to remove.
  p.typeText('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the text is checked again');
  ocr.state.rejects = true;
  await p.photo();
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'a failed read leaves no verdict on screen either');
});

// Declining the replace question means "keep what I had", so the verdict the reader was
// looking at comes back: the photo was thrown away, and no new text arrived to take the
// panel's place.
test('declining to replace the text brings the old verdict back', async () => {
  // The photo would give a different verdict, so a wrong one coming back would show.
  const p = await open({ photoText: 'pork gelatin' });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.win.confirm = () => false;
  await p.photo();
  await tick();
  await tick();

  assert.equal(p.state().text, 'water, sugar, salt', 'the text the reader kept is still there');
  assert.equal(p.state().review, false, 'and no photo text was put under review');
  assert.ok(p.state().verdict, 'a verdict is visible again');
  assert.equal(p.state().verdict[1], 'no_forbidden', 'and it is the kept text own verdict');
});

// A hash that carries no text ends whatever was running: the answer to a lookup started
// on the page the reader left must not land on the page they went back to, and the panel
// goes back to the visibility it had before that lookup started.
test('going back to a URL with no fragment does not let a late answer land on it', async () => {
  let release = null;
  const pending = new Promise((resolve) => { release = resolve; });
  const p = await open({
    hash: '#text=' + encodeURIComponent('water, sugar, salt'),
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : pending),
  });

  await tick();
  assert.ok(p.state().verdict, 'the shared text is checked');
  const textBefore = p.state().text;

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  assert.equal(p.state().verdict, null, 'the lookup hid the verdict');

  p.win.location.hash = '';
  fire(p.win, 'hashchange');
  await tick();

  release({ json: async () => ({ status: 1, product: {
    product_name: 'Late Product', ingredients_text: 'pork gelatin', labels_tags: [], additives_tags: [],
    ingredients_tags: ['en:pork-gelatin'] } }) });
  await tick();
  await tick();

  assert.equal(p.state().text, textBefore, 'the late answer did not replace the text');
  assert.ok(!/Late Product/.test(p.$('out').innerHTML || ''), 'and did not commit over the page');
  assert.ok(p.state().verdict, 'the panel is back to the visibility it had before the lookup');
});

// A section link is the same page, so a lookup running there is still the reader's: it
// must land, and the panel must stay hidden until it does.
test('a section link does not drop a lookup that is still running', async () => {
  let release = null;
  const pending = new Promise((resolve) => { release = resolve; });
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : pending),
  });

  p.type('water, sugar, salt');
  await tick();
  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  assert.equal(p.state().verdict, null, 'the lookup hid the verdict');

  p.win.location.hash = '#contribute';
  fire(p.win, 'hashchange');
  await tick();
  assert.equal(p.state().verdict, null, 'the section link does not put the old verdict back');

  release({ json: async () => ({ status: 1, product: {
    product_name: 'Late Product', ingredients_text: 'water, sugar, salt', labels_tags: [], additives_tags: [],
    ingredients_tags: [] } }) });
  await tick();
  await tick();

  assert.ok(/Late Product/.test(p.$('out').innerHTML || ''), 'and the answer still lands');
});

// A section link is not a link with nothing in it: with an empty editor the anchor the
// reader asked for stays in the address bar.
test('a section link with an empty editor keeps the anchor', async () => {
  const p = await open();
  assert.equal(p.$('ing').value, '', 'the editor is empty');

  p.win.location.hash = '#contribute';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.win.location.hash, '#contribute', 'the anchor stays');
});

// Settling must not undo the navigation: the address the reader went back to stands,
// rather than being rewritten to the fragment they left.
test('going back to a bare URL leaves the address bar bare', async () => {
  let release = null;
  const pending = new Promise((resolve) => { release = resolve; });
  const p = await open({
    hash: '#text=' + encodeURIComponent('water, sugar, salt'),
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : pending),
  });

  await tick();
  assert.ok(p.state().verdict, 'the shared text is checked');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();

  p.win.location.hash = '';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.win.location.hash, '', 'the address bar is left bare');
  assert.ok(p.state().verdict, 'and the verdict is visible again');

  release({ json: async () => ({ status: 0 }) });
  await tick();
  await tick();
});

// The status line belongs to the page the reader left even when nothing is running: a
// lookup that already failed has no active request, and its line must still go.
test('a failed lookup leaves no notice behind when the reader goes back to a bare URL', async () => {
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.resolve({ json: async () => ({ status: 0 }) })),
  });

  p.type('water, sugar, salt');
  await tick();
  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  await tick();
  assert.ok(/not found/i.test(p.$('photo-status').textContent || ''), 'the failure line is showing');

  p.win.location.hash = '';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.$('photo-status').textContent, '', 'and it is gone once the reader has left');
});

// The name field belongs to the panel: once the panel is gone, an edited name is not
// still "dirty", so the next product gets its suggestion instead of a blank field.
test('a name typed before the box was cleared does not blank the next product name', async () => {
  let which = 0;
  const products = [
    { product_name: 'Spring Water', ingredients_text: 'water, sugar, salt' },
    { product_name: 'Gummy Bears', ingredients_text: 'glucose syrup, gelatin' },
  ];
  const p = await open({
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.resolve({ json: async () => ({ status: 1, product: Object.assign({
        labels_tags: [], additives_tags: [], ingredients_tags: [] }, products[which++]) }) })),
  });

  p.$('ean').value = '1111111111111';
  p.click('go');
  await tick();
  await tick();
  assert.equal(p.$('tc-name').value, 'Spring Water', 'the first product suggests its name');

  const name = p.$('tc-name');
  name.value = 'My own name';
  fire(name, 'input');
  assert.equal(p.state().panel, true);
  p.rawInput('');
  await tick();
  assert.equal(p.state().panel, false, 'the panel goes with the text');

  // The next text arrives as typing, which is the path that does not reset the flag
  // for the reader, and it still gets a suggestion.
  p.typeText('pork gelatin, sugar, water');
  await tick();
  assert.equal(p.$('tc-name').value, 'pork gelatin, sugar, water', 'the next text suggests its name');
});

// Declining puts back the visibility the reader had before the photo, and nothing more:
// a panel an earlier failed lookup had already hidden must not come back on the way out.
test('declining to replace does not bring back a verdict a failed lookup hid', async () => {
  const p = await open({
    photoText: 'sugar, salt',
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.reject(new Error('offline'))),
  });

  p.type('water, sugar, salt');
  await tick();
  assert.ok(p.state().verdict, 'the typed text is checked');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  await tick();
  assert.equal(p.state().verdict, null, 'the failed lookup hid the verdict');

  p.win.confirm = () => false;
  await p.photo();
  await tick();
  await tick();

  assert.equal(p.state().text, 'water, sugar, salt', 'the text the reader kept is still there');
  assert.equal(p.state().review, false, 'and no photo text was put under review');
  assert.equal(p.state().verdict, null, 'and the hidden verdict stays hidden');
});

// The maintainer's second blocking case: a barcode answer whose text happens to match a
// discarded photo's text must keep the product data that decides its verdict.
test('a barcode answer keeps the tags that make its verdict', async () => {
  const p = await open({
    photoText: 'sugar, salt',
    fetch: (url) => (String(url).includes('rules.json')
      ? Promise.resolve({ json: async () => RULES })
      : Promise.resolve({
        json: async () => ({
          status: 1,
          product: {
            product_name: 'Gummies',
            ingredients_text: 'sugar, salt',
            labels_tags: [],
            additives_tags: [],
            ingredients_tags: ['en:pork-gelatin'],
          },
        }),
      })),
  });

  // A photo that reads the same words, then discarded: the page remembers them.
  await p.photo();
  assert.equal(p.state().text, 'sugar, salt', 'the photo read the words the barcode answer will carry');
  p.click('photo-cancel');

  p.$('ean').value = '3017620422003';
  p.click('go');
  await tick();
  await tick();

  assert.equal(p.state().review, false, 'a barcode answer is not photo text coming back');
  assert.ok(p.state().verdict, 'and it is checked');
  assert.equal(p.state().verdict[1], 'haram', 'the product tag still decides the verdict');
});

// A long label is remembered at both ends, so the line the reader copies off the end of
// it is not checked as if they had typed it. Only its first 400 characters used to be
// kept, and a line from past that point came back as typed text with a verdict and no
// confirmation.
test('a line from the end of a long photo text is not checkable after a discard', async () => {
  const head = 'sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, ';
  const tailLine = 'gelatine de porc, conservateur: sorbate de potassium.';
  let long = '';
  while (long.length < 430) long += head;
  long = long.trim() + ' ' + tailLine;

  const p = await open({ photoText: long });
  await p.photo();
  p.click('photo-cancel');
  assert.equal(p.state().review, false, 'the photo is discarded');
  assert.equal(p.state().text, '', 'and the box is empty');
  const before = p.state().checks;

  // The reader clicking into the empty box and pasting: the browser reports the value
  // it is about to replace, so this is an authored edit and the memory is what decides
  // it. A paste with no capture in front of it is decided by the unauthored rule
  // instead, which would pass this test whether the memory held the tail or not.
  // The field is replaced by a discard, so it is looked up again for each paste rather
  // than held.
  const pasteLine = (line) => {
    const box = p.$('ing');
    fire(box, 'focusin');
    fire(box, 'beforeinput', { inputType: 'insertFromPaste', value: '' });
    box.value = line;
    fire(box, 'input', { inputType: 'insertFromPaste' });
  };

  pasteLine(tailLine);
  await tick();
  assert.equal(p.state().review, true, 'the line from the end goes back into review');
  assert.equal(p.state().verdict, null, 'and is not checked');
  assert.equal(p.state().checks, before, 'the checker is not called');

  p.click('photo-cancel');
  pasteLine('sucre, sirop de glucose');
  await tick();
  assert.equal(p.state().review, true, 'the line from the start does too');
  assert.equal(p.state().verdict, null);
  assert.equal(p.state().checks, before, 'and the checker is still not called');
});

// The documented bound, not a regression: recognition starts at eight characters, so a
// shorter fragment typed back after a discard is typed text and is checked as such.
test('policy: a fragment under eight characters typed after a discard is checked as typed', async () => {
  const p = await open({ photoText: 'sugar, salt' });
  await p.photo();
  assert.equal(p.state().review, true, 'the photo is in review');
  p.click('photo-cancel');
  assert.equal(p.state().review, false, 'and then discarded');

  p.typeText('salt');
  await tick();
  assert.equal(p.state().review, false, 'no confirmation is asked for it');
  assert.ok(p.state().verdict, 'and the four-letter fragment is checked');
});

// The documented bound, not a regression: a long text is remembered at its two ends, so
// a phrase from its middle is typed text when it comes back and is checked as such.
test('policy: a phrase from the middle of a long discarded label is checked as typed', async () => {
  const head = 'sucre, sirop de glucose, gelatine de porc, arome naturel de rhum, ';
  const middle = 'conservateur: sorbate de potassium, colorant caramel ordinaire';
  const long = head.repeat(20) + middle + head.repeat(20);
  assert.ok(long.indexOf(middle) > 400, 'the phrase sits past the first 400 characters');
  assert.ok(long.length - long.indexOf(middle) - middle.length > 400, 'and before the last 400');

  const p = await open({ photoText: long });
  await p.photo();
  assert.equal(p.state().review, true, 'the photo is in review');
  p.click('photo-cancel');
  assert.equal(p.state().review, false, 'and then discarded');

  p.typeText(middle);
  await tick();
  assert.equal(p.state().review, false, 'no confirmation is asked for it');
  assert.ok(p.state().verdict, 'and the phrase from the middle is checked');
});

// The marker in a link is advisory: it says a photo produced the text, and it
// cannot override what the page already knows about that exact text.
test('a link marked as a confirmed photo cannot check the text it says was discarded', async () => {
  const p = await open();
  await p.photo();
  const photoText = p.state().text;
  p.click('photo-cancel');
  assert.equal(p.state().review, false, 'the photo is discarded');

  // The same words, arriving with the marker a confirmed photo's own link carries.
  p.win.location.hash = '#text=' + encodeURIComponent(photoText) + '&photo=1';
  fire(p.win, 'hashchange');
  await tick();

  assert.equal(p.state().review, true, 'the discarded text comes back under review');
  assert.equal(p.state().verdict, null, 'and is not checked');
  assert.equal(p.state().hash, '', 'and is not left in the address bar');
});

test('a wired example link supplying the discarded photo text is not trusted either', async () => {
  const p = await open({ exampleText: PHOTO_TEXT });
  await p.photo();
  assert.equal(p.state().text, PHOTO_TEXT, 'the photo produced this text');
  p.click('photo-cancel');

  // The data-x link the page wired up at start.
  p.clickExample();
  await tick();

  assert.equal(p.state().review, true, 'an example supplying the held text goes back into review');
  assert.equal(p.state().verdict, null, 'and is not checked');
});
