import { h, icon, openMenu, toast, lazyImg, assetUrl, faceUrl, copyText, confirmDialog, formatBytes } from '../lib/dom.js';
import { t, fmtDate, fmtTime } from '../i18n.js';
import {
  state, isFav, isDeleted, isArchived, toggleFavorite, archiveAssets, trashAssets, restoreAssets,
  deleteForever, descriptionOf, setDescription, personName, peopleList,
} from '../state.js';
import { cityOf } from '../data.js';
import { paintMap } from '../lib/art.js';
import { canPlayVideo, videoPlaceholder } from '../lib/media.js';
import { albumPicker, shareDialog, downloadAsset } from './grid.js';

let viewerEl = null;
let ctx = null;

// Uploads keep the name they were uploaded with; demo assets get a camera-style
// name derived from the seed so the header looks like a real file.
const FILENAME = (asset) => {
  if (asset.fileName) return asset.fileName;
  const stamp = new Date(asset.takenAt).toISOString().slice(0, 10).replace(/-/g, '');
  const code = String(1000 + (Number(asset.seed) % 8999)).slice(-4);
  return `IMG_${code}_${stamp}.${asset.isVideo ? 'MP4' : 'JPG'}`;
};

export function openViewer(list, index, opts = {}) {
  closeViewer();
  if (!list.length) return;
  ctx = {
    list: [...list],
    index: Math.max(0, Math.min(index, list.length - 1)),
    info: !!opts.info,
    zoom: 1,
    ox: 0, oy: 0,
    slideshow: null,
  };

  // 全屏查看器也是一个对话框：总管只读语义树，不给它 role 就只看到一堆按钮，
  // 不知道「照片已经打开了」。
  const el = h('div', {
    class: `viewer${ctx.info ? ' info-open' : ''}`,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'viewer-title',
    tabindex: '-1',
  });
  el.append(buildHead());

  const stage = h('div', { class: 'stage' });
  const img = h('img', { alt: '', draggable: 'false' });
  const video = h('video', { class: 'stage-video', controls: true, playsinline: true, preload: 'metadata' });
  const prev = h('button', { class: 'stage-arrow prev', title: t('shortcuts.prev'), onclick: () => step(-1) }, icon('arrow-left'));
  const next = h('button', { class: 'stage-arrow next', title: t('shortcuts.next'), onclick: () => step(1) }, icon('arrow-right'));
  // 运行时没有视频解码器时，这里说明原因，而不是留一个黑播放器让人以为坏了。
  const note = h('div', { class: 'stage-note', role: 'status' });
  note.hidden = true;
  // 没有封面帧的视频用中性占位块，不拿按 seed 画的风景照冒充视频画面。
  const blank = videoPlaceholder({ label: t('viewer.video') });
  blank.hidden = true;
  stage.append(img, video, prev, next, note, blank);
  el.append(stage);

  const strip = h('div', { class: 'filmstrip' });
  el.append(strip);

  const panel = h('div', { class: 'info-panel' }, h('div', { class: 'info-panel-inner' }));
  el.append(panel);

  document.body.append(el);
  viewerEl = el;
  el._parts = { img, video, stage, strip, panel, prev, next, note, blank };
  setupGestures(img, stage);
  document.body.style.overflow = 'hidden';
  render();
  window.addEventListener('keydown', onKeyDown, true);
  // 焦点进对话框，键盘的 ←/→/Esc 才有个明确的归属；-1 不参与 Tab 顺序。
  el.focus({ preventScroll: true });
}

export function closeViewer() {
  if (!viewerEl) return;
  stopSlideshow();
  window.removeEventListener('keydown', onKeyDown, true);
  viewerEl.remove();
  viewerEl = null;
  ctx = null;
  document.body.style.overflow = '';
}

export function viewerOpen() { return !!viewerEl; }

function current() { return ctx?.list[ctx.index]; }

function step(delta) {
  if (!ctx) return;
  const nextIndex = ctx.index + delta;
  if (nextIndex < 0 || nextIndex >= ctx.list.length) {
    if (delta > 0) toast(t('common.done'));
    return;
  }
  ctx.index = nextIndex;
  ctx.zoom = 1; ctx.ox = 0; ctx.oy = 0;
  render();
}

function setZoom(z) {
  if (!ctx || !viewerEl) return;
  ctx.zoom = Math.max(1, Math.min(4, z));
  if (ctx.zoom === 1) { ctx.ox = 0; ctx.oy = 0; }
  const { img, stage } = viewerEl._parts;
  img.style.transform = `scale(${ctx.zoom}) translate(${ctx.ox}px, ${ctx.oy}px)`;
  stage.classList.toggle('zoomed', ctx.zoom > 1);
}

