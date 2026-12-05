import { h, icon, openMenu, toast, openModal, copyText, lazyImg, downloadUrl, assetUrl } from '../lib/dom.js';
import { durationLabel, localDateLabel, videoPlaceholder } from '../lib/media.js';
import { t } from '../i18n.js';
import {
  state, toggleFavorite, isFav, isArchived, isDeleted, archiveAssets, trashAssets, restoreAssets,
  deleteForever, addToAlbum, toggleSelection, clearSelection, createLink, albumAssets, createAlbum,
  daysLeftInTrash, shiftTakenAt,
} from '../state.js';
import { openViewer } from './viewer.js';

export function justifiedRows(list, width, target = 248, gap = 4) {
  const rows = [];
  let current = [];
  let arSum = 0;
  const avail = width - gap * 2;
  for (const asset of list) {
    current.push(asset);
    arSum += asset.ar;
    if (arSum * target >= avail) {
      const height = Math.max(96, Math.round((avail - gap * (current.length - 1)) / arSum));
      rows.push({ items: current, height });
      current = [];
      arSum = 0;
    }
  }
  if (current.length) {
    const height = Math.max(96, Math.min(target, Math.round((avail - gap * (current.length - 1)) / arSum)));
    rows.push({ items: current, height, partial: true });
  }
  return rows;
}

export function tileMoreMenu(asset, anchor, opts = {}) {
  const list = opts.list || [asset];
  const ids = opts.ids || [asset.id];
  const fav = isFav(asset);
  const inTrash = isDeleted(asset);
  const inAlbum = opts.albumId;
  openMenu(anchor, [
    { label: t('menu.details'), icon: 'info', onSelect: () => openViewer(list, list.findIndex((a) => a.id === asset.id), { info: true }) },
    { label: t('menu.download'), icon: 'download', onSelect: () => downloadAsset(asset) },
    { label: t('menu.addToAlbum'), icon: 'albums', onSelect: () => albumPicker(ids), hidden: inTrash },
    inAlbum
      ? { label: t('menu.removeFromAlbum'), icon: 'close', danger: true, onSelect: () => { opts.onRemoveFromAlbum?.(ids); } }
      : null,
    { sep: true },
    inTrash
      ? { label: t('menu.restore'), icon: 'restore', onSelect: () => { restoreAssets(ids); toast(t('toast.restored', { n: ids.length })); } }
      : { label: t('menu.archive'), icon: 'archive', onSelect: () => archiveAssets(ids, !isArchived(asset)) },
    inTrash
      ? { label: t('menu.deleteForever'), icon: 'trash', danger: true, onSelect: () => { deleteForever(ids); toast(t('toast.deletedForever', { n: ids.length }), { type: 'error' }); } }
      : { label: t('menu.trash'), icon: 'trash', danger: true, onSelect: () => { trashAssets(ids); toast(t('toast.trashed', { n: ids.length })); } },
    fav ? null : null,
  ].filter(Boolean));
}

export function downloadAsset(asset) {
  const url = assetUrl(asset, 1600, 0.9);
  downloadUrl(url, `IMG_${asset.id.slice(-4)}_${new Date(asset.takenAt).toISOString().slice(0, 10)}.jpg`);
}

