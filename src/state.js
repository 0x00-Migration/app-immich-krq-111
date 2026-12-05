import {
  assets as demoAssets,
  albums as demoAlbums,
  people as demoPeople,
  partners as demoPartners,
  libraryMeta,
  cityKeyOf,
} from './data.js';
import { setLocale, refreshFormatters, t } from './i18n.js';
import { api } from './api.js';

const SETTINGS_KEY = 'immich.settings.v2';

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
  trashRetentionDays: 30,
};

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const stored = readJson(SETTINGS_KEY);

/**
 * One store for both modes. `server` is the normal one: the page renders what
 * the bundled backend returned and writes every change back to it. `demo` is
 * the fallback when the backend cannot be reached (a static preview of the
 * package), where the same data comes from `data.js` and lives in memory.
 * Views only ever talk to the functions below, so they do not care which.
 */
export const state = {
  mode: 'demo',
  ready: false,
  user: null,
  users: [],
  settings: { ...defaultSettings, ...(stored || {}) },
  assets: demoAssets.map((asset) => ({ ...asset })),
  overrides: { fav: {}, archived: {}, deleted: {}, descriptions: {}, purged: {}, deletedTs: {} },
  albums: demoAlbums.map((album) => ({ ...album, assetIds: [...album.assetIds] })),
  people: [],
  peopleNames: {},
  mergedPeople: {},
  hiddenPeople: [],
  partners: demoPartners.map((partner) => ({ ...partner })),
  links: [],
  recent: readJson(`${SETTINGS_KEY}.recent`) || [],
  selection: new Set(),
  selectionMode: false,
  route: { name: 'photos', params: {} },
  uploads: [],
  lastError: null,
};

export function persist() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    localStorage.setItem(`${SETTINGS_KEY}.recent`, JSON.stringify(state.recent));
  } catch {}
}

export const bus = new EventTarget();
function fire(type) {
  persist();
  bus.dispatchEvent(new CustomEvent('change', { detail: type }));
}

function warn(action, error) {
  state.lastError = `${action}: ${error.message}`;
  console.warn(`[immich] ${action} failed`, error);
  fire('error');
}

/* ---------------------------- server hydration ---------------------------- */

function seedFromId(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(hash) % 997;
}

/** Server asset → the shape the views render. */
export function normalizeAsset(row) {
  return {
    id: row.id,
    seed: row.seed ?? seedFromId(row.id),
    scene: row.scene ?? 'moment',
    ar: row.ar || 1.5,
    w: row.w,
    h: row.h,
    takenAt: row.takenAt,
    date: row.date,
    city: cityKeyOf(row.city),
    camera: row.camera ?? { make: '', model: '', lens: '' },
    people: (row.people ?? []).map((person) => person.id),
    tags: (row.tags ?? []).map((tag) => tag.name),
    favorites: Boolean(row.favorites),
    archived: Boolean(row.archived),
    deleted: Boolean(row.deleted),
    deletedAt: row.deletedAt ?? null,
    isVideo: Boolean(row.isVideo),
    duration: row.duration ?? null,
    iso: row.iso ?? null,
    fNumber: row.fNumber ?? null,
    exposure: row.exposure ?? null,
    focal: row.focal ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    description: row.description ?? '',
    fileName: row.fileName,
    byteSize: row.byteSize ?? 0,
    checksum: row.checksum ?? null,
    source: row.source,
    sharedOnly: Boolean(row.sharedOnly),
    thumbUrl: row.thumbUrl ?? null,
    posterUrl: row.posterUrl ?? null,
    fullUrl: row.originalUrl ?? null,
    customUrl: row.thumbUrl ?? null,
  };
}

function normalizeAlbum(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    createdAt: row.createdAt,
    owner: row.ownerName ?? '',
    ownerId: row.ownerId,
    isOwner: row.isOwner !== false,
    assetIds: row.assetIds ?? [],
    assetCount: row.assetCount ?? (row.assetIds ?? []).length,
    shared: (row.sharedWith ?? []).length > 0,
    sharedWith: row.sharedWith ?? [],
    shareSlug: row.shareSlug ?? null,
    shareExpiresAt: row.shareExpiresAt ?? null,
    hasSharePassword: Boolean(row.hasSharePassword),
    assetCount: row.assetCount ?? (row.assetIds ?? []).length,
  };
}