function buildHead() {
  const head = h('div', { class: 'viewer-head' });
  head.append(
    h('button', { class: 'icon-btn', title: t('shortcuts.close'), onclick: closeViewer }, icon('arrow-left')),
  );
  const title = h('div', { class: 'v-title', id: 'viewer-title' }, h('b', { text: '' }), h('small', { text: '' }));
  head.append(title);
  head.append(h('div', { class: 'topbar-spacer' }));

  const zoomOut = h('button', { class: 'icon-btn', title: t('viewer.zoomOut'), onclick: () => setZoom(ctx.zoom / 2) }, icon('zoom-out'));
  const zoomIn = h('button', { class: 'icon-btn', title: t('viewer.zoomIn'), onclick: () => setZoom(ctx.zoom * 2) }, icon('zoom-in'));
  const fav = h('button', { class: 'icon-btn', title: t('viewer.favorite') }, icon('heart'));
  fav.addEventListener('click', () => {
    const on = toggleFavorite([current().id]);
    const head = viewerEl.querySelector('.viewer-head');
    head._parts.fav.replaceChildren(icon(on ? 'heart-fill' : 'heart'));
    head._parts.fav.classList.toggle('on', on);
    toast(on ? t('toast.favOn') : t('toast.favOff'));
  });
  const play = h('button', { class: 'icon-btn', title: t('viewer.slideshow'), onclick: toggleSlideshow }, icon('play'));
  const info = h('button', { class: 'icon-btn', title: t('viewer.info'), onclick: toggleInfo }, icon('info'));
  const more = h('button', { class: 'icon-btn', title: t('common.more') }, icon('more'));
  more.addEventListener('click', (e) => openMore(e.currentTarget));

  head.append(zoomOut, zoomIn, play, fav, info,
    h('button', { class: 'icon-btn', title: t('viewer.addToAlbum'), onclick: () => albumPicker([current().id]) }, icon('albums')),
    h('button', { class: 'icon-btn', title: t('viewer.share'), onclick: () => shareDialog([current().id]) }, icon('share')),
    h('button', { class: 'icon-btn', title: t('viewer.download'), onclick: () => downloadAsset(current()) }, icon('download')),
    more,
  );
  head._parts = { title, fav, info, play, zoomIn, zoomOut };
  return head;
}

function openMore(anchor) {
  const asset = current();
  openMenu(anchor, [
    { label: t('menu.details'), icon: 'info', onSelect: () => { if (!ctx.info) toggleInfo(); } },
    { label: t('menu.download'), icon: 'download', onSelect: () => downloadAsset(asset) },
    { label: t('menu.addToAlbum'), icon: 'albums', onSelect: () => albumPicker([asset.id]) },
    { label: t('menu.share'), icon: 'share', onSelect: () => shareDialog([asset.id]) },
    { label: t('menu.copyLink'), icon: 'link', onSelect: async () => { await copyText(`https://immich.local/photos/${asset.id}`); toast(t('toast.copied')); } },
    { sep: true },
    isDeleted(asset)
      ? { label: t('menu.restore'), icon: 'restore', onSelect: () => { restoreAssets([asset.id]); toast(t('toast.restored', { n: 1 })); render(); } }
      : { label: isArchived(asset) ? t('menu.unarchive') : t('menu.archive'), icon: 'archive', onSelect: () => { archiveAssets([asset.id], !isArchived(asset)); toast(t('toast.archived', { n: 1 })); step(1); } },
    isDeleted(asset)
      ? { label: t('menu.deleteForever'), icon: 'trash', danger: true, onSelect: async () => { if (await confirmDialog({ title: t('menu.deleteForever'), body: t('collections.emptyTrashBody') })) { deleteForever([asset.id]); closeViewer(); } } }
      : { label: t('menu.trash'), icon: 'trash', danger: true, onSelect: () => { trashAssets([asset.id]); toast(t('toast.trashed', { n: 1 })); step(1); } },
  ]);
}

function toggleInfo() {
  if (!viewerEl) return;
  ctx.info = !ctx.info;
  viewerEl.classList.toggle('info-open', ctx.info);
  viewerEl.querySelector('.viewer-head')?._parts?.info?.classList.toggle('on', ctx.info);
  if (ctx.info) renderInfo();
}

