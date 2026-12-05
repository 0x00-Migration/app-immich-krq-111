import { h, icon, lazyImg, openModal, openMenu, toast, confirmDialog } from '../lib/dom.js';
import { t, fmtNumber, fmtShortDate } from '../i18n.js';
import {
  state, albumAssets, createAlbum, renameAlbum, deleteAlbum, addToAlbum, removeFromAlbum,
  toggleAlbumShared, library,
} from '../state.js';
import { createGrid, emptyState } from './grid.js';
import { openViewer } from './viewer.js';

export function albumsView() {
  const root = h('div', { class: 'page' });
  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('albums.title') }),
      h('div', { class: 'page-desc', text: t('albums.subtitle', { n: fmtNumber(state.albums.length) }) })),
    h('div', { class: 'topbar-spacer' }),
    h('button', { class: 'btn btn-primary', onclick: () => openAlbumDialog() }, icon('plus'), t('albums.new')),
  ));

  const grid = h('div', { class: 'card-grid' });
  for (const album of state.albums) grid.append(albumCard(album));
  grid.append(h('button', { class: 'album-new', onclick: () => openAlbumDialog() },
    h('div', { class: 'plus-ring' }, icon('plus')), h('span', { text: t('albums.new') })));
  root.append(grid);

  if (!state.albums.length) {
    root.append(emptyState(t('albums.empty'), t('albums.emptyHint')));
  }
  return { el: root };
}

export function albumCard(album) {
  const items = albumAssets(album);
  const card = h('div', {
    class: 'album-card',
    onclick: () => { location.hash = `#/album/${album.id}`; },
  });
  const cover = h('div', { class: 'album-cover' });
  if (items.length) {
    cover.append(lazyImg(items[0], { width: 480 }));
    if (items.length > 1) {
      cover.append(h('div', { class: 'album-count-pill' }, icon('photos'), fmtNumber(items.length)));
    }
  } else {
    cover.append(h('div', { class: 'album-empty-cover' }, icon('photos')));
  }
  if (album.shared) {
    cover.append(h('div', { class: 'album-tag' }, icon('sharing'), t('albums.shared')));
  }
  const meta = h('div', { class: 'album-meta' },
    h('b', { text: album.name }),
    h('span', { text: t('albums.assets', { n: fmtNumber(items.length) }) }),
  );
  card.append(cover, meta);
  return card;
}

export function albumDetailView(id) {
  const album = state.albums.find((a) => a.id === id);
  if (!album) {
    const root = h('div', { class: 'page' }, emptyState(t('albums.empty'), t('albums.emptyHint')));
    return { el: root };
  }
  const items = albumAssets(album);
  const root = h('div', { class: 'page' });

  const moreBtn = h('button', { class: 'icon-btn', title: t('common.more'), onclick: (e) => openMenu(e.currentTarget, [
    { label: t('albums.rename'), icon: 'edit', onSelect: () => openAlbumDialog(album, true) },
    { label: t('albums.share'), icon: 'share', onSelect: () => shareAlbum(album) },
    { sep: true },
    {
      label: t('common.delete'), icon: 'trash', danger: true, onSelect: async () => {
        if (await confirmDialog({ title: t('albums.deleteTitle'), body: t('albums.deleteBody', { name: album.name }) })) {
          deleteAlbum(album.id);
          location.hash = '#/albums';
        }
      },
    },
  ]) }, icon('more'));

  root.append(h('div', { class: 'album-head' },
    h('button', { class: 'icon-btn', title: t('common.back'), onclick: () => { location.hash = '#/albums'; } }, icon('arrow-left')),
    h('div', { class: 'album-titles' },
      h('h1', { class: 'page-title', text: album.name }),
      h('div', { class: 'page-desc', text: `${t('albums.assets', { n: fmtNumber(items.length) })} · ${t('albums.owner', { name: album.owner })}` }),
    ),
    h('div', { class: 'topbar-spacer' }),
    h('button', { class: 'btn', onclick: () => pickAssets(album) }, icon('plus'), t('albums.addAssets')),
    h('button', { class: 'btn', onclick: () => shareAlbum(album) }, icon('share'), t('albums.share')),
    moreBtn,
  ));

  if (album.description) {
    root.append(h('p', { class: 'album-desc', text: album.description }));
  }

  if (!items.length) {
    root.append(emptyState(t('albums.noAssets'), t('albums.noAssetsHint'),
      h('button', { class: 'btn btn-primary', onclick: () => pickAssets(album) }, icon('plus'), t('albums.addAssets'))));
  } else {
    const grid = createGrid(items, {
      target: state.settings.thumbSize,
      albumId: album.id,
      onRemoveFromAlbum: (ids) => removeFromAlbum(album.id, ids),
    });
    root.append(grid);
  }

  return { el: root };
}

