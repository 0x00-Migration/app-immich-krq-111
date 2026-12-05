/**
 * Thin client for the bundled backend. Every call is same-origin (the runtime
 * serves the page and the backend behind the same socket), so the session
 * cookie travels automatically and no base URL has to be configured.
 */

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...(options.headers || {}),
    },
    body:
      options.body instanceof FormData || typeof options.body === 'string'
        ? options.body
        : options.body
          ? JSON.stringify(options.body)
          : undefined,
  });

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }

  if (!response.ok) {
    const error = new Error(payload?.error?.message || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = payload?.error?.code || 'http_error';
    throw error;
  }

  return payload;
}

const json = (body) => ({ body });

export const api = {
  bootstrap: () => request('/api/bootstrap'),
  setup: (body) => request('/api/auth/setup', { method: 'POST', ...json(body) }),
  login: (body) => request('/api/auth/login', { method: 'POST', ...json(body) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),

  assets: (params = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    }
    return request(`/api/assets?${query}`);
  },
  patchAsset: (id, patch) => request(`/api/assets/${id}`, { method: 'PATCH', ...json(patch) }),
  trashAssets: (ids) => request('/api/assets/trash', { method: 'POST', ...json({ ids }) }),
  restoreAssets: (ids) => request('/api/assets/restore', { method: 'POST', ...json({ ids }) }),
  deleteAssets: (ids) => request('/api/assets/delete', { method: 'POST', ...json({ ids }) }),
  emptyTrash: () => request('/api/trash/empty', { method: 'POST' }),

  upload: (form) => request('/api/assets', { method: 'POST', body: form }),

  albums: () => request('/api/albums'),
  album: (id) => request(`/api/albums/${id}`),
  createAlbum: (body) => request('/api/albums', { method: 'POST', ...json(body) }),
  patchAlbum: (id, body) => request(`/api/albums/${id}`, { method: 'PATCH', ...json(body) }),
  deleteAlbum: (id) => request(`/api/albums/${id}`, { method: 'DELETE' }),
  addToAlbum: (id, assetIds) => request(`/api/albums/${id}/assets`, { method: 'POST', ...json({ assetIds }) }),
  removeFromAlbum: (id, assetIds) => request(`/api/albums/${id}/assets`, { method: 'DELETE', ...json({ assetIds }) }),
  shareAlbum: (id, userId, role = 'viewer') => request(`/api/albums/${id}/share`, { method: 'POST', ...json({ userId, role }) }),
  unshareAlbum: (id, userId) => request(`/api/albums/${id}/share?userId=${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  createShareLink: (id, body = {}) => request(`/api/albums/${id}/share-link`, { method: 'POST', ...json(body) }),
  deleteShareLink: (id) => request(`/api/albums/${id}/share-link`, { method: 'DELETE' }),
  publicAlbum: (slug, code) => request(`/api/public/album/${slug}${code ? `?code=${encodeURIComponent(code)}` : ''}`),

  users: () => request('/api/users'),
  createUser: (body) => request('/api/users', { method: 'POST', ...json(body) }),

  people: () => request('/api/people'),
  patchPerson: (id, body, action) =>
    request(`/api/people/${id}${action ? `/${action}` : ''}`, { method: 'PATCH', ...json(body) }),

  tags: () => request('/api/tags'),
  stats: () => request('/api/stats'),
  settings: () => request('/api/settings'),
  setSettings: (patch) => request('/api/settings', { method: 'PATCH', ...json(patch) }),
  migrationStatus: () => request('/api/migration/status'),
  importJobs: (limit = 30) => request(`/api/import/jobs?limit=${limit}`),
};
