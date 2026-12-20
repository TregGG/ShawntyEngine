const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateSessionOnly, generateApiKey } = require('../middleware/auth');

const MAX_KEYS_PER_USER = 10;

router.use(authenticateSessionOnly);

router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT id, name, key_prefix, created_at, last_used_at
      FROM api_keys
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
    `).all(req.user.id);
    res.json(rows.map((r) => ({
      id: r.id,
      name: r.name,
      keyPrefix: r.key_prefix,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
    })));
  } catch (err) {
    console.error('List API keys failed:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/', (req, res) => {
  const rawName = String((req.body || {}).name || '').trim().slice(0, 60);
  const name = rawName || 'AI Agent Key';
  try {
    const count = db.prepare('SELECT COUNT(*) AS c FROM api_keys WHERE user_id = ?').get(req.user.id).c;
    if (count >= MAX_KEYS_PER_USER) {
      return res.status(400).json({ error: `Maximum of ${MAX_KEYS_PER_USER} active API keys per account. Revoke an unused key first.` });
    }
    const { raw, prefix, hash } = generateApiKey();
    const info = db.prepare(
      'INSERT INTO api_keys (user_id, name, key_prefix, key_hash) VALUES (?, ?, ?, ?)'
    ).run(req.user.id, name, prefix, hash);
    const created = db.prepare('SELECT id, name, key_prefix, created_at FROM api_keys WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({
      id: created.id,
      name: created.name,
      key: raw, // Plaintext returned ONLY once on creation
      keyPrefix: created.key_prefix,
      createdAt: created.created_at,
    });
  } catch (err) {
    console.error('Create API key failed:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', (req, res) => {
  const keyId = Number(req.params.id);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return res.status(400).json({ error: 'Invalid key id' });
  }
  try {
    const info = db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(keyId, req.user.id);
    if (info.changes === 0) return res.status(404).json({ error: 'API key not found' });
    res.json({ status: 'ok', id: keyId });
  } catch (err) {
    console.error('Delete API key failed:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
