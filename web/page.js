// OpenHalal web demo: the page's behaviour.
//
// Everything that listens, decides or draws lives here. index.html is markup and
// one call, and owns no state at all. The document is injected so the handlers can
// be driven in a test without a browser, and every listener is bound synchronously
// so nothing a reader does in the first moments is lost while the rules load.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OpenHalalPage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // A storage object that always works: in a private window the real one throws,
  // and the page must still behave.
  function storage(win, name) {
    try {
      const store = win[name];
      store.getItem('probe');
      return store;
    } catch (_) {
      const memory = new Map();
      return {
        getItem: function (key) { return memory.has(key) ? memory.get(key) : null; },
        setItem: function (key, value) { memory.set(key, String(value)); },
        removeItem: function (key) { memory.delete(key); },
      };
    }
  }

  function start(doc, options) {
    const win = (options && options.window) || (doc && doc.defaultView) || null;
    if (!win) throw new Error('page.js needs a window');

    // The module's own names for the browser globals, so the code below reads the
    // same as it did inline while every one of them comes from the injected window.
    const document = doc;
    const location = win.location;
    const history = win.history;
    const navigator = win.navigator;
    const fetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
    const sessionStorage = storage(win, 'sessionStorage');
    const localStorage = storage(win, 'localStorage');
    const buildTestCase = win.buildTestCase;
    // options.draft exists so a test can drive a specific state directly. The
    // shipped page never passes it, and a test that does is testing its own fake,
    // not this page: the real module is what the demo runs.
    const Draft = (options && options.draft) || win.OpenHalalDraft;
    // The names the code below uses, bound to the injected window.
    const OpenHalalDraft = Draft;
    const OpenHalal = win.OpenHalal;
    const window = win;

    // Null until rules.json has arrived: nothing may be checked before it does,
    // and nothing the reader does before then is lost.
    let oh = null;

  const $ = (id) => document.getElementById(id);
  const TITLES = {
    en: { haram: 'Haram', doubtful: 'Doubtful', no_forbidden: 'No forbidden ingredient found', halal_certified: 'Halal certified', unknown: 'Unknown' },
    fr: { haram: 'Haram', doubtful: 'Douteux', no_forbidden: 'Aucun ingrédient interdit trouvé', halal_certified: 'Certifié halal', unknown: 'Inconnu' },
    ar: { haram: 'محرّم', doubtful: 'مشتبه فيه', no_forbidden: 'لم يُعثر على مكوّن محرّم', halal_certified: 'معتمد حلال', unknown: 'غير معروف' },
  };
  const SUBS = {
    en: { no_forbidden: 'Not certified: this only means nothing on the list is forbidden or doubtful.', unknown: 'No ingredient list: impossible to check.', halal_certified: 'The product carries a halal certification label.' },
    fr: { no_forbidden: 'Non certifié : rien d’interdit ni de douteux dans la liste, c’est tout.', unknown: 'Pas de liste d’ingrédients : impossible de vérifier.', halal_certified: 'Le produit porte un label de certification halal.' },
    ar: { no_forbidden: 'غير معتمد: تعني النتيجة فقط أن القائمة لا تتضمّن مكوّنًا محرّمًا أو مشتبهًا فيه.', unknown: 'لا توجد قائمة مكوّنات، لذا يتعذّر التحقّق.', halal_certified: 'يحمل المنتج ملصق اعتماد حلال.' },
  };
  const LEVEL = { en: { haram: 'haram', doubtful: 'doubtful' }, fr: { haram: 'haram', doubtful: 'douteux' }, ar: { haram: 'محرّم', doubtful: 'مشتبه فيه' } };
  const TEST_CASE_TEXT = {
    heading: 'Test case & feedback',
    nameLabel: 'Test-case name',
    namePlaceholder: 'e.g. AR pork fat',
    nameHint: 'Suggested from the script when unambiguous; edit freely.',
    expectLabel: 'Expected verdict',
    expectPlaceholder: 'Select expected verdict…',
    verdictOptions: [
      { value: 'haram', label: 'haram — Forbidden ingredient' },
      { value: 'doubtful', label: 'doubtful — Uncertain origin' },
      { value: 'no_forbidden', label: 'no_forbidden — Nothing forbidden found' },
      { value: 'halal_certified', label: 'halal_certified — Carries halal label' },
      { value: 'unknown', label: 'unknown — No ingredient list' },
    ],
    copyButton: 'Copy as test case',
    reportLink: 'Report a wrong verdict on GitHub',
    copySuccess: 'Copied JSON test case to clipboard.',
    errEmptyIngredients: 'Enter an ingredient list before copying a test case.',
    errEmptyName: 'Enter a test-case name before copying.',
    errMissingExpect: 'Select an expected verdict before copying.',
    errBuildFailed: 'Could not build test case JSON. Check your inputs and try again.',
    errCopyFailed: 'Automatic copy failed. Copy the JSON below manually:',
    fallbackLabel: 'Generated test case JSON',
    issueTitlePrefix: 'Wrong verdict:',
    issueBodyIntro: 'The ingredient checker may have returned an incorrect result.',
    issueBodyCheckerVerdict: 'Checker verdict:',
    issueBodyTestCaseHeading: 'Proposed test case for tests/cases.json:',
    issueBodyExpectHint: 'Please replace <expected_verdict> with haram, doubtful, no_forbidden, halal_certified, or unknown before submitting.',
  };
  const UI = {
  "fr": {
    "title": "OpenHalal : vérifier une liste d’ingrédients",
    "contribute": "Contribuer",
    "lead": "Collez une liste d’ingrédients en anglais, français, allemand, néerlandais, turc, espagnol, italien, arabe ou somali. L’outil repère le porc, l’alcool et les additifs douteux et explique pourquoi. Il n’indique jamais qu’un produit est halal sans certification.",
    "ingredients": "Liste d’ingrédients",
    "ingredientPlaceholder": "sucre, sirop de glucose, gélatine, acide citrique, arôme",
    "try": "Exemples :",
    "frenchSweets": "Bonbons français",
    "germanGummies": "Bonbons gélifiés allemands",
    "wineVinegar": "Vinaigre de vin",
    "arabicExample": "Exemple en arabe",
    "barcode": "Ou un code-barres",
    "check": "Vérifier",
    "language": "Interface et explications",
    "photo": "Photographier la liste d’ingrédients",
    "photoFailed": "Le lecteur de photo n’a pas pu être chargé.",
    "photoEnglish": "Ne lit que les étiquettes en anglais, pour l’instant.",
    "photoWarn": "Vérifiez ce texte sur l’étiquette : un mot mal lu peut cacher un ingrédient.",
    "photoConfirm": "Vérifier ce texte",
    "photoCancel": "Abandonner le texte de la photo",
    "photoEmptyConfirm": "Le champ est vide : rétablissez le texte, puis vérifiez-le.",
    "ocrFrom": "Reconnaissance de texte par",
    "help": "Contribuer au projet libre (accessible aux débutants)",
    "missing": "Votre langue manque ?",
    "adding": "Pour l’ajouter, il suffit principalement de lister des mots et de fournir quelques étiquettes de produits :",
    "pick": "choisissez votre langue",
    "languages": "(indonésien, ourdou, bengali, portugais, japonais, coréen, swahili…).",
    "wrong": "Un résultat vous semble incorrect ?",
    "report": "Signalez le produit",
    "realCase": ": chaque faux positif confirmé devient un cas de test.",
    "developer": "Vous développez ?",
    "port": "Portez les mêmes règles et tests vers",
    "swiftSep": ",",
    "goSep": ",",
    "phpSep": "ou",
    "botSep": ", ou créez le",
    "bot": "bot Telegram",
    "end": ".",
    "review": "Les premières contributions sont examinées le jour même, et leurs auteurs sont cités dans le README.",
    "openSource": "Code source ouvert, licence MIT. Règles et tests :",
    "dataFrom": "Données produits fournies par",
    "license": "(ODbL).",
    "notice": "Cet outil aide à examiner les ingrédients ; il ne rend pas d’avis religieux. En cas de doute, contactez le fabricant ou un organisme de certification.",
    "lookingUp": "Recherche du code-barres…",
    "notFound": "Produit introuvable dans Open Food Facts.",
    "unavailable": "Impossible de joindre Open Food Facts."
  },
  "ar": {
    "title": "OpenHalal: التحقق من قائمة المكوّنات",
    "contribute": "ساهم في المشروع",
    "lead": "ألصق قائمة مكوّنات بالإنجليزية أو الفرنسية أو الألمانية أو الهولندية أو التركية أو الإسبانية أو الإيطالية أو العربية أو الصومالية. تكشف الأداة عن لحم الخنزير والكحول والإضافات المشتبه فيها وتوضح السبب. ولا تصف أي منتج بأنه حلال ما لم يكن معتمدًا.",
    "ingredients": "قائمة المكوّنات",
    "ingredientPlaceholder": "سكر، شراب الغلوكوز، جيلاتين، حمض الستريك، منكّهات",
    "try": "جرّب هذه الأمثلة:",
    "frenchSweets": "حلوى فرنسية",
    "germanGummies": "حلوى هلامية ألمانية",
    "wineVinegar": "خلّ النبيذ",
    "arabicExample": "مثال بالعربية",
    "barcode": "أو أدخل الرمز الشريطي",
    "check": "تحقّق",
    "language": "لغة الواجهة والتوضيحات",
    "photo": "التقط صورة لقائمة المكوّنات",
    "photoFailed": "تعذّر تحميل قارئ الصور.",
    "photoEnglish": "يقرأ الملصقات الإنجليزية فقط في الوقت الحالي.",
    "photoWarn": "قارن هذا النص بالملصق: قد يُخفي الخطأ في قراءة كلمة أحدَ المكوّنات.",
    "photoConfirm": "تحقّق من هذا النص",
    "photoCancel": "تجاهل نص الصورة",
    "photoEmptyConfirm": "الحقل فارغ: استعِد النص ثم تحقّق منه.",
    "ocrFrom": "التعرّف على النص بواسطة",
    "help": "ساهم في تحسين المشروع (مفتوح المصدر ويرحّب بالمبتدئين)",
    "missing": "لغتك غير موجودة؟",
    "adding": "تحتاج إضافتها عادةً إلى قائمة كلمات وبضعة أمثلة من ملصقات منتجات حقيقية:",
    "pick": "اختر لغتك",
    "languages": "(الإندونيسية، الأردية، البنغالية، البرتغالية، اليابانية، الكورية، السواحيلية…).",
    "wrong": "هل ظهرت نتيجة غير صحيحة؟",
    "report": "أبلغ عن المنتج",
    "realCase": "؛ كل إنذار خاطئ مؤكّد يصبح حالة اختبار.",
    "developer": "هل أنت مطوّر؟",
    "port": "انقل القواعد والاختبارات نفسها إلى",
    "swiftSep": "،",
    "goSep": "،",
    "phpSep": "أو",
    "botSep": "، أو طوّر",
    "bot": "روبوت تيليغرام",
    "end": ".",
    "review": "تُراجع مساهمات المساهمين الجدد في اليوم نفسه، وتُذكر أسماء المساهمين في ملف README.",
    "openSource": "مشروع مفتوح المصدر بترخيص MIT. القواعد والاختبارات:",
    "dataFrom": "بيانات المنتجات من",
    "license": "(ODbL).",
    "notice": "هذه الأداة تساعدك على مراجعة المكوّنات ولا تقدّم فتوى. عند الشك، اسأل الشركة المصنّعة أو جهة الاعتماد.",
    "lookingUp": "جارٍ البحث عن الرمز الشريطي…",
    "notFound": "لم يُعثر على المنتج في Open Food Facts.",
    "unavailable": "تعذّر الاتصال بخدمة Open Food Facts."
  }
};
  const LOCAL_TEST_CASE_TEXT = {
  "fr": {
    "heading": "Cas de test et signalement",
    "nameLabel": "Nom du cas de test",
    "namePlaceholder": "p. ex. graisse de porc",
    "nameHint": "Une suggestion s’affiche si l’écriture est identifiable. Vous pouvez la modifier.",
    "expectLabel": "Résultat attendu",
    "expectPlaceholder": "Choisir un résultat attendu…",
    "copyButton": "Copier le cas de test",
    "reportLink": "Signaler un résultat incorrect sur GitHub",
    "copySuccess": "Cas de test JSON copié dans le presse-papiers.",
    "errEmptyIngredients": "Saisissez une liste d’ingrédients avant de copier.",
    "errEmptyName": "Saisissez le nom du cas de test avant de copier.",
    "errMissingExpect": "Choisissez le résultat attendu avant de copier.",
    "errBuildFailed": "Impossible de créer le JSON du cas de test. Vérifiez votre saisie et réessayez.",
    "errCopyFailed": "La copie automatique a échoué. Copiez le JSON ci-dessous :",
    "fallbackLabel": "Cas de test JSON généré",
    "verdictOptions": [
      {
        "value": "haram",
        "label": "Ingrédient interdit"
      },
      {
        "value": "doubtful",
        "label": "Origine incertaine"
      },
      {
        "value": "no_forbidden",
        "label": "Aucun ingrédient interdit trouvé"
      },
      {
        "value": "halal_certified",
        "label": "Porte une certification halal"
      },
      {
        "value": "unknown",
        "label": "Aucune liste d’ingrédients"
      }
    ]
  },
  "ar": {
    "heading": "حالة الاختبار والإبلاغ",
    "nameLabel": "اسم حالة الاختبار",
    "namePlaceholder": "مثال: دهن الخنزير",
    "nameHint": "تظهر تسمية مقترحة عند التعرّف على نظام الكتابة. يمكنك تعديلها.",
    "expectLabel": "النتيجة المتوقّعة",
    "expectPlaceholder": "اختر النتيجة المتوقّعة…",
    "copyButton": "انسخ حالة الاختبار",
    "reportLink": "أبلغ عن نتيجة خاطئة في GitHub",
    "copySuccess": "نُسخت حالة الاختبار بصيغة JSON إلى الحافظة.",
    "errEmptyIngredients": "أدخل قائمة المكوّنات قبل النسخ.",
    "errEmptyName": "أدخل اسم حالة الاختبار قبل النسخ.",
    "errMissingExpect": "اختر النتيجة المتوقّعة قبل النسخ.",
    "errBuildFailed": "تعذّر إنشاء حالة الاختبار بصيغة JSON. راجع المدخلات وحاول مجددًا.",
    "errCopyFailed": "تعذّر النسخ التلقائي. انسخ نص JSON أدناه يدويًا:",
    "fallbackLabel": "حالة الاختبار بصيغة JSON",
    "verdictOptions": [
      {
        "value": "haram",
        "label": "مكوّن محرّم"
      },
      {
        "value": "doubtful",
        "label": "مصدر المكوّن غير مؤكد"
      },
      {
        "value": "no_forbidden",
        "label": "لم يُعثر على مكوّن محرّم"
      },
      {
        "value": "halal_certified",
        "label": "يحمل شهادة اعتماد حلال"
      },
      {
        "value": "unknown",
        "label": "لا توجد قائمة مكوّنات"
      }
    ]
  }
};
  const englishUI = new Map();
  const englishTitle = document.title;
  const uiText = (key, fallback) => UI[$('lang').value]?.[key] ?? fallback;
  const testCaseText = () => ({ ...TEST_CASE_TEXT, ...LOCAL_TEST_CASE_TEXT[$('lang').value] });

  function applyLanguage() {
    const language = $('lang').value;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = uiText('title', englishTitle);
    document.querySelectorAll('[data-ui], [data-ui-placeholder]').forEach((el) => {
      const field = el.dataset.ui ? 'textContent' : 'placeholder';
      if (!englishUI.has(el)) englishUI.set(el, el[field]);
      el[field] = uiText(el.dataset.ui || el.dataset.uiPlaceholder, englishUI.get(el));
    });
    initTestCaseUI();
  }

  function preferredLanguage() {
    try {
      const saved = localStorage.getItem('openhalal-ui-language');
      if (['en', 'fr', 'ar'].includes(saved)) return saved;
    } catch (_) { /* storage can be unavailable */ }
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
    return languages.map((tag) => tag.toLowerCase().split('-')[0]).find((tag) => ['en', 'fr', 'ar'].includes(tag)) || 'en';
  }
  const VALID_VERDICTS = new Set(TEST_CASE_TEXT.verdictOptions.map((o) => o.value));
  const ISSUE_BASE_URL = 'https://github.com/sTUNTOW/openhalal/issues/new';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let nameDirty = false;

  // ---------------------------------------------------------------------------
  // One draft, one request.
  //
  // The textarea, the address bar and the result panel all display this state;
  // none of them owns it. Every control and every asynchronous completion goes
  // through commit(), and everything on screen is rendered from what it leaves
  // behind. draft.js holds the transitions and their tests; this file shows them.
  // ---------------------------------------------------------------------------
  let draft = OpenHalalDraft.createDraft();
  const normaliseText = OpenHalalDraft.normaliseText;

  // The transient line under the controls. It belongs to the request that set it
  // and is cleared by the next draft change, so it cannot outlive its action.
  let notice = null;

  // Only the request in this slot may report progress or commit a result.
  let requestSeq = 0;
  let activeRequest = null;

  // Whether this browser reports the pre-edit value at all. There is no
  // BeforeInputEvent global in any browser: the event's interface is InputEvent, and
  // what exists is the onbeforeinput handler attribute, which is what is detected
  // here. Where it does, an edit without a capture is not the reader's; where it
  // does not, there is nothing to miss.
  const capturesPreEdit = 'onbeforeinput' in win;

  const PENDING_KEY = 'openhalal-photo-pending';
  const PENDING_STAMP = 'openhalal-photo-pending-stamp';
  const HELD_KEY = 'openhalal-photo-held';
  const HELD_STAMP = 'openhalal-photo-held-stamp';

  function initTestCaseUI() {
    const text = testCaseText();
    $('tc-heading').textContent = text.heading;
    $('tc-name-label').textContent = text.nameLabel;
    $('tc-name').placeholder = text.namePlaceholder;
    $('tc-name-hint').textContent = text.nameHint;
    $('tc-expect-label').textContent = text.expectLabel;
    $('tc-copy').textContent = text.copyButton;
    $('tc-report').textContent = text.reportLink;
    $('tc-fallback').setAttribute('aria-label', text.fallbackLabel);

    const select = $('tc-expect');
    const selected = select.value;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = text.expectPlaceholder;
    select.appendChild(placeholder);
    for (const opt of text.verdictOptions) {
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.label;
      select.appendChild(el);
    }
    select.value = selected;
  }

  function detectScriptPrefix(text) {
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return 'JA';
    if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(text)) return 'KO';
    if (/[\u4e00-\u9fff]/.test(text)) return 'ZH';
    if (/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/.test(text)) return 'AR';
    if (/[\u0900-\u097f]/.test(text)) return 'HI';
    if (/[\u0980-\u09ff]/.test(text)) return 'BN';
    if (/[\u0e00-\u0e7f]/.test(text)) return 'TH';
    return '';
  }

  function suggestTestCaseName(text, product) {
    const source = (product || text || '').replace(/\s+/g, ' ').trim();
    if (!source) return '';
    const maxLen = 40;
    const snippet = source.length > maxLen ? source.slice(0, maxLen).trimEnd() + '…' : source;
    const prefix = detectScriptPrefix(text || source);
    return prefix ? `${prefix} ${snippet}` : snippet;
  }

  // A link carries the text, and a photo's link also carries that it came from a
  // photo, so the warning survives the share. A link never carries certification.
  function parseHash() {
    const raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    if (!raw) return null;
    let text = null;
    let photo = false;
    let broken = false;
    for (const part of raw.split('&')) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      const key = part.slice(0, eq);
      const value = part.slice(eq + 1);
      if (key === 'text') {
        try {
          text = normaliseText(decodeURIComponent(value));
        } catch (_) {
          // A fragment that cannot be read is still a fragment that has to go: it
          // may hold the text that is waiting to be confirmed.
          broken = true;
        }
      } else if (key === 'photo') {
        photo = value === '1';
      }
    }
    return { text, photo, broken };
  }

  function setStatus(message, kind) {
    const el = $('tc-status');
    el.textContent = message;
    el.className = kind ? `tc-status ${kind}` : 'tc-status';
  }

  function clearCopyFeedback() {
    $('tc-fallback').value = '';
    $('tc-fallback').hidden = true;
    setStatus('', '');
  }

  function hideTestCasePanel() {
    $('tc-panel').hidden = true;
    $('tc-name').value = '';
    $('tc-expect').value = '';
    // The name goes with the panel, so the reader is no longer holding an edited one:
    // the next product gets its suggestion instead of a blank field.
    nameDirty = false;
    // The link carries the text, so it goes with the panel.
    $('tc-report').href = ISSUE_BASE_URL;
    clearCopyFeedback();
  }

  function updateReportLink(current) {
    const shown = current === undefined ? currentResult() : current;
    if (!shown) {
      // No verdict, no link: the report carries the text, and a pending photo's
      // text may not be serialised anywhere.
      $('tc-report').href = ISSUE_BASE_URL;
      return;
    }
    const product = shown.product;
    const name = $('tc-name').value.trim() || suggestTestCaseName(draft.text, product) || 'test case';
    const expect = $('tc-expect').value;
    const hasValidExpect = VALID_VERDICTS.has(expect);
    const title = `${TEST_CASE_TEXT.issueTitlePrefix} ${name}`;

    let jsonBlock = '';
    if (draft.text.trim() || expect === 'unknown') {
      const json = hasValidExpect
        ? buildTestCase({ name, ingredients: draft.text, expect })
        : JSON.stringify({ name, ingredients: draft.text, expect: '<expected_verdict>' }, null, 2);
      jsonBlock = `\n\n${TEST_CASE_TEXT.issueBodyTestCaseHeading}\n\`\`\`json\n${json}\n\`\`\``;
      if (!hasValidExpect) jsonBlock += `\n\n${TEST_CASE_TEXT.issueBodyExpectHint}`;
    }

    const checkerLine = shown ? `\n${TEST_CASE_TEXT.issueBodyCheckerVerdict} \`${shown.r.verdict}\`` : '';
    const body = `${TEST_CASE_TEXT.issueBodyIntro}${checkerLine}${jsonBlock}`;
    const url = new URL(ISSUE_BASE_URL);
    url.search = new URLSearchParams({ title, body }).toString();
    $('tc-report').href = url.toString();
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // Fall through to execCommand fallback.
      }
    }
    let ta;
    try {
      ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      return Boolean(ok);
    } catch (_) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  // ---------------------------------------------------------------------------
  // Adopting a state, and the one predicate.
  // ---------------------------------------------------------------------------
  function mayCheck(value) {
    return OpenHalalDraft.mayCheck(draft, value);
  }

  // The only place a new state is adopted. draft.js decides what the patch means;
  // this remembers it across a reload and redraws everything from it.
  // A text counts once the box has settled on it. The review's own memory is written on
  // this transition rather than on every keystroke, so a burst of typing collapses into
  // one entry instead of filling the set with intermediate states.
  const SETTLE_MS = 250;
  let settleTimer = null;

  function scheduleSettle() {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (draft.kind === 'photoPending' || draft.kind === 'photoConfirmed') commit({ settle: true });
    }, SETTLE_MS);
  }

  function cancelSettle() {
    if (settleTimer === null) return;
    clearTimeout(settleTimer);
    settleTimer = null;
  }

  function adoptState(next, quiet) {
    if (!next) return false;
    // The draft moving on is what makes an outstanding request stale, so this is
    // the one place that has to say so. A quiet transition is not the draft moving on:
    // it is the same text written down once the box has settled, and taking a request's
    // status line, or a low-confidence warning, with it would erase what the reader is
    // still reading.
    if (!quiet) {
      abandonRequest();
      notice = null;
    }
    draft = next;
    // A new state is the thing the next result will belong to, so the panel may show again.
    requestHidResult = false;
    remember(draft.kind === 'photoPending' ? { text: draft.text, shown: draft.shown } : null);
    if (draft.kind === 'photoPending' || draft.kind === 'photoConfirmed') {
      if (!quiet) scheduleSettle();
    } else {
      cancelSettle();
    }
    render();
    return true;
  }

  function commit(patch) {
    const quiet = Boolean(patch && patch.settle);
    return adoptState(OpenHalalDraft.commit(draft, patch), quiet);
  }

  // A reload throws away everything in memory, so the text awaiting confirmation
  // is kept here together with the fact that it is still awaiting it.
  // Two keys, so a removal that did not land is detectable rather than trusted:
  // the stamp is written first and removed first, and a payload without its
  // matching stamp is ignored on the next load. Storage is best effort and this
  // makes a failure of it harmless.
  function remember(pending) {
    const stamp = String(Date.now()) + ':' + Math.random();
    // The tombstone is stored whatever the review is doing: discarding a photo ends
    // the review but not the fact that the text came from one, and a reader who
    // reloads and then pastes those words is pasting a photo's text. So the payload
    // stays while either half of it has something to say.
    // The tombstone has its own key and its own stamp, written separately: one write
    // failing must not take the other with it, and the payload that holds a review
    // must not be the only place a discarded text survives.
    const held = Array.isArray(draft.held) ? draft.held : [];
    try {
      if (held.length === 0) {
        sessionStorage.removeItem(HELD_STAMP);
        sessionStorage.removeItem(HELD_KEY);
      } else {
        // The payload is written before the stamp that points at it. A quota error lands
        // on the large write, so this order leaves the previous payload and its previous
        // stamp still agreeing with each other: the older tombstone survives instead of
        // being replaced by a stamp that points at nothing.
        const heldStamp = String(Date.now()) + ':' + Math.random();
        sessionStorage.setItem(HELD_KEY, JSON.stringify({ held: held, stamp: heldStamp }));
        sessionStorage.setItem(HELD_STAMP, heldStamp);
      }
    } catch (_) { /* what is stored stays stored */ }
    try {
      if (pending === null) {
        sessionStorage.removeItem(PENDING_STAMP);
        sessionStorage.removeItem(PENDING_KEY);
        return;
      }
      // Same order as the tombstone above, for the same reason.
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({
        text: pending === null ? null : pending.text,
        shown: pending === null || !Array.isArray(pending.shown) ? [] : pending.shown,
        stamp: stamp,
      }));
      sessionStorage.setItem(PENDING_STAMP, stamp);
    } catch (_) {
      // A write that failed changes nothing: what is stored stays stored, because
      // deleting it here would throw away a good tombstone for a bad quota.
    }
  }

  function recallPending() {
    let text = null;
    let held = [];
    let shown = [];
    try {
      const stamp = sessionStorage.getItem(HELD_STAMP);
      const raw = sessionStorage.getItem(HELD_KEY);
      if (stamp && raw) {
        const stored = JSON.parse(raw);
        if (stored && stored.stamp === stamp && Array.isArray(stored.held)) {
          held = stored.held.filter((key) => typeof key === 'string');
        }
      }
    } catch (_) { /* nothing stored */ }
    try {
      const stamp = sessionStorage.getItem(PENDING_STAMP);
      const raw = sessionStorage.getItem(PENDING_KEY);
      if (!stamp || !raw) return text === null && held.length === 0 ? null : { text: text, held: held };
      const stored = JSON.parse(raw);
      if (stored && stored.stamp === stamp && typeof stored.text === 'string') {
        text = stored.text;
        shown = Array.isArray(stored.shown) ? stored.shown.filter((key) => typeof key === 'string') : [];
      }
    } catch (_) { /* a payload that will not parse says nothing */ }
    if (text === null && held.length === 0) return null;
    return { text: text, held: held, shown: shown };
  }

  function abandonRequest() {
    activeRequest = null;
  }

  // A result belongs to the text it was computed for. While a request is out, and if it
  // fails, the panel must show nothing: the reader is looking at a new barcode or a new
  // photo, and an old verdict under it is a verdict for something else.
  let requestHidResult = false;

  function startRequest(kind) {
    // A settle that is already scheduled would land inside this request, move the draft
    // and make the request stale before its answer arrives, which drops the answer and
    // its error without a word. The request comes first.
    cancelSettle();
    // Whatever the last request was saying belongs to the last request.
    notice = null;
    renderNotice();
    // And whatever the panel was showing belongs to the text it was computed for. What
    // the panel was showing before this request is kept on it, so a request that is
    // thrown away can put back exactly the visibility the reader had rather than
    // forcing a verdict on screen that an earlier failure had hidden.
    const wasHidResult = requestHidResult;
    requestHidResult = true;
    render();
    requestSeq += 1;
    activeRequest = { id: requestSeq, kind, epoch: draft.epoch, wasHidResult: wasHidResult };
    return activeRequest;
  }

  // A request is current only while it is the newest one and the draft has not
  // moved on since it started.
  function requestCurrent(request) {
    return activeRequest !== null && activeRequest.id === request.id && activeRequest.epoch === draft.epoch;
  }

  // Ending a request takes its status line with it, so nothing a request said can
  // outlive the request.
  function finishRequest(request) {
    if (!requestCurrent(request)) return;
    activeRequest = null;
    notice = null;
    renderNotice();
  }

  function setNotice(next) {
    notice = next;
    renderNotice();
  }

  // ---------------------------------------------------------------------------
  // Rendering. Nothing here decides what the state is; it only shows it.
  // ---------------------------------------------------------------------------
  function photoWords() {
    return ocr ? ocr.copy($('lang').value) : null;
  }

  // The reader's copy arrives with the module, so it is missing exactly while the module
  // is still loading, which is when the busy line has to be shown: a second photo chosen
  // then would otherwise say nothing at all. These are the page's own words, used only
  // until the module can speak for itself.
  const OCR_FALLBACK = {
    busy: 'Still reading the first photo: one moment.',
    failed: 'Text recognition failed.',
  };

  function currentResult() {
    // A photo waiting for confirmation gets no verdict, and no checker call: a
    // misread word could turn a forbidden ingredient into "nothing found".
    if (requestHidResult) return null;
    if (!mayCheck()) return null;
    // Nothing can be checked until the rules have arrived.
    if (!oh) return null;
    if (draft.kind === 'barcode') {
      const meta = draft.product
        ? { labels: draft.product.labels, additives: draft.product.additives, tags: draft.product.tags }
        : undefined;
      return { r: oh.check(draft.text, meta), product: draft.product ? draft.product.name : null };
    }
    if (!draft.text.trim()) return null;
    return { r: oh.check(draft.text), product: null };
  }

  function renderNotice() {
    const el = $('photo-status');
    let message = '';
    if (notice) {
      if (notice.source === 'ocr') {
        const words = photoWords();
        message = (words && words[notice.key]) || OCR_FALLBACK[notice.key] || '';
      } else {
        message = uiText(notice.key, notice.fallback || '');
      }
    }
    el.textContent = message;
    el.hidden = !message;
    el.className = notice && notice.kind ? `photo-status ${notice.kind}` : 'photo-status';
  }

  // The warning is the page's own copy, not the OCR module's: a shared link has
  // to show it without fetching anything.
  function photoWarning() {
    return uiText('photoWarn', 'Check this against the label: a misread word can hide an ingredient.');
  }

  function renderReview() {
    const open = draft.kind === 'photoPending';
    $('photo-review').hidden = !open;
    if (!open) return;
    $('photo-warning').textContent = photoWarning();
    $('photo-check').textContent = uiText('photoConfirm', 'Check this text');
    $('photo-cancel').textContent = uiText('photoCancel', 'Discard the photo text');
  }

  function renderResult() {
    const L = $('lang').value;
    const shown = currentResult();
    if (!shown) {
      $('out').innerHTML = '';
      if (!$('tc-panel').hidden) hideTestCasePanel();
      return;
    }
    const { r, product } = shown;
    const sub = SUBS[L][r.verdict] || '';
    const warning = draft.photo ? `<p class="photo-verdict-warning">${esc(photoWarning())}</p>` : '';
    $('out').innerHTML =
      (product ? `<p class="product">${esc(product)}</p>` : '') +
      `<p class="verdict ${r.verdict}">${TITLES[L][r.verdict]}</p>` +
      warning +
      (sub ? `<p class="sub">${sub}</p>` : '') +
      `<ul class="reasons">${r.reasons.map((x) => `<li><span class="tag ${x.level}">${LEVEL[L][x.level]}</span><b>${esc(x.found)}</b>: <bdi lang="${x.explanation[L] ? L : 'en'}">${esc(x.explanation[L] || x.explanation.en)}</bdi></li>`).join('')}</ul>`;
    if (!nameDirty) $('tc-name').value = suggestTestCaseName(draft.text, product || undefined);
    $('tc-panel').hidden = false;
    updateReportLink(shown);
  }

  function stripHash() {
    const base = location.pathname + location.search;
    if (location.hash) history.replaceState(null, '', base);
  }

  // A string that is not valid UTF-16 (an unpaired surrogate) makes
  // encodeURIComponent throw. A link is not worth an exception on the way to the
  // screen, so the value is made encodable first.
  function encodable(text) {
    try {
      encodeURIComponent(text);
      return text;
    } catch (_) {
      return text.replace(/[\uD800-\uDFFF]/g, '\uFFFD');
    }
  }

  function renderHash() {
    const base = location.pathname + location.search;
    // The shareable fragment is derived like everything else: a photo nobody has
    // confirmed contributes no text to the address bar.
    try {
      const fragment = OpenHalalDraft.shareFragment(draft);
      if (fragment) {
        const want = `#text=${encodeURIComponent(encodable(fragment.text))}${fragment.photo ? '&photo=1' : ''}`;
        if (location.hash !== want) history.replaceState(null, '', base + want);
        return;
      }
    } catch (_) {
      stripHash();
      return;
    }
    if (!location.hash) return;
    const raw = location.hash.slice(1);
    if (raw === 'text' || raw.split('&').some((part) => part === 'text' || part.startsWith('text='))) {
      stripHash();
    }
  }

  // A field's undo history belongs to the element, not to its value: setting the
  // value can leave an older entry reachable with Ctrl+Z, and no amount of
  // comparing text can take that entry away. Replacing the node drops the history
  // outright. This, not the comparison in draft.js, is what guarantees that a
  // discarded photo cannot come back as typed text; the comparison is a second
  // line of defence for anything that reaches the state without going through
  // this page.
  function resetEditor() {
    const old = $('ing');
    const fresh = old.cloneNode(false);
    fresh.value = draft.text;
    if (englishUI.has(old)) {
      englishUI.set(fresh, englishUI.get(old));
      // The replaced node is gone from the page, so it goes from the map too: every
      // discard replaces the field, and keeping each one would grow the map for the whole
      // session.
      englishUI.delete(old);
    }
    old.replaceWith(fresh);
    // The capture belongs to the element that was replaced, so it goes in the same
    // step: the two cannot get out of step with each other. The focus goes with it
    // too, because a removed node fires no focusout, and a flag still saying the
    // reader is in the field would let a scripted edit on the new node pass as
    // theirs.
    previousEdit = null;
    editorFocused = false;
    return fresh;
  }

  // draft.js decides what a field value the page never wrote means; this only
  // carries it out. The decision is pure so the repository's tests can make it
  // without a browser.
  function reconcileEditor() {
    const box = $('ing');
    if (!box) return;
    const next = OpenHalalDraft.reconcile(draft, box.value);
    if (next === draft) {
      if (box.value !== draft.text) {
        render();
        resetEditor();
      }
      return;
    }
    adoptState(next);
    resetEditor();
  }

  // Each stage stands on its own, and the field is written last: if a later stage
  // throws, the box must not be ahead of the state that is on screen.
  function render() {
    for (const stage of [renderHash, renderResult, renderReview, renderNotice]) {
      try {
        stage();
      } catch (error) {
        // One broken stage must not take the others down with it.
        if (window.console && console.error) console.error(error);
      }
    }
    try {
      if ($('ing').value !== draft.text) $('ing').value = draft.text;
    } catch (_) { /* the field can be gone mid-render */ }
  }

  // ---------------------------------------------------------------------------
  // The transitions. Every control and every async completion lands here.
  // ---------------------------------------------------------------------------
  // Whether the reader has been in the field since this page loaded. A value can
  // only have been typed by them if they were.
  let editorFocused = false;

  // The field's value just before the edit the browser is about to apply, which
  // element it was read from, and which revision of the draft it described. It is
  // captured on beforeinput, the only moment the pre-edit value exists, and it is
  // only usable while all three still hold: a capture that outlived the element or
  // the revision is a value that was true once, and it decides nothing.
  let previousEdit = null;
  let captureTimer = null;

  function captureFor(box) {
    if (!previousEdit || previousEdit.node !== box) return null;
    // A beforeinput whose default action was prevented never produced an edit, so the
    // value it reported was never replaced. By the time an input event arrives every
    // listener has run and the event knows whether it was cancelled, so the capture
    // is read then rather than trusted from when it was taken.
    if (previousEdit.event && previousEdit.event.defaultPrevented) return null;
    return { value: previousEdit.value, epoch: previousEdit.epoch };
  }

  function onEdit(event) {
    // A keystroke is the newest thing the reader did, so anything still in flight
    // was just invalidated: it may no longer report or commit.
    abandonRequest();
    const value = $('ing').value;
    const before = captureFor($('ing'));
    previousEdit = null;
    // A field that already disagreed with the draft before this edit was changed
    // by something that was not the page and not the reader, so the incoming
    // value is unconfirmed photo text whatever direction it moved. Same rule as on
    // load, decided by the same function.
    // An untrusted edit is not the reader's either, whatever the field agreed with
    // before it: the same rule as a missing capture, and it fails towards review.
    if (!event.isTrusted || !editorFocused || OpenHalalDraft.unauthored(draft, before, capturesPreEdit)) {
      const next = OpenHalalDraft.reconcile(draft, value);
      adoptState(next === draft ? OpenHalalDraft.edit(draft, value) : next);
      clearCopyFeedback();
      return;
    }
    adoptState(OpenHalalDraft.edit(draft, value));
    clearCopyFeedback();
  }

  // What a link's text is. A link marked photo=1 says a photo produced the text and it
  // was confirmed; the marker is advisory, because anyone can type it into a URL. On a
  // browser that can report a pre-edit value the page checks that claim against its own
  // memory. Where it cannot, it has nothing to check the claim with, so it does not
  // trust the marker at all: the text is shown with the warning and needs a
  // confirmation, rather than getting a verdict on the strength of a flag.
  function sharedKind(shared) {
    if (!shared.text.trim()) return 'empty';
    if (shared.photo && !capturesPreEdit) return 'photoPending';
    return 'shared';
  }

  function adoptText(text, kind, extra) {
    abandonRequest();
    nameDirty = false;
    $('tc-expect').value = '';
    $('ean').value = '';
    adoptState(OpenHalalDraft.adopt(draft, text, kind, extra));
    resetEditor();
    clearCopyFeedback();
  }

  function confirmPhoto() {
    // What is approved is what is on screen, so the field is reconciled first.
    reconcileEditor();
    if (draft.kind !== 'photoPending') return;
    if (!adoptState(OpenHalalDraft.confirm(draft))) {
      // Confirming an empty box does not end the review: an Undo would then hand
      // the photo's text back to the normal path unconfirmed.
      setNotice({ source: 'ui', key: 'photoEmptyConfirm', fallback: 'The box is empty: restore the text, then check it.', kind: 'err' });
      $('ing').focus();
    }
  }

  function cancelPhoto() {
    if (draft.kind !== 'photoPending') return;
    adoptState(OpenHalalDraft.cancel(draft));
    // Nothing the reader can undo back into: the unconfirmed text leaves with the
    // element that held it.
    resetEditor();
  }

  async function loadOcr() {
    if (ocr) return ocr;
    // The module can be handed in, which is how the tests drive a photo without a
    // browser or a network.
    if (options && options.ocr) {
      ocr = options.ocr;
      return ocr;
    }
    await new Promise((resolve, reject) => {
      const element = document.createElement('script');
      element.src = 'ocr.js';
      element.onload = resolve;
      element.onerror = () => reject(new Error('ocr.js'));
      document.head.appendChild(element);
    });
    ocr = window.OpenHalalOCR;
    if (!ocr) throw new Error('ocr.js');
    return ocr;
  }

  // One recognition at a time: a second photo waits its turn instead of being
  // dropped, and its request is the one that will commit.
  let photoChain = Promise.resolve();
  let photosInFlight = 0;

  async function readPhoto(request, file) {
    try {
      await loadOcr();
    } catch (_) {
      if (!requestCurrent(request)) return;
      finishRequest(request);
      setNotice({ source: 'ui', key: 'photoFailed', fallback: 'The photo reader could not be loaded.', kind: 'err' });
      return;
    }
    if (!requestCurrent(request)) return;
    setNotice({ source: 'ocr', key: 'loading' });
    let result;
    try {
      result = await ocr.recognise(file, {
        onProgress: () => { if (requestCurrent(request)) setNotice({ source: 'ocr', key: 'reading' }); },
      });
    } catch (error) {
      if (!requestCurrent(request)) return;
      // The request ends here, so its progress line cannot come back over the
      // failure.
      finishRequest(request);
      const missing = error && error.message === 'assets-missing';
      setNotice({ source: 'ocr', key: missing ? 'missing' : 'failed', kind: 'err' });
      return;
    }
    if (!requestCurrent(request)) return;
    if (!result || typeof result.text !== 'string' || !result.text.trim()) {
      finishRequest(request);
      setNotice({ source: 'ocr', key: 'empty', kind: 'err' });
      return;
    }
    // Replacing text the reader typed is their call. Replacing a photo's text
    // with another photo is not a question worth asking twice.
    if (draft.text.trim() && draft.kind !== 'photoPending' && !window.confirm((photoWords() || {}).replace)) {
      // Declining means keeping what the box already held, so the panel goes back to the
      // visibility it had before the photo was chosen: the verdict that was on screen
      // returns, and a panel an earlier failed lookup had already hidden stays hidden.
      requestHidResult = request.wasHidResult;
      finishRequest(request);
      render();
      return;
    }
    finishRequest(request);
    commit({ text: result.text, kind: 'photoPending', photo: true, confidence: result.confidence, fromPhoto: true });
    resetEditor();
    // A cut list is worse than a doubtful read: the end of it was never seen. Either way
    // the text is under review, and the line says which of the two it is.
    if (result.truncated) {
      setNotice({ source: 'ui', key: 'photoTruncated', fallback: 'The photo had more text than fits: check the end of the list.' });
    } else if (Number.isFinite(result.confidence) && result.confidence < 60) {
      setNotice({ source: 'ocr', key: 'hard' });
    }
    $('ing').focus();
  }

  function queuePhoto(request, file) {
    const run = photoChain.then(() => readPhoto(request, file));
    photoChain = run.then(() => {}, () => {});
    return run;
  }

  async function runBarcode() {
    reconcileEditor();
    const code = $('ean').value.replace(/\D/g, '');
    if (!code) return;
    const request = startRequest('barcode');
    setNotice({ source: 'ui', key: 'lookingUp', fallback: 'Looking up the barcode…' });
    try {
      const url = `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,ingredients_text,labels_tags,additives_tags,ingredients_tags`;
      const d = await (await fetch(url)).json();
      if (!requestCurrent(request)) return;
      if (d.status !== 1) {
        finishRequest(request);
        setNotice({ source: 'ui', key: 'notFound', fallback: 'Product not found on Open Food Facts.', kind: 'err' });
        return;
      }
      const p = d.product;
      finishRequest(request);
      adoptText(p.ingredients_text || '', 'barcode', {
        product: {
          name: p.product_name || code,
          labels: p.labels_tags || [],
          additives: p.additives_tags || [],
          tags: p.ingredients_tags || [],
        },
      });
    } catch (_) {
      if (!requestCurrent(request)) return;
      finishRequest(request);
      setNotice({ source: 'ui', key: 'unavailable', fallback: 'Open Food Facts could not be reached.', kind: 'err' });
    }
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------
  let ocr = null;

  // A browser that cannot report a pre-edit value cannot tell the reader's edit from
  // anything else's, so photo text must not be able to enter the box there at all:
  // the control is not offered, and typing keeps working exactly as before.
  if (!capturesPreEdit) {
    for (const id of ['photo-btn', 'photo-hint']) {
      const element = $(id);
      if (!element) continue;
      element.hidden = true;
      element.setAttribute('aria-hidden', 'true');
    }
  }

  $('lang').value = preferredLanguage();
  applyLanguage();

  // Delegated, because the editor is replaced whenever the page puts text in it.
  document.addEventListener('beforeinput', (event) => {
    // Only an event the browser itself produced describes what the reader did. One
    // dispatched by a script or an extension reports a pre-edit value too, and that
    // value is the draft's own text, which would make the fill that follows look
    // authored. A capture from anywhere else is not a capture.
    if (event.isTrusted && event.target && event.target.id === 'ing') {
      previousEdit = { value: event.target.value, node: event.target, epoch: draft.epoch, event: event };
      // The capture is good for this dispatch and no longer. A beforeinput and the
      // input it describes are delivered in the same task, so a capture still here
      // when the task ends belongs to an edit that never happened: the event was
      // cancelled, or nothing followed it. A later edit inheriting it would be
      // judged against a moment that was never its own.
      const mine = previousEdit;
      if (captureTimer !== null) clearTimeout(captureTimer);
      captureTimer = setTimeout(() => {
        if (previousEdit === mine) previousEdit = null;
        captureTimer = null;
      }, 0);
    }
  });
  document.addEventListener('input', (event) => {
    if (event.target && event.target.id === 'ing') onEdit(event);
  });
  // Before the reader can act on a value the page did not write, and again once
  // the browser has finished restoring whatever it was going to restore.
  document.addEventListener('focusin', (event) => {
    if (event.target && event.target.id === 'ing') {
      editorFocused = true;
      reconcileEditor();
    }
  });
  document.addEventListener('focusout', (event) => {
    if (!event.target || event.target.id !== 'ing') return;
    editorFocused = false;
    // A capture belongs to an edit in progress in a focused field. The reader leaving
    // the field ends it, so nothing that happens after they have gone can inherit a
    // pre-edit value from before they left.
    previousEdit = null;
    if (captureTimer !== null) {
      clearTimeout(captureTimer);
      captureTimer = null;
    }
  });
  window.addEventListener('load', reconcileEditor);
  window.addEventListener('pageshow', reconcileEditor);

  // The support guard is on the handlers, not only on the button. Hiding a control
  // mitigates the interface; it does not stop a script from clicking the button or
  // setting a file on the input, and on a browser that cannot report a pre-edit value
  // a photo's text would enter the box with nothing able to protect it.
  $('photo-btn').addEventListener('click', () => {
    if (!capturesPreEdit) return;
    $('photo-file').click();
  });
  $('photo-file').addEventListener('change', () => {
    if (!capturesPreEdit) return;
    const file = $('photo-file').files && $('photo-file').files[0];
    $('photo-file').value = '';
    if (!file) return;
    const request = startRequest('photo');
    if (photosInFlight > 0) setNotice({ source: 'ocr', key: 'busy' });
    photosInFlight += 1;
    queuePhoto(request, file).finally(() => { photosInFlight -= 1; });
  });

  $('photo-check').addEventListener('click', confirmPhoto);
  $('photo-cancel').addEventListener('click', cancelPhoto);
  $('go').addEventListener('click', runBarcode);
  $('ean').addEventListener('keydown', (e) => { if (e.key === 'Enter') runBarcode(); });

  $('lang').addEventListener('change', () => {
    try { localStorage.setItem('openhalal-ui-language', $('lang').value); } catch (_) { /* optional */ }
    applyLanguage();
    clearCopyFeedback();
    render();
  });

  document.querySelectorAll('[data-x]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    adoptText(a.dataset.x, 'example');
  }));

  $('tc-name').addEventListener('input', () => {
    nameDirty = true;
    clearCopyFeedback();
    updateReportLink();
  });
  $('tc-expect').addEventListener('change', () => {
    clearCopyFeedback();
    updateReportLink();
  });
  $('tc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    reconcileEditor();
    // The copy reads the text, so it passes the same predicate as the verdict:
    // nothing reads unconfirmed photo text, even if the panel is reached another
    // way.
    if (!mayCheck()) return;
    $('tc-fallback').hidden = true;
    $('tc-fallback').value = '';

    const ingredients = draft.text;
    const name = $('tc-name').value;
    const expect = $('tc-expect').value;

    if (!ingredients.trim() && expect !== 'unknown') {
      setStatus(testCaseText().errEmptyIngredients, 'err');
      $('ing').focus();
      return;
    }
    if (!name.trim()) {
      setStatus(testCaseText().errEmptyName, 'err');
      $('tc-name').focus();
      return;
    }
    if (!VALID_VERDICTS.has(expect)) {
      setStatus(testCaseText().errMissingExpect, 'err');
      $('tc-expect').focus();
      return;
    }

    let json;
    try {
      json = buildTestCase({ name, ingredients, expect });
    } catch (_) {
      setStatus(testCaseText().errBuildFailed, 'err');
      return;
    }

    const epoch = draft.epoch;
    const copied = await copyText(json);
    // The draft moving on, by any transition at all, makes this answer stale: the
    // reader is no longer looking at the text this JSON describes.
    if (draft.epoch !== epoch || draft.text !== ingredients || !mayCheck()) return;
    if (copied) {
      setStatus(testCaseText().copySuccess, 'ok');
    } else {
      setStatus(testCaseText().errCopyFailed, 'err');
      $('tc-fallback').value = json;
      $('tc-fallback').hidden = false;
      $('tc-fallback').focus();
      $('tc-fallback').select();
    }
  });

  // A hash change that replaces the text ends whatever was running. The reader has gone
  // to a page that holds something else, so an answer still in flight belongs to the page
  // they left: it must not land on this one, and the panel goes back to the visibility it
  // had when that request started rather than staying hidden with a notice for a lookup
  // nobody is waiting for any more.
  function settleStrandedRequest(nextHash) {
    // Only the abandon-and-restore part needs a live request. The status line belongs to
    // the page the reader left whether or not anything is still running: a lookup that
    // already failed has no active request, and its "not found" would otherwise stay on
    // screen on a page it does not describe.
    const request = activeRequest;
    if (request) {
      abandonRequest();
      requestHidResult = request.wasHidResult;
    }
    notice = null;
    renderNotice();
    render();
    // Rendering a shared draft writes its text into the address bar, which would put back
    // the fragment the reader has just left. The address they navigated to stands.
    if (typeof nextHash === 'string' && location.hash !== nextHash) {
      history.replaceState(null, '', location.pathname + location.search + nextHash);
    }
  }

  window.addEventListener('hashchange', () => {
    const shared = parseHash();
    if (!shared) {
      // A bare URL is a page that holds no text, so a lookup started on the page the
      // reader left cannot land here. A section link is the same page, with the same text
      // and the same request still the reader's, so nothing is settled for it.
      if (!location.hash || location.hash === '#') settleStrandedRequest(location.hash);
      return;
    }
    if (shared.broken) {
      settleStrandedRequest(location.hash);
      stripHash();
      return;
    }
    if (shared.text === null) {
      // Only a text link that holds nothing replaces the text. A section link carries no
      // text either, but it is the same page with the same request still running, and the
      // anchor the reader asked for is not a link with nothing in it: it stays.
      const textLink = /(^|[#&])text(=|&|$)/.test(location.hash);
      if (textLink) settleStrandedRequest(location.hash);
      if (textLink && (draft.kind === 'photoPending' || !draft.text.trim())) stripHash();
      return;
    }
    // Back onto a link that holds the text still waiting to be confirmed: the
    // review continues and the fragment goes, so the text is not in the address
    // bar before anyone has read it. Any other link replaces the draft outright,
    // which takes the unconfirmed text with it.
    if (draft.kind === 'photoPending' && shared.text === draft.text) {
      renderHash();
      return;
    }
    // Only a shared draft can be left alone by a fragment: a barcode draft with
    // the same text is still a barcode draft with a product behind it, and a fresh
    // load of the same link would not have one.
    if (draft.kind === 'shared' && shared.text === draft.text && shared.photo === draft.photo) return;
    adoptText(shared.text, sharedKind(shared), { photo: shared.photo });
  });

  // ---------------------------------------------------------------------------
  // Start-up: a review left pending comes back with its text and its provenance,
  // otherwise the link decides, otherwise the empty state does.
  // ---------------------------------------------------------------------------
  // A review restored on a browser that cannot report a pre-edit value would be a
  // review with no rule behind it: the page could not tell the reader's edit from
  // anything else's, so the text would be shown and then checkable. It is dropped
  // there instead, which is the same answer as not offering the photo button.
  const storedPending = recallPending();
  // Whatever the payload carries, the discarded photo texts come back with it: they
  // are what makes a paste after a reload recognisable.
  const restoredHeld = storedPending ? storedPending.held.slice() : [];
  // A review is restored only where the rule behind it can run. Where the browser
  // cannot report a pre-edit value it is dropped rather than shown, and the texts that
  // came with it are still restored into the tombstone: a link carrying one of them is
  // then recognised instead of being checked as something new.
  if (capturesPreEdit && storedPending && typeof storedPending.text === 'string') {
    commit({ text: storedPending.text, kind: 'photoPending', photo: true, held: restoredHeld, shown: storedPending.shown });
  } else {
    const shared = parseHash();
    // The tombstone comes back before the text does, so a fragment the page opens
    // with is judged by the same rule as one that arrives a moment later: both go
    // through adoptText, which asks the tombstone question. Committing the fragment
    // here directly was one rule for a link opened and another for a link followed,
    // and the same words got a verdict down one path and a review down the other.
    commit({ held: restoredHeld });
    if (shared && shared.broken) {
      stripHash();
    } else if (shared && shared.text !== null) {
      adoptText(shared.text, sharedKind(shared), { photo: shared.photo });
    }
  }
  // Whatever the browser restored into the field after all of that is not ours.
  reconcileEditor();
    async function loadRules() {
      if (!fetch) return;
      try {
        const rules = await (await fetch('rules.json')).json();
        oh = win.OpenHalal.createChecker(rules);
        render();
      } catch (_) {
        oh = null;
      }
    }

    loadRules();
  }

  return { start: start };
});
