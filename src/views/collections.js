import { h, icon, toast, confirmDialog } from '../lib/dom.js';
import { t, fmtNumber } from '../i18n.js';
import { favorites, archived, trash, emptyTrash, library, state } from '../state.js';
import { createGrid, emptyState } from './grid.js';

export function collectionsView(kind) {
  const root = h('div', { class: 'page' });
  const config = {
    favorites: {
      title: t('collections.favoritesTitle'),
      subtitle: t('collections.favoritesSubtitle', { n: fmtNumber(favorites().length) }),
      list: () => favorites(),
      empty: t('collections.empty'),
      hint: t('collections.favoritesEmptyHint'),
    },
    archive: {
      title: t('collections.archiveTitle'),
      subtitle: t('collections.archiveSubtitle', { n: fmtNumber(archived().length) }),
      list: () => archived(),
      empty: t('collections.empty'),
      hint: t('collections.emptyHint'),
    },
    trash: {
      title: t('collections.trashTitle'),
      subtitle: t('collections.trashSubtitle', { n: fmtNumber(trash().length) }),
      list: () => trash(),
      empty: t('collections.trashEmpty'),
      hint: t('collections.trashEmptyHint'),
    },
  }[kind];
  const list = config.list();

  const actions = [];
  if (kind === 'trash' && list.length) {
    actions.push(h('button', {
      class: 'btn btn-danger',
      onclick: async () => {
        if (await confirmDialog({ title: t('collections.emptyTrashTitle'), body: t('collections.emptyTrashBody') })) {
          const n = emptyTrash();
          toast(t('toast.emptied'), { timeout: 3200 });
          void n;
        }
      },
    }, icon('trash'), t('collections.emptyTrash')));
  }

  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: config.title }),
      h('div', { class: 'page-desc', text: config.subtitle })),
    h('div', { class: 'topbar-spacer' }),
    ...actions,
  ));

  if (!list.length) {
    root.append(emptyState(config.empty, config.hint));
    return { el: root };
  }

  root.append(createGrid(list.sort((a, b) => b.takenAt - a.takenAt), {
    target: state.settings.thumbSize,
    ...(kind === 'trash' ? { trashView: true } : {}),
  }));
  return { el: root };
}

export function tagsView(selectedTag = null) {
  const root = h('div', { class: 'page' });
  const counts = new Map();
  for (const a of library()) for (const tag of a.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!selectedTag && tags.length) selectedTag = tags[0][0];

  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('nav.tags') }),
      h('div', { class: 'page-desc', text: t('common.items', { n: fmtNumber(tags.length) }) })),
  ));

  root.append(h('div', { class: 'chip-row' }, ...tags.map(([tag, count]) => h('button', {
    class: `chip${selectedTag === tag ? ' on' : ''}`,
    onclick: () => { location.hash = `#/tags/${encodeURIComponent(tag)}`; },
  }, h('span', { text: tag }), h('span', { class: 'chip-count', text: fmtNumber(count) })))));

  if (selectedTag) {
    const list = library().filter((a) => a.tags.includes(selectedTag)).sort((a, b) => b.takenAt - a.takenAt);
    root.append(createGrid(list, { target: state.settings.thumbSize }));
  }
  return { el: root };
}
