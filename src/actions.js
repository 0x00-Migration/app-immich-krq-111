/**
 * 总管（agent）调用的功能入口。
 *
 * 10 个功能声明在 acde.config.jsonc 的 `actions` 里；这里用 `acde:actions` 的
 * `handle('名字', handler)` 逐个登记，handler 再去调随包后端的 /api。参数已按
 * inputSchema 校验过，返回 `{ ok: true, output }` 或 `{ error: { code, message } }`。
 *
 * 登记用字面量名字写：acdev build 会扫构建产物里的 `handle('…')`，找不到名字就
 * 警告「handler 永远不会被注册」。所以别把名字塞进循环。
 *
 * 页面单独在浏览器里跑（`bun run scripts/dev-server.ts`）时没有 `acde:` 模块，
 * 动态 import 失败，整块安静跳过，界面照常可用。
 */

import { api } from './api.js';
import { prepareUpload } from './lib/prepare.js';
import { addAssets } from './state.js';

const ok = (output) => ({ ok: true, output });
const bad = (code, message) => ({ error: { code, message } });

const fail = (message, code = 'bad_request') => Object.assign(new Error(message), { code });

/** 把一个资产压成列表里够用的一行。 */
function brief(asset) {
  return {
    id: asset.id,
    fileName: asset.fileName,
    kind: asset.kind,
    takenAt: asset.date,
    size: { width: asset.w, height: asset.h },
    city: asset.city ?? null,
    camera: asset.camera?.model || asset.camera?.make || null,
    favorite: Boolean(asset.favorites),
    tags: (asset.tags ?? []).map((tag) => tag.name),
  };
}

function full(asset) {
  return {
    id: asset.id,
    fileName: asset.fileName,
    kind: asset.kind,
    mimeType: asset.mimeType ?? null,
    byteSize: asset.byteSize ?? 0,
    durationSeconds: asset.duration ?? null,
    takenAt: asset.date,
    size: { width: asset.w, height: asset.h },
    camera: asset.camera,
    exposure: {
      iso: asset.iso ?? null,
      fNumber: asset.fNumber ?? null,
      shutter: asset.exposure ?? null,
      focalLengthMm: asset.focal ?? null,
    },
    gps:
      asset.latitude !== null && asset.latitude !== undefined
        ? { latitude: asset.latitude, longitude: asset.longitude, city: asset.city ?? null }
        : null,
    favorite: Boolean(asset.favorites),
    archived: Boolean(asset.archived),
    description: asset.description || null,
    tags: (asset.tags ?? []).map((tag) => tag.name),
    people: (asset.people ?? []).map((person) => person.name),
    urls: { thumbnail: asset.thumbUrl ?? null, original: asset.originalUrl ?? null, poster: asset.posterUrl ?? null },
  };
}

function albumBrief(album) {
  return {
    id: album.id,
    name: album.name,
    description: album.description || null,
    assetCount: album.assetCount ?? (album.assetIds ?? []).length,
    isOwner: Boolean(album.isOwner),
    sharedWithCount: (album.sharedWith ?? []).length,
    publicLink: album.shareSlug ? { slug: album.shareSlug, expiresAt: album.shareExpiresAt ?? null } : null,
  };
}

const idList = (value) =>
  Array.isArray(value) ? value.filter((id) => typeof id === 'string' && id.length > 0) : [];

/**
 * 运行时并不替 handler 校验参数：实测 `limit: 999`（schema 上限 200）会原样
 * 进到 handler，未知字段也放行。所以每条 handler 自己检查——参数是不可信输入。
 */
const integerInRange = (value, min, max, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.trunc(n)));
};

const isUuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);

const needIds = (value, what = 'assetIds') => {
  const ids = idList(value);
  if (!ids.length) throw fail(`缺少 ${what}`);
  if (!ids.every(isUuid)) throw fail(`${what} 里有不是资产 id 的值`, 'bad_args');
  return ids;
};

/**
 * 把 handler 的异常统一转成 `{ error }`，总管拿到的永远是结构化答复，
 * 而不是一句「出错了」。
 */
