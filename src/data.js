import { prng } from './lib/art.js';

const CITIES = {
  xian: { name: '西安', country: '中国', region: '陕西', lat: 34.34, lng: 108.94, scene: 'arch' },
  chengdu: { name: '成都', country: '中国', region: '四川', lat: 30.57, lng: 104.07, scene: 'field' },
  dali: { name: '大理', country: '中国', region: '云南', lat: 25.6, lng: 100.27, scene: 'moment' },
  hangzhou: { name: '杭州', country: '中国', region: '浙江', lat: 30.27, lng: 120.15, scene: 'forest' },
  xiamen: { name: '厦门', country: '中国', region: '福建', lat: 24.48, lng: 118.09, scene: 'beach' },
  shanghai: { name: '上海', country: '中国', region: '上海', lat: 31.23, lng: 121.47, scene: 'city' },
  lijiang: { name: '丽江', country: '中国', region: '云南', lat: 26.86, lng: 100.23, scene: 'moment' },
  beijing: { name: '北京', country: '中国', region: '北京', lat: 39.9, lng: 116.4, scene: 'arch' },
  tokyo: { name: '东京', country: '日本', region: '关东', lat: 35.68, lng: 139.69, scene: 'city' },
  kyoto: { name: '京都', country: '日本', region: '关西', lat: 35.01, lng: 135.77, scene: 'forest' },
  barcelona: { name: '巴塞罗那', country: '西班牙', region: '加泰罗尼亚', lat: 41.39, lng: 2.17, scene: 'arch' },
  hongkong: { name: '香港', country: '中国', region: '中国香港', lat: 22.32, lng: 114.17, scene: 'city' },
  bangkok: { name: '曼谷', country: '泰国', region: '曼谷', lat: 13.76, lng: 100.5, scene: 'city' },
  iceland: { name: '雷克雅未克', country: '冰岛', region: '首都区', lat: 64.15, lng: -21.94, scene: 'aurora' },
  paris: { name: '巴黎', country: '法国', region: '法兰西岛', lat: 48.86, lng: 2.35, scene: 'arch' },
  newyork: { name: '纽约', country: '美国', region: '纽约州', lat: 40.71, lng: -74.0, scene: 'city' },
  qinghai: { name: '青海湖', country: '中国', region: '青海', lat: 36.9, lng: 100.2, scene: 'desert' },
};

const PEOPLE = [
  { id: 'p1', name: '康睿祺', seed: 11 },
  { id: 'p2', name: '林小雨', seed: 23 },
  { id: 'p3', name: '陈默', seed: 37 },
  { id: 'p4', name: 'Yuki', seed: 51 },
  { id: 'p5', name: '妈妈', seed: 67 },
  { id: 'p6', name: '爸爸', seed: 83 },
  { id: 'p7', name: '阿哲', seed: 91 },
  { id: 'p8', name: 'Léa', seed: 104 },
  { id: 'p9', name: '', seed: 119 },
  { id: 'p10', name: '', seed: 133 },
];

const CAMERAS = [
  { make: 'Apple', model: 'iPhone 15 Pro', lens: '24mm f/1.78', mp: 48 },
  { make: 'Apple', model: 'iPhone 13', lens: '26mm f/1.5', mp: 12 },
  { make: 'SONY', model: 'ILCE-7M4', label: 'Sony α7 IV', lens: 'FE 24-70mm F2.8 GM II', mp: 33 },
  { make: 'FUJIFILM', model: 'X-T5', lens: 'XF 35mm F1.4 R', mp: 40 },
  { make: 'Canon', model: 'EOS R6', lens: 'RF 50mm F1.8 STM', mp: 20 },
  { make: 'NIKON CORPORATION', model: 'Z 6II', lens: 'NIKKOR Z 24-120mm f/4 S', mp: 24 },
  { make: 'DJI', model: 'Mini 4 Pro', lens: '24mm f/1.7', mp: 48 },
  { make: 'Google', model: 'Pixel 8 Pro', lens: '24mm f/1.68', mp: 50 },
];

const TAGS = ['旅行', '日落', '夜景', '建筑', '美食', '人像', '自然', '街拍', '海', '雪山', '樱花', '咖啡', '博物馆', '徒步'];

