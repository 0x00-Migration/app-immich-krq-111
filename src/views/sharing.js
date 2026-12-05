import { h, icon, faceUrl, openModal, openMenu, toast, copyText, confirmDialog } from '../lib/dom.js';
import { t, fmtNumber, fmtShortDate } from '../i18n.js';
import { state, addPartner, removePartner, createLink, revokeLink, albumAssets, isServerMode } from '../state.js';
import { emptyState } from './grid.js';
import { albumCard, openCreateUserDialog } from './albums.js';

export function sharingView() {
  const root = h('div', { class: 'page' });
  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('sharing.title') }),
      h('div', { class: 'page-desc', text: t('sharing.subtitle') })),
    h('div', { class: 'topbar-spacer' }),
    h('button', { class: 'btn btn-primary', onclick: () => openPartnerDialog() }, icon('plus'), t('sharing.addPartner')),
  ));

  // partners
  root.append(sectionTitle(t('sharing.partners'), state.partners.length ? t('sharing.partnerEnabled') : null));
  if (!state.partners.length) {
    root.append(emptyState(t('sharing.noPartners'), t('sharing.noPartnersHint'),
      h('button', { class: 'btn btn-primary', onclick: () => openPartnerDialog() }, icon('plus'), t('sharing.addPartner'))));
  } else {
    const list = h('div', { class: 'partner-list' });
    for (const partner of state.partners) {
      list.append(h('div', { class: 'partner-row' },
        h('div', { class: 'avatar big', style: { background: gradientFor(partner.avatarSeed) } }, initials(partner.name)),
        h('div', { class: 'pr-text' }, h('b', { text: partner.name }), h('span', { text: partner.email })),
        h('div', { class: 'pr-stats' },
          h('span', { text: t('sharing.sharedAlbumsCount', { n: fmtNumber(sharedWithCount(partner.id)) }) }),
          h('span', { class: 'faint', text: partner.email })),
        isServerMode()
          ? h('button', {
            class: 'icon-btn', title: t('sharing.sharedAlbums'),
            onclick: () => { location.hash = '#/albums'; },
          }, icon('albums'))
          : h('button', {
            class: 'icon-btn', title: t('common.more'),
            onclick: (e) => openMenu(e.currentTarget, [
              { label: t('sharing.leave'), icon: 'close', danger: true, onSelect: () => { removePartner(partner.id); toast(t('toast.deleted')); } },
            ]),
          }, icon('more')),
      ));
    }
    root.append(list);
  }

  // shared albums
  const shared = state.albums.filter((a) => a.shared);
  root.append(sectionTitle(t('sharing.sharedAlbums')));
  if (!shared.length) {
    root.append(emptyState(t('albums.empty'), t('albums.emptyHint')));
  } else {
    const grid = h('div', { class: 'card-grid' });
    shared.forEach((album) => grid.append(albumCard(album)));
    root.append(grid);
  }

  // links
  root.append(sectionTitle(t('sharing.sharedLinks'), h('button', {
    class: 'action', text: t('sharing.createLink'),
    onclick: () => openLinkDialog(),
  })));
  if (!state.links.length) {
    root.append(emptyState(t('sharing.noLinks'), t('sharing.noLinksHint'),
      h('button', { class: 'btn btn-primary', onclick: () => openLinkDialog() }, icon('link'), t('sharing.createLink'))));
  } else {
    const list = h('div', { class: 'link-list' });
    state.links.forEach((link) => {
      const album = state.albums.find((a) => a.id === link.albumId);
      list.append(h('div', { class: 'link-row' },
        h('div', { class: 'link-icon' }, icon('link')),
        h('div', { class: 'link-text' },
          h('b', { text: album?.name || t('sharing.sharedLinks') }),
          h('span', { text: link.url })),
        h('span', { class: 'faint', text: link.expiresAt ? t('share.expiresOn', { date: fmtShortDate(link.expiresAt) }) : fmtShortDate(link.createdAt) }),
        h('button', {
          class: 'btn btn-sm btn-ghost', text: t('menu.copyLink'),
          onclick: async () => { await copyText(link.url); toast(t('toast.copied')); },
        }),
        h('button', {
          class: 'icon-btn', title: t('share.revoke'),
          onclick: () => { revokeLink(link.id, link.albumId); toast(t('share.revoked')); location.reload(); },
        }, icon('trash')),
      ));
    });
    root.append(list);
  }

  return { el: root };
}

function sectionTitle(title, extra) {
  const node = extra && extra.nodeType
    ? extra
    : (extra ? h('span', { class: 'count', text: extra }) : null);
  return h('div', { class: 'section-title' }, h('h2', { text: title }), node);
}

function initials(name) {
  return name.slice(0, 2).toUpperCase();
}
function gradientFor(seed) {
  const h1 = (seed * 37) % 360;
  return `linear-gradient(135deg, hsl(${h1} 62% 55%), hsl(${(h1 + 42) % 360} 66% 46%))`;
}

function sharedWithCount(userId) {
  return state.albums.filter((album) => (album.sharedWith ?? []).includes(userId)).length;
}

function openPartnerDialog() {
  if (isServerMode()) {
    if (!state.user?.isAdmin) {
      toast(t('share.adminOnly'));
      return;
    }
    openCreateUserDialog(() => location.reload());
    return;
  }

  const input = h('input', { class: 'input', type: 'email', placeholder: 'name@example.com' });
  const modal = openModal({
    title: t('sharing.addPartnerTitle'),
    body: h('div', {},
      h('p', { class: 'page-desc', text: t('sharing.noPartnersHint') }),
      h('div', { class: 'field' }, h('label', { text: t('sharing.email') }), input),
    ),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary', text: t('sharing.send'),
        onclick: () => {
          const email = input.value.trim();
          if (!/.+@.+\..+/.test(email)) { input.focus(); return; }
          addPartner(email);
          toast(t('toast.partnerAdded'));
          modal.close();
        },
      }),
    ],
    width: 420,
  });
  setTimeout(() => input.focus(), 60);
}

function openLinkDialog() {
  const select = h('select', { class: 'select' });
  state.albums.forEach((album) => select.append(h('option', { value: album.id, text: `${album.name} · ${t('albums.assets', { n: album.assetIds.length })}` })));
  const modal = openModal({
    title: t('sharing.createLink'),
    body: h('div', {},
      h('p', { class: 'page-desc', text: t('sharing.noLinksHint') }),
      h('div', { class: 'field' }, h('label', { text: t('albums.title') }), select),
    ),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary', text: t('common.create'),
        onclick: () => {
          const link = createLink(select.value);
          toast(t('toast.linkCreated'));
          modal.close();
          copyText(link.url).then(() => toast(t('toast.copied')));
        },
      }),
    ],
    width: 440,
  });
  void albumAssets; void confirmDialog;
}