/** Applies a `/api/bootstrap` payload. */
export function hydrate(payload) {
  state.mode = 'server';
  state.ready = true;
  state.user = payload.user
    ? { ...payload.user, name: payload.user.name, email: payload.user.email }
    : null;
  state.users = payload.users ?? [];

  state.assets = (payload.assets ?? []).map(normalizeAsset);
  state.albums = (payload.albums ?? []).map(normalizeAlbum);
  state.people = (payload.people ?? []).map((person) => ({ ...person, seed: seedFromId(person.id) }));
  state.peopleNames = Object.fromEntries((payload.people ?? []).map((person) => [person.id, person.name]));
  state.hiddenPeople = (payload.people ?? []).filter((person) => person.hidden).map((person) => person.id);
  state.partners = (payload.users ?? [])
    .filter((user) => user.id !== payload.user?.id)
    .map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      avatarSeed: seedFromId(user.id),
      sharedAssets: 0,
      since: '',
    }));
  state.links = (payload.albums ?? [])
    .filter((album) => album.shareSlug)
    .map((album) => ({
      id: album.shareSlug,
      albumId: album.id,
      albumName: album.name,
      url: `${location.origin}${location.pathname}?share=${album.shareSlug}`,
      createdAt: album.createdAt,
      expiresAt: album.shareExpiresAt,
      needsCode: album.hasSharePassword,
    }));

  if (payload.settings) {
    const server = payload.settings;
    state.settings = {
      ...state.settings,
      ...(typeof server.dateGroups === 'boolean' ? { dateGroups: server.dateGroups } : {}),
      ...(typeof server.thumbSize === 'number' ? { thumbSize: server.thumbSize } : {}),
      ...(typeof server.slideInterval === 'number' ? { slideshow: server.slideInterval } : {}),
      ...(typeof server.trashRetentionDays === 'number' ? { trashRetentionDays: server.trashRetentionDays } : {}),
    };
  }

  state.statsCache = payload.stats ?? null;
  state.cityCounts = payload.cities ?? [];
  applyChrome();
  fire('hydrated');
}

/** Replaces one asset in place, keeping the arrays views already hold. */
function replaceAsset(id, next) {
  const index = state.assets.findIndex((asset) => asset.id === id);
  const merged = normalizeAsset(next);
  if (index === -1) state.assets.unshift(merged);
  else state.assets[index] = { ...state.assets[index], ...merged };
  return state.assets[index] ?? merged;
}

export function isServerMode() {
  return state.mode === 'server';
}

/* ------------------------------- chrome ------------------------------- */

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
  if (state.mode === 'server') {
    const payload =
      key === 'dateGroups' ? { dateGroups: Boolean(value) }
        : key === 'thumbSize' ? { thumbSize: Number(value) }
          : key === 'slideshow' ? { slideInterval: Number(value) }
            : key === 'trashRetentionDays' ? { trashRetentionDays: Number(value) }
              : null;
    if (payload) api.setSettings(payload).catch((error) => warn('保存设置', error));
  }
}

/* -------------------------------- assets -------------------------------- */

export const isFav = (a) => (a.id in state.overrides.fav ? state.overrides.fav[a.id] : a.favorites);
export const isArchived = (a) => (a.id in state.overrides.archived ? state.overrides.archived[a.id] : a.archived);
export const isDeleted = (a) => (a.id in state.overrides.deleted ? state.overrides.deleted[a.id] : a.deleted);
export const isPurged = (a) => !!state.overrides.purged[a.id];
export const descriptionOf = (a) => state.overrides.descriptions[a.id] ?? a.description;

// Shared albums bring the owner's assets into memory so they can be opened;
// `sharedOnly` keeps them out of my own timeline, favourites, archive and trash.
const owned = (a) => !a.sharedOnly;
export const library = () => state.assets.filter((a) => owned(a) && !isDeleted(a) && !isArchived(a));
export const favorites = () => state.assets.filter((a) => owned(a) && isFav(a) && !isDeleted(a) && !isArchived(a));
export const archived = () => state.assets.filter((a) => owned(a) && isArchived(a) && !isDeleted(a));
export const trash = () => state.assets.filter((a) => owned(a) && isDeleted(a) && !isPurged(a));

export function toggleFavorite(ids) {
  const list = ids.map((id) => state.assets.find((a) => a.id === id)).filter(Boolean);
  const next = !list.every((a) => isFav(a));
  for (const asset of list) {
    state.overrides.fav[asset.id] = next;
    asset.favorites = next;
  }
  fire('assets');

  if (state.mode === 'server') {
    for (const asset of list) {
      api
        .patchAsset(asset.id, { isFavorite: next })
        .then((payload) => {
          delete state.overrides.fav[asset.id];
          replaceAsset(asset.id, payload.asset);
          fire('assets');
        })
        .catch((error) => {
          delete state.overrides.fav[asset.id];
          asset.favorites = !next;
          warn('收藏', error);
        });
    }
  }
  return next;
}