function toggleSlideshow() {
  if (ctx.slideshow) { stopSlideshow(); return; }
  const head = viewerEl.querySelector('.viewer-head');
  head?._parts?.play?.replaceChildren(icon('pause'));
  head?._parts?.play?.classList.add('on');
  const iv = Math.max(1, Number(state.settings.slideshow) || 5) * 1000;
  ctx.slideshow = setInterval(() => {
    if (!ctx) return;
    if (ctx.index >= ctx.list.length - 1) { stopSlideshow(); return; }
    step(1);
  }, iv);
}

function stopSlideshow() {
  if (ctx?.slideshow) clearInterval(ctx.slideshow);
  if (ctx) ctx.slideshow = null;
  const head = viewerEl?.querySelector('.viewer-head');
  head?._parts?.play?.replaceChildren(icon('play'));
  head?._parts?.play?.classList.remove('on');
}

function render() {
  if (!viewerEl || !ctx) return;
  const asset = current();
  if (!asset) { closeViewer(); return; }
  const { img, video, strip, panel, prev, next, note, blank } = viewerEl._parts;
  const head = viewerEl.querySelector('.viewer-head');
  head._parts.title.replaceChildren(
    h('b', { text: FILENAME(asset) }),
    h('small', { text: `${fmtDate(asset.takenAt)} · ${fmtTime(asset.takenAt)}` }),
  );
  head._parts.fav.replaceChildren(icon(isFav(asset) ? 'heart-fill' : 'heart'));
  head._parts.fav.classList.toggle('on', isFav(asset));

  const decodable = asset.isVideo && asset.fullUrl && canPlayVideo();
  const playable = decodable;
  // 真实文件的视频但解不了画面：没有封面帧就显示中性占位块，有封面帧就显示封面帧。
  const videoBlank = asset.isVideo && !playable && !asset.customUrl;
  video.style.display = playable ? '' : 'none';
  img.style.display = playable || videoBlank ? 'none' : '';
  blank.hidden = !videoBlank;
  note.hidden = !(asset.isVideo && asset.fullUrl && !decodable);
  if (!note.hidden) note.textContent = t('viewer.noVideo');
  if (playable) {
    if (video.dataset.src !== asset.fullUrl) {
      video.dataset.src = asset.fullUrl;
      video.src = asset.fullUrl;
      video.poster = asset.posterUrl || '';
    }
    video.play().catch(() => {});
  } else {
    video.pause();
  }

  img.classList.remove('pending');
  // Uploads keep a stored preview/original; demo assets are painted from the seed.
  if (!videoBlank) img.src = asset.fullUrl && !asset.isVideo ? asset.fullUrl : assetUrl(asset, 1500, 0.9);
  img.style.transform = 'scale(1)';
  ctx.zoom = 1;
  viewerEl._parts.stage.classList.remove('zoomed');
  prev.style.visibility = ctx.index === 0 ? 'hidden' : '';
  next.style.visibility = ctx.index >= ctx.list.length - 1 ? 'hidden' : '';

  strip.textContent = '';
  const start = Math.max(0, ctx.index - 24);
  const end = Math.min(ctx.list.length, ctx.index + 25);
  for (let i = start; i < end; i++) {
    const a = ctx.list[i];
    const thumb = h('button', {
      class: `film-thumb${i === ctx.index ? ' active' : ''}`,
      onclick: () => { ctx.index = i; render(); },
    }, lazyImg(a, { width: 140 }));
    strip.append(thumb);
  }
  requestAnimationFrame(() => {
    strip.querySelector('.film-thumb.active')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  });

  if (ctx.info) renderInfo();
}

