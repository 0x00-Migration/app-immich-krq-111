import { h } from './lib/dom.js';
import { api } from './api.js';
import { hydrate, state } from './state.js';
import { mountShell } from './shell.js';
import { registerActions } from './actions.js';
import { renderLogin, renderPublicAlbum, renderSetup } from './views/auth.js';

const root = document.querySelector('#app');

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

async function boot() {
  const params = new URLSearchParams(location.search);
  const share = params.get('share');
  if (share) {
    await renderPublicAlbum(root, share, params.get('code'));
    return;
  }

  // 总管（agent）能调的功能在 acde.config.jsonc 里声明，处理函数在这里登记。
  // 普通浏览器里没有 acde:actions，registerActions 会安静地返回空数组。
  void registerActions();

  try {
    await reload();
  } catch (error) {
    // No backend (a static preview of the package): fall back to the built-in
    // demo library so every page still renders. Reads are local, writes are
    // in-memory only, and the shell says so once.
    console.warn('[immich] backend unreachable, demo mode', error);
    state.mode = 'demo';
    state.ready = true;
    mount();
  }
}

void boot().catch(bootError);

