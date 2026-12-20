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
    let data = null;
    try {
      data = await res.json();
      if (data?.error) message = data.error;
    } catch { /* ignore */ }
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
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
  renameScene: (projectId, sceneName, newName) =>
    request(`/api/projects/${projectId}/scenes/${encodeURIComponent(sceneName)}/rename`, {
      method: 'POST',
      body: JSON.stringify({ newName }),
    }),
  duplicateScene: (projectId, sceneName, newName = '') =>
    request(`/api/projects/${projectId}/scenes/${encodeURIComponent(sceneName)}/duplicate`, {
      method: 'POST',
      body: JSON.stringify(newName ? { newName } : {}),
    }),

  // Game server controls, moderation & .spack backup
  getServerStatus: (projectId) => request(`/api/projects/${projectId}/server/status`),
  startServer: (projectId) => request(`/api/projects/${projectId}/server/start`, { method: 'POST' }),
  stopServer: (projectId) => request(`/api/projects/${projectId}/server/stop`, { method: 'POST' }),
  restartServer: (projectId) => request(`/api/projects/${projectId}/server/restart`, { method: 'POST' }),
  getServerClients: (projectId) => request(`/api/projects/${projectId}/server/clients`),
  kickClient: (projectId, peerId) =>
    request(`/api/projects/${projectId}/server/kick`, {
      method: 'POST',
      body: JSON.stringify({ peerId }),
    }),
  banClient: (projectId, { peerId, ip, playerName, reason }) =>
    request(`/api/projects/${projectId}/server/ban`, {
      method: 'POST',
      body: JSON.stringify({ peerId, ip, playerName, reason }),
    }),
  unbanClient: (projectId, banId) =>
    request(`/api/projects/${projectId}/server/bans/${encodeURIComponent(banId)}`, {
      method: 'DELETE',
    }),

  // Collaborators & Invite Links
  getCollaborators: (projectId) => request(`/api/projects/${projectId}/collaborators`),
  inviteCollaborator: (projectId, { email, role = 'editor' }) =>
    request(`/api/projects/${projectId}/collaborators`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  updateCollaborator: (projectId, collabId, patch) =>
    request(`/api/projects/${projectId}/collaborators/${encodeURIComponent(collabId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeCollaborator: (projectId, collabId) =>
    request(`/api/projects/${projectId}/collaborators/${encodeURIComponent(collabId)}`, {
      method: 'DELETE',
    }),
  createInviteLink: (projectId, { role = 'editor', requireApproval = true }) =>
    request(`/api/projects/${projectId}/invites`, {
      method: 'POST',
      body: JSON.stringify({ role, requireApproval }),
    }),
  revokeInviteLink: (projectId, inviteId) =>
    request(`/api/projects/${projectId}/invites/${encodeURIComponent(inviteId)}`, {
      method: 'DELETE',
    }),
  inspectInvite: (token) => request(`/api/projects/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token) => request(`/api/projects/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),
  downloadBackup: async (projectId, fallbackName = 'project') => {
    const token = getToken();
    const res = await fetch(`${API_URL}/api/projects/${projectId}/backup`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Backup download failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${String(fallbackName).replace(/[^a-zA-Z0-9_-]/g, '_') || 'project'}.spack`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  // Shareable .spack package export / inspect / import
  exportPackage: async (projectId, payload, fallbackName = 'package') => {
    const token = getToken();
    const res = await fetch(`${API_URL}/api/projects/${projectId}/packages/export`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload || {}),
    });
    if (!res.ok) {
      let msg = `Package export failed (${res.status})`;
      try {
        const d = await res.json();
        if (d?.error) msg = d.error;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const rawName = payload?.name || fallbackName || 'package';
    a.download = `${String(rawName).replace(/[^a-zA-Z0-9_-]/g, '_') || 'package'}.spack`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  inspectPackage: (projectId, file) => {
    const fd = new FormData();
    fd.append('package', file);
    return request(`/api/projects/${projectId}/packages/inspect`, {
      method: 'POST',
      body: fd,
    });
  },
  importPackage: (projectId, file, selection) => {
    const fd = new FormData();
    fd.append('package', file);
    if (selection) fd.append('selection', JSON.stringify(selection));
    return request(`/api/projects/${projectId}/packages/import`, {
      method: 'POST',
      body: fd,
    });
  },
  inspectStandalonePackage: (file) => {
    const fd = new FormData();
    fd.append('package', file);
    return request('/api/projects/inspect-package', {
      method: 'POST',
      body: fd,
    });
  },
  importProjectFromPackage: (file, name = '', selection = null) => {
    const fd = new FormData();
    fd.append('package', file);
    if (name.trim()) fd.append('name', name.trim());
    if (selection) fd.append('selection', JSON.stringify(selection));
    return request('/api/projects/import-package', {
      method: 'POST',
      body: fd,
    });
  },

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
  renameAsset: (projectId, type, name, newName) =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}/rename`, {
      method: 'POST',
      body: JSON.stringify({ newName }),
    }),
  duplicateAsset: (projectId, type, name, newName = '') =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}/duplicate`, {
      method: 'POST',
      body: JSON.stringify(newName ? { newName } : {}),
    }),
  getAssetReferences: (projectId, type, name) =>
    request(`/api/projects/${projectId}/${type}/${encodeURIComponent(name)}/references`),
  checkScript: (projectId, content) =>
    request(`/api/projects/${projectId}/scripts/check`, {
      method: 'POST',
      body: JSON.stringify({ content }),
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
  savePixelSprite: (projectId, { file, name, frameWidth, frameHeight, frameCount, fps = 8, clipName = 'idle', overwrite = false }) => {
    const fd = new FormData();
    fd.append('file', file, `${name}.png`);
    fd.append('name', name);
    fd.append('frameWidth', String(frameWidth));
    fd.append('frameHeight', String(frameHeight));
    fd.append('frameCount', String(frameCount));
    fd.append('fps', String(fps));
    fd.append('clipName', clipName);
    fd.append('overwrite', overwrite ? 'true' : 'false');
    return request(`/api/projects/${projectId}/sprites/pixel-save`, {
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

  // Personal API Keys for MCP / AI Agents
  listApiKeys: () => request('/api/keys'),
  createApiKey: (name) =>
    request('/api/keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeApiKey: (id) =>
    request(`/api/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Audio (.wav, .mp3, .flac)
  uploadAudio: (projectId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/api/projects/${projectId}/audio/upload`, {
      method: 'POST',
      body: fd,
    });
  },
  deleteAudio: (projectId, name) =>
    request(`/api/projects/${projectId}/audio/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),
  fetchAudioBlobUrl: async (projectId, audioName) => {
    const token = getToken();
    const res = await fetch(
      `${API_URL}/api/projects/${projectId}/audio/${encodeURIComponent(audioName)}/file?t=${Date.now()}`,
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
