// Tiny i18n layer: Kannada (kn) and Hindi (hi) for the native-script strings.
// English text in the UI stays English. The app name line is not translated;
// it always shows both scripts.
//
// Static HTML:   data-i18n="key"        → element.textContent
//                data-i18n-aria="key"   → aria-label
//                data-i18n-title="key"  → title
// Dynamic UI:    t("key") and onLangChange(fn) to re-render after a switch.

const KEY = "surtaalvaibhav:lang";
export const LANGS = ["kn", "hi"];

const dict = {
  kn: {
    "tab.tanpura": "ತಂಬೂರಿ",
    "tab.metronome": "ಲಯ",
    "tab.tabla": "ತಬಲಾ",
    "pattern.pa": "ಸ ಪ",
    "pattern.ma": "ಸ ಮ",
    "lang.label": "Language, ಭಾಷೆ",
  },
  hi: {
    "tab.tanpura": "तानपुरा",
    "tab.metronome": "लय",
    "tab.tabla": "तबला",
    "pattern.pa": "सा पा",
    "pattern.ma": "सा मा",
    "lang.label": "Language, भाषा",
  },
};

function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGS.includes(saved)) return saved;
  } catch (_) {}
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || ""];
  return /^kn\b/i.test(prefs[0] || "") ? "kn" : "hi";
}

let lang = detect();
const listeners = new Set();

export const getLang = () => lang;

// Look up a string in the current language (falls back to Hindi, then the key).
export function t(key) {
  return dict[lang]?.[key] ?? dict.hi[key] ?? key;
}

// Update every data-i18n* element. Only text and attributes change: no nodes are
// rebuilt, so audio and UI state are untouched.
export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  root.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
  root.querySelectorAll("[data-i18n-title]").forEach((el) => el.setAttribute("title", t(el.dataset.i18nTitle)));
  root.querySelectorAll("[data-lang-btn]").forEach((b) => {
    const on = b.dataset.langBtn === lang;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", on);
    b.tabIndex = on ? 0 : -1;
  });
}

export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return;
  lang = next;
  try {
    localStorage.setItem(KEY, lang);
  } catch (_) {}
  applyI18n();
  listeners.forEach((fn) => fn(lang));
}

export const onLangChange = (fn) => listeners.add(fn);
