import en from './locales/en.js';
import zh from './locales/zh.js';

const catalogs = { en, zh };
const STORE_KEY = 'immich.demo.settings.v1';

function pick(tag) {
  if (!tag) return null;
  if (tag in catalogs) return tag;
  try {
    const { language } = new Intl.Locale(tag);
    if (language in catalogs) return language;
  } catch {}
  return null;
}

function storedLocale() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s.locale && s.locale !== 'auto' ? pick(s.locale) : null;
  } catch { return null; }
}

export let locale = storedLocale() || pick(navigator.language) || 'en';
let messages = { ...en, ...catalogs[locale] };

export function setLocale(next) {
  const resolved = next === 'auto' ? (pick(navigator.language) || 'en') : (pick(next) || 'en');
  locale = resolved;
  messages = { ...en, ...catalogs[resolved] };
  document.documentElement.lang = resolved;
  document.title = t('app.name');
}

export function t(key, values = {}) {
  const text = messages[key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all));
}

let dateFmt;
let shortFmt;
let timeFmt;
let weekdayFmt;
function rebuild() {
  dateFmt = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  shortFmt = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long' });
}
rebuild();
export function refreshFormatters() { rebuild(); }

export const fmtDate = (ts) => dateFmt.format(new Date(ts));
export const fmtShortDate = (ts) => shortFmt.format(new Date(ts));
export const fmtTime = (ts) => timeFmt.format(new Date(ts));
export const fmtWeekday = (ts) => weekdayFmt.format(new Date(ts));
export const fmtNumber = (n) => new Intl.NumberFormat(locale).format(n);

export function translate(root = document) {
  document.documentElement.lang = locale;
  for (const element of root.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
}
