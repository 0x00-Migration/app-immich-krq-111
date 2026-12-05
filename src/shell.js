import { h, icon, toast, openModal, confirmDialog } from './lib/dom.js';
import { t, locale, fmtNumber, setLocale, refreshFormatters } from './i18n.js';
import {
  state, bus, stats, library, selectionIds, clearSelection, toggleFavorite, archiveAssets, trashAssets,
  addAssets, persist, applyChrome,
} from './state.js';
import { photosView } from './views/photos.js';
import { exploreView } from './views/explore.js';
import { albumsView, albumDetailView, openAlbumDialog } from './views/albums.js';
import { peopleView, personDetailView } from './views/people.js';
import { placesView, placeDetailView } from './views/places.js';
import { collectionsView, tagsView } from './views/collections.js';
import { sharingView } from './views/sharing.js';
import { adminView } from './views/admin.js';
import { settingsView } from './views/settings.js';
import { albumPicker, shareDialog } from './views/grid.js';
import { closeViewer, viewerOpen } from './views/viewer.js';

let shellEl = null;
let scrollEl = null;
let topbarTitle = null;
let actionsSlot = null;
let currentView = null;
let lastLocale = locale;
let rerenderTimer = null;

const NAV = [
  { section: null, items: [['photos', 'photos'], ['explore', 'explore'], ['sharing', 'sharing']] },
  { section: null, items: [['archive', 'archive'], ['favorites', 'heart'], ['trash', 'trash']] },
  { section: 'library', items: [['albums', 'albums'], ['people', 'people'], ['places', 'places'], ['tags', 'tags']] },
];

export function mountShell(root) {
  document.documentElement.lang = locale;
  shellEl = h('div', { class: 'shell' });
  scrollEl = h('div', { class: 'main-scroll' });
  topbarTitle = h('div', { class: 'crumb' });
  actionsSlot = h('div', { class: 'top-actions' });

  shellEl.append(buildSidebar());
  const searchInput = buildSearch();
  const main = h('div', { class: 'main' },
    h('div', { class: 'topbar' },
      h('button', {
        class: 'icon-btn hamburger', title: t('nav.collapse'),
        onclick: () => { shellEl.classList.toggle('collapsed'); },
      }, icon('menu')),
      topbarTitle,
      h('div', { class: 'topbar-spacer' }),
      searchInput,
      actionsSlot,
    ),
    scrollEl,
  );
  shellEl.append(main);
  root.textContent = '';
  root.append(shellEl);
  root.append(buildFabs());
  root.append(buildSelectionBar());
  root.append(buildDropzone());
  root.append(h('input', {
    type: 'file', id: 'file-input', accept: 'image/*,video/*', multiple: true,
    style: { display: 'none' }, onchange: (e) => handleFiles([...e.target.files]),
  }));

  bus.addEventListener('change', onStateChange);
  window.addEventListener('hashchange', () => {
    if (viewerOpen()) closeViewer();
    if (state.selection.size) clearSelection();
    renderRoute(false);
  });
  window.addEventListener('keydown', globalKeys);
  if (!location.hash) location.hash = '#/photos';
  renderRoute(false);
  updateSelectionBar();
}

function buildSidebar() {
  const nav = h('nav', { class: 'nav' });
  for (const group of NAV) {
    if (group.section) nav.append(h('div', { class: 'nav-label', text: t(`nav.${group.section}`) }));
    for (const [route, iconName] of group.items) {
      nav.append(navItem(route, iconName));
    }
  }
  const foot = h('div', { class: 'sidebar-foot' },
    navItem('admin', 'admin'),
    navItem('settings', 'settings'),
    h('button', {
      class: 'user-chip',
      onclick: () => { location.hash = '#/settings'; },
    },
    h('div', { class: 'avatar', text: '康' }),
    h('div', {}, h('div', { class: 'u-name', text: '康睿祺' }), h('div', { class: 'u-role', text: t('common.admin') }))),
    h('div', { class: 'sidebar-version', text: `Immich v1.132.3` }),
  );
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'sidebar-head' },
      h('a', { class: 'brand', href: '#/photos' },
        h('div', { class: 'brand-mark' }),
        h('span', { class: 'brand-name', text: t('app.name') }),
      ),
      h('button', {
        class: 'nav-btn-icon', title: t('nav.collapse'),
        onclick: () => shellEl.classList.toggle('collapsed'),
      }, icon('chevron-left')),
    ),
    nav,
    foot,
  );
}