/**
 * 新功能：把一批项目的拍摄时间整体前移/后移。
 *
 * 上游只在单张上改日期；这里给整批一个统一偏移，时间线按新时间重排。
 * 先改本地（立即看到重排），再逐条写回后端，失败的那条回滚。
 */
export function shiftTakenAt(ids, deltaMs) {
  const list = ids.map((id) => state.assets.find((a) => a.id === id)).filter(Boolean);
  if (!list.length || !deltaMs) return 0;
  const before = list.map((asset) => asset.takenAt);
  const apply = (asset, time) => {
    asset.takenAt = time;
    asset.date = new Date(time).toISOString();
  };

  list.forEach((asset) => apply(asset, (asset.takenAt || Date.now()) + deltaMs));
  fire('assets');

  if (state.mode === 'server') {
    list.forEach((asset, index) => {
      api
        .patchAsset(asset.id, { takenAt: asset.takenAt })
        .then((payload) => {
          replaceAsset(asset.id, payload.asset);
          fire('assets');
        })
        .catch((error) => {
          apply(asset, before[index]);
          fire('assets');
          warn('调整拍摄时间', error);
        });
    });
  }
  return list.length;
}

export function archiveAssets(ids, value = true) {
  for (const id of ids) {
    state.overrides.archived[id] = value;
    if (value) state.overrides.deleted[id] = false;
  }
  fire('assets');

  if (state.mode === 'server') {
    for (const id of ids) {
      api
        .patchAsset(id, { archived: value })
        .then((payload) => {
          delete state.overrides.archived[id];
          replaceAsset(id, payload.asset);
          fire('assets');
        })
        .catch((error) => {
          delete state.overrides.archived[id];
          warn('归档', error);
        });
    }
  }
}

export function trashAssets(ids) {
  for (const id of ids) {
    state.overrides.deleted[id] = true;
    state.overrides.deletedTs = { ...state.overrides.deletedTs, [id]: Date.now() };
    state.overrides.archived[id] = false;
  }
  fire('assets');

  if (state.mode === 'server') {
    api
      .trashAssets(ids)
      .then(() => {
        for (const id of ids) {
          delete state.overrides.deleted[id];
          const asset = state.assets.find((item) => item.id === id);
          if (asset) {
            asset.deleted = true;
            asset.archived = false;
            asset.deletedAt = Date.now();
          }
        }
        fire('assets');
      })
      .catch((error) => warn('移入回收站', error));
  }
}

export const TRASH_RETENTION = () => state.settings.trashRetentionDays || 30;

export function daysLeftInTrash(asset) {
  const retention = TRASH_RETENTION();
  const ts = asset.deletedAt ?? state.overrides.deletedTs?.[asset.id];
  if (!ts) return retention;
  return Math.max(0, retention - Math.floor((Date.now() - ts) / 86400000));
}

export function restoreAssets(ids) {
  for (const id of ids) state.overrides.deleted[id] = false;
  fire('assets');

  if (state.mode === 'server') {
    api
      .restoreAssets(ids)
      .then(() => {
        for (const id of ids) {
          delete state.overrides.deleted[id];
          const asset = state.assets.find((item) => item.id === id);
          if (asset) {
            asset.deleted = false;
            asset.archived = false;
            asset.deletedAt = null;
          }
        }
        fire('assets');
      })
      .catch((error) => warn('从回收站恢复', error));
  }
}

export function deleteForever(ids) {
  for (const id of ids) {
    state.overrides.deleted[id] = true;
    state.overrides.purged[id] = true;
  }
  fire('assets');

  if (state.mode === 'server') {
    api
      .deleteAssets(ids)
      .then(() => {
        state.assets = state.assets.filter((asset) => !ids.includes(asset.id));
        fire('assets');
      })
      .catch((error) => warn('永久删除', error));
  }
}

export function emptyTrash() {
  const ids = trash().map((asset) => asset.id);
  if (!ids.length) return 0;

  for (const id of ids) {
    state.overrides.deleted[id] = true;
    state.overrides.purged[id] = true;
  }
  fire('assets');

  if (state.mode === 'server') {
    api
      .emptyTrash()
      .then(() => {
        state.assets = state.assets.filter((asset) => !ids.includes(asset.id));
        fire('assets');
      })
      .catch((error) => warn('清空回收站', error));
  }
  return ids.length;
}

