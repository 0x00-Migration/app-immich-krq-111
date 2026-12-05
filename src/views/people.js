import { h, icon, faceUrl, openMenu, openModal, toast, clickable } from '../lib/dom.js';
import { t, fmtNumber } from '../i18n.js';
import { peopleList, personName, renamePerson, mergePerson, hidePerson, state } from '../state.js';
import { createGrid, emptyState } from './grid.js';

export function peopleView() {
  const root = h('div', { class: 'page' });
  const list = peopleList();
  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('people.title') }),
      h('div', { class: 'page-desc', text: t('people.subtitle', { n: fmtNumber(list.length) }) })),
  ));

  if (!list.length) {
    root.append(emptyState(t('people.empty'), t('people.emptyHint')));
    return { el: root };
  }

  const grid = h('div', { class: 'people-grid' });
  for (const person of list) {
    const face = h('div', { class: 'person-face' }, h('img', { src: faceUrl(person, 240), alt: personName(person), loading: 'lazy' }));
    const card = clickable(h('div', {
      class: 'person-card',
      onclick: () => { location.hash = `#/person/${person.id}`; },
    },
    face,
    h('div', { class: 'p-name', text: personName(person) }),
    h('div', { class: 'p-count', text: t('people.assets', { n: fmtNumber(person.count) }) }),
    ), `${personName(person)} · ${t('people.assets', { n: fmtNumber(person.count) })}`);
    const more = h('button', {
      class: 'person-more icon-btn', title: t('common.more'),
      onclick: (e) => {
        e.stopPropagation();
        openMenu(e.currentTarget, [
          { label: t('people.rename'), icon: 'edit', onSelect: () => openRenameDialog(person) },
          { label: t('people.merge'), icon: 'people', onSelect: () => openMergeDialog(person) },
          { sep: true },
          { label: t('people.hide'), icon: 'eye', danger: true, onSelect: () => { hidePerson(person.id); toast(t('toast.hidden')); } },
        ]);
      },
    }, icon('more'));
    face.append(more);
    grid.append(card);
  }
  root.append(grid);
  return { el: root };
}

export function personDetailView(id) {
  const person = peopleList().find((p) => p.id === id);
  const root = h('div', { class: 'page' });
  if (!person) {
    root.append(emptyState(t('people.empty'), ''));
    return { el: root };
  }

  const photos = person.photos;
  const cover = photos[0];
  root.append(h('div', { class: 'person-head' },
    h('button', { class: 'icon-btn', title: t('common.back'), onclick: () => { location.hash = '#/people'; } }, icon('arrow-left')),
    h('div', { class: 'person-face big' }, cover ? h('img', { src: faceUrl(person, 240), alt: personName(person) }) : icon('person')),
    h('div', { class: 'person-titles' },
      h('h1', { class: 'page-title', text: personName(person) }),
      h('div', { class: 'page-desc', text: `${t('people.assets', { n: fmtNumber(person.count) })} · ${new Date(photos[photos.length - 1]?.takenAt || Date.now()).getFullYear()} – ${new Date(photos[0]?.takenAt || Date.now()).getFullYear()}` }),
    ),
    h('div', { class: 'topbar-spacer' }),
    h('button', { class: 'btn', onclick: () => openRenameDialog(person) }, icon('edit'), t('people.rename')),
    h('button', { class: 'btn', onclick: () => openMergeDialog(person) }, icon('people'), t('people.merge')),
    h('button', {
      class: 'icon-btn', title: t('common.more'),
      onclick: (e) => openMenu(e.currentTarget, [
        { label: t('people.hide'), icon: 'eye', danger: true, onSelect: async () => { hidePerson(person.id); location.hash = '#/people'; } },
      ]),
    }, icon('more')),
  ));

  root.append(createGrid(photos.sort((a, b) => b.takenAt - a.takenAt), { target: state.settings.thumbSize }));
  return { el: root };
}

export function openRenameDialog(person) {
  const input = h('input', { class: 'input', value: personName(person) === t('people.unnamed') ? '' : personName(person) });
  const modal = openModal({
    title: t('people.renameTitle'),
    body: h('div', { class: 'field' }, h('label', { text: t('people.nameLabel') }), input),
    footer: [
      h('button', { class: 'btn btn-ghost', text: t('common.cancel'), onclick: () => modal.close() }),
      h('button', {
        class: 'btn btn-primary', text: t('common.save'),
        onclick: () => { renamePerson(person.id, input.value); toast(t('toast.saved')); modal.close(); },
      }),
    ],
    width: 400,
  });
  setTimeout(() => { input.focus(); input.select(); }, 60);
}

export function openMergeDialog(person) {
  const others = peopleList().filter((p) => p.id !== person.id);
  const body = h('div', {});
  body.append(h('p', { class: 'page-desc', text: t('people.mergeHint') }));
  const list = h('div', { class: 'pick-list' });
  for (const other of others) {
    list.append(h('button', {
      class: 'pick-item',
      onclick: () => {
        mergePerson(person.id, other.id);
        toast(t('toast.merged'));
        modal.close();
        location.hash = `#/person/${other.id}`;
      },
    },
    h('div', { class: 'pick-cover round' }, h('img', { src: faceUrl(other, 120), alt: '' })),
    h('div', {}, h('b', { text: personName(other) }), h('span', { text: t('people.assets', { n: other.count }) })),
    ));
  }
  body.append(list);
  const modal = openModal({ title: t('people.mergeTitle'), body, width: 420 });
}
