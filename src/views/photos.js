import { h, icon, lazyImg, clickable } from '../lib/dom.js';
import { t, fmtShortDate, fmtWeekday, fmtNumber } from '../i18n.js';
import { library, state } from '../state.js';
import { memories } from '../data.js';
import { createGrid, emptyState } from './grid.js';
import { openViewer } from './viewer.js';

export function photosView() {
  const root = h('div', { class: 'page with-scrubber' });
  const live = library().sort((a, b) => b.takenAt - a.takenAt);

  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('photos.title') }),
      h('div', { class: 'page-desc', text: t('common.items', { n: fmtNumber(live.length) }) })),
  ));

  if (!live.length) {
    root.append(emptyState(t('photos.empty'), t('photos.emptyHint'),
      h('button', { class: 'btn btn-primary', text: t('photos.uploadFirst'), onclick: () => document.querySelector('#file-input')?.click() })));
    return { el: root };
  }

  const mems = memories(new Date());
  if (mems.length) root.append(buildMemories(mems));

  if (!state.settings.dateGroups) {
    root.append(createGrid(live, { target: state.settings.thumbSize }));
    return { el: root };
  }

  const days = new Map();
  for (const asset of live) {
    const d = new Date(asset.takenAt);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(asset);
  }

  const timeline = h('div', { class: 'timeline' });
  const dayNodes = [];
  for (const [key, list] of days) {
    const first = list[0];
    const group = h('section', { class: 'date-group', dataset: { date: key } });
    const head = h('div', { class: 'date-head' },
      h('h3', { text: fmtShortDate(first.takenAt) }),
      h('span', { class: 'dow', text: fmtWeekday(first.takenAt) }),
      h('span', { class: 'dcount', text: t('common.items', { n: list.length }) }),
    );
    group.append(head, createGrid(list, { target: state.settings.thumbSize }));
    dayNodes.push({ group, year: new Date(first.takenAt).getFullYear() });
    timeline.append(group);
  }
  root.append(timeline);

  const years = [...new Set(live.map((a) => new Date(a.takenAt).getFullYear()))];
  const scrubber = h('div', { class: 'scrubber show' });
  const yearButtons = new Map();
  years.forEach((year) => {
    const b = h('button', {
      class: 'scrub-year', text: String(year),
      onclick: () => {
        const target = dayNodes.find((d) => d.year === year)?.group;
        target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      },
    });
    yearButtons.set(year, b);
    scrubber.append(b);
  });

  const scroller = document.querySelector('.main-scroll');
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = (scroller?.scrollTop || 0) + 80;
      let active = years[0];
      for (const node of dayNodes) {
        if (node.group.offsetTop <= y) active = node.year;
        else break;
      }
      for (const [year, btn] of yearButtons) btn.classList.toggle('active', year === active);
    });
  }
  scroller?.addEventListener('scroll', onScroll, { passive: true });
  setTimeout(onScroll, 60);

  return {
    el: root,
    scrubber,
    cleanup() { scroller?.removeEventListener('scroll', onScroll); },
  };
}

function buildMemories(mems) {
  const section = h('div', { class: 'memories' });
  section.append(h('div', { class: 'memories-head' },
    h('h2', { text: t('photos.memories') }),
    h('span', { class: 'hint', text: t('photos.memoriesHint') }),
  ));
  const row = h('div', { class: 'memories-row' });
  for (const mem of mems) {
    const cover = mem.cover;
    const card = clickable(h('div', {
      class: 'memory-card',
      onclick: () => openViewer(mem.assets, 0),
    },
    lazyImg(cover, { width: 320 }),
    h('div', { class: 'mem-cap' },
      h('span', { text: t('photos.memoryTitle', { n: new Date().getFullYear() - mem.year }) }),
      h('small', { text: `${mem.assets.length} · ${new Date(cover.takenAt).getFullYear()}` })),
    ), `${t('photos.memoryTitle', { n: new Date().getFullYear() - mem.year })} · ${t('common.items', { n: mem.assets.length })}`);
    row.append(card);
  }
  section.append(row);
  return section;
}

void icon;
