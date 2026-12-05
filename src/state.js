import { assets, albums as baseAlbums, people as basePeople, partners as basePartners, libraryMeta, users } from './data.js';
import { setLocale, refreshFormatters, t, locale } from './i18n.js';

const SETTINGS_KEY = 'immich.demo.settings.v1';
const STATE_KEY = 'immich.demo.state.v1';

export const ACCENTS = {
  indigo: { color: '#5b6ef5', label: 'Indigo' },
  violet: { color: '#9a5bf5', label: 'Violet' },
  teal: { color: '#22b8a6', label: 'Teal' },
  rose: { color: '#ef5a8a', label: 'Rose' },
  amber: { color: '#e39a34', label: 'Amber' },
};

const defaultSettings = {
  theme: 'dark',
  accent: 'indigo',
  locale: 'auto',
  dateGroups: true,
  thumbSize: 248,
  slideshow: 5,
};

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export const state = {
  settings: { ...defaultSettings, ...(readJson(SETTINGS_KEY) || {}) },
  overrides: { fav: {}, archived: {}, deleted: {}, descriptions: {}, purged: {}, deletedTs: {} },
  albums: baseAlbums.map((a) => ({ ...a, assetIds: [...a.assetIds] })),
  peopleNames: {},
  mergedPeople: {},
  hiddenPeople: [],
  partners: basePartners.map((p) => ({ ...p })),
  links: [],
  recent: [],
  selection: new Set(),
  selectionMode: false,
  route: { name: 'photos', params: {} },
  uploads: [],
};

function loadState() {
  const saved = readJson(STATE_KEY);
  if (!saved) return;
  if (saved.overrides) Object.assign(state.overrides, saved.overrides);
  if (Array.isArray(saved.albums)) state.albums = saved.albums;
  if (saved.peopleNames) state.peopleNames = saved.peopleNames;
  if (saved.mergedPeople) state.mergedPeople = saved.mergedPeople;
  if (Array.isArray(saved.hiddenPeople)) state.hiddenPeople = saved.hiddenPeople;
  if (Array.isArray(saved.partners)) state.partners = saved.partners;
  if (Array.isArray(saved.links)) state.links = saved.links;
  if (Array.isArray(saved.recent)) state.recent = saved.recent;
}
loadState();

let saveTimer;
export function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      localStorage.setItem(STATE_KEY, JSON.stringify({
        overrides: state.overrides,
        albums: state.albums,
        peopleNames: state.peopleNames,
        mergedPeople: state.mergedPeople,
        hiddenPeople: state.hiddenPeople,
        partners: state.partners,
        links: state.links,
        recent: state.recent,
      }));
    } catch {}
  }, 120);
}

export const bus = new EventTarget();
function fire(type) {
  persist();
  bus.dispatchEvent(new CustomEvent('change', { detail: type }));
}

/* ---------------- chrome ---------------- */
export function applyChrome() {
  const root = document.documentElement;
  root.dataset.theme = state.settings.theme;
  const accent = ACCENTS[state.settings.accent]?.color || ACCENTS.indigo.color;
  root.style.setProperty('--primary', accent);
  root.style.setProperty('--primary-weak', hexA(accent, state.settings.theme === 'light' ? 0.1 : 0.14));
  root.style.setProperty('--grid-gap', state.settings.thumbSize > 300 ? '5px' : '4px');
  document.title = t('app.name');
}
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function setSetting(key, value) {
  state.settings[key] = value;
  if (key === 'locale') {
    setLocale(value);
    refreshFormatters();
  }
  applyChrome();
  persist();
  fire('settings');
}

/* ---------------- asset state ---------------- */
export const isFav = (a) => (a.id in state.overrides.fav ? state.overrides.fav[a.id] : a.favorites);
export const isArchived = (a) => (a.id in state.overrides.archived ? state.overrides.archived[a.id] : a.archived);
export const isDeleted = (a) => (a.id in state.overrides.deleted ? state.overrides.deleted[a.id] : a.deleted);
export const isPurged = (a) => !!state.overrides.purged[a.id];
export const descriptionOf = (a) => state.overrides.descriptions[a.id] ?? a.description;

