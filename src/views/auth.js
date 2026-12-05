import { h, icon, assetUrl } from '../lib/dom.js';
import { t } from '../i18n.js';
import { api } from '../api.js';
import { canPlayVideo, videoPlaceholder } from '../lib/media.js';

function field(label, input, hint) {
  // aria-label 的优先级高于 <label>，而 h() 在创建输入框时已经按 placeholder
  // 补了一个（「至少 8 位」）。这里无条件改回标签文字，否则密码框的名字是占位符。
  input.setAttribute('aria-label', label);
  return h('label', { class: 'auth-field' },
    h('span', { class: 'auth-label', text: label }),
    input,
    hint ? h('span', { class: 'auth-hint', text: hint }) : null,
  );
}

function shell(title, subtitle, form, foot) {
  return h('div', { class: 'auth-screen' },
    h('div', { class: 'auth-card' },
      h('div', { class: 'auth-brand' },
        h('div', { class: 'brand-mark' }),
        h('div', {}, h('div', { class: 'auth-app', text: t('app.name') }),
          h('div', { class: 'auth-version', text: t('app.upstream') })),
      ),
      h('h1', { class: 'auth-title', text: title }),
      h('p', { class: 'auth-subtitle', text: subtitle }),
      form,
      foot ? h('div', { class: 'auth-foot' }, foot) : null,
    ),
  );
}

/**
 * 核心功能 1：首次创建管理员。只在库里还没有用户时出现（后端 `/api/bootstrap`
 * 返回 setupRequired），提交后立即建立会话并预置演示图库。
 */
export function renderSetup(root, onDone) {
  const name = h('input', { class: 'auth-input', type: 'text', autocomplete: 'name', placeholder: t('auth.namePlaceholder') });
  const email = h('input', { class: 'auth-input', type: 'email', autocomplete: 'username', placeholder: t('auth.emailPlaceholder') });
  const password = h('input', { class: 'auth-input', type: 'password', autocomplete: 'new-password', placeholder: t('auth.passwordHint') });
  const confirm = h('input', { class: 'auth-input', type: 'password', autocomplete: 'new-password', placeholder: t('auth.confirm') });
  const error = h('div', { class: 'auth-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary auth-submit', type: 'submit' }, h('span', { text: t('auth.createAdmin') }));

  const form = h('form', {
    class: 'auth-form',
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = '';

      if (!name.value.trim()) return (error.textContent = t('auth.needName'));
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) return (error.textContent = t('auth.badEmail'));
      if (password.value.length < 8) return (error.textContent = t('auth.short'));
      if (password.value !== confirm.value) return (error.textContent = t('auth.mismatch'));

      submit.disabled = true;
      submit.querySelector('span').textContent = t('auth.creating');
      try {
        await api.setup({
          name: name.value.trim(),
          email: email.value.trim(),
          password: password.value,
        });
        onDone({ seeded: true });
      } catch (failure) {
        error.textContent = t('auth.failed', { message: failure.message });
        submit.disabled = false;
        submit.querySelector('span').textContent = t('auth.createAdmin');
      }
    },
  },
    field(t('auth.name'), name),
    field(t('auth.email'), email),
    field(t('auth.password'), password, t('auth.passwordHint')),
    field(t('auth.confirm'), confirm),
    error,
    submit,
  );

  root.textContent = '';
  root.append(shell(t('auth.setupTitle'), t('auth.setupSubtitle'), form));
  name.focus();
}

export function renderLogin(root, onDone, options = {}) {
  const email = h('input', { class: 'auth-input', type: 'email', autocomplete: 'username', placeholder: t('auth.emailPlaceholder') });
  const password = h('input', { class: 'auth-input', type: 'password', autocomplete: 'current-password', placeholder: t('auth.password') });
  const error = h('div', { class: 'auth-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary auth-submit', type: 'submit' }, h('span', { text: t('auth.signIn') }));

  const form = h('form', {
    class: 'auth-form',
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      submit.querySelector('span').textContent = t('auth.signingIn');
      try {
        await api.login({ email: email.value.trim(), password: password.value });
        onDone();
      } catch (failure) {
        error.textContent = t('auth.failed', { message: failure.message });
        submit.disabled = false;
        submit.querySelector('span').textContent = t('auth.signIn');
      }
    },
  },
    field(t('auth.email'), email),
    field(t('auth.password'), password),
    error,
    submit,
  );

  const foot = options.showSetup
    ? h('button', {
      class: 'link-btn',
      type: 'button',
      onclick: () => renderSetup(root, () => onDone()),
    }, h('span', { text: t('auth.firstRun') }))
    : null;

  root.textContent = '';
  root.append(shell(t('auth.loginTitle'), t('auth.loginSubtitle'), form, foot));
  email.focus();
}