const TRIPS = [
  { city: 'xian', date: '2019-04-05', days: 3, n: 24, cams: [2, 4] },
  { city: 'chengdu', date: '2019-08-11', days: 4, n: 30, cams: [1, 2] },
  { city: 'dali', date: '2020-07-20', days: 3, n: 18, cams: [0, 2] },
  { city: 'hangzhou', date: '2020-10-03', days: 2, n: 22, cams: [2, 3] },
  { city: 'xiamen', date: '2021-05-12', days: 3, n: 20, cams: [0, 7] },
  { city: 'shanghai', date: '2021-09-18', days: 3, n: 26, cams: [2, 4] },
  { city: 'shanghai', date: '2021-12-04', days: 2, n: 12, cams: [0] },
  { city: 'lijiang', date: '2022-06-08', days: 3, n: 16, cams: [2, 6] },
  { city: 'beijing', date: '2022-10-22', days: 4, n: 24, cams: [3, 4] },
  { city: 'tokyo', date: '2023-03-24', days: 5, n: 28, cams: [0, 3] },
  { city: 'kyoto', date: '2023-04-02', days: 3, n: 22, cams: [3, 7] },
  { city: 'barcelona', date: '2023-08-14', days: 4, n: 24, cams: [2, 0] },
  { city: 'xian', date: '2023-12-05', days: 2, n: 14, cams: [2] },
  { city: 'hongkong', date: '2024-02-11', days: 3, n: 18, cams: [0, 4] },
  { city: 'bangkok', date: '2024-07-05', days: 4, n: 20, cams: [7, 0] },
  { city: 'iceland', date: '2024-09-12', days: 7, n: 30, cams: [2, 6] },
  { city: 'xiamen', date: '2024-12-02', days: 2, n: 10, cams: [0] },
  { city: 'paris', date: '2025-04-18', days: 5, n: 26, cams: [3, 2] },
  { city: 'newyork', date: '2025-08-20', days: 5, n: 24, cams: [0, 4] },
  { city: 'chengdu', date: '2025-12-28', days: 3, n: 18, cams: [1, 2] },
  { city: 'shanghai', date: '2026-03-15', days: 3, n: 22, cams: [0, 2] },
  { city: 'qinghai', date: '2026-07-11', days: 4, n: 20, cams: [2, 6] },
  { city: 'hangzhou', date: '2026-11-06', days: 2, n: 16, cams: [3, 0] },
];

const AR_CHOICES = [1.5, 1.3333, 1.5, 1.7778, 1, 1.3333, 0.75, 1.5, 1.3333];

function iso(y, m, d, hh, mm) {
  return new Date(y, m - 1, d, hh, mm, Math.floor((hh * 7 + mm) % 60)).getTime();
}