export function albumPicker(ids) {
  const list = h('div', { class: 'pick-list' });
  const modal = openModal({ title: t('viewer.addToAlbum'), body: list, width: 420 });

  const createRow = h('button', {
    class: 'pick-item new',
    onclick: () => showCreateForm(),
  }, h('div', { class: 'pick-cover new' }, icon('plus')), h('div', {}, h('b', { text: t('albums.new') })));
  list.append(createRow);

  for (const album of state.albums) {
    const cover = albumAssets(album)[0];
    list.append(h('button', {
      class: 'pick-item',
      onclick: () => { addToAlbum(album.id, ids); toast(t('albums.addedTo', { name: album.name })); modal.close(); },
    },
    h('div', { class: 'pick-cover' }, cover ? lazyImg(cover, { width: 120 }) : null),
    h('div', {}, h('b', { text: album.name }), h('span', { text: t('albums.assets', { n: album.assetIds.length }) })),
    ));
  }

  function showCreateForm() {
    const input = h('input', { class: 'input', 'aria-label': t('albums.nameLabel'), placeholder: t('albums.namePlaceholder') });
    list.textContent = '';
    list.append(
      h('div', { class: 'field' }, h('label', { text: t('albums.nameLabel') }), input),
      h('div', { class: 'pick-form-actions' },
        h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
        h('button', {
          class: 'btn btn-primary', text: t('albums.create'),
          onclick: () => {
            const name = input.value.trim();
            if (!name) { input.focus(); return; }
            const album = createAlbum(name, '', ids);
            toast(t('albums.addedTo', { name: album.name }));
            modal.close();
          },
        }),
      ),
    );
    setTimeout(() => input.focus(), 40);
  }
  return modal;
}

/**
 * Sharing a selection works through an album: the assets are collected into one
 * (reusing an album of the same name if it exists) and a public link for that
 * album is created, because the backend shares albums, not loose files.
 */
export function shareDialog(ids) {
  const stamp = new Date();
  const name = ids.length === 1
    ? t('share.albumOne', { date: `${stamp.getFullYear()}-${String(stamp.getMonth() + 1).padStart(2, '0')}-${String(stamp.getDate()).padStart(2, '0')}` })
    : t('share.albumMany', { n: ids.length });

  const album = createAlbum(name, t('share.albumDesc'), ids);
  const box = h('div', { class: 'share-link-box', style: { display: 'none' } });
  const body = h('div', {},
    h('p', { class: 'share-hint', text: t('share.assetsHint') }),
    h('div', { class: 'share-user-row' },
      h('div', { class: 'account-avatar' }, icon('albums')),
      h('div', { class: 'share-user-meta' },
        h('div', { class: 'share-user-name', text: album.name }),
        h('div', { class: 'share-user-mail', text: t('common.items', { n: ids.length }) })),
    ),
    box,
  );

  const paint = () => {
    const link = state.links.find((item) => item.albumId === album.id);
    if (!link) return;
    box.style.display = '';
    box.replaceChildren(
      h('code', { text: link.pending ? t('share.creating') : link.url }),
      h('button', {
        class: 'btn btn-sm',
        onclick: async () => { await copyText(link.url); toast(t('sharing.linkCopied')); },
      }, icon('link'), t('menu.copyLink')),
      h('button', {
        class: 'btn btn-sm',
        title: t('share.previewHint'),
        onclick: () => { modal.close(); location.hash = `#/public/${link.id}`; },
      }, icon('eye'), t('share.preview')),
    );
  };

  const modal = openModal({
    title: t('viewer.share'),
    body,
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.close'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary',
        onclick: () => {
          createLink(album.id, {});
          setTimeout(paint, 500);
        },
      }, icon('link'), t('share.createLink')),
    ],
    width: 460,
  });

  // 已经有同名相册的话，直接给它的链接
  const existing = state.links.find((link) => link.albumId === album.id);
  if (existing) paint();
  return modal;
}

/**
 * 新功能：批量调整拍摄时间。
 * 上游 Immich 只在单张上改日期；这里给选中的一批一个统一偏移，时间线当场重排。
 */