function guard(handler) {
  return async (args, call) => {
    try {
      return ok((await handler(args ?? {}, call)) ?? {});
    } catch (failure) {
      if (call?.signal?.aborted) return bad('cancelled', '调用被取消');
      return bad(failure.code || 'internal', failure.message || '操作失败');
    }
  };
}

/* ------------------------------ handlers ------------------------------ */

// 核心功能 3：时间线浏览，按关键词/城市/类型/时间找图
const searchAssets = async (args) => {
  const limit = integerInRange(args.limit, 1, 200, 50);
  if (limit === null) throw fail('limit 需要是 1–200 的整数', 'bad_args');
  if (args.kind !== undefined && args.kind !== 'photo' && args.kind !== 'video') {
    throw fail('kind 只能是 photo 或 video', 'bad_args');
  }
  const payload = await api.assets({
    view: 'timeline',
    query: args.query,
    city: args.city,
    kind: args.kind,
    from: args.from,
    to: args.to,
    limit,
  });
  const assets = (payload.assets ?? []).map(brief);
  return { count: assets.length, assets };
};

// 核心功能 3：一张照片的完整 EXIF
const getAsset = async (args) => {
  if (!args.assetId) throw fail('缺少 assetId');
  const response = await fetch(`/api/assets/${encodeURIComponent(args.assetId)}`, { credentials: 'same-origin' });
  if (response.status === 404) throw fail('没有这个资产', 'not_found');
  if (!response.ok) throw fail(`HTTP ${response.status}`, 'http_error');
  const { asset } = await response.json();
  return { asset: full(asset) };
};

// 核心功能 2：把一张图/一段视频放进图库（内容走 base64，不依赖文件选择器）
const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'video/mp4', 'video/webm'];

const uploadAsset = async (args) => {
  const fileName = String(args.fileName ?? '').trim().slice(0, 255);
  const mimeType = String(args.mimeType ?? '').trim().toLowerCase();
  if (!fileName) throw fail('需要 fileName');
  if (!mimeType) throw fail('需要 mimeType');
  if (!UPLOAD_TYPES.includes(mimeType)) throw fail('mimeType 只支持 image/jpeg、image/png、video/mp4、video/webm', 'bad_args');
  const sourceUrl = String(args.sourceUrl ?? '').trim();
  const raw = String(args.dataBase64 ?? '').replace(/^data:[^,]*,/, '').trim();
  if (!sourceUrl && !raw) throw fail('需要 dataBase64 或 sourceUrl 其中之一');

  let body;
  let type = mimeType;
  if (sourceUrl) {
    // 大图走地址：页面不跨域取字节（会被拦），让后端代理去取。
    const response = await fetch(`/api/fetch-remote?url=${encodeURIComponent(sourceUrl)}`, {
      credentials: 'same-origin',
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw fail(detail?.error?.message || `取不到那个地址（HTTP ${response.status}）`, 'fetch_failed');
    }
    body = await response.blob();
    type = body.type || mimeType;
  } else {
    if (raw.length > 24_000_000) throw fail('内容太大，单次上限约 16 MB；更大的图用 sourceUrl', 'too_large');
    let binary;
    try {
      binary = atob(raw);
    } catch {
      throw fail('dataBase64 不是合法的 base64', 'bad_args');
    }
    body = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) body[i] = binary.charCodeAt(i);
  }

  // 和界面上的「上传」走同一条管线：缩略图、EXIF、上传记录都由后端落盘。
  const file = new File([body], fileName, {
    type,
    lastModified: args.takenAt ? new Date(args.takenAt).getTime() : Date.now(),
  });
  const form = await prepareUpload(file);
  const payload = await api.upload(form);
  addAssets([payload.asset]);
  return { assetId: payload.asset.id, asset: brief(payload.asset) };
};

const libraryStats = async () => {
  const payload = await api.stats();
  const stats = payload.stats ?? {};
  return {
    assets: stats.assets ?? 0,
    photos: stats.photos ?? 0,
    videos: stats.videos ?? 0,
    favorites: stats.favorites ?? 0,
    archived: stats.archived ?? 0,
    trash: stats.trash ?? 0,
    bytes: stats.bytes ?? 0,
    cities: payload.cities ?? [],
  };
};