function navItem(route, iconName) {
  const count = route === 'photos' ? library().length
    : route === 'favorites' ? stats().favorites
      : route === 'archive' ? stats().archived
        : route === 'trash' ? stats().trashed : null;
  return h('a', {
    class: 'nav-item', href: `#/${route}`, dataset: { route },
  }, icon(iconName), h('span', { text: t(`nav.${route}`) }),
  count != null && count > 0 ? h('span', { class: 'nav-count', text: fmtNumber(count) }) : null);
}

function buildSearch() {
  const input = h('input', {
    type: 'search', placeholder: t('top.search'), id: 'global-search', autocomplete: 'off',
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const q = input.value.trim();
      location.hash = `#/explore${q ? `?q=${encodeURIComponent(q)}` : ''}`;
      if (viewerOpen()) closeViewer();
      input.blur();
    }
  });
  return h('div', { class: 'search-field' }, icon('explore'), input, h('kbd', { text: '/' }));
}

function buildFabs() {
  const container = h('div');
  const top = h('button', {
    class: 'fab', title: t('shortcuts.scroll'),
    onclick: () => scrollEl.scrollTo({ top: 0, behavior: 'smooth' }),
  }, icon('chevron-down'));
  container.append(top);
  scrollEl.addEventListener('scroll', () => {
    top.classList.toggle('show', scrollEl.scrollTop > 900);
  }, { passive: true });
  return container;
}

/* ---------------- selection bar ---------------- */
let selBar = null;
let selCount = null;
function buildSelectionBar() {
  selCount = h('span', { class: 'sel-count' });
  selBar = h('div', { class: 'selbar' },
    selCount,
    h('button', { class: 'icon-btn', title: t('viewer.favorite'), onclick: () => { const on = toggleFavorite(selectionIds()); toast(on ? t('toast.favOn') : t('toast.favOff')); } }, icon('heart')),
    h('button', { class: 'icon-btn', title: t('viewer.addToAlbum'), onclick: () => albumPicker(selectionIds()) }, icon('albums')),
    h('button', { class: 'icon-btn', title: t('menu.share'), onclick: () => shareDialog(selectionIds()) }, icon('share')),
    h('button', { class: 'icon-btn', title: t('menu.archive'), onclick: () => { archiveAssets(selectionIds(), true); toast(t('toast.archived', { n: selectionIds().length })); clearSelection(); } }, icon('archive')),
    h('button', { class: 'icon-btn', title: t('menu.trash'), onclick: () => { trashAssets(selectionIds()); toast(t('toast.trashed', { n: selectionIds().length })); clearSelection(); } }, icon('trash')),
    h('div', { class: 'divider' }),
    h('button', { class: 'icon-btn', title: t('common.close'), onclick: clearSelection }, icon('close')),
  );
  return selBar;
}
function updateSelectionBar() {
  if (!selBar) return;
  const n = state.selection.size;
  selBar.classList.toggle('show', n > 0);
  selCount.textContent = t('photos.selected', { n: fmtNumber(n) });
}

/* ---------------- dropzone ---------------- */
function buildDropzone() {
  const zone = h('div', { class: 'dropzone' },
    h('div', { class: 'dropzone-inner' },
      icon('cloud-up'),
      h('b', { text: t('upload.dropTitle') }),
      h('span', { text: t('upload.dropHint') }),
    ),
  );
  let depth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    depth++;
    zone.classList.add('show');
  });
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) zone.classList.remove('show');
  });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('show');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) handleFiles(files);
  });
  return zone;
}

const SCENES = ['moment', 'city', 'beach', 'forest', 'field', 'macro', 'portrait', 'arch'];