export function setDescription(id, text) {
  state.overrides.descriptions[id] = text;
  const asset = state.assets.find((item) => item.id === id);
  if (asset) asset.description = text;
  fire('assets');

  if (state.mode === 'server') {
    api
      .patchAsset(id, { description: text })
      .then((payload) => replaceAsset(id, payload.asset))
      .catch((error) => warn('保存描述', error));
  }
}

/** Inserts an asset that the backend just created. */
export function addAssets(newAssets) {
  for (const asset of newAssets) {
    const normalized = normalizeAsset(asset);
    const index = state.assets.findIndex((item) => item.id === normalized.id);
    if (index === -1) state.assets.unshift(normalized);
    else state.assets[index] = normalized;
  }
  fire('assets');
}

/* -------------------------------- albums -------------------------------- */

export const albumById = (id) => state.albums.find((album) => album.id === id);

export function albumAssets(album) {
  if (!album) return [];
  return album.assetIds
    .map((id) => state.assets.find((asset) => asset.id === id))
    .filter((asset) => asset && !isDeleted(asset));
}

export function createAlbum(name, description = '', assetIds = []) {
  const album = {
    id: `local-${Date.now().toString(36)}`,
    name: name.trim() || t('albums.newTitle'),
    description,
    createdAt: Date.now(),
    shared: false,
    sharedWith: [],
    owner: state.user?.name ?? '',
    isOwner: true,
    assetIds: [...assetIds],
    assetCount: assetIds.length,
    shareSlug: null,
  };
  state.albums.unshift(album);
  fire('albums');

  if (state.mode === 'server') {
    // The optimistic row has a local id; the server answers with the real one.
    // `__ready` lets the caller navigate to the id that will actually exist.
    album.__ready = api
      .createAlbum({ name: album.name, description, assetIds })
      .then((payload) => {
        const saved = normalizeAlbum({ ...payload.album, assetIds });
        const index = state.albums.findIndex((item) => item.id === album.id);
        if (index !== -1) state.albums[index] = saved;
        else state.albums.unshift(saved);
        fire('albums');
        return saved;
      })
      .catch((error) => {
        warn('新建相册', error);
        return album;
      });
  }
  return album;
}

export function renameAlbum(id, name) {
  const album = albumById(id);
  if (!album) return;
  album.name = name.trim() || album.name;
  fire('albums');
  if (state.mode === 'server' && album.isOwner) {
    api.patchAlbum(id, { name: album.name }).catch((error) => warn('重命名相册', error));
  }
}

export function setAlbumDescription(id, text) {
  const album = albumById(id);
  if (!album) return;
  album.description = text;
  fire('albums');
  if (state.mode === 'server' && album.isOwner) {
    api.patchAlbum(id, { description: text }).catch((error) => warn('保存相册描述', error));
  }
}

export function deleteAlbum(id) {
  state.albums = state.albums.filter((album) => album.id !== id);
  fire('albums');
  if (state.mode === 'server') {
    api.deleteAlbum(id).catch((error) => warn('删除相册', error));
  }
}

export function addToAlbum(id, ids) {
  const album = albumById(id);
  if (!album) return;
  for (const assetId of ids) if (!album.assetIds.includes(assetId)) album.assetIds.unshift(assetId);
  album.assetCount = album.assetIds.length;
  fire('albums');
  if (state.mode === 'server') {
    api.addToAlbum(id, ids).catch((error) => warn('加入相册', error));
  }
}

export function removeFromAlbum(id, ids) {
  const album = albumById(id);
  if (!album) return;
  album.assetIds = album.assetIds.filter((assetId) => !ids.includes(assetId));
  album.assetCount = album.assetIds.length;
  fire('albums');
  if (state.mode === 'server') {
    api.removeFromAlbum(id, ids).catch((error) => warn('从相册移出', error));
  }
}

export function toggleAlbumShared(id) {
  const album = albumById(id);
  if (!album) return;
  album.shared = !album.shared;
  fire('albums');
}

/** 分享给站内另一个用户（核心功能第 4 条）。 */
export function shareAlbumWithUser(albumId, userId, role = 'viewer') {
  const album = albumById(albumId);
  if (!album) return;
  if (!album.sharedWith.includes(userId)) album.sharedWith.push(userId);
  album.shared = true;
  fire('albums');

  if (state.mode === 'server') {
    api
      .shareAlbum(albumId, userId, role)
      .then((payload) => {
        const index = state.albums.findIndex((item) => item.id === albumId);
        if (index !== -1) state.albums[index] = normalizeAlbum(payload.album);
        fire('albums');
      })
      .catch((error) => warn('分享相册', error));
  }
}

