import { h, icon, lazyImg, faceUrl, toast, clickable } from '../lib/dom.js';
import { t, fmtNumber, fmtShortDate } from '../i18n.js';
import { library, peopleList, personName, state, pushRecent, isFav } from '../state.js';
import { cities, SCENE_LABEL_KEY, sceneCounts, cameraCounts } from '../data.js';
import { createGrid, emptyState } from './grid.js';
import { openViewer } from './viewer.js';

export function exploreView({ query = '' } = {}) {
  const filters = { people: new Set(), cities: new Set(), scenes: new Set(), cameras: new Set(), favOnly: false, from: '', to: '' };
  let panelOpen = false;
  const root = h('div', { class: 'page' });

  const searchInput = h('input', {
    type: 'search', value: query, placeholder: t('search.placeholder'), 'aria-label': t('common.search'),
  });

  const hero = h('div', { class: 'hero-search' },
    h('h1', { text: t('search.title') }),
    h('p', { text: t('search.subtitle') }),
    h('div', { class: 'big-search' }, icon('explore'), searchInput,
      h('button', {
        class: 'icon-btn', title: t('search.filters'),
        onclick: () => { panelOpen = !panelOpen; filterPanel.classList.toggle('open', panelOpen); },
      }, icon('settings')),
    ),
  );
  root.append(hero);

  const filterPanel = h('div', { class: 'filter-panel' });
  const resultsArea = h('div', { class: 'search-results' });
  root.append(filterPanel, resultsArea);

  const filtersBtn = hero.querySelector('.big-search .icon-btn');

  function activeFilterCount() {
    return filters.people.size + filters.cities.size + filters.scenes.size + filters.cameras.size + (filters.favOnly ? 1 : 0) + (filters.from ? 1 : 0) + (filters.to ? 1 : 0);
  }

  function matches(asset) {
    if (filters.people.size && !asset.people.some((p) => filters.people.has(p))) return false;
    if (filters.cities.size && !filters.cities.has(asset.city)) return false;
    if (filters.scenes.size && !filters.scenes.has(asset.scene)) return false;
    if (filters.cameras.size && !filters.cameras.has(asset.camera.label || asset.camera.model)) return false;
    if (filters.favOnly && !isFav(asset)) return false;
    if (filters.from) {
      const from = new Date(filters.from).getTime();
      if (asset.takenAt < from) return false;
    }
    if (filters.to) {
      const to = new Date(filters.to).getTime() + 86400000;
      if (asset.takenAt > to) return false;
    }
    return true;
  }

  function textMatch(asset, q) {
    if (!q) return true;
    const city = cities.find((c) => c.key === asset.city);
    const personNames = asset.people.map((id) => {
      const p = peopleList().find((x) => x.id === id);
      return p ? personName(p) : '';
    });
    const haystack = [
      city?.name, city?.country, city?.region,
      ...asset.tags, ...personNames,
      asset.camera.label, asset.camera.model, asset.camera.make, asset.camera.lens,
      t(SCENE_LABEL_KEY[asset.scene] || ''), asset.description,
      String(new Date(asset.takenAt).getFullYear()),
      asset.isVideo ? '视频 video' : '',
    ].filter(Boolean).join(' ').toLowerCase();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return terms.every((term) => haystack.includes(term));
  }

  function currentResults() {
    const q = searchInput.value.trim();
    return library().filter((a) => textMatch(a, q) && matches(a)).sort((a, b) => b.takenAt - a.takenAt);
  }

  function chip(label, count, on, onclick, iconName) {
    return h('button', {
      class: `chip${on ? ' on' : ''}`, onclick, 'aria-pressed': on ? 'true' : 'false',
      'aria-label': count != null ? `${label} · ${t('common.items', { n: count })}` : label,
    }, iconName ? icon(iconName) : null, h('span', { text: label }), count != null ? h('span', { class: 'chip-count', text: fmtNumber(count) }) : null);
  }

  function renderFilterPanel() {
    filterPanel.textContent = '';
    const people = peopleList().slice(0, 10);
    const group = (title, chips) => {
      if (!chips.length) return;
      filterPanel.append(h('div', { class: 'filter-group' }, h('span', { class: 'fg-title', text: title }), h('div', { class: 'chip-row' }, ...chips)));
    };
    group(t('search.people'), people.map((p) => chip(personName(p), p.count, filters.people.has(p.id), () => {
      filters.people.has(p.id) ? filters.people.delete(p.id) : filters.people.add(p.id);
      update();
    })));
    group(t('search.places'), cities.slice(0, 12).map((c) => chip(c.name, c.count, filters.cities.has(c.key), () => {
      filters.cities.has(c.key) ? filters.cities.delete(c.key) : filters.cities.add(c.key);
      update();
    })));
    group(t('search.things'), Object.entries(sceneCounts).map(([scene, count]) => chip(t(SCENE_LABEL_KEY[scene]), count, filters.scenes.has(scene), () => {
      filters.scenes.has(scene) ? filters.scenes.delete(scene) : filters.scenes.add(scene);
      update();
    })));
    group(t('search.cameras'), Object.entries(cameraCounts).map(([cam, count]) => chip(cam, count, filters.cameras.has(cam), () => {
      filters.cameras.has(cam) ? filters.cameras.delete(cam) : filters.cameras.add(cam);
      update();
    })));

    const from = h('input', { class: 'input', type: 'date', value: filters.from, 'aria-label': t('search.dateFrom'), onchange: (e) => { filters.from = e.target.value; update(); } });
    const to = h('input', { class: 'input', type: 'date', value: filters.to, 'aria-label': t('search.dateTo'), onchange: (e) => { filters.to = e.target.value; update(); } });
    filterPanel.append(
      h('div', { class: 'filter-group' },
        h('span', { class: 'fg-title', text: t('search.dateFrom') }),
        h('div', { class: 'date-range' }, from, h('span', { text: '—' }), to),
      ),
      h('div', { class: 'filter-group filter-actions' },
        chip(t('search.favoritesOnly'), null, filters.favOnly, () => { filters.favOnly = !filters.favOnly; update(); }, 'heart'),
        h('button', {
          class: 'btn btn-sm btn-ghost', text: t('search.reset'),
          onclick: () => {
            filters.people.clear(); filters.cities.clear(); filters.scenes.clear(); filters.cameras.clear();
            filters.favOnly = false; filters.from = ''; filters.to = ''; searchInput.value = ''; update();
          },
        }),
      ),
    );
  }

  function renderSections() {
    resultsArea.textContent = '';
    const people = peopleList().slice(0, 8);
    if (people.length) {
      resultsArea.append(sectionHead(t('search.people')));
      const grid = h('div', { class: 'people-grid' });
      people.forEach((p) => grid.append(personCard(p)));
      resultsArea.append(grid);
    }

    resultsArea.append(sectionHead(t('search.places')));
    const placeRow = h('div', { class: 'place-grid' });
    cities.slice(0, 6).forEach((city) => {
      const cover = library().find((a) => a.city === city.key);
      placeRow.append(clickable(h('div', {
        class: 'place-card',
        onclick: () => { filters.cities.add(city.key); update(); },
      }, lazyImg(cover, { width: 480 }), h('div', { class: 'pl-info' },
        h('div', {}, h('b', { text: city.name }), h('div', { class: 'pl-sub', text: `${city.country} · ${city.region}` })),
        h('span', { text: t('places.assets', { n: city.count }) }),
      )), `${city.name} · ${t('places.assets', { n: city.count })}`));
    });
    resultsArea.append(placeRow);

    resultsArea.append(sectionHead(t('search.things')));
    const things = h('div', { class: 'thing-grid' });
    Object.entries(sceneCounts).slice(0, 8).forEach(([scene, count]) => {
      const cover = library().find((a) => a.scene === scene);
      things.append(clickable(h('div', {
        class: 'thing-card', onclick: () => { filters.scenes.add(scene); update(); },
      }, lazyImg(cover, { width: 320 }), h('span', {}, h('span', { text: t(SCENE_LABEL_KEY[scene]) }), h('small', { text: fmtNumber(count) }))), `${t(SCENE_LABEL_KEY[scene])} · ${t('common.items', { n: count })}`));
    });
    resultsArea.append(things);

    resultsArea.append(sectionHead(t('search.cameras')));
    const camList = h('div', { class: 'camera-list' });
    Object.entries(cameraCounts).sort((a, b) => b[1] - a[1]).forEach(([cam, count]) => {
      const cover = library().find((a) => (a.camera.label || a.camera.model) === cam);
      camList.append(h('button', {
        class: 'camera-row', onclick: () => { filters.cameras.add(cam); update(); },
      }, lazyImg(cover, { width: 120 }), h('div', {}, h('b', { text: cam }), h('span', { text: t('common.items', { n: fmtNumber(count) }) })), icon('chevron-right')));
    });
    resultsArea.append(camList);

    if (state.recent.length) {
      resultsArea.append(sectionHead(t('search.recent'), h('button', {
        class: 'action', text: t('search.clear'),
        onclick: () => { state.recent = []; update(); },
      })));
      resultsArea.append(h('div', { class: 'chip-row' }, ...state.recent.map((q) => h('button', {
        class: 'chip', text: q,
        onclick: () => { searchInput.value = q; update(); },
      }))));
    }
  }

  function renderResults() {
    const results = currentResults();
    resultsArea.textContent = '';
    resultsArea.append(h('div', { class: 'results-head' },
      h('div', {}, h('b', { text: t('search.results', { n: fmtNumber(results.length) }) }),
        h('span', { class: 'sub', text: searchInput.value ? `“${searchInput.value}”` : t('search.allPhotos') })),
      h('div', { class: 'topbar-spacer' }),
      activeFilterCount() ? h('button', {
        class: 'btn btn-sm btn-ghost',
        onclick: () => {
          filters.people.clear(); filters.cities.clear(); filters.scenes.clear(); filters.cameras.clear();
          filters.favOnly = false; filters.from = ''; filters.to = ''; update();
        },
      }, icon('close'), t('search.reset')) : null,
    ));
    if (!results.length) {
      resultsArea.append(emptyState(t('search.noResults'), t('search.noResultsHint')));
      return;
    }
    resultsArea.append(createGrid(results, { target: state.settings.thumbSize }));
  }

  function update() {
    renderFilterPanel();
    filtersBtn.classList.toggle('on', activeFilterCount() > 0);
    if (!panelOpen && activeFilterCount() === 0) filterPanel.classList.remove('open');
    const hasQuery = !!searchInput.value.trim();
    const hasFilters = activeFilterCount() > 0;
    if (hasQuery || hasFilters) {
      renderResults();
    } else {
      renderSections();
    }
  }

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      update();
      pushRecent(searchInput.value);
    }
  });
  let debounce;
  searchInput.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(update, 220);
  });

  update();
  setTimeout(() => { if (query) searchInput.focus(); }, 50);

  return { el: root };
}

function sectionHead(title, extra) {
  return h('div', { class: 'section-title' }, h('h2', { text: title }), extra || null);
}

function personCard(person) {
  const coverAsset = library().find((a) => a.people.includes(person.id));
  return clickable(h('div', {
    class: 'person-card',
    onclick: () => {
      if (coverAsset) openViewer(library().filter((a) => a.people.includes(person.id)), 0);
    },
  },
  h('div', { class: 'person-face' }, h('img', { src: faceUrl(person, 200), alt: personName(person), loading: 'lazy' })),
  h('div', { class: 'p-name', text: personName(person) }),
  h('div', { class: 'p-count', text: t('people.assets', { n: fmtNumber(person.count) }) }),
  ), `${personName(person)} · ${t('people.assets', { n: fmtNumber(person.count) })}`);
}

