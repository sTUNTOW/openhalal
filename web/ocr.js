// OpenHalal OCR: read an ingredient list from a photo, in the browser.
//
// web/index.html loads this file only once a photo has been chosen, and this
// file loads Tesseract.js only when it is asked to recognise one, so a visitor
// who types a list or scans a barcode downloads none of it.
//
// None of the Tesseract files are in git. scripts/fetch_ocr_assets.py
// downloads them and checks every sha256 against web/ocr-assets.json, and
// .github/workflows/pages.yml runs the same script before deploying.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OpenHalalOCR = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Paths are relative to the demo page, so the same strings work in the
  // repository (web/ocr/) and on Pages (_site/ocr/).
  const ASSETS = {
    script: 'ocr/tesseract.min.js',
    worker: 'ocr/worker.min.js',
    // A directory, not a file: the worker feature-detects the device and picks
    // tesseract-core-relaxedsimd-lstm.wasm.js, tesseract-core-simd-lstm.wasm.js
    // or tesseract-core-lstm.wasm.js itself. All three are pinned, because a
    // phone that gets a 404 here sees a blank button and no error.
    core: 'ocr',
    lang: 'ocr/lang',
    language: 'eng',
    // tessdata_fast's eng.traineddata is 4.1 MB and is not gzipped, so the
    // worker is told to ask for it as it is. A gzipped model would set this to
    // true and be named eng.traineddata.gz.
    gzip: false,
    // Tesseract.js keeps the traineddata in IndexedDB under this prefix. Bump
    // it when the pinned model changes, or returning visitors keep the old one.
    cache: 'openhalal-ocr-eng-best-int-1.0.0',
  };

  // The builds the worker can ask for at oem 1, in the order its own feature
  // detection tries them. Kept here so the manifest test can prove that every
  // one of them is pinned, and fails when a build is added or renamed.
  // Longest text the demo will accept from one photo.
  const MAX_TEXT_LENGTH = 4000;

  // How long a decode, a script load or a HEAD check may take. Without a deadline
  // a hang there leaves the queue unresolved and every later photo waiting.
  const DECODE_TIMEOUT_MS = 20000;

  const CORE_BUILDS = [
    'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
  ];

  // A phone photo is 12 megapixels and 4000px wide; the recogniser works on a
  // few hundred thousand pixels. Downscaling first is most of the difference
  // between "works" and "runs out of memory on iOS".
  const MAX_SIDE = 1600;
  // A bound on absurd inputs, checked before anything is decoded.
  const MAX_FILE_BYTES = 40 * 1024 * 1024;
  const LOAD_TIMEOUT_MS = 20000;
  const RECOGNISE_TIMEOUT_MS = 60000;
  const ENCODE_TIMEOUT_MS = 15000;

  // Words the demo shows. They live here rather than in index.html because
  // nothing on the page needs them until a photo exists.
  const COPY = {
    en: {
      loading: 'Loading text recognition…',
      reading: 'Reading the photo…',
      empty: 'No text found in that photo. Try again with more light, and hold the label flat.',
      failed: 'Text recognition failed. You can still type the ingredients.',
      missing: 'The recognition files are not in this copy of the demo: run python3 scripts/fetch_ocr_assets.py',
      hard: 'The photo was hard to read: check every word above against the label.',
      replace: 'Replace the ingredients already in the box with this photo?',
      busy: 'Still reading the first photo: one moment.',
    },
    fr: {
      loading: 'Chargement de la reconnaissance de texte…',
      reading: 'Lecture de la photo…',
      empty: 'Aucun texte trouvé sur cette photo. Réessayez avec plus de lumière et tenez l’étiquette bien à plat.',
      failed: 'La reconnaissance de texte a échoué. Vous pouvez toujours saisir les ingrédients.',
      missing: 'Les fichiers de reconnaissance ne sont pas dans cette copie de la démo : lancez python3 scripts/fetch_ocr_assets.py',
      hard: 'La photo était difficile à lire : vérifiez chaque mot ci-dessus sur l’étiquette.',
      replace: 'Remplacer les ingrédients déjà saisis par cette photo ?',
      busy: 'Lecture de la première photo en cours : un instant.',
    },
    ar: {
      loading: 'جارٍ تحميل التعرّف على النص…',
      reading: 'جارٍ قراءة الصورة…',
      empty: 'لم يُعثر على نص في هذه الصورة. أعد المحاولة في ضوء أفضل مع تثبيت الملصق.',
      failed: 'تعذّر التعرّف على النص. يمكنك كتابة المكوّنات يدويًا.',
      missing: 'ملفات التعرّف على النص غير موجودة في هذه النسخة من العرض: شغّل python3 scripts/fetch_ocr_assets.py',
      hard: 'كانت الصورة صعبة القراءة: راجع كل كلمة أعلاه على الملصق.',
      replace: 'استبدال المكوّنات المكتوبة في الحقل بهذه الصورة؟',
      busy: 'لا يزال يقرأ الصورة الأولى: لحظة.',
    },
  };

  function copy(lang) {
    return COPY[lang] || COPY.en;
  }

  // Longest side capped, aspect ratio kept. Never returns a zero dimension.
  function targetSize(width, height, max) {
    const longest = Math.max(width, height);
    if (!longest || longest <= max) return { width: width, height: height };
    const scale = max / longest;
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
  }

  function absolute(assetPath) {
    return new URL(assetPath, document.baseURI).href;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const element = document.createElement('script');
      element.src = src;
      element.onload = function () { resolve(); };
      element.onerror = function () { reject(new Error('assets-missing')); };
      document.head.appendChild(element);
    });
  }

  let assetsChecked = false;

  // A clone without the downloaded files is the common failure, and it
  // otherwise surfaces as a worker that never finishes. One HEAD request, once
  // per page, turns it into a sentence a contributor can act on.
  async function assertAssets() {
    if (assetsChecked) return;
    let response;
    try {
      response = await withTimeout(fetch(absolute(ASSETS.worker), { method: 'HEAD' }), DECODE_TIMEOUT_MS);
    } catch (_) {
      throw new Error('assets-missing');
    }
    if (!response || !response.ok) throw new Error('assets-missing');
    assetsChecked = true;
  }

  async function loadTesseract() {
    if (typeof globalThis.Tesseract !== 'undefined') return globalThis.Tesseract;
    await withTimeout(loadScript(absolute(ASSETS.script)), DECODE_TIMEOUT_MS);
    if (typeof globalThis.Tesseract === 'undefined') throw new Error('assets-missing');
    return globalThis.Tesseract;
  }

  function loadImageElement(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = function () { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image')); };
      image.src = url;
    });
  }

  // Phones store the rotation in EXIF, so the pixels can arrive sideways.
  // createImageBitmap applies it where the browser supports the option, and an
  // <img> element does in the browsers that do not.
  async function prepareImage(file) {
    if (file && typeof file.size === 'number' && file.size > MAX_FILE_BYTES) {
      throw new Error('image-too-large');
    }
    let source;
    try {
      source = await withTimeout(createImageBitmap(file, { imageOrientation: 'from-image' }), DECODE_TIMEOUT_MS);
    } catch (_) {
      source = await withTimeout(loadImageElement(file), DECODE_TIMEOUT_MS);
    }
    try {
      const size = targetSize(source.width, source.height, MAX_SIDE);
      // The canvas is not only for the downscale. The bitmap has already had the photo's
      // EXIF rotation applied to its pixels, while the File has not: handing the File on
      // when no downscale is needed would send a sub-1600px portrait photo to the reader
      // sideways, with the label running up the page. So every photo goes through the
      // canvas, and the orientation comes with it.
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.getContext('2d').drawImage(source, 0, 0, size.width, size.height);
      // The bitmap is no longer needed once it has been drawn: release it before
      // encoding, so a slow encoder does not hold the full-size image as well.
      if (source && source.close) {
        source.close();
        source = null;
      }
      return await encodeCanvas(canvas, 0.9);
    } finally {
      if (source && source.close) source.close();
    }
  }

  // The cap, applied on a boundary. Cutting at the limit alone splits the last ingredient
  // in half, and half an ingredient ("gelatine de po") reads as nothing at all, so the cut
  // lands on the last separator before the limit instead. The result says it was cut, and
  // the page keeps that with the text: a list that was cut is a list whose end nobody has
  // seen.
  function truncateText(text, limit) {
    const max = limit === undefined ? MAX_TEXT_LENGTH : limit;
    if (text.length <= max) return { text: text, truncated: false };
    const window = text.slice(0, max);
    const at = Math.max(window.lastIndexOf(','), window.lastIndexOf(';'), window.lastIndexOf('\n'), window.lastIndexOf(' '));
    return { text: (at > 0 ? window.slice(0, at) : window).trim(), truncated: true };
  }

  // What the engine's answer becomes. A cap on what it can hand back, so a photograph of a
  // wall of text does not become a megabyte in a link, applied on a boundary and reported:
  // a list that was cut is a list whose end nobody has seen.
  function toResult(data) {
    const cut = truncateText(String((data && data.text) || '').trim());
    return {
      text: cut.text,
      truncated: cut.truncated,
      confidence: Number(data && data.confidence) || 0,
    };
  }

  // A canvas that cannot encode has to fail the scan. Handing the original photo
  // to the worker instead is exactly the full-size decode the downscale exists to
  // avoid, and it would report success while doing it.
  async function encodeCanvas(canvas, quality, timeoutMs) {
    const encoded = new Promise(function (resolve) {
      canvas.toBlob(resolve, 'image/jpeg', quality);
    });
    // A callback that never fires would otherwise leave the page waiting for ever.
    const blob = await withTimeout(encoded, timeoutMs || ENCODE_TIMEOUT_MS);
    if (!blob) throw new Error('encode-failed');
    return blob;
  }

  // A worker that becomes ready after the timeout is still terminated, so a
  // failed scan cannot leave one running behind the next attempt. A creation that
  // fails outright rejects with its own error.
  async function openWorker(create, timeoutMs) {
    let abandoned = false;
    const creating = Promise.resolve().then(create);
    creating.then(function (late) {
      if (abandoned) late.terminate();
    }, function () {});
    return withTimeout(creating, timeoutMs, function () { abandoned = true; });
  }

  function withTimeout(promise, ms, onAbandon) {
    let timer;
    const timeout = new Promise(function (resolve, reject) {
      timer = setTimeout(function () {
        if (onAbandon) onAbandon();
        reject(new Error('timeout'));
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(function () { clearTimeout(timer); });
  }

  // One worker per photo, terminated afterwards: the core is a few megabytes of
  // WebAssembly and a phone should not hold two of them.
  async function recognise(file, options) {
    const settings = options || {};
    const progress = settings.onProgress || function () {};
    await assertAssets();
    const Tesseract = await loadTesseract();
    const image = await prepareImage(file);
    const worker = await openWorker(function () {
      return Tesseract.createWorker(ASSETS.language, 1, {
        workerPath: absolute(ASSETS.worker),
        corePath: absolute(ASSETS.core),
        langPath: absolute(ASSETS.lang),
        gzip: ASSETS.gzip,
        workerBlobURL: false,
        cachePath: ASSETS.cache,
        logger: function (message) {
          if (message && message.status === 'recognizing text') progress('reading');
        },
      });
    }, LOAD_TIMEOUT_MS);
    try {
      const result = await withTimeout(worker.recognize(image), RECOGNISE_TIMEOUT_MS);
      return toResult((result && result.data) || {});
    } finally {
      await worker.terminate();
    }
  }

  return {
    ASSETS: ASSETS,
    COPY: COPY,
    CORE_BUILDS: CORE_BUILDS,
    MAX_SIDE: MAX_SIDE,
    MAX_TEXT_LENGTH: MAX_TEXT_LENGTH,
    DECODE_TIMEOUT_MS: DECODE_TIMEOUT_MS,
    copy: copy,
    encodeCanvas: encodeCanvas,
    prepareImage: prepareImage,
    toResult: toResult,
    truncateText: truncateText,
    openWorker: openWorker,
    targetSize: targetSize,
    recognise: recognise,
  };
});