const listAlbums = async () => {
  const payload = await api.albums();
  return { albums: (payload.albums ?? []).map(albumBrief) };
};

// 核心功能 4 的前半步：建相册（可顺带放图）
const createAlbum = async (args) => {
  const name = String(args.name ?? '').trim();
  if (!name) throw fail('相册名字不能为空');
  if (name.length > 80) throw fail('相册名字最多 80 个字符', 'bad_args');
  const ids = idList(args.assetIds);
  if (args.assetIds !== undefined && !ids.length) throw fail('assetIds 为空', 'bad_args');
  const created = await api.createAlbum({ name, description: args.description ?? '' });
  const album = created.album;
  if (ids.length) {
    await api.addToAlbum(album.id, ids);
    album.assetCount = ids.length;
  }
  return { album: albumBrief(album), albumId: album.id };
};

const addAssetsToAlbum = async (args) => {
  if (!args.albumId) throw fail('缺少 albumId');
  const ids = needIds(args.assetIds);
  const payload = await api.addToAlbum(args.albumId, ids);
  return { added: payload.added ?? ids.length, albumId: args.albumId };
};

// 核心功能 4：分享给站内另一个用户（按邮箱找人）
const shareAlbumWithUser = async (args) => {
  if (!args.albumId) throw fail('缺少 albumId');
  const email = String(args.userEmail ?? '').trim().toLowerCase();
  if (!email) throw fail('缺少 userEmail');

  const { users = [] } = await api.users();
  const target = users.find((user) => String(user.email).toLowerCase() === email);
  if (!target) throw fail(`这台设备上没有 ${email} 这个账户，先在「共享」页建一个`, 'user_not_found');

  const payload = await api.shareAlbum(args.albumId, target.id, args.role === 'editor' ? 'editor' : 'viewer');
  return {
    album: albumBrief(payload.album),
    sharedWith: { id: target.id, email: target.email, name: target.name, role: args.role === 'editor' ? 'editor' : 'viewer' },
  };
};

const setFavorite = async (args) => {
  const ids = needIds(args.assetIds);
  const value = args.favorite !== false;
  let updated = 0;
  for (const id of ids) {
    await api.patchAsset(id, { isFavorite: value });
    updated += 1;
  }
  return { updated, favorite: value };
};

const trashAssets = async (args) => {
  const ids = needIds(args.assetIds);
  const payload = await api.trashAssets(ids);
  return { count: payload.count ?? ids.length, restoreWindowDays: 30 };
};

/* ------------------------------ registration ------------------------------ */

export const ACTION_NAMES = [
  'search_assets',
  'get_asset',
  'library_stats',
  'list_albums',
  'create_album',
  'add_assets_to_album',
  'share_album_with_user',
  'set_favorite',
  'trash_assets',
  'upload_asset',
];

/**
 * 登记到运行时，返回登记成功的名字。没有 `acde:actions` 时返回空数组。
 * 名字写的是字面量，acdev build 才能扫到。
 */
export async function registerActions() {
  let actions;
  try {
    ({ default: actions } = await import('acde:actions'));
  } catch {
    // 普通浏览器里跑：这些功能由界面自己调用，不需要登记。
    return [];
  }
  if (!actions?.handle) return [];

  const registered = [];
  const add = (name, handler) => {
    try {
      actions.handle(name, handler);
      registered.push(name);
    } catch {
      // 名字写错或重复登记：漏掉这一个，别让整页挂掉。
    }
  };

  add('search_assets', guard(searchAssets));
  add('get_asset', guard(getAsset));
  add('library_stats', guard(libraryStats));
  add('list_albums', guard(listAlbums));
  add('create_album', guard(createAlbum));
  add('add_assets_to_album', guard(addAssetsToAlbum));
  add('share_album_with_user', guard(shareAlbumWithUser));
  add('set_favorite', guard(setFavorite));
  add('trash_assets', guard(trashAssets));
  add('upload_asset', guard(uploadAsset));

  if (registered.length) console.info(`[immich] ${registered.length}/${ACTION_NAMES.length} actions registered`);
  return registered;
}