function handleFiles(files) {
  if (!files.length) return;
  const banner = h('div', { class: 'upload-banner' },
    icon('cloud-up'), h('span', { text: t('upload.uploading', { n: files.length }) }),
    h('div', { class: 'bar' }, h('i', { style: { width: '0%' } })),
  );
  const page = scrollEl.querySelector('.page');
  page?.prepend(banner);
  const fill = banner.querySelector('.bar > i');
  let p = 0;
  const iv = setInterval(() => {
    p = Math.min(96, p + 9 + Math.random() * 14);
    fill.style.width = `${p}%`;
  }, 160);

  setTimeout(() => {
    clearInterval(iv);
    fill.style.width = '100%';
    const created = files.map((file, i) => {
      const now = Date.now();
      const ar = 1.5;
      return {
        id: `upload-${now}-${i}`,
        seed: (now % 99999) + i * 13,
        scene: SCENES[Math.floor(Math.random() * SCENES.length)],
        ar,
        takenAt: now,
        date: new Date(now),
        city: 'shanghai',
        camera: { make: 'Apple', model: 'iPhone 15 Pro', lens: '24mm f/1.78' },
        people: [],
        tags: ['新上传'],
        favorites: false,
        archived: false,
        deleted: false,
        albumIds: [],
        description: '',
        isVideo: file.type.startsWith('video'),
        duration: file.type.startsWith('video') ? '0:18' : null,
        iso: 200, fNumber: 1.8, exposure: '1/125 s', focal: 24,
        customUrl: file.type.startsWith('image') ? URL.createObjectURL(file) : null,
      };
    });
    addAssets(created);
    toast(t('upload.added', { n: created.length }));
    persistenceHint();
    banner.remove();
  }, 900);
}

function persistenceHint() {
  if (sessionStorage.getItem('immich.upload.hint')) return;
  sessionStorage.setItem('immich.upload.hint', '1');
}