function shareAlbum(album) {
  toggleAlbumShared(album.id);
  const url = `https://immich.local/share/${album.id}`;
  const modal = openModal({
    title: t('albums.share'),
    body: h('div', {},
      h('p', { class: 'page-desc', text: t('sharing.noLinksHint') }),
      h('div', { class: 'field' }, h('label', { text: t('sharing.sharedLinks') }), h('input', { class: 'input', readonly: true, value: url })),
    ),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.close'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary',
        onclick: async () => {
          await navigator.clipboard?.writeText(url).catch(() => {});
          toast(t('sharing.linkCopied'));
          modal.close();
        },
      }, icon('link'), t('menu.copyLink')),
    ],
    width: 460,
  });
}

function pickAssets(album) {
  const chosen = new Set();
  const pool = library().slice().sort((a, b) => b.takenAt - a.takenAt).slice(0, 120);
  const counter = h('span', { class: 'pick-count', text: t('common.items', { n: 0 }) });
  const body = h('div', {});
  const grid = h('div', { class: 'pick-grid' });
  body.append(h('div', { class: 'pick-toolbar' }, counter), grid);
  for (const asset of pool) {
    const cell = h('button', { class: 'pick-cell' }, lazyImg(asset, { width: 180 }));
    cell.addEventListener('click', () => {
      if (chosen.has(asset.id)) chosen.delete(asset.id);
      else chosen.add(asset.id);
      cell.classList.toggle('on', chosen.has(asset.id));
      counter.textContent = t('common.items', { n: chosen.size });
    });
    grid.append(cell);
  }
  const modal = openModal({
    title: t('albums.addAssets'),
    body,
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary', text: t('common.add'),
        onclick: () => {
          addToAlbum(album.id, [...chosen]);
          toast(t('albums.addedTo', { name: album.name }));
          modal.close();
        },
      }),
    ],
    width: 760,
  });
}

export function openAlbumDialog(existing = null, renameMode = false) {
  const nameInput = h('input', { class: 'input', placeholder: t('albums.namePlaceholder'), value: existing?.name || '' });
  const descInput = h('textarea', { class: 'textarea', placeholder: t('albums.descriptionLabel') });
  descInput.value = existing?.description || '';
  const body = h('div', {},
    h('div', { class: 'field' }, h('label', { text: t('albums.nameLabel') }), nameInput),
    renameMode ? null : h('div', { class: 'field' }, h('label', { text: t('albums.descriptionLabel') }), descInput),
  );
  const modal = openModal({
    title: renameMode ? t('albums.renameTitle') : t('albums.newTitle'),
    body,
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary',
        text: renameMode ? t('common.save') : t('albums.create'),
        onclick: () => {
          const name = nameInput.value.trim();
          if (!name) { nameInput.focus(); return; }
          if (renameMode) {
            renameAlbum(existing.id, name);
            toast(t('toast.renamed'));
          } else {
            const album = createAlbum(name, descInput.value.trim());
            toast(t('toast.created'));
            location.hash = `#/album/${album.id}`;
          }
          modal.close();
        },
      }),
    ],
    width: 480,
  });
  setTimeout(() => nameInput.focus(), 60);
  void fmtShortDate;
}