export const library = () => assets.filter((a) => !isDeleted(a) && !isArchived(a));
export const favorites = () => assets.filter((a) => isFav(a) && !isDeleted(a) && !isArchived(a));
export const archived = () => assets.filter((a) => isArchived(a) && !isDeleted(a));
export const trash = () => assets.filter((a) => isDeleted(a) && !isPurged(a));

export function toggleFavorite(ids) {
  const list = ids.map((id) => assets.find((a) => a.id === id)).filter(Boolean);
  const next = !list.every((a) => isFav(a));
  for (const a of list) state.overrides.fav[a.id] = next;
  fire('assets');
  return next;
}

export function archiveAssets(ids, value = true) {
  for (const id of ids) {
    state.overrides.archived[id] = value;
    if (value) state.overrides.deleted[id] = false;
  }
  fire('assets');
}

export function trashAssets(ids) {
  for (const id of ids) {
    state.overrides.deleted[id] = true;
    state.overrides.deletedTs = { ...(state.overrides.deletedTs || {}), [id]: Date.now() };
    state.overrides.archived[id] = false;
  }
  fire('assets');
}

export function daysLeftInTrash(asset) {
  const ts = state.overrides.deletedTs?.[asset.id];
  if (!ts) return 30;
  return Math.max(0, 30 - Math.floor((Date.now() - ts) / 86400000));
}

export function restoreAssets(ids) {
  for (const id of ids) state.overrides.deleted[id] = false;
  fire('assets');
}

export function deleteForever(ids) {
  for (const id of ids) {
    state.overrides.deleted[id] = true;
    state.overrides.purged[id] = true;
  }
  fire('assets');
}

export function emptyTrash() {
  const ids = trash().map((a) => a.id);
  deleteForever(ids);
  return ids.length;
}

export function setDescription(id, text) {
  state.overrides.descriptions[id] = text;
  fire('assets');
}

export function addAssets(newAssets) {
  newAssets.forEach((a, i) => {
    a.id = `u${Date.now().toString(36)}${i}`;
    assets.push(a);
  });
  fire('assets');
}

/* ---------------- albums ---------------- */
export const albumById = (id) => state.albums.find((a) => a.id === id);
export function albumAssets(album) {
  if (!album) return [];
  return album.assetIds.map((id) => assets.find((a) => a.id === id)).filter((a) => a && !isDeleted(a));
}

export function createAlbum(name, description = '', assetIds = []) {
  const album = {
    id: `al${Date.now().toString(36)}`,
    name: name.trim() || t('albums.newTitle'),
    description,
    createdAt: Date.now(),
    shared: false,
    owner: '康睿祺',
    assetIds: [...assetIds],
  };
  state.albums.unshift(album);
  fire('albums');
  return album;
}

export function renameAlbum(id, name) {
  const album = albumById(id);
  if (album) album.name = name.trim() || album.name;
  fire('albums');
}
export function setAlbumDescription(id, text) {
  const album = albumById(id);
  if (album) album.description = text;
  fire('albums');
}
export function deleteAlbum(id) {
  state.albums = state.albums.filter((a) => a.id !== id);
  fire('albums');
}
export function addToAlbum(id, ids) {
  const album = albumById(id);
  if (!album) return;
  for (const assetId of ids) if (!album.assetIds.includes(assetId)) album.assetIds.unshift(assetId);
  fire('albums');
}
export function removeFromAlbum(id, ids) {
  const album = albumById(id);
  if (!album) return;
  album.assetIds = album.assetIds.filter((a) => !ids.includes(a));
  fire('albums');
}
export function toggleAlbumShared(id) {
  const album = albumById(id);
  if (album) album.shared = !album.shared;
  fire('albums');
}