function buildAssets() {
  const assets = [];
  let n = 0;
  const scenesByCity = {
    xian: ['arch', 'arch', 'city', 'macro'],
    chengdu: ['field', 'forest', 'macro', 'portrait'],
    dali: ['moment', 'field', 'macro'],
    hangzhou: ['forest', 'moment', 'arch'],
    xiamen: ['beach', 'beach', 'macro', 'portrait'],
    shanghai: ['city', 'city', 'arch', 'moment'],
    lijiang: ['moment', 'field', 'portrait'],
    beijing: ['arch', 'city', 'arch'],
    tokyo: ['city', 'portrait', 'macro', 'moment'],
    kyoto: ['forest', 'arch', 'macro'],
    barcelona: ['arch', 'beach', 'city'],
    hongkong: ['city', 'city', 'moment'],
    bangkok: ['city', 'macro', 'arch'],
    iceland: ['aurora', 'moment', 'desert', 'beach'],
    paris: ['arch', 'city', 'portrait'],
    newyork: ['city', 'city', 'arch', 'portrait'],
    qinghai: ['desert', 'moment', 'field'],
  };

  for (const trip of TRIPS) {
    const [y, m, d] = trip.date.split('-').map(Number);
    const r = prng(y * 7919 + m * 131 + d * 17 + trip.n);
    let cursor = iso(y, m, d, 8, 20);
    for (let i = 0; i < trip.n; i++) {
      cursor += Math.round((1000 * 60 * 60 * 24 * trip.days) / trip.n * (0.6 + r() * 0.9));
      const date = new Date(cursor);
      const sceneList = scenesByCity[trip.city] || ['moment'];
      let scene = sceneList[Math.floor(r() * sceneList.length)];
      if (r() < 0.16) scene = 'portrait';
      if (r() < 0.06) scene = 'macro';
      const ar = AR_CHOICES[Math.floor(r() * AR_CHOICES.length)];
      const cam = CAMERAS[trip.cams[Math.floor(r() * trip.cams.length)]];
      const people = [];
      const pool = PEOPLE.slice(0, 8);
      const pCount = r() < 0.28 ? 0 : r() < 0.55 ? 1 : r() < 0.85 ? 2 : 3;
      while (people.length < pCount) {
        const p = pool[Math.floor(r() * pool.length)];
        if (!people.includes(p.id)) people.push(p.id);
      }
      if (scene === 'portrait' && people.length === 0) people.push(pool[Math.floor(r() * pool.length)].id);
      const tags = [];
      const tagPool = scene === 'beach' ? ['旅行', '海', '日落'] : scene === 'city' ? ['夜景', '建筑', '街拍', '旅行']
        : scene === 'forest' ? ['自然', '徒步', '旅行'] : scene === 'macro' ? ['美食', '咖啡', '自然']
          : scene === 'portrait' ? ['人像', '旅行'] : scene === 'aurora' ? ['自然', '旅行', '雪山'] : ['旅行', '自然'];
      const tCount = 1 + Math.floor(r() * 2);
      while (tags.length < tCount) {
        const t = tagPool[Math.floor(r() * tagPool.length)];
        if (!tags.includes(t)) tags.push(t);
      }
      const isVideo = r() < 0.035;
      const id = `a${String(++n).padStart(4, '0')}`;
      assets.push({
        id,
        seed: y * 100000 + (m * 100 + d) * 1000 + i * 37 + 13,
        scene,
        ar,
        w: Math.round(4000 * ar) / 1.5,
        h: 4000 / 1.5,
        takenAt: cursor,
        date,
        city: trip.city,
        camera: cam,
        people,
        tags,
        favorites: r() < 0.09,
        archived: false,
        deleted: false,
        deletedAt: null,
        albumIds: [],
        description: '',
        isVideo,
        duration: isVideo ? `${Math.floor(r() * 3)}:${String(Math.floor(r() * 60)).padStart(2, '0')}` : null,
        iso: [100, 200, 400, 800, 1600, 3200][Math.floor(r() * 6)],
        fNumber: [1.4, 1.7, 1.8, 2.8, 4, 5.6, 8][Math.floor(r() * 7)],
        exposure: ['1/60 s', '1/125 s', '1/250 s', '1/500 s', '1/1000 s', '1/30 s'][Math.floor(r() * 6)],
        focal: [24, 26, 35, 50, 70, 85, 120, 200][Math.floor(r() * 8)],
        rating: r() < 0.12 ? 5 : r() < 0.1 ? 3 : 0,
      });
    }
  }
  return assets;
}

export const assets = buildAssets();

// albums bind actual ranges of the library so covers always match
function pickWhere(pred, limit) {
  return assets.filter(pred).slice(0, limit).map((a) => a.id);
}

export const albums = [
  {
    id: 'al1', name: '冰岛环岛 · 2024', description: '七天，一辆车，极光在第三天晚上出现。',
    createdAt: iso(2024, 9, 20, 10, 0), shared: true, owner: '康睿祺',
    assetIds: pickWhere((a) => a.city === 'iceland', 30),
  },
  {
    id: 'al2', name: '东京 · 樱花季', description: '',
    createdAt: iso(2023, 4, 6, 9, 30), shared: false, owner: '康睿祺',
    assetIds: pickWhere((a) => a.city === 'tokyo' || a.city === 'kyoto', 50),
  },
  {
    id: 'al3', name: '城市夜景', description: '霓虹、天桥和雨后的街道。',
    createdAt: iso(2025, 9, 2, 21, 10), shared: false, owner: '林小雨',
    assetIds: pickWhere((a) => a.scene === 'city', 34),
  },
  {
    id: 'al4', name: '家人', description: '',
    createdAt: iso(2022, 2, 1, 12, 0), shared: true, owner: '康睿祺',
    assetIds: pickWhere((a) => a.people.includes('p5') || a.people.includes('p6'), 26),
  },
  {
    id: 'al5', name: '巴黎 · 春日散步', description: '五月的塞纳河。',
    createdAt: iso(2025, 4, 24, 18, 40), shared: true, owner: '康睿祺',
    assetIds: pickWhere((a) => a.city === 'paris', 26),
  },
  {
    id: 'al6', name: '美食日记', description: '',
    createdAt: iso(2024, 1, 12, 13, 15), shared: false, owner: '康睿祺',
    assetIds: pickWhere((a) => a.scene === 'macro', 22),
  },
];

