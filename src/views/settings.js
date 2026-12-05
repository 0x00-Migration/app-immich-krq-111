import { h, icon, toast, confirmDialog } from '../lib/dom.js';
import { t, fmtNumber } from '../i18n.js';
import { state, setSetting, ACCENTS, stats, resetDemo, isServerMode, library, albumAssets, trashAssets } from '../state.js';
import { libraryMeta } from '../data.js';
import { api } from '../api.js';

export function settingsView() {
  const root = h('div', { class: 'page settings-page' });
  root.append(h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: t('settings.title') }),
      h('div', { class: 'page-desc', text: `${t('admin.version')} ${libraryMeta.version}` })),
  ));

  /* Appearance */
  root.append(sectionTitle(t('settings.appearance')));
  const themeSeg = h('div', { class: 'seg' },
    segButton(t('settings.dark'), state.settings.theme === 'dark', () => { setSetting('theme', 'dark'); rerenderSeg(); }),
    segButton(t('settings.light'), state.settings.theme === 'light', () => { setSetting('theme', 'light'); rerenderSeg(); }),
  );
  function rerenderSeg() {
    themeSeg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', (i === 0) === (state.settings.theme === 'dark')));
  }

  const swatches = h('div', { class: 'swatches' });
  for (const [key, accent] of Object.entries(ACCENTS)) {
    const sw = h('button', {
      class: `swatch${state.settings.accent === key ? ' on' : ''}`,
      style: { background: accent.color }, title: accent.label,
      onclick: () => {
        setSetting('accent', key);
        swatches.querySelectorAll('.swatch').forEach((el) => el.classList.remove('on'));
        sw.classList.add('on');
      },
    }, icon('check'));
    swatches.append(sw);
  }

  const lang = h('select', { class: 'select', style: { width: '180px' } },
    h('option', { value: 'auto', text: t('settings.auto') }),
    h('option', { value: 'zh', text: '简体中文' }),
    h('option', { value: 'en', text: 'English' }),
  );
  lang.value = state.settings.locale === 'auto' ? 'auto' : (state.settings.locale === 'zh' ? 'zh' : 'en');
  lang.addEventListener('change', () => setSetting('locale', lang.value));

  root.append(h('div', { class: 'card panel' },
    settingRow(t('settings.theme'), themeSeg),
    settingRow(t('settings.accent'), swatches),
    settingRow(t('settings.language'), lang),
  ));

  /* Timeline */
  root.append(sectionTitle(t('settings.timeline')));
  const groupSwitch = h('button', {
    class: `switch${state.settings.dateGroups ? ' on' : ''}`,
    role: 'switch',
    'aria-checked': state.settings.dateGroups ? 'true' : 'false',
    'aria-label': t('settings.dateGroups'),
    onclick: () => {
      const next = !state.settings.dateGroups;
      setSetting('dateGroups', next);
      groupSwitch.classList.toggle('on', next);
      groupSwitch.setAttribute('aria-checked', next ? 'true' : 'false');
    },
  });
  const size = h('input', {
    type: 'range', min: '180', max: '360', step: '20', value: String(state.settings.thumbSize),
    class: 'range', style: { width: '220px' }, 'aria-label': t('settings.thumbSize'),
  });
  const sizeLabel = h('span', { class: 'faint', text: `${state.settings.thumbSize}px` });
  let sizeTimer;
  size.addEventListener('input', () => {
    sizeLabel.textContent = `${size.value}px`;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => setSetting('thumbSize', Number(size.value)), 180);
  });
  const interval = h('select', { class: 'select', style: { width: '120px' }, 'aria-label': t('settings.interval') },
    ...[3, 5, 8, 12].map((n) => h('option', { value: String(n), text: t('settings.seconds', { n }) })),
  );
  interval.value = String(state.settings.slideshow);
  interval.addEventListener('change', () => setSetting('slideshow', Number(interval.value)));

  root.append(h('div', { class: 'card panel' },
    settingRow(t('settings.dateGroups'), h('div', { class: 'row-right' }, h('span', { class: 'faint', text: t('settings.dateGroupsHint') }), groupSwitch)),
    settingRow(t('settings.thumbSize'), h('div', { class: 'row-right' }, size, sizeLabel)),
    settingRow(t('settings.interval'), interval),
  ));

  /* Account */
  const s = stats();
  root.append(sectionTitle(t('settings.account')));
  const me = state.user ?? { name: '康睿祺', email: 'kang@example.com', isAdmin: true };
  root.append(h('div', { class: 'card panel' },
    settingRow(t('common.name'), h('div', { class: 'account-cell' },
      h('div', { class: 'avatar', text: (me.name || '?').slice(0, 1) }),
      h('b', { text: me.name }))),
    settingRow(t('common.email'), h('span', { class: 'faint', text: me.email })),
    settingRow(t('common.role'), h('span', { class: 'faint', text: me.isAdmin ? t('common.admin') : t('common.user') })),
    settingRow(t('settings.storageUsed'), h('div', { class: 'row-right' },
      h('div', { class: 'bar', style: { width: '180px' } }, h('i', { style: { width: `${Math.min(100, (s.storageUsed / s.storageTotal) * 100)}%` } })),
      h('span', { class: 'faint', text: formatBytes(s.storageUsed) }),
    )),
    settingRow(t('settings.photoCount'), h('span', { class: 'faint', text: `${fmtNumber(s.photos)} · ${fmtNumber(s.videos)} ${t('settings.videoCount')}` })),
    isServerMode()
      ? settingRow(t('auth.signOut'), h('button', {
        class: 'btn',
        onclick: async () => {
          await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
          location.reload();
        },
      }, icon('close'), t('auth.signOut')))
      : null,
  ));

  /* Uploads —— 新功能：每次导入都留一条记录，失败的那次连同原因 */
  if (isServerMode()) {
    root.append(sectionTitle(t('import.title')));
    const list = h('div', { class: 'import-list' }, h('div', { class: 'faint', text: t('import.loading') }));
    const summary = h('div', { class: 'import-summary' });
    root.append(h('div', { class: 'card panel' }, summary, list));

    api.importJobs(20).then(({ jobs = [], totals = {} }) => {
      summary.textContent = t('import.summary', { done: totals.done ?? 0, failed: totals.failed ?? 0 });
      list.textContent = '';
      if (!jobs.length) {
        list.append(h('div', { class: 'faint', text: t('import.empty') }));
        return;
      }
      for (const job of jobs) {
        list.append(h('div', { class: `import-row ${job.status === 'failed' ? 'is-failed' : ''}` },
          h('span', { class: 'import-status', text: job.status === 'failed' ? t('import.failed') : t('import.done') }),
          h('span', { class: 'import-name', text: job.fileName }),
          h('span', { class: 'import-detail', text: job.detail || '' }),
          h('span', { class: 'faint', text: new Date(job.createdAt).toLocaleString() }),
        ));
      }
    }).catch(() => {
      list.textContent = '';
      list.append(h('div', { class: 'faint', text: t('import.empty') }));
    });
  }

  /* Storage check-up —— 新功能：按体积、收藏、相册归属挑出可以先清的项目 */
  root.append(sectionTitle(t('settings.checkup')));

  const inAlbums = new Set();
  for (const album of state.albums ?? []) {
    for (const asset of albumAssets(album)) inAlbums.add(asset.id);
  }

  const MIN_BYTES = 64 * 1024;
  const CUTOFF = Date.now() - 365 * 86400000;
  const candidates = library()
    .filter((asset) => (asset.byteSize ?? 0) >= MIN_BYTES)
    .filter((asset) => !asset.favorites && !asset.archived && !inAlbums.has(asset.id))
    .sort((a, b) => (b.byteSize ?? 0) - (a.byteSize ?? 0));

  const reclaimable = candidates.reduce((sum, asset) => sum + (asset.byteSize ?? 0), 0);
  const oldOnes = candidates.filter((asset) => (asset.takenAt ?? Date.now()) < CUTOFF).length;

  const dupGroups = new Map();
  for (const asset of library()) {
    if (!asset.checksum) continue;
    const group = dupGroups.get(asset.checksum) ?? [];
    group.push(asset);
    dupGroups.set(asset.checksum, group);
  }
  const duplicates = [...dupGroups.values()].filter((group) => group.length > 1);
  const dupSpare = duplicates.flatMap((group) => group.slice(1));
  const dupBytes = dupSpare.reduce((sum, asset) => sum + (asset.byteSize ?? 0), 0);

  const rows = h('div', { class: 'import-list' });
  if (!candidates.length) {
    rows.append(h('div', { class: 'faint', text: t('checkup.empty') }));
  }
  for (const asset of candidates.slice(0, 5)) {
    rows.append(h('div', { class: 'import-row' },
      h('span', { class: 'import-name', text: asset.fileName || asset.id }),
      h('span', { class: 'import-detail', text: formatBytes(asset.byteSize ?? 0) }),
      h('span', { class: 'faint', text: t('checkup.reason') }),
    ));
  }

  const cleanup = h('button', {
    class: 'btn btn-sm btn-danger',
    disabled: !candidates.length,
    onclick: async () => {
      if (!candidates.length) return;
      const agree = await confirmDialog({
        title: t('checkup.confirmTitle'),
        body: t('checkup.confirmBody', { n: candidates.length, size: formatBytes(reclaimable) }),
        okLabel: t('checkup.clean'),
      });
      if (!agree) return;
      trashAssets(candidates.map((asset) => asset.id));
      toast(t('checkup.done', { n: candidates.length }));
    },
  }, icon('trash'), t('checkup.clean'));

  root.append(h('div', { class: 'card panel' },
    h('p', { class: 'share-hint', text: t('checkup.hint') }),
    settingRow(t('checkup.total'), h('span', { class: 'faint', text: formatBytes(stats().storageUsed ?? stats().bytes ?? 0) })),
    settingRow(t('checkup.candidates'), h('span', { class: 'faint', text: t('checkup.counts', { n: candidates.length, size: formatBytes(reclaimable), old: oldOnes }) })),
    settingRow(t('checkup.duplicates'), h('span', { class: 'faint', text: t('checkup.dupHint', { groups: duplicates.length, size: formatBytes(dupBytes) }) })),
    rows,
    h('div', { class: 'row-right', style: { marginTop: '10px' } }, cleanup),
  ));

  /* Data */
  root.append(sectionTitle(t('settings.data')));
  root.append(h('div', { class: 'card panel' },
    settingRow(t('settings.reset'), h('button', {
      class: 'btn btn-danger',
      onclick: async () => {
        if (await confirmDialog({ title: t('settings.resetTitle'), body: t('settings.resetBody') })) {
          await resetDemo();
          toast(t('toast.reset'));
        }
      },
    }, icon('restore'), t('settings.reset'))),
  ));

  return { el: root };
}

function sectionTitle(title) {
  return h('div', { class: 'section-title' }, h('h2', { text: title }));
}

function settingRow(label, control) {
  return h('div', { class: 'setting-row' }, h('span', { class: 'setting-label', text: label }), h('div', { class: 'topbar-spacer' }), control);
}

function segButton(label, on, onclick) {
  return h('button', { class: on ? 'on' : '', text: label, onclick });
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n > 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n > 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n > 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}