/* ---------------- people ---------------- */
export function peopleList() {
  const byId = new Map();
  for (const p of basePeople) byId.set(p.id, p);
  for (const a of assets) {
    for (const pid of a.people) {
      if (!byId.has(pid)) byId.set(pid, { id: pid, name: '', seed: 200 });
    }
  }
  const list = [...byId.values()].filter((p) => !state.hiddenPeople.includes(p.id));
  return list.map((p) => {
    const photos = assets.filter((a) => a.people.includes(p.id) && !isDeleted(a));
    const name = state.peopleNames[p.id] ?? p.name ?? '';
    const merged = state.mergedPeople[p.id];
    return { ...p, name, photos, count: photos.length, cover: photos[0]?.id || null, mergedInto: merged };
  }).filter((p) => p.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function personName(p) {
  const merged = state.mergedPeople[p.id];
  if (merged) {
    const target = basePeople.find((x) => x.id === merged) || { id: merged, name: '' };
    return state.peopleNames[merged] ?? target.name ?? t('people.unnamed');
  }
  return state.peopleNames[p.id] ?? p.name ?? t('people.unnamed');
}

export function renamePerson(id, name) {
  state.peopleNames[id] = name.trim();
  fire('people');
}

export function mergePerson(fromId, intoId) {
  for (const a of assets) {
    if (a.people.includes(fromId)) {
      a.people = a.people.filter((p) => p !== fromId);
      if (!a.people.includes(intoId)) a.people.push(intoId);
    }
  }
  if (state.peopleNames[fromId] && !state.peopleNames[intoId]) state.peopleNames[intoId] = state.peopleNames[fromId];
  fire('people');
}

export function hidePerson(id) {
  state.hiddenPeople.push(id);
  fire('people');
}

/* ---------------- sharing ---------------- */
export function addPartner(email) {
  const partner = {
    id: `u${Date.now().toString(36)}`,
    name: email.split('@')[0],
    email,
    avatarSeed: Math.floor(Math.random() * 400),
    sharedAssets: 0,
    since: String(new Date().getFullYear()),
  };
  state.partners.push(partner);
  fire('sharing');
  return partner;
}
export function removePartner(id) {
  state.partners = state.partners.filter((p) => p.id !== id);
  fire('sharing');
}
export function createLink(albumId) {
  const link = {
    id: Math.random().toString(36).slice(2, 10),
    albumId,
    url: `https://immich.local/share/${Math.random().toString(36).slice(2, 10)}`,
    createdAt: Date.now(),
  };
  state.links.unshift(link);
  fire('sharing');
  return link;
}

/* ---------------- search history & selection ---------------- */
export function pushRecent(query) {
  const q = query.trim();
  if (!q) return;
  state.recent = [q, ...state.recent.filter((x) => x !== q)].slice(0, 8);
  persist();
}

export function toggleSelection(id, mode = true) {
  state.selectionMode = mode;
  if (state.selection.has(id)) state.selection.delete(id);
  else state.selection.add(id);
  bus.dispatchEvent(new CustomEvent('change', { detail: 'selection' }));
}
export function clearSelection() {
  state.selection.clear();
  state.selectionMode = false;
  bus.dispatchEvent(new CustomEvent('change', { detail: 'selection' }));
}
export function selectionIds() {
  return [...state.selection];
}
export function selectAssets(ids) {
  state.selectionMode = true;
  for (const id of ids) state.selection.add(id);
  bus.dispatchEvent(new CustomEvent('change', { detail: 'selection' }));
}

/* ---------------- derived stats ---------------- */
export function stats() {
  const live = assets.filter((a) => !isDeleted(a));
  return {
    total: live.length,
    photos: live.filter((a) => !a.isVideo).length,
    videos: live.filter((a) => a.isVideo).length,
    favorites: live.filter((a) => isFav(a)).length,
    archived: live.filter((a) => isArchived(a)).length,
    trashed: assets.filter((a) => isDeleted(a) && !isPurged(a)).length,
    albums: state.albums.length,
    people: peopleList().length,
    cities: new Set(live.map((a) => a.city)).size,
    storageUsed: libraryMeta.storageUsed,
    storageTotal: libraryMeta.storageTotal,
    users: users.length,
  };
}

export function resetDemo() {
  state.overrides = { fav: {}, archived: {}, deleted: {}, descriptions: {}, purged: {}, deletedTs: {} };
  state.albums = baseAlbums.map((a) => ({ ...a, assetIds: [...a.assetIds] }));
  state.peopleNames = {};
  state.mergedPeople = {};
  state.hiddenPeople = [];
  state.partners = basePartners.map((p) => ({ ...p }));
  state.links = [];
  state.recent = [];
  clearSelection();
  fire('assets');
}

setLocale(state.settings.locale);
refreshFormatters();
applyChrome();
void locale;