for (const album of albums) {
  for (const id of album.assetIds) {
    const a = assets.find((x) => x.id === id);
    if (a) a.albumIds.push(album.id);
  }
}

export const partners = [
  { id: 'u2', name: '林小雨', email: 'xiaoyu@example.com', avatarSeed: 23, sharedAssets: 96, since: '2024' },
  { id: 'u3', name: '陈默', email: 'chenmo@example.com', avatarSeed: 37, sharedAssets: 41, since: '2025' },
];

export const users = [
  { id: 'u1', name: '康睿祺', email: 'kang@example.com', role: '管理员', storage: 61.4, quota: 200, assets: assets.length },
  { id: 'u2', name: '林小雨', email: 'xiaoyu@example.com', role: '用户', storage: 18.2, quota: 50, assets: 96 },
  { id: 'u3', name: '陈默', email: 'chenmo@example.com', role: '用户', storage: 7.6, quota: 50, assets: 41 },
  { id: 'u4', name: 'Yuki', email: 'yuki@example.com', role: '用户', storage: 3.1, quota: 20, assets: 12 },
];

export const jobs = [
  { id: 'j1', name: '生成缩略图', status: 'ok', last: '2 分钟前', count: 482 },
  { id: 'j2', name: '提取元数据', status: 'ok', last: '2 分钟前', count: 482 },
  { id: 'j3', name: '人脸检测', status: 'ok', last: '5 分钟前', count: 1384 },
  { id: 'j4', name: '智能搜索索引', status: 'run', last: '正在运行', count: 421 },
  { id: 'j5', name: '存储模板迁移', status: 'ok', last: '1 小时前', count: 482 },
  { id: 'j6', name: '清理无效文件', status: 'warn', last: '3 天前', count: 0 },
];

export const libraryMeta = {
  version: 'v1.132.3',
  server: 'immich.local',
  totalAssets: assets.length,
  storageUsed: 96.7,
  storageTotal: 320,
  backup: '今天 04:00',
  uptime: '38 天 6 小时',
};

export function assetById(id) {
  return assets.find((a) => a.id === id) || null;
}
export function personById(id) {
  return PEOPLE.find((p) => p.id === id) || null;
}
export function cityOf(asset) {
  return CITIES[asset.city];
}
export function cityById(key) {
  return CITIES[key];
}

/**
 * 图库里的地点统一用 CITIES 的键（`xian`），视图再按 `cityById` 取中文名。
 * 后端存的是人看得懂的名字（`西安`），这里两种写法都收，别让视图两边对不上。
 */
export function cityKeyOf(value) {
  if (!value) return '';
  if (CITIES[value]) return value;
  const byName = Object.entries(CITIES).find(([, city]) => city.name === value);
  return byName ? byName[0] : value;
}

export const people = PEOPLE.map((p) => {
  const list = assets.filter((a) => a.people.includes(p.id));
  return { ...p, count: list.length, cover: list[0]?.id || null };
}).filter((p) => p.count > 0);

export const cities = Object.entries(CITIES).map(([key, city]) => {
  const list = assets.filter((a) => a.city === key);
  return { key, ...city, count: list.length, cover: list[Math.floor(list.length / 2)]?.id || list[0]?.id };
}).filter((c) => c.count > 0);

export const sceneCounts = assets.reduce((acc, a) => {
  acc[a.scene] = (acc[a.scene] || 0) + 1;
  return acc;
}, {});

export const cameraCounts = assets.reduce((acc, a) => {
  const label = a.camera.label || a.camera.model;
  acc[label] = (acc[label] || 0) + 1;
  return acc;
}, {});

export function memories(now = new Date()) {
  const byYear = new Map();
  for (const a of assets) {
    if (a.deleted || a.archived) continue;
    const d = new Date(a.takenAt);
    if (d.getMonth() !== now.getMonth()) continue;
    const dayDiff = Math.abs(d.getDate() - now.getDate());
    if (dayDiff > 2) continue;
    const year = d.getFullYear();
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(a);
  }
  return [...byYear.entries()]
    .filter(([year, list]) => year < now.getFullYear() && list.length >= 3)
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, assets: list.slice(0, 6), cover: list[0] }));
}

export const SCENE_LABEL_KEY = {
  moment: 'thing.moment', forest: 'thing.forest', city: 'thing.city', beach: 'thing.beach',
  desert: 'thing.desert', field: 'thing.field', portrait: 'thing.portrait', macro: 'thing.macro',
  aurora: 'thing.aurora', arch: 'thing.arch',
};
