import { API_URL, getToken } from '../api';

async function request(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_URL}${path}`, { credentials: 'include', ...options, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch { /* ignore */ }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res;
}

export const editorApi = {
  getWorkspace: (projectId) => request(`/api/projects/${projectId}/workspace`),

  // Scenes
  getScene: (projectId, sceneName) =>
    request(`/api/projects/${projectId}/scenes/${encodeURIComponent(sceneName)}`),
  createScene: (projectId, name, scene) =>
    request(`/api/projects/${projectId}/scenes`, {
      method: 'POST',
      body: JSON.stringify({ name, scene }),
    }),
  saveScene: (projectId, sceneName, scene) =>
    request(`/api/projects/${projectId}/scenes/${encodeURIComponent(sceneName)}`, {
      method: 'PUT',
      body: JSON.stringify({ scene }),
    }),
  deleteScene: (projectId, sceneName) =>
    request(`/api/projects/${projectId}/scenes/${encodeURIComponent(sceneName)}`, {
      method: 'DELETE',
    }),

  // Settings & Join code
  getSettings: (projectId) => request(`/api/projects/${projectId}/settings`),
  saveSettings: (projectId, settings) =>
    request(`/api/projects/${projectId}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  regenerateJoinCode: (projectId) =>
    request(`/api/projects/${projectId}/join-code`, { method: 'POST' }),

  // Text assets (prefabs, scripts, objects, spritesheets, animations)
  listAssets: (projectId, type) => request(`/api/projects/${projectId}/${type}`),
  getAsset: (projectId, type, name) =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}`),
  createAsset: (projectId, type, body) =>
    request(`/api/projects/${projectId}/${type}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAsset: (projectId, type, name, body) =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteAsset: (projectId, type, name) =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),

  // Textures
  uploadTexture: (projectId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/api/projects/${projectId}/assets/upload`, {
      method: 'POST',
      body: fd,
    });
  },
  deleteTexture: (projectId, name) =>
    request(`/api/projects/${projectId}/textures/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),
  appendSpriteFrame: (projectId, sheetName, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/api/projects/${projectId}/spritesheets/${encodeURIComponent(sheetName)}/append`, {
      method: 'POST',
      body: fd,
    });
  },
  fetchTextureBlobUrl: async (projectId, textureName) => {
    const token = getToken();
    const res = await fetch(
      `${API_URL}/api/projects/${projectId}/textures/${encodeURIComponent(textureName)}/image?t=${Date.now()}`,
      { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },
};

export function parseSpritesheet(content, fallbackTexture = '') {
  const result = { texture: fallbackTexture, frames: [] };
  if (!content) return result;
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('texture:')) {
      result.texture = line.slice('texture:'.length).trim();
    } else if (line.includes(':') && line.includes('=')) {
      const [idxStr, rest] = line.split(':');
      const idx = parseInt(idxStr.trim(), 10);
      const f = { idx };
      for (const pair of rest.trim().split(/\s+/)) {
        const [k, v] = pair.split('=');
        if (k && v !== undefined) f[k] = parseInt(v, 10);
      }
      if (!Number.isNaN(idx)) result.frames.push(f);
    }
  }
  result.frames.sort((a, b) => a.idx - b.idx);
  return result;
}
