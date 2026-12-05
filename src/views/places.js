import { h, icon, lazyImg, clickable } from '../lib/dom.js';
import { t, fmtNumber } from '../i18n.js';
import { library, state } from '../state.js';
import { cities, cityById } from '../data.js';
import { createGrid, emptyState } from './grid.js';

export function placesView() {
  const root = h('div', { class: 'page' });
  const live = library();
  const list = cities.filter((c) => live.some((a) => a.city === c.key));
  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('places.title') }),
      h('div', { class: 'page-desc', text: t('places.subtitle', { n: fmtNumber(list.length) }) })),
  ));

  if (!list.length) {
    root.append(emptyState(t('places.empty'), t('places.emptyHint')));
    return { el: root };
  }

  const grid = h('div', { class: 'place-grid' });
  for (const city of list) {
    const assets = live.filter((a) => a.city === city.key);
    const sceneCount = assets.reduce((acc, a) => { acc[a.scene] = (acc[a.scene] || 0) + 1; return acc; }, {});
    const topScene = Object.entries(sceneCount).sort((a, b) => b[1] - a[1])[0]?.[0];
    const cover = assets.find((a) => a.scene === topScene) || assets[0]
      || { id: 'x', ar: 1.5, scene: 'moment', seed: 1 };
    grid.append(clickable(h('div', {
      class: 'place-card',
      onclick: () => { location.hash = `#/place/${city.key}`; },
    },
    lazyImg(cover, { width: 560 }),
    h('div', { class: 'pl-count', text: fmtNumber(assets.length) }),
    h('div', { class: 'pl-info' },
      h('div', {}, h('b', { text: city.name }), h('div', { class: 'pl-sub', text: `${city.region}, ${city.country}` })),
      h('span', { text: t('places.assets', { n: fmtNumber(assets.length) }) }),
    )), `${city.name} · ${t('places.assets', { n: fmtNumber(assets.length) })}`));
  }
  root.append(grid);
  return { el: root };
}

export function placeDetailView(key) {
  const city = cityById(key);
  const assets = library().filter((a) => a.city === key).sort((a, b) => b.takenAt - a.takenAt);
  const root = h('div', { class: 'page' });
  if (!city) return { el: root };

  root.append(h('div', { class: 'album-head' },
    h('button', { class: 'icon-btn', title: t('common.back'), onclick: () => { location.hash = '#/places'; } }, icon('arrow-left')),
    h('div', { class: 'album-titles' },
      h('h1', { class: 'page-title', text: city.name }),
      h('div', { class: 'page-desc', text: `${city.region}, ${city.country} · ${t('places.assets', { n: fmtNumber(assets.length) })}` }),
    ),
  ));

  if (!assets.length) {
    root.append(emptyState(t('places.empty'), t('places.emptyHint')));
    return { el: root };
  }
  root.append(createGrid(assets, { target: state.settings.thumbSize }));
  return { el: root };
}