function renderInfo() {
  if (!viewerEl || !ctx) return;
  const panel = viewerEl._parts.panel.querySelector('.info-panel-inner');
  const asset = current();
  const city = cityOf(asset);
  panel.textContent = '';

  const people = asset.people.map((id) => peopleList().find((p) => p.id === id)).filter(Boolean);

  panel.append(
    h('h4', { text: t('viewer.description') }),
    buildDescription(asset),
  );

  if (people.length) {
    panel.append(
      h('h4', { text: t('viewer.people') }),
      h('div', { class: 'info-people' }, ...people.map((p) => h('div', { class: 'info-person' },
        h('div', { class: 'face' }, h('img', { src: faceUrl(p, 120), alt: p.name })),
        h('span', { text: personName(p) }),
      ))),
    );
  }

  if (asset.tags.length) {
    panel.append(
      h('h4', { text: t('viewer.tags') }),
      h('div', { class: 'tag-row' }, ...asset.tags.map((tag) => h('span', { class: 'tag-chip', text: tag }))),
    );
  }

  panel.append(h('h4', { text: t('viewer.exif') }));
  const exif = h('div', { class: 'exif-grid' });
  const camera = asset.camera?.label || [asset.camera?.make, asset.camera?.model].filter(Boolean).join(' ');
  // 只有真实存在的字段才列出来：视频、以及没带 EXIF 的照片不编造参数。
  const cells = [
    [t('viewer.camera'), camera],
    [t('viewer.lens'), asset.camera?.lens],
    [t('viewer.iso'), asset.iso ? `ISO ${asset.iso}` : ''],
    [t('viewer.aperture'), asset.fNumber ? `ƒ/${asset.fNumber}` : ''],
    [t('viewer.shutter'), asset.exposure],
    [t('viewer.focal'), asset.focal ? `${asset.focal} mm` : ''],
    [t('viewer.resolution'), asset.w && asset.h ? `${asset.w} × ${asset.h}` : ''],
    [t('viewer.size'), asset.byteSize ? formatBytes(asset.byteSize) : ''],
  ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '');
  cells.forEach(([label, value]) => exif.append(h('div', { class: 'exif-cell' }, h('span', { text: label }), h('b', { text: String(value) }))));
  if (cells.length) panel.append(exif);

  if (city) {
    const mapCanvas = h('canvas');
    panel.append(
      h('h4', { text: t('viewer.location') }),
      h('div', { class: 'map-card' }, mapCanvas, h('span', { class: 'map-label', text: `${city.name} · ${city.country}` })),
    );
    requestAnimationFrame(() => paintMap(mapCanvas, city.lat, city.lng));
  }

  panel.append(h('h4', { text: t('common.more') }));
  const rows = h('div', { class: 'exif-full' });
  [
    [t('viewer.file'), FILENAME(asset)],
    [t('viewer.takenAt'), `${fmtDate(asset.takenAt)} ${fmtTime(asset.takenAt)}`],
    ['ID', asset.id],
  ].forEach(([k, v]) => rows.append(h('div', { class: 'exif-row' }, h('span', { text: k }), h('b', { text: v }))));
  panel.append(rows);
}

function buildDescription(asset) {
  const ta = h('textarea', {
    class: 'textarea', placeholder: t('viewer.addDescription'),
    rows: 3, style: { minHeight: '64px', fontSize: '12.5px' },
  });
  ta.value = descriptionOf(asset) || '';
  ta.addEventListener('change', () => {
    setDescription(asset.id, ta.value);
    toast(t('toast.descriptionSaved'));
  });
  return ta;
}

function setupGestures(img, stage) {
  img.addEventListener('click', () => setZoom(ctx.zoom >= 4 ? 1 : ctx.zoom * 2));
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
  img.addEventListener('mousedown', (e) => {
    if (ctx.zoom === 1) return;
    dragging = true; sx = e.clientX; sy = e.clientY; ox = ctx.ox; oy = ctx.oy;
    img.classList.add('grabbing');
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging || !ctx) return;
    ctx.ox = ox + (e.clientX - sx) / ctx.zoom;
    ctx.oy = oy + (e.clientY - sy) / ctx.zoom;
    img.style.transform = `scale(${ctx.zoom}) translate(${ctx.ox}px, ${ctx.oy}px)`;
  });
  window.addEventListener('mouseup', () => { dragging = false; img.classList.remove('grabbing'); });
  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(ctx.zoom * (e.deltaY < 0 ? 1.25 : 0.8));
  }, { passive: false });
}

function onKeyDown(e) {
  if (!ctx) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape') document.activeElement.blur();
    return;
  }
  switch (e.key) {
    case 'Escape': closeViewer(); break;
    case 'ArrowRight': step(1); break;
    case 'ArrowLeft': step(-1); break;
    case 'i': case 'I': toggleInfo(); break;
    case 'f': case 'F': {
      const on = toggleFavorite([current().id]);
      const head = viewerEl.querySelector('.viewer-head');
      head?._parts?.fav.replaceChildren(icon(on ? 'heart-fill' : 'heart'));
      head?._parts?.fav.classList.toggle('on', on);
      toast(on ? t('toast.favOn') : t('toast.favOff'));
      break;
    }
    case '+': case '=': setZoom(ctx.zoom * 2); break;
    case '-': case '_': setZoom(ctx.zoom / 2); break;
    case ' ': e.preventDefault(); toggleSlideshow(); break;
    default: break;
  }
}

