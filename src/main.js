import { h } from './lib/dom.js';
import { t } from './i18n.js';
import { api } from './api.js';
import { hydrate } from './state.js';
import { mountShell } from './shell.js';
import { registerActions } from './actions.js';
import { renderLogin, renderPublicAlbum, renderSetup } from './views/auth.js';

const root = document.querySelector('#app');

/**
 * 后端起不来时显示的页面。以前这里会静默切到内存里的演示图库：页面看起来
 * 完全正常，照片、上传按钮都在，只有控制台里有一句 warn，而所有写操作都只
 * 进内存、刷新即丢。那比一个空白页更糟，所以现在明确说出后端没起来、为什么、
 * 以及怎么重试。
 */
function renderBackendDown(error) {
  const message = error?.message || String(error);
  root.textContent = '';
  root.append(h('div', { class: 'boot boot-error', role: 'alert' },
    h('div', { class: 'boot-mark' }),
    h('b', { text: t('boot.failedTitle') }),
    h('span', { text: t('boot.failedBody') }),
    h('code', { class: 'boot-detail', text: message }),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, t('boot.retry')),
  ));
}

function bootError(error) {
  root.textContent = '';
  root.append(h('div', { class: 'boot' },
    h('div', { class: 'boot-mark' }),
    h('span', { text: `Failed to start: ${error?.message || error}` }),
  ));
}

function mount() {
  root.textContent = '';
  try {
    mountShell(root);
  } catch (error) {
    console.error(error);
    bootError(error);
  }
}

async function reload() {
  const payload = await api.bootstrap();
  if (payload.setupRequired) {
    renderSetup(root, reload);
    return;
  }
  if (!payload.authenticated) {
    renderLogin(root, reload, { showSetup: true });
    return;
  }
  hydrate(payload);
  mount();
}

/**
 * 应用内的公开页路由。窗口没有地址栏，`?share=` 这种真地址只能给外部浏览器用；
 * 站内预览走 `#/public/<slug>`，从分享弹窗的「预览」按钮进来。
 */
function publicFromHash() {
  const match = /^#\/public\/([A-Za-z0-9_-]{6,40})(?:\?(?:.*&)?code=([^&]*))?$/.exec(location.hash);
  return match ? { slug: match[1], code: match[2] ? decodeURIComponent(match[2]) : undefined } : null;
}

async function showPublic(slug, code) {
  // 公开页把 shell 顶掉了。此时任何离开 #/public/ 的 hash 变化都要把应用挂回来，
  // 否则从公开页回到 #/photos 会停在空页面上（窗口没有地址栏，也没有后退键）。
  if (!window.__immichPublicWatch) {
    window.__immichPublicWatch = () => {
      if (!location.hash.startsWith('#/public/')) location.reload();
    };
    window.addEventListener('hashchange', window.__immichPublicWatch);
  }
  await renderPublicAlbum(root, slug, code, {
    // 交给上面那个 hashchange：它会把整页重新挂回来。
    onBack: () => { location.hash = '#/albums'; },
  });
}

// shell 里的 hashchange 也要能用（从相册页点预览时 shell 还挂着）。
window.__immich = { openPublic: (slug, code) => showPublic(slug, code) };

async function boot() {
  const params = new URLSearchParams(location.search);
  const fromHash = publicFromHash();
  const share = params.get('share') || fromHash?.slug;
  if (share) {
    await renderPublicAlbum(root, share, params.get('code') || fromHash?.code, {
      onBack: fromHash ? () => { location.hash = '#/albums'; } : null,
    });
    if (fromHash && !window.__immichPublicWatch) {
      window.__immichPublicWatch = () => {
        if (!location.hash.startsWith('#/public/')) location.reload();
      };
      window.addEventListener('hashchange', window.__immichPublicWatch);
    }
    return;
  }

  // 总管（agent）能调的功能在 acde.config.jsonc 里声明，处理函数在这里登记。
  // 普通浏览器里没有 acde:actions，registerActions 会安静地返回空数组。
  void registerActions();

  try {
    await reload();
  } catch (error) {
    // The backend did not answer (it failed to start, or it is still booting).
    // Say so on the page instead of falling back to the in-memory demo library.
    console.warn('[immich] backend unreachable', error);
    renderBackendDown(error);
  }
}

void boot().catch(bootError);

