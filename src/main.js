import './state.js';
import { mountShell } from './shell.js';
import { h } from './lib/dom.js';

const root = document.querySelector('#app');

try {
  mountShell(root);
} catch (error) {
  console.error(error);
  root.textContent = '';
  root.append(h('div', { class: 'boot' },
    h('div', { class: 'boot-mark' }),
    h('span', { text: `Failed to start: ${error?.message || error}` }),
  ));
}
