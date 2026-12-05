import { h, icon, toast, confirmDialog } from '../lib/dom.js';
import { t, fmtNumber } from '../i18n.js';
import { state, setSetting, ACCENTS, stats, resetDemo } from '../state.js';
import { libraryMeta } from '../data.js';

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
  const groupSwitch = h('button', { class: `switch${state.settings.dateGroups ? ' on' : ''}`, onclick: () => {
    const next = !state.settings.dateGroups;
    setSetting('dateGroups', next);
    groupSwitch.classList.toggle('on', next);
  } });
  const size = h('input', {
    type: 'range', min: '180', max: '360', step: '20', value: String(state.settings.thumbSize),
    class: 'range', style: { width: '220px' },
  });
  const sizeLabel = h('span', { class: 'faint', text: `${state.settings.thumbSize}px` });
  let sizeTimer;
  size.addEventListener('input', () => {
    sizeLabel.textContent = `${size.value}px`;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => setSetting('thumbSize', Number(size.value)), 180);
  });
  const interval = h('select', { class: 'select', style: { width: '120px' } },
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
  root.append(h('div', { class: 'card panel' },
    settingRow(t('common.name'), h('div', { class: 'account-cell' }, h('div', { class: 'avatar', text: '康' }), h('b', { text: '康睿祺' }))),
    settingRow(t('common.email'), h('span', { class: 'faint', text: 'kang@example.com' })),
    settingRow(t('settings.storageUsed'), h('div', { class: 'row-right' },
      h('div', { class: 'bar', style: { width: '180px' } }, h('i', { style: { width: `${(s.storageUsed / s.storageTotal) * 100}%` } })),
      h('span', { class: 'faint', text: `${s.storageUsed.toFixed(1)} GB / ${s.storageTotal} GB` }),
    )),
    settingRow(t('settings.photoCount'), h('span', { class: 'faint', text: `${fmtNumber(s.photos)} · ${fmtNumber(s.videos)} ${t('settings.videoCount')}` })),
  ));

  /* Data */
  root.append(sectionTitle(t('settings.data')));
  root.append(h('div', { class: 'card panel' },
    settingRow(t('settings.reset'), h('button', {
      class: 'btn btn-danger',
      onclick: async () => {
        if (await confirmDialog({ title: t('settings.resetTitle'), body: t('settings.resetBody') })) {
          resetDemo();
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