export function timeShiftDialog(ids) {
  const list = ids.map((id) => state.assets.find((a) => a.id === id)).filter(Boolean);
  if (!list.length) return null;
  const first = list[0];

  const amount = h('input', {
    class: 'input', type: 'number', min: '1', step: '1', value: '1',
    'aria-label': t('time.amount'), style: { width: '90px' },
  });
  const unit = h('select', { class: 'input', 'aria-label': t('time.unit'), style: { width: '110px' } },
    h('option', { value: '60000', text: t('time.minute') }),
    h('option', { value: '3600000', text: t('time.hour') }),
    h('option', { value: '86400000', text: t('time.day') }),
  );
  const dir = h('select', { class: 'input', 'aria-label': t('time.direction'), style: { width: '110px' } },
    h('option', { value: '1', text: t('time.later') }),
    h('option', { value: '-1', text: t('time.earlier') }),
  );
  const preview = h('div', { class: 'share-hint', 'aria-live': 'polite' });

  const delta = () => Math.round(Number(amount.value || 0)) * Number(unit.value) * Number(dir.value);
  const paintPreview = () => {
    const shift = delta();
    const from = new Date(first.takenAt || Date.now());
    const to = new Date(from.getTime() + shift);
    preview.textContent = t('time.preview', {
      name: first.fileName || '',
      from: from.toLocaleString(),
      to: to.toLocaleString(),
    });
  };
  amount.addEventListener('input', paintPreview);
  unit.addEventListener('change', paintPreview);
  dir.addEventListener('change', paintPreview);
  paintPreview();

  const modal = openModal({
    title: t('time.title'),
    body: h('div', { class: 'share-form' },
      h('p', { class: 'share-hint', text: t('time.hint', { n: list.length }) }),
      h('div', { class: 'share-link-form' }, amount, unit, dir),
      preview,
    ),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary',
        onclick: () => {
          const shift = delta();
          if (!shift) { toast(t('time.noChange'), { type: 'error' }); return; }
          shiftTakenAt(ids, shift);
          toast(t('time.done', { n: list.length }));
          clearSelection();
          modal.close();
        },
      }, icon('calendar'), t('time.apply')),
    ],
    width: 520,
  });
  return modal;
}

export function createTile(asset, list, opts = {}) {
  const kindLabel = asset.isVideo ? t('viewer.video') : t('nav.photos');
  const dateLabel = localDateLabel(asset.takenAt);
  const nameLabel = asset.fileName || `IMG_${String(asset.id).slice(-6)}`;
  const tile = h('div', {
    class: `tile${state.selection.has(asset.id) ? ' selected' : ''}`,
    dataset: { id: asset.id },
    role: 'button',
    tabindex: '0',
    'aria-label': `${nameLabel} · ${kindLabel}${dateLabel ? ` · ${dateLabel}` : ''}`,
    'aria-pressed': state.selection.has(asset.id) ? 'true' : 'false',
    style: { width: `${opts.width}px`, height: `${opts.height}px` },
  });
  tile._asset = asset;
  const setSelected = (on) => {
    tile.classList.toggle('selected', on);
    tile.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  // 有缩略图就用缩略图。没有缩略图的视频（这个运行时解不出封面帧）用一个
  // 中性的占位块，不拿按 seed 画出来的风景照冒充视频画面。
  const videoWithoutThumb = asset.isVideo && !asset.customUrl;
  const img = videoWithoutThumb ? videoPlaceholder({ label: nameLabel }) : lazyImg(asset, { width: 460, alt: '' });
  tile.append(img);

  if (asset.isVideo) {
    // 只在确实知道时长时显示；不知道就不显示，不写一个假的 0:12。
    const duration = durationLabel(asset.duration);
    if (duration) tile.append(h('div', { class: 'tile-video' }, duration));
    tile.append(h('div', { class: 'tile-play' }, icon('play')));
  }
  if (opts.trashView) {
    tile.append(h('div', { class: 'tile-days', text: t('trash.days', { n: daysLeftInTrash(asset) }) }));
  }
  if (isFav(asset)) {
    tile.append(h('div', { class: 'tile-badge' }, h('span', { class: 'badge-pill' }, icon('heart-fill'), '')));
  }
  tile.append(h('div', { class: 'tile-shade' }));

  const check = h('button', {
    class: 'tile-check', title: t('common.select'),
    onclick: (e) => {
      e.stopPropagation();
      toggleSelection(asset.id, true);
      setSelected(state.selection.has(asset.id));
    },
  }, icon('check'));
  if (state.selectionMode) tile.classList.add('selecting');
  tile.append(check);

  const favBtn = h('button', {
    class: `tile-btn${isFav(asset) ? ' fav' : ''}`, title: t('viewer.favorite'),
    onclick: (e) => {
      e.stopPropagation();
      const on = toggleFavorite([asset.id]);
      favBtn.classList.toggle('fav', on);
      toast(on ? t('toast.favOn') : t('toast.favOff'));
      if (on && !tile.querySelector('.tile-badge')) {
        tile.insertBefore(h('div', { class: 'tile-badge' }, h('span', { class: 'badge-pill' }, icon('heart-fill'), '')), tile.querySelector('.tile-shade'));
      } else if (!on) {
        tile.querySelector('.tile-badge')?.remove();
      }
    },
  }, icon(isFav(asset) ? 'heart-fill' : 'heart'));

  const actions = h('div', { class: 'tile-actions' },
    favBtn,
    h('button', {
      class: 'tile-btn', title: t('menu.details'),
      onclick: (e) => { e.stopPropagation(); openViewer(list, list.findIndex((a) => a.id === asset.id), { info: true }); },
    }, icon('info')),
    h('button', {
      class: 'tile-btn', title: t('common.more'),
      onclick: (e) => { e.stopPropagation(); tileMoreMenu(asset, e.currentTarget, { ...opts, list }); },
    }, icon('more')),
  );
  tile.append(actions);

  tile.addEventListener('click', (e) => {
    if (state.selectionMode || e.shiftKey) {
      toggleSelection(asset.id, true);
      setSelected(state.selection.has(asset.id));
      return;
    }
    const index = list.findIndex((a) => a.id === asset.id);
    openViewer(list, index >= 0 ? index : 0);
  });

  // 键盘可达：总管和读屏都靠 Enter / Space 打开，不能只认鼠标。
  tile.addEventListener('keydown', (e) => {
    if (e.target !== tile) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tile.click();
    }
  });

  tile.addEventListener('mouseenter', () => { if (list.length < 60) preloadNeighbours(list, asset.id); });
  return tile;
}

