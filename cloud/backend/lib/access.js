const db = require('../db');

const ROLE_RANK = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

function normalizeRole(role, fallback = 'editor') {
  return role === 'viewer' || role === 'editor' ? role : fallback;
}

function hasMinRole(actualRole, minRole) {
  return (ROLE_RANK[actualRole] || 0) >= (ROLE_RANK[minRole] || 99);
}

// Returns { project, role: 'owner' | 'editor' | 'viewer' } or null.
// Only approved ('active') collaborators are granted access.
function getProjectAccess(projectId, userId) {
  if (!projectId || !userId) return null;
  const project = db
    .prepare('SELECT id, name, owner_id, server_token, join_code, scene_data, settings, created_at FROM projects WHERE id = ?')
    .get(projectId);
  if (!project) return null;
  if (project.owner_id === userId) {
    return { project, role: 'owner' };
  }
  const collab = db
    .prepare("SELECT role FROM project_collaborators WHERE project_id = ? AND user_id = ? AND status = 'active'")
    .get(projectId, userId);
  if (!collab) return null;
  return { project, role: normalizeRole(collab.role, 'viewer') };
}

function requireProjectRole(projectId, userId, minRole = 'viewer') {
  const access = getProjectAccess(projectId, userId);
  if (!access || !hasMinRole(access.role, minRole)) return null;
  return access;
}

module.exports = {
  ROLE_RANK,
  normalizeRole,
  hasMinRole,
  getProjectAccess,
  requireProjectRole,
};
