import { paintPhoto, paintFace } from './art.js';
import { t } from '../i18n.js';

/* ---------------- element helpers ---------------- */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function icon(name, cls = '') {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('class', `i ${cls}`.trim());
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  el.append(use);
  return el;
}

/* ---------------- generated imagery ---------------- */
const imageCache = new Map();

export function assetUrl(asset, width = 380, quality = 0.82) {
  if (asset.customUrl) return asset.customUrl;
  const key = `${asset.id}:${width}`;
  if (imageCache.has(key)) return imageCache.get(key);
  const canvas = paintPhoto(asset, width);
  const url = canvas.toDataURL('image/jpeg', quality);
  imageCache.set(key, url);
  return url;
}

export function faceUrl(person, size = 160) {
  const key = `face:${person.id}:${size}`;
  if (imageCache.has(key)) return imageCache.get(key);
  const url = paintFace(person, size).toDataURL('image/jpeg', 0.85);
  imageCache.set(key, url);
  return url;
}

let observer = null;
function getObserver() {
  if (observer) return observer;
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target;
      observer.unobserve(img);
      const { asset, width, face } = img._job || {};
      if (!asset) continue;
      const url = face ? faceUrl(asset, width) : assetUrl(asset, width);
      img.src = url;
      img.classList.remove('pending');
    }
  }, { root: null, rootMargin: '700px 0px' });
  return observer;
}

/** <img> that paints itself only once it approaches the viewport. */
export function lazyImg(asset, { width = 380, face = false, cls = '', alt = '', eager = false } = {}) {
  const img = h('img', { class: `pending ${cls}`.trim(), alt, draggable: 'false', loading: 'lazy' });
  img._job = { asset, width, face };
  if (eager) {
    img.src = face ? faceUrl(asset, width) : assetUrl(asset, width);
    img.classList.remove('pending');
  } else {
    getObserver().observe(img);
  }
  return img;
}

/* ---------------- modal shell ---------------- */
let modalCount = 0;

export function openModal({ title, body, footer, width = 560, onClose, headExtra } = {}) {
  const backdrop = h('div', { class: 'modal-backdrop' });
  const head = h('div', { class: 'modal-head' }, h('h3', { text: title || '' }));
  if (headExtra) head.append(headExtra);
  const closeBtn = h('button', { class: 'icon-btn', 'aria-label': t('common.close'), onclick: () => close() }, icon('close'));
  head.append(closeBtn);
  const card = h('div', { class: 'modal', role: 'dialog', style: { width: `${width}px` } },
    head,
    h('div', { class: 'modal-body' }, body || ''),
    footer ? h('div', { class: 'modal-foot' }, footer) : null,
  );
  backdrop.append(card);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.body.append(backdrop);
  modalCount++;
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }
  window.addEventListener('keydown', onKey, true);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    modalCount--;
    window.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    onClose?.();
  }
  return { el: card, backdrop, close, body: card.querySelector('.modal-body') };
}

export const hasModal = () => modalCount > 0;

export function confirmDialog({ title, body, okLabel = t('common.delete'), danger = true } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const ok = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: okLabel });
    const cancel = h('button', { class: 'btn btn-ghost', text: t('common.cancel') });
    const modal = openModal({
      title,
      body: h('p', { class: 'page-desc', text: body || '' }),
      footer: [cancel, ok],
      width: 460,
      onClose: () => resolve(result),
    });
    cancel.addEventListener('click', () => modal.close());
    ok.addEventListener('click', () => { result = true; modal.close(); });
  });
}

/* ---------------- toasts ---------------- */
let toastHost;
export function toast(message, { type = 'ok', action, timeout = 3400 } = {}) {
  if (!toastHost) {
    toastHost = h('div', { class: 'toasts' });
    document.body.append(toastHost);
  }
  const el = h('div', { class: `toast ${type === 'error' ? 'err' : ''}` },
    icon(type === 'error' ? 'close' : 'check'),
    h('span', { text: message }),
  );
  if (action) {
    el.append(h('button', {
      class: 't-act', text: action.label,
      onclick: () => { action.run(); dismiss(); },
    }));
  }
  toastHost.append(el);
  const timer = setTimeout(dismiss, timeout);
  function dismiss() {
    clearTimeout(timer);
    el.classList.add('out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }
  return { dismiss };
}

/* ---------------- context menu ---------------- */
let activeMenu = null;
export function closeMenu() {
  activeMenu?.remove();
  activeMenu = null;
}
export function openMenu(anchor, items) {
  closeMenu();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const item of items) {
    if (!item) continue;
    if (item.sep) { menu.append(h('div', { class: 'msep' })); continue; }
    if (item.head) { menu.append(h('div', { class: 'mhead', text: item.head })); continue; }
    menu.append(h('button', {
      class: item.danger ? 'danger' : '',
      onclick: (e) => { e.stopPropagation(); closeMenu(); item.onSelect?.(); },
    }, item.icon ? icon(item.icon) : null, h('span', { text: item.label })));
  }
  document.body.append(menu);
  const rect = anchor?.getBoundingClientRect?.() || { left: 0, top: 0, bottom: 0, right: 0 };
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = rect.right - mw;
  let top = rect.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = rect.top - mh - 6;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  activeMenu = menu;
  setTimeout(() => {
    const off = (e) => {
      if (!menu.contains(e.target)) {
        closeMenu();
        document.removeEventListener('mousedown', off);
      }
    };
    document.addEventListener('mousedown', off);
  }, 0);
  return menu;
}

/* ---------------- misc ---------------- */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export function downloadUrl(url, filename) {
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
}

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

/** Bytes → `1.2 MB`，信息面板、设置页、管理页共用一种写法。 */
export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}