let preloadTimer = null;
function preloadNeighbours(list, id) {
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(() => {
    const i = list.findIndex((a) => a.id === id);
    for (const j of [i + 1, i + 2, i - 1]) {
      const next = list[j];
      if (next) assetUrl(next, 460);
    }
  }, 180);
}

/** Builds justified rows; re-lays out on container resize. */
export function createGrid(list, opts = {}) {
  const { target = state.settings.thumbSize, gap = 4, albumId, emptyText } = opts;
  const container = h('div', { class: 'grid-container' });
  let currentWidth = 0;
  let frame = 0;

  function layout() {
    const width = container.clientWidth;
    if (!width) return;
    currentWidth = width;
    container.textContent = '';
    if (!list.length) {
      container.append(emptyState(emptyText || t('photos.empty'), t('photos.emptyHint')));
      return;
    }
    const effectiveTarget = Math.max(118, Math.min(target, width / 2.2));
    const rows = justifiedRows(list, width, effectiveTarget, gap);
    rows.forEach((row) => {
      const el = h('div', { class: 'row' });
      const scale = (width - gap * 2 - gap * (row.items.length - 1)) / row.items.reduce((s, a) => s + a.ar, 0);
      row.items.forEach((asset) => {
        const w = row.partial ? Math.round(asset.ar * row.height) : Math.max(40, Math.round(asset.ar * scale));
        el.append(createTile(asset, list, { ...opts, width: w, height: row.height, albumId }));
      });
      container.append(el);
    });
  }

  const ro = new ResizeObserver(() => {
    if (Math.abs(container.clientWidth - currentWidth) < 2) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(layout);
  });
  ro.observe(container);
  requestAnimationFrame(layout);
  container._relayout = layout;
  return container;
}

export function emptyState(title, hint, action) {
  return h('div', { class: 'empty' },
    icon('photos'),
    h('b', { text: title }),
    h('span', { text: hint || '' }),
    action || null,
  );
}