/* ---------------- routing ---------------- */
function parseHash() {
  const raw = (location.hash || '#/photos').replace(/^#/, '');
  const [path, queryString] = raw.split('?');
  const params = new URLSearchParams(queryString || '');
  const parts = path.split('/').filter(Boolean);
  return { parts, params };
}

function routeView(parts, params) {
  const [root, arg] = parts;
  switch (root) {
    case 'explore': return { view: exploreView({ query: params.get('q') || '' }), nav: 'explore' };
    case 'albums': return { view: albumsView(), nav: 'albums' };
    case 'album': return { view: albumDetailView(arg), nav: 'albums' };
    case 'people': return { view: peopleView(), nav: 'people' };
    case 'person': return { view: personDetailView(arg), nav: 'people' };
    case 'places': return { view: placesView(), nav: 'places' };
    case 'place': return { view: placeDetailView(arg), nav: 'places' };
    case 'tags': return { view: tagsView(arg ? decodeURIComponent(arg) : null), nav: 'tags' };
    case 'favorites': return { view: collectionsView('favorites'), nav: 'favorites' };
    case 'archive': return { view: collectionsView('archive'), nav: 'archive' };
    case 'trash': return { view: collectionsView('trash'), nav: 'trash' };
    case 'sharing': return { view: sharingView(), nav: 'sharing' };
    case 'admin': return { view: adminView(), nav: 'admin' };
    case 'settings': return { view: settingsView(), nav: 'settings' };
    default: return { view: photosView(), nav: 'photos' };
  }
}

function crumbFor(nav) {
  const labels = {
    photos: t('nav.photos'), explore: t('nav.explore'), sharing: t('nav.sharing'),
    archive: t('nav.archive'), favorites: t('nav.favorites'), trash: t('nav.trash'),
    albums: t('nav.albums'), people: t('nav.people'), places: t('nav.places'),
    tags: t('nav.tags'), admin: t('nav.admin'), settings: t('nav.settings'),
  };
  return labels[nav] || '';
}

function renderRoute(keepScroll = true) {
  const scrollTop = scrollEl.scrollTop;
  currentView?.cleanup?.();
  currentView?.scrubber?.remove();
  scrollEl.querySelector('.scrubber')?.remove();
  const { parts, params } = parseHash();
  const { view, nav } = routeView(parts, params);
  currentView = view;
  scrollEl.textContent = '';
  scrollEl.append(view.el);
  if (view.scrubber) scrollEl.append(view.scrubber);
  const isDetail = ['album', 'person', 'place'].includes(parts[0]) || (parts[0] === 'tags' && !!parts[1]);
  topbarTitle.textContent = isDetail ? crumbFor(nav) : '';
  for (const item of shellEl.querySelectorAll('.nav-item')) {
    item.classList.toggle('active', item.dataset.route === nav);
  }
  actionsSlot.textContent = '';
  if (nav === 'photos') {
    actionsSlot.append(
      h('button', {
        class: 'icon-btn' + (state.selectionMode ? ' on' : ''), title: t('top.select'),
        onclick: enterSelectMode,
      }, icon('select')),
      h('button', { class: 'btn btn-primary', onclick: () => document.querySelector('#file-input')?.click() }, icon('upload'), t('top.upload')),
    );
  }
  scrollEl.classList.toggle('no-date-groups', !state.settings.dateGroups);
  scrollEl.scrollTop = keepScroll ? scrollTop : 0;
}

function enterSelectMode() {
  if (state.selectionMode || state.selection.size) {
    clearSelection();
    return;
  }
  state.selectionMode = true;
  bus.dispatchEvent(new CustomEvent('change', { detail: 'selection' }));
  toast(t('top.selectHint'), { timeout: 2400 });
}

function onStateChange(e) {
  const detail = e.detail;
  if (detail === 'selection') {
    updateSelectionBar();
    return;
  }
  if (detail === 'settings') {
    applyChrome();
    if (locale !== lastLocale) {
      lastLocale = locale;
      refreshFormatters();
      remount();
      return;
    }
    if (parseHash().parts[0] === 'settings') {
      // settings view updates its own controls; nothing to re-render
      updateSidebarCounts();
      return;
    }
    scheduleRerender();
    return;
  }
  scheduleRerender();
}

function scheduleRerender() {
  clearTimeout(rerenderTimer);
  rerenderTimer = setTimeout(() => {
    updateSidebarCounts();
    renderRoute(true);
    updateSelectionBar();
  }, 90);
}

function updateSidebarCounts() {
  const counts = { photos: library().length, favorites: stats().favorites, archive: stats().archived, trash: stats().trashed };
  for (const [route, value] of Object.entries(counts)) {
    const item = shellEl.querySelector(`.nav-item[data-route="${route}"]`);
    let badge = item?.querySelector('.nav-count');
    if (!badge && value > 0 && item) {
      badge = h('span', { class: 'nav-count' });
      item.append(badge);
    }
    if (badge) {
      badge.textContent = fmtNumber(value);
      badge.style.display = value > 0 ? '' : 'none';
    }
  }
}

function remount() {
  const root = shellEl.parentElement;
  shellEl.remove();
  mountShell(root);
}

/* ---------------- shortcuts ---------------- */
function openShortcuts() {
  const rows = [
    ['?', t('shortcuts.help')],
    ['/', t('shortcuts.search')],
    ['f', t('shortcuts.favorite')],
    ['i', t('shortcuts.info')],
    ['← →', `${t('shortcuts.prev')} / ${t('shortcuts.next')}`],
    ['Space', t('shortcuts.playPause')],
    ['+ −', t('shortcuts.zoom')],
    ['Esc', t('shortcuts.close')],
    ['Shift + 单击', t('shortcuts.select')],
  ];
  openModal({
    title: t('shortcuts.title'),
    body: h('div', {},
      h('div', { class: 'shortcut-grid' }, ...rows.map(([key, label]) =>
        h('div', {}, h('span', { text: label }), h('kbd', { text: key })))),
      h('p', { class: 'page-desc', style: { marginTop: '16px' }, text: t('shortcuts.hint') }),
    ),
    width: 520,
  });
}

function globalKeys(e) {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '?') { e.preventDefault(); openShortcuts(); }
  else if (e.key === '/') {
    e.preventDefault();
    const search = document.querySelector('#global-search');
    search?.focus();
  } else if (e.key === 'Escape' && state.selection.size) {
    clearSelection();
  }
  void confirmDialog; void persist;
}