export function unshareAlbum(albumId, userId) {
  const album = albumById(albumId);
  if (!album) return;
  album.sharedWith = album.sharedWith.filter((id) => id !== userId);
  album.shared = album.sharedWith.length > 0;
  fire('albums');

  if (state.mode === 'server') {
    api
      .unshareAlbum(albumId, userId)
      .then((payload) => {
        const index = state.albums.findIndex((item) => item.id === albumId);
        if (index !== -1) state.albums[index] = normalizeAlbum(payload.album);
        fire('albums');
      })
      .catch((error) => warn('取消分享', error));
  }
}

/* -------------------------------- people -------------------------------- */

export function peopleList() {
  if (state.mode === 'server') {
    return state.people
      .filter((person) => !person.hidden && !state.hiddenPeople.includes(person.id))
      .map((person) => {
        const photos = state.assets.filter((asset) => asset.people.includes(person.id) && !isDeleted(asset));
        return {
          id: person.id,
          name: person.name || t('people.unnamed'),
          seed: person.seed,
          count: person.count ?? photos.length,
          cover: person.coverAssetId ?? photos[0]?.id ?? null,
          photos,
        };
      })
      .filter((person) => person.count > 0)
      .sort((a, b) => b.count - a.count);
  }

  const byId = new Map();
  for (const person of demoPeople) byId.set(person.id, person);
  for (const asset of state.assets) {
    for (const id of asset.people) {
      if (!byId.has(id)) byId.set(id, { id, name: '', seed: 200 });
    }
  }
  return [...byId.values()]
    .filter((person) => !state.hiddenPeople.includes(person.id))
    .map((person) => {
      const photos = state.assets.filter((asset) => asset.people.includes(person.id) && !isDeleted(asset));
      return {
        ...person,
        name: state.peopleNames[person.id] ?? person.name ?? '',
        photos,
        count: photos.length,
        cover: photos[0]?.id || null,
        mergedInto: state.mergedPeople[person.id],
      };
    })
    .filter((person) => person.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function personName(person) {
  if (!person) return t('people.unnamed');
  const merged = state.mergedPeople[person.id];
  if (merged) {
    const target = state.people.find((item) => item.id === merged) || { id: merged, name: '' };
    return state.peopleNames[merged] ?? target.name ?? t('people.unnamed');
  }
  return state.peopleNames[person.id] ?? person.name ?? t('people.unnamed');
}

export function renamePerson(id, name) {
  state.peopleNames[id] = name.trim();
  const person = state.people.find((item) => item.id === id);
  if (person) person.name = name.trim();
  fire('people');
  if (state.mode === 'server') {
    api
      .patchPerson(id, { name: name.trim() })
      .then((payload) => {
        state.people = (payload.people ?? []).map((item) => ({ ...item, seed: seedFromId(item.id) }));
        fire('people');
      })
      .catch((error) => warn('重命名人物', error));
  }
}

export function mergePerson(fromId, intoId) {
  for (const asset of state.assets) {
    if (asset.people.includes(fromId)) {
      asset.people = asset.people.filter((id) => id !== fromId);
      if (!asset.people.includes(intoId)) asset.people.push(intoId);
    }
  }
  if (state.peopleNames[fromId] && !state.peopleNames[intoId]) state.peopleNames[intoId] = state.peopleNames[fromId];
  fire('people');
  if (state.mode === 'server') {
    api
      .patchPerson(fromId, { mergeInto: intoId }, 'merge')
      .then((payload) => {
        state.people = (payload.people ?? []).map((item) => ({ ...item, seed: seedFromId(item.id) }));
        fire('people');
      })
      .catch((error) => warn('合并人物', error));
  }
}

export function hidePerson(id) {
  state.hiddenPeople.push(id);
  fire('people');
  if (state.mode === 'server') {
    api
      .patchPerson(id, { hidden: true }, 'hide')
      .catch((error) => warn('隐藏人物', error));
  }
}

/* -------------------------------- sharing -------------------------------- */

export function createUser(body) {
  return api.createUser(body).then((payload) => {
    state.users.push(payload.user);
    if (payload.user.id !== state.user?.id) {
      state.partners.push({
        id: payload.user.id,
        name: payload.user.name,
        email: payload.user.email,
        avatarSeed: seedFromId(payload.user.id),
        sharedAssets: 0,
        since: '',
      });
    }
    fire('sharing');
    return payload.user;
  });
}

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
  state.partners = state.partners.filter((partner) => partner.id !== id);
  fire('sharing');
}

export function createLink(albumId, options = {}) {
  const album = albumById(albumId);
  const local = {
    id: `pending-${Date.now().toString(36)}`,
    albumId,
    albumName: album?.name ?? '',
    url: '',
    createdAt: Date.now(),
    expiresAt: null,
    needsCode: Boolean(options.password),
    pending: true,
  };
  state.links.unshift(local);
  fire('sharing');

  if (state.mode !== 'server') {
    local.id = Math.random().toString(36).slice(2, 10);
    local.url = `https://immich.local/share/${local.id}`;
    local.pending = false;
    fire('sharing');
    return local;
  }

  api
    .createShareLink(albumId, options)
    .then((payload) => {
      const index = state.links.findIndex((link) => link.id === local.id);
      const url = `${location.origin}${location.pathname}?share=${payload.slug}`;
      if (index !== -1) {
        state.links[index] = {
          ...local,
          id: payload.slug,
          url,
          pending: false,
          expiresAt: payload.album?.shareExpiresAt ?? null,
        };
      }
      const albumIndex = state.albums.findIndex((item) => item.id === albumId);
      if (albumIndex !== -1) state.albums[albumIndex] = normalizeAlbum(payload.album);
      fire('sharing');
      fire('albums');
    })
    .catch((error) => {
      state.links = state.links.filter((link) => link.id !== local.id);
      warn('创建分享链接', error);
    });

  return local;
}

export function revokeLink(slug, albumId) {
  state.links = state.links.filter((link) => link.id !== slug);
  fire('sharing');
  if (state.mode === 'server' && albumId) {
    api
      .deleteShareLink(albumId)
      .then((payload) => {
        const index = state.albums.findIndex((item) => item.id === albumId);
        if (index !== -1) state.albums[index] = normalizeAlbum(payload.album);
        fire('albums');
      })
      .catch((error) => warn('取消分享链接', error));
  }
}

/* ------------------------- search history & selection ------------------------- */

export function pushRecent(query) {
  const q = query.trim();
  if (!q) return;
  state.recent = [q, ...state.recent.filter((item) => item !== q)].slice(0, 8);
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

/* -------------------------------- derived -------------------------------- */

export function stats() {
  const live = state.assets.filter((asset) => !isDeleted(asset));
  const server = state.statsCache;
  return {
    total: live.length,
    photos: live.filter((asset) => !asset.isVideo).length,
    videos: live.filter((asset) => asset.isVideo).length,
    favorites: live.filter((asset) => isFav(asset)).length,
    archived: live.filter((asset) => isArchived(asset)).length,
    trashed: state.assets.filter((asset) => isDeleted(asset) && !isPurged(asset)).length,
    albums: state.albums.length,
    people: peopleList().length,
    cities: new Set(live.map((asset) => asset.city).filter(Boolean)).size,
    // 两者都以字节计：后端给的是真实的 byte 数，演示图库按 data.js 里的
    // 96.7 GB 折算，视图统一用 formatBytes 显示，不再各处自己算 GB。
    storageUsed: server?.bytes ?? Math.round(libraryMeta.storageUsed * 1024 ** 3),
    storageTotal: Math.round(libraryMeta.storageTotal * 1024 ** 3),
    users: state.users.length || 1,
  };
}

/** Server mode: re-reads the library from the backend. Demo mode: resets. */
export async function resetDemo() {
  state.overrides = { fav: {}, archived: {}, deleted: {}, descriptions: {}, purged: {}, deletedTs: {} };
  clearSelection();

  if (state.mode === 'server') {
    try {
      const payload = await api.bootstrap();
      hydrate(payload);
    } catch (error) {
      warn('重新载入', error);
    }
    fire('assets');
    return;
  }

  state.assets = demoAssets.map((asset) => ({ ...asset }));
  state.albums = demoAlbums.map((album) => ({ ...album, assetIds: [...album.assetIds] }));
  state.peopleNames = {};
  state.mergedPeople = {};
  state.hiddenPeople = [];
  state.partners = demoPartners.map((partner) => ({ ...partner }));
  state.links = [];
  state.recent = [];
  fire('assets');
}

setLocale(state.settings.locale);
refreshFormatters();
applyChrome();
