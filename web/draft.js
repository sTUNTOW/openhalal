// OpenHalal web demo: the state of the ingredient box.
//
// One draft, one request. The textarea, the address bar and the result panel all
// display this state; none of them owns it. Every control and every
// asynchronous completion goes through commit(), the only place a new state is
// adopted, and the page renders from what it leaves behind. That is what stops
// a handler from deciding by itself what the text currently means.
//
// Plain functions over a plain object, with no DOM in sight, so the transitions
// can be tested without a browser.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OpenHalalDraft = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // empty           nothing to check
  // typed           the reader typed or pasted it
  // example         one of the demo's own examples
  // shared          it arrived in the address bar
  // photoPending    read from a photo, not confirmed yet: never checked
  // photoConfirmed  read from a photo and confirmed by the reader
  // barcode         an Open Food Facts answer, with its product metadata
  const KINDS = ['empty', 'typed', 'example', 'shared', 'photoPending', 'photoConfirmed', 'barcode'];

  // Provenance that may travel with text: a photo's, and a shared link's, which
  // can carry a confirmed photo's text.
  const PHOTO_KINDS = ['photoPending', 'photoConfirmed', 'shared'];

  // A textarea holds \n, but a link or a barcode answer can carry \r\n, and the
  // two would never compare equal.
  function normaliseText(value) {
    return String(value === null || value === undefined ? '' : value).replace(/\r\n?/g, '\n');
  }

  // How many discarded photo texts a session remembers. A reader may discard more
  // than one photo, and a misread they corrected before discarding is a third. Five
  // covers the discards a session actually makes without keeping a log of
  // everything anyone ever photographed.
  const HELD_CAP = 24;
  // How many distinct texts one review may remember. The first entry is always the text
  // the photo was read as, so a long correction cannot flush the reading itself.
  const REVIEW_CAP = 8;

  // How long a shared run has to be before two texts are treated as the same
  // words. Thirty-two characters spans at least three ingredient names in any
  // real list, so two lists sharing a run that long share the list rather than a
  // word; ordinary lists do share words like "gelatine de porc", and those are
  // shorter than this.
  const DERIVED_RUN = 32;

  // The floor for a candidate that is contained whole inside a remembered key. A
  // line of an ingredient list is often shorter than DERIVED_RUN, and copying one
  // line out of a label is exactly what a reader does.
  const CONTAINS_MIN = 8;

  // How long one remembered entry may be. A key is compared and searched, never
  // shown, so the cap only bounds the stored payload: twenty-four entries of 400
  // characters is under 10 KB, well inside what sessionStorage accepts, which matters
  // because a write that fails for size would lose the whole tombstone. A text longer
  // than the cap is kept as two entries, its head and its tail, because a line copied
  // from the end of a long label has to be recognised as well as one from the start,
  // and one entry capped at its head would only ever see the start. A long text
  // therefore costs two of the twenty-four, which is the count the memory is bounded
  // by.
  const HELD_KEY_MAX = 400;

  // The characters a reader cannot see. js/engine.js strips the same set from the text
  // it scans, and a key that stripped less would call the same words different: Arabic
  // text copied out of a source carries the RLM and the directional marks, and a
  // tombstone that missed them would hand that text to the checker as typed. The two
  // sets are held equal by a test, because js/ is shared with the other platforms and
  // this change does not touch it.
  const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u0640]/g;

  // Two texts that differ only in spacing, case, Unicode form, invisible
  // characters, diacritics or punctuation are the same words, and a tombstone a
  // zero-width space walks past is not worth having. The page supports Arabic, so
  // combining marks are stripped rather than treated as part of the word.
  function heldKey(value, cap) {
    const key = normaliseText(value)
      // NFKD decomposes first, so a precomposed é and an e with a combining accent
      // both lose the mark. NFKC would recompose them, and the strip would then only
      // remove marks that do not compose, which is how "gelatine" and "gélatine"
      // became different keys.
      .normalize('NFKD')
      .replace(INVISIBLE, '')
      .replace(/\p{M}+/gu, '')
      .toLowerCase()
      // Case folding in JS stops at the pairs it knows: the Turkish dotted and
      // dotless i, the sharp s, and the Arabic alef forms are folded here.
      .replace(/[\u0131\u0130]/g, 'i')
      .replace(/\u00DF/g, 'ss')
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/[\p{P}\p{S}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // The stored key is capped; a candidate being compared is not, because a long
    // paste must not be able to hide the remembered text in its tail.
    return cap === false ? key : key.slice(0, HELD_KEY_MAX);
  }

  // The stored form of one text. Short enough to fit the cap, that is one entry. Longer
  // than the cap, it is two: the head and the tail of the same key, so containment
  // finds a line from either end of a long label. Both are ordinary entries, compared
  // the same way as any other.
  function heldKeys(value) {
    const key = heldKey(value, false);
    // A text with nothing in it is still one entry, an empty key, rather than no
    // entry at all: it has to come back into review instead of being checked because
    // there was nothing to compare.
    if (key.length <= HELD_KEY_MAX) return [key];
    return [key.slice(0, HELD_KEY_MAX), key.slice(-HELD_KEY_MAX)];
  }

  // Whether a text is already covered by the review's memory: a remembered text sits
  // inside it, or it sits inside a remembered one. The comparison the checker's gate uses
  // is containment, so a text that is covered is recognised when it comes back and adding
  // it again would only evict something else. This is what stops a burst of typing at the
  // front or in the middle of a review from filling the set with intermediate texts: every
  // one of them still contains the text the burst started from.
  function covered(list, text) {
    const key = heldKey(text, false);
    if (!key) return false;
    return list.some((entry) => {
      if (!entry) return false;
      if (entry === key) return true;
      if (entry.length < CONTAINS_MIN) return false;
      return key.indexOf(entry) !== -1 || entry.indexOf(key) !== -1;
    });
  }

  // Exact keys cannot cover text derived from a discarded photo text: the same
  // list with one more ingredient, one line of it, a changed separator. A run of
  // DERIVED_RUN characters shared with a remembered key can, and failing towards
  // review is the right direction when it does.
  function sharesRun(key, held) {
    if (!key || !held) return false;
    const shorter = key.length <= held.length ? key : held;
    const longer = key.length <= held.length ? held : key;
    // A short line taken out of a remembered list is not a long run, so the whole
    // candidate is tested for containment first. The floor is eight characters:
    // enough for "carmine beeswax" out of a discarded list, and short enough that a
    // word or two someone types by hand stays theirs.
    if (shorter.length >= CONTAINS_MIN && longer.indexOf(shorter) !== -1) return true;
    if (shorter.length < DERIVED_RUN) return false;
    for (let at = 0; at + DERIVED_RUN <= shorter.length; at += 1) {
      if (longer.indexOf(shorter.slice(at, at + DERIVED_RUN)) !== -1) return true;
    }
    return false;
  }

  function createDraft() {
    return { text: '', kind: 'empty', photo: false, confidence: null, product: null, pending: null, held: [], shown: [], epoch: 0 };
  }

  // The one transition. Everything else in here is a named way into it.
  function commit(state, patch, transition) {
    const typing = Boolean(transition && transition.typing);
    const next = Object.assign({}, state, patch || {});
    // Only a photo produces the tombstone. Text of unknown origin has to be
    // confirmed, so it is photoPending too, but it is not evidence that a photo
    // ever said those words, and treating it as such would poison the memory with
    // the reader's own typing.
    const fromPhoto = Boolean(next.fromPhoto);
    delete next.fromPhoto;
    delete next.discardPhoto;
    next.text = normaliseText(next.text);
    if (KINDS.indexOf(next.kind) === -1) throw new Error('unknown draft kind: ' + next.kind);

    // A product's metadata belongs to a barcode answer and to nothing else.
    if (next.kind !== 'barcode') next.product = null;
    // Photo provenance only travels with the kinds that can carry it.
    if (PHOTO_KINDS.indexOf(next.kind) === -1) next.photo = false;
    if (!next.photo || (next.kind !== 'photoPending' && next.kind !== 'photoConfirmed')) next.confidence = null;

    // The text awaiting confirmation is held, not just flagged, so any path can
    // compare what it is about to check with what is still waiting.
    next.pending = next.kind === 'photoPending' ? next.text : null;
    // And every photo text there has ever been, as a bounded set of normalised
    // keys: a tombstone, kept apart from `pending` because clearing the box
    // legitimately empties `pending`. Anything that is a photo's text lands here,
    // including a misread the reader corrected and then discarded, and no other
    // transition ever removes an entry, so a keystroke, a clear, a discard or an
    // unrelated edit cannot erase one. That matters because the field's undo stack
    // can reach further back than one step: clear-then-discard, edit-then-discard
    // and discard-then-type-then-undo all end with the photo text back in the box,
    // and every one of them is recognised.
    // What goes into the set is a consequence of the transition, not a flag each
    // caller has to remember to pass. Two things write it: the photo landing, and a
    // review ending with text in it, whatever ended it and whatever arrived instead.
    // A keystroke during review writes nothing, because the reader is editing the
    // text that is already remembered, and writing on every keystroke would push the
    // original out of the set it exists to protect.
    const held = (Array.isArray(patch && patch.held) ? patch.held : (state.held || [])).slice();
    const photoKind = (draft) => draft.photo && (draft.kind === 'photoPending' || draft.kind === 'photoConfirmed');
    const wasReview = photoKind(state);
    const stillReview = photoKind(next);
    const addKey = (list, text, cap, keepFirst) => {
      if (!text || !String(text).trim()) return;
      // One text can be two entries, its head and its tail, and each is added on its
      // own so a text that is already half remembered still gains the half that is
      // missing.
      for (const key of heldKeys(text)) {
        const at = list.indexOf(key);
        if (at !== -1) {
          // A review's first entry is the reading and stays where it is. The persistent
          // memory is ordered by when a text was last seen, so a key that comes back
          // moves to the end: the text that has just ended a review is not evicted
          // ahead of one nobody has seen for longer.
          if (keepFirst) continue;
          list.splice(at, 1);
        }
        list.push(key);
        while (list.length > cap) {
          // A review's first entry is the reading and stays: dropping it would let a long
          // correction erase the text the photo actually said.
          list.splice(keepFirst ? 1 : 0, 1);
        }
      }
    };
    // The texts this review has settled on, one entry per distinct text, bounded. The
    // first entry is the reading the photo produced and it is never the one dropped. A
    // keystroke does not add anything: a text counts once the box has settled on it, which
    // is what stops a burst of typing from filling the set with intermediate states, and
    // it is written on the transition the page makes when the typing stops.
    const settling = Boolean(patch && patch.settle);
    const continues = Boolean(wasReview && stillReview && !fromPhoto && (typing || settling));
    const seeded = Array.isArray(patch && patch.shown);
    const base = seeded ? patch.shown.slice() : (Array.isArray(state.shown) ? state.shown.slice() : []);
    const shown = (continues || seeded) && stillReview ? base : [];
    if (stillReview && (settling || seeded || fromPhoto || !wasReview)) addKey(shown, next.text, REVIEW_CAP, true);
    // A text that is replaced by something which is neither an extension nor a truncation
    // of it is a different text, not the same one being typed out: select-all and retype, a
    // paste over, a word changed. The text it replaced is added too, because a correction
    // typed and reverted inside the settle window would otherwise be in neither the set nor
    // the box when the review ends. A burst of typing only ever extends or truncates the
    // previous text, so it adds nothing here and still collapses into one settled entry.
    const was = String(state.text || '');
    const now = String(next.text || '');
    if (typing && stillReview && was.trim()) {
      // An edit that empties the box adds what it removed: select all and delete, a clear
      // control, a paste over. That is the fast clear, and it must not depend on the box
      // settling first.
      if (!now.trim()) addKey(shown, was, REVIEW_CAP, true);
      // And an edit that replaces the text with something which is neither an extension nor
      // a truncation of it adds what it replaced: a word changed, a paste over, a text
      // deleted from the middle or the front. Not when the memory already covers it,
      // though: a burst of keystrokes at the front or in the middle of a review leaves
      // texts that all still contain the text the burst started from, and adding each one
      // would evict the correction the reader actually settled on, which would then be
      // checked as typed when it was pasted back.
      else if (!now.startsWith(was) && !was.startsWith(now) && !covered(shown, was)) addKey(shown, was, REVIEW_CAP, true);
    }
    // A review that stops being the thing in the box writes what it settled on into the
    // persistent memory, whatever ended it: a discard, a second photo, a replacement, or a
    // link taking the page somewhere else. The text as it stands at that moment goes with
    // them, so a burst that never settled is not lost.
    if (wasReview && (!stillReview || fromPhoto || (!typing && !settling))) {
      const ending = (Array.isArray(state.shown) ? state.shown.slice() : []);
      addKey(ending, state.text, REVIEW_CAP, true);
      for (const key of ending) {
        const at = held.indexOf(key);
        if (at !== -1) held.splice(at, 1);
        held.push(key);
        while (held.length > HELD_CAP) held.shift();
      }
    }
    if (fromPhoto) addKey(held, next.text, HELD_CAP, false);
    next.held = held;
    next.shown = shown;

    // Every successful transition moves the draft on. A request records the epoch
    // it started in, and a callback whose epoch is stale belongs to text that is
    // no longer here: it may not write a status, a verdict or a fragment.
    next.epoch = (state.epoch || 0) + 1;
    return next;
  }

  // Whether this text is one this box has already held as a photo's.
  function remembers(state, value, options) {
    // A blank box is not a remembered text: clearing the field must stay a clear.
    if (!normaliseText(value).trim()) return false;
    // The texts this review has settled on and the persistent memory are consulted in
    // every state, not one store per state: a review that has just opened knows nothing of
    // the previous one's text, and the persistent memory knows nothing of this one's. A
    // text arriving whole also has to answer to what is in the box right now when the box is
    // holding a photo's text, because a correction the reader has typed may not have settled yet.
    const memory = (options && options.box && state.photo ? heldKeys(state.text) : [])
      .concat(Array.isArray(state.shown) ? state.shown : [])
      .concat(state.held || []);
    // An empty key is still a key. A text that normalises to nothing, punctuation or a
    // line of marks, has nothing to compare, and treating that as "not remembered"
    // meant such a photo text was checked when it came back. It is matched as an empty
    // key instead, so any text with nothing in it counts as a match: the conservative
    // direction, and there is nothing in it to check anyway.
    const candidate = heldKey(value, false);
    // A long text is two entries, so "the same text" means both of its ends are there.
    // Comparing the candidate's first 400 characters instead would let two different
    // long texts collide on that prefix and answer for each other.
    if (heldKeys(value).every((key) => memory.indexOf(key) !== -1)) return true;
    if (options && options.exactOnly) return false;
    if (!candidate) return false;
    return memory.some((entry) => sharesRun(candidate, entry));
  }

  // Typing, clearing, pasting, or an Undo the browser restores. An edit to photo
  // text puts it back under review, confirmation included: an approval covers
  // the words that were actually checked, and no others. Text that arrives
  // identical to a photo text this box once held is that text coming back,
  // whatever route it took, so it goes back under review rather than in as
  // typed. The cost is that someone who discards and then types the same words
  // by hand is asked to confirm them, which only ever withholds a verdict.
  function edit(state, text) {
    const value = normaliseText(text);
    const photo = state.photo || remembers(state, value);
    return commit(state, {
      text: value,
      kind: photo ? 'photoPending' : (value.trim() ? 'typed' : 'empty'),
      photo: photo,
    }, { typing: true });
  }

  // Text that arrives whole: an example, a shared link, a barcode answer. The
  // held photo text is consulted here too, because a link can carry the very text
  // that was waiting to be confirmed, and arriving by link does not make it read.
  function adopt(state, text, kind, extra) {
    const value = normaliseText(text);
    // Text this box has already held as a photo's is recognised however it comes
    // back, and the marker a confirmed photo's own link carries does not override
    // that: the marker is advisory, and the page's own memory of the text is not.
    // So a link carrying discarded photo text goes back into review and has to be
    // confirmed again, even when it says the photo was confirmed.
    // An example is the page's own text, chosen by the reader and visible in the box
    // before anything happens to it, so it is matched exactly and not by containment:
    // checking it cannot show anything the reader did not just look at. Everything
    // else the reader did not choose, a link, a paste or a keystroke, keeps the
    // containment test, because that is text arriving in a form the reader may not
    // recognise.
    const example = kind === 'example';
    // A barcode answer is not on that list at all: it is Open Food Facts' own text, not
    // a photo's coming back, so the memory is not consulted for it and it is never sent
    // to the review. Its product data is the evidence that decides the verdict, and the
    // review would drop the tags that make a haram product haram.
    const barcode = kind === 'barcode';
    if (!barcode && remembers(state, value, { exactOnly: example, box: true })) {
      return commit(state, { text: value, kind: 'photoPending', photo: true });
    }
    // A review can end by being replaced rather than discarded, and the transition
    // remembers what it held without this path having to say so.
    return commit(state, Object.assign({ text: value, kind: kind, photo: false }, extra || {}));
  }

  // Only an explicit confirmation of text that is actually there ends the
  // review. Confirming an empty box leaves it pending, so an Undo cannot hand
  // the photo's text back to the normal path unconfirmed. Returns null when the
  // confirmation is refused.
  function confirm(state) {
    if (state.kind !== 'photoPending' || !normaliseText(state.text).trim()) return null;
    return commit(state, { kind: 'photoConfirmed' });
  }

  // Dropping the text is the only cancel that cannot leave unconfirmed photo
  // text behind for another path to pick up. `held` keeps the text recognisable,
  // so if it comes back anyway (a browser that keeps a field's undo stack across
  // a programmatic value change, say) it is put back under review.
  function cancel(state) {
    // The text goes, and the transition remembers it on the way out because it was a
    // photo's: a discard ends the review, not the fact that those words came from one.
    return commit(state, { text: '', kind: 'empty', photo: false });
  }

  // The field can hold a value this page never wrote: the browser restores form
  // values on a reload or a history navigation, a password manager fills it, a
  // back-forward cache brings one back. Provenance lives in the draft, so a value
  // that did not pass through the draft has none, and it must never default to
  // typed text. Where the draft has text of its own the draft stands and the
  // field is overwritten; otherwise the field's value is adopted as unconfirmed
  // photo text, or dropped when it is empty.
  function reconcile(state, fieldValue) {
    const value = normaliseText(fieldValue);
    if (value === state.text) return state;
    // An empty field never wipes text the draft holds: a browser clearing the box
    // is not the reader deleting a link's text.
    if (!value.trim()) return state;
    // Anything else the field holds is adopted, never as typed text, and never
    // overwritten either, so the reader keeps what they can see and has to confirm
    // it. A link's text does not survive a restoration that contradicts it: the
    // two are not combined.
    return commit(state, { text: value, kind: 'photoPending', photo: true });
  }

  // The value the field held before this edit, as the browser reports it on
  // beforeinput, against what the draft believes is in the field. If the two
  // differ, the field was changed by something that was neither the page nor the
  // reader: a restoration, an autofill, a script. The direction and the size of
  // the change do not matter, and neither does how the text got there: a paste
  // into a field that agreed with the draft is authored, a paste into a field that
  // had already diverged is not, and the comparison decides both on its own. There
  // is deliberately no exemption for any input type. The capture carries the draft
  // revision it was taken in, because a value that is stale misleads exactly as a
  // value that was never the draft's.
  function unauthored(state, capture, capturesPreEdit) {
    const previousField = capture === null || capture === undefined ? null : capture.value;
    if (previousField === null || previousField === undefined) {
      // On a browser that fires beforeinput, every real keystroke reports one, so a
      // value that arrived without one was put there by something else: autofill, a
      // script, or an engine quirk. Where the event does not exist the capture
      // cannot happen at all, and there the page keeps the behaviour it had before
      // this rule rather than failing every edit.
      return Boolean(capturesPreEdit);
    }
    // A capture describes one revision of the draft as well as one value. If the
    // draft has moved on since it was taken, the value it holds was true once and
    // is not true now, and a true-but-stale value is exactly what would let an
    // unconfirmed edit pass as the reader's. Only a capture from the revision it is
    // compared against can decide anything.
    if (capture.epoch !== state.epoch) return true;
    return normaliseText(previousField) !== normaliseText(state.text);
  }

  // The one question every path asks before it checks, copies or shares.
  function mayCheck(state, value) {
    if (state.kind === 'photoPending') return false;
    const text = normaliseText(value === undefined ? state.text : value);
    return !(state.pending !== null && text === state.pending);
  }

  // What the address bar may carry: nothing for a photo nobody has confirmed,
  // and a marker for one that was, so the warning survives the share. A link
  // never carries certification.
  function shareFragment(state) {
    if (!mayCheck(state) || !normaliseText(state.text).trim()) return null;
    return { text: state.text, photo: state.photo };
  }

  return {
    KINDS: KINDS,
    normaliseText: normaliseText,
    heldKey: heldKey,
    INVISIBLE: INVISIBLE,
    covered: covered,
    createDraft: createDraft,
    commit: commit,
    edit: edit,
    reconcile: reconcile,
    unauthored: unauthored,
    adopt: adopt,
    confirm: confirm,
    cancel: cancel,
    mayCheck: mayCheck,
    shareFragment: shareFragment,
  };
});