/**
 * Public album page. Two ways in:
 * - `?share=<slug>`（真地址，外部浏览器用）
 * - `#/public/<slug>`（应用内预览；Dopame 窗口没有地址栏，只能这样打开）
 * 传了 onBack 就是应用内模式：访问码提交后原地重绘，并给一个「返回」。
 */
export async function renderPublicAlbum(root, slug, code, options = {}) {
  const { onBack } = options;
  const card = h('div', { class: 'auth-card share-card' });
  const screen = h('div', { class: 'auth-screen share-screen' }, card);
  root.textContent = '';
  root.append(screen);

  card.append(h('div', { class: 'auth-brand' },
    h('div', { class: 'brand-mark' }),
    h('div', {}, h('div', { class: 'auth-app', text: t('app.name') }),
      h('div', { class: 'auth-version', text: t('share.publicTitle') })),
  ));

  if (onBack) {
    card.append(h('button', {
      class: 'btn btn-ghost share-back', onclick: () => onBack(),
    }, icon('arrow-left'), h('span', { text: t('common.back') })));
  }

  let payload;
  try {
    payload = await api.publicAlbum(slug, code);
  } catch (failure) {
    const message = failure.code === 'expired' ? t('share.expired') : failure.message;
    card.append(h('h1', { class: 'auth-title', text: t('share.publicTitle') }),
      h('p', { class: 'auth-subtitle', text: message }),
      h('div', { class: 'auth-error', role: 'alert', text: message }));
    return;
  }

  if (payload.requiresCode) {
    const input = h('input', { class: 'auth-input', type: 'password', placeholder: t('share.codePlaceholder') });
    card.append(
      h('h1', { class: 'auth-title', text: payload.name || t('share.publicTitle') }),
      h('p', { class: 'auth-subtitle', text: t('share.codeNeeded') }),
      h('form', {
        class: 'auth-form',
        onsubmit: (event) => {
          event.preventDefault();
          const entered = input.value.trim();
          if (onBack) {
            void renderPublicAlbum(root, slug, entered, options);
            return;
          }
          const next = new URL(location.href);
          next.searchParams.set('code', entered);
          location.href = next.toString();
        },
      }, input, h('button', { class: 'btn btn-primary auth-submit', type: 'submit' }, h('span', { text: t('share.open') }))),
    );
    input.focus();
    return;
  }

  card.classList.add('wide');
  const grid = h('div', { class: 'public-grid' });
  const decodable = canPlayVideo();
  let unplayableVideos = 0;
  for (const asset of payload.assets) {
    // Uploaded assets stream from disk; demo assets are painted from the seed,
    // same as in the library, so a public link works for both. A video only
    // gets a <video> element when this runtime can actually decode it —
    // otherwise it would be a broken player with no explanation.
    const playable = asset.isVideo && asset.originalUrl && decodable;
    let media;
    if (playable) {
      media = h('video', {
        class: 'public-media',
        src: asset.originalUrl,
        poster: asset.posterUrl || undefined,
        controls: true,
        preload: 'metadata',
      });
    } else if (asset.isVideo && !asset.posterUrl && !asset.thumbUrl) {
      unplayableVideos += 1;
      media = videoPlaceholder({ label: asset.fileName || '' });
    } else {
      media = h('img', {
        class: 'public-media',
        src: assetUrl({ ...asset, customUrl: asset.originalUrl || asset.posterUrl || asset.thumbUrl || undefined }, 640),
        alt: asset.fileName || '',
        loading: 'lazy',
      });
    }
    grid.append(h('div', { class: 'public-tile' }, media));
  }
  if (unplayableVideos) {
    grid.after(h('p', { class: 'share-hint', role: 'status', text: t('viewer.noVideo') }));
  }

  const subtitle = [t('share.by', { name: payload.album.ownerName })];
  if (payload.album.description) subtitle.push(payload.album.description);
  subtitle.push(t('common.items', { n: payload.assets.length }));

  card.append(
    h('h1', { class: 'auth-title', text: payload.album.name }),
    h('p', { class: 'auth-subtitle', text: subtitle.join(' · ') }),
    grid,
  );
  if (!payload.assets.length) {
    card.append(h('p', { class: 'auth-subtitle', text: t('common.items', { n: 0 }) }));
  }
}

export { icon };
