import { h, icon, lazyImg, openModal, openMenu, toast, confirmDialog, clickable } from '../lib/dom.js';
import { t, fmtNumber, fmtShortDate } from '../i18n.js';
import {
  state, albumAssets, createAlbum, renameAlbum, deleteAlbum, addToAlbum, removeFromAlbum,
  shareAlbumWithUser, unshareAlbum, createLink, revokeLink, createUser, library,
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
  const card = clickable(h('div', {
    class: 'album-card',
    onclick: () => { location.hash = `#/album/${album.id}`; },
  }), `${album.name}${album.shared ? ` · ${t('albums.shared')}` : ''} · ${t('common.items', { n: items.length })}`);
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

/**
 * 核心功能 4 的界面：把相册分享给站内另一个用户，或开一个带访问码/有效期的
 * 公开链接。两者都写到后端，重新打开应用后仍然有效。
 */
function shareAlbum(album) {
  const otherUsers = state.users.filter((user) => user.id !== state.user?.id);
  const list = h('div', { class: 'share-list' });
  const body = h('div', {});

  const renderUsers = () => {
    list.textContent = '';
    if (!otherUsers.length) {
      list.append(h('p', { class: 'share-hint', text: t('share.noUsers') }));
      return;
    }
    for (const user of otherUsers) {
      const shared = album.sharedWith.includes(user.id);
      const toggle = h('button', {
        class: `btn btn-sm ${shared ? '' : 'btn-primary'}`,
        onclick: () => {
          if (shared) unshareAlbum(album.id, user.id);
          else shareAlbumWithUser(album.id, user.id, 'viewer');
          renderUsers();
        },
      }, h('span', { text: shared ? t('share.unshare') : t('share.shareWith') }));
      list.append(h('div', { class: 'share-user-row' },
        h('div', { class: 'account-avatar', text: (user.name || '?').slice(0, 1) }),
        h('div', { class: 'share-user-meta' },
          h('div', { class: 'share-user-name', text: user.name }),
          h('div', { class: 'share-user-mail', text: user.email })),
        toggle,
      ));
    }
  };
  renderUsers();

  body.append(
    h('h4', { class: 'share-heading', text: t('share.withUser') }),
    h('p', { class: 'share-hint', text: t('share.withUserHint') }),
    list,
  );

  if (state.user?.isAdmin) {
    body.append(h('button', {
      class: 'btn btn-sm',
      onclick: () => openCreateUserDialog(() => {
        otherUsers.length = 0;
        otherUsers.push(...state.users.filter((user) => user.id !== state.user?.id));
        renderUsers();
      }),
    }, icon('person-add'), t('share.createUser')));
  }

  body.append(
    h('h4', { class: 'share-heading', text: t('share.publicLink') }),
    h('p', { class: 'share-hint', text: t('share.publicHint') }),
  );

  const password = h('input', { class: 'input', type: 'text', placeholder: t('share.passwordPlaceholder') });
  const hours = h('select', { class: 'input' },
    h('option', { value: '0', text: t('share.noExpiry') }),
    h('option', { value: '24', text: t('share.oneDay') }),
    h('option', { value: '168', text: t('share.sevenDays') }),
    h('option', { value: '720', text: t('share.thirtyDays') }),
  );
  const linkBox = h('div', { class: 'share-link-box', style: { display: 'none' } });
  const existing = state.links.find((link) => link.albumId === album.id);

  const showLink = () => {
    const link = state.links.find((item) => item.albumId === album.id);
    if (!link) {
      linkBox.style.display = 'none';
      return;
    }
    linkBox.style.display = '';
    linkBox.replaceChildren(
      h('code', { text: link.pending ? t('share.creating') : link.url }),
      h('button', {
        class: 'btn btn-sm',
        onclick: async () => {
          await navigator.clipboard?.writeText(link.url).catch(() => {});
          toast(t('sharing.linkCopied'));
        },
      }, icon('link'), t('menu.copyLink')),
      h('button', {
        class: 'btn btn-sm',
        onclick: () => { revokeLink(link.id, album.id); setTimeout(showLink, 120); },
      }, t('share.revoke')),
      h('button', {
        class: 'btn btn-sm',
        title: t('share.previewHint'),
        onclick: () => { modal.close(); location.hash = `#/public/${link.id}`; },
      }, icon('eye'), t('share.preview')),
    );
  };
  showLink();

  body.append(
    h('div', { class: 'share-link-form' },
      password,
      hours,
      h('button', {
        class: 'btn btn-primary btn-sm',
        onclick: () => {
          createLink(album.id, {
            password: password.value.trim() || undefined,
            expiresInHours: Number(hours.value) || 0,
          });
          setTimeout(showLink, 400);
        },
      }, icon('link'), t('share.createLink')),
    ),
    linkBox,
    existing ? null : h('p', { class: 'share-hint', text: t('share.linkNote') }),
  );

  const modal = openModal({
    title: t('albums.share'),
    body,
    footer: [h('button', { class: 'btn btn-ghost', text: t('common.close'), onclick: () => modal.close() })],
    width: 520,
  });
  return modal;
}

/** 管理员在现场建第二个账号，才能把相册分享给「另一个用户」。 */
export function openCreateUserDialog(onDone) {
  const name = h('input', { class: 'input', 'aria-label': t('auth.name'), placeholder: t('auth.namePlaceholder') });
  const email = h('input', { class: 'input', type: 'email', 'aria-label': t('auth.email'), placeholder: t('auth.emailPlaceholder') });
  const password = h('input', { class: 'input', type: 'password', 'aria-label': t('auth.password'), placeholder: t('auth.passwordHint') });
  const error = h('div', { class: 'auth-error', role: 'alert' });

  const modal = openModal({
    title: t('share.createUser'),
    body: h('div', { class: 'share-form' },
      h('p', { class: 'share-hint', text: t('share.createUserHint') }),
      name, email, password, error),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary',
        onclick: async () => {
          error.textContent = '';
          if (!name.value.trim() || !email.value.trim()) return (error.textContent = t('share.needFields'));
          if (password.value.length < 8) return (error.textContent = t('auth.short'));
          try {
            await createUser({ name: name.value.trim(), email: email.value.trim(), password: password.value });
            toast(t('share.userCreated', { name: name.value.trim() }));
            modal.close();
            onDone?.();
          } catch (failure) {
            error.textContent = t('auth.failed', { message: failure.message });
          }
        },
      }, t('common.create')),
    ],
    width: 420,
  });
  name.focus();
}

function pickAssets(album) {
  const chosen = new Set();
  const pool = library().slice().sort((a, b) => b.takenAt - a.takenAt).slice(0, 120);
  const counter = h('span', { class: 'pick-count', text: t('common.items', { n: 0 }) });
  const body = h('div', {});
  const grid = h('div', { class: 'pick-grid' });
  body.append(h('div', { class: 'pick-toolbar' }, counter), grid);
  for (const asset of pool) {
    const cell = h('button', {
      class: 'pick-cell', 'aria-label': asset.fileName || `IMG_${String(asset.id).slice(-6)}`, 'aria-pressed': 'false',
    }, lazyImg(asset, { width: 180 }));
    cell.addEventListener('click', () => {
      if (chosen.has(asset.id)) chosen.delete(asset.id);
      else chosen.add(asset.id);
      cell.classList.toggle('on', chosen.has(asset.id));
      cell.setAttribute('aria-pressed', chosen.has(asset.id) ? 'true' : 'false');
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
            if (album.__ready) {
              album.__ready.then((saved) => { location.hash = `#/album/${saved.id}`; });
            } else {
              location.hash = `#/album/${album.id}`;
            }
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
