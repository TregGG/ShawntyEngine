const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { jwtSecret, isProduction } = require('../config');

const ALGORITHM = 'HS256';
const SESSION_COOKIE = 'shawnty_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days
const API_KEY_PREFIX = 'shw_';

function hashApiKey(rawKey) {
    return crypto.createHash('sha256').update(String(rawKey || ''), 'utf8').digest('hex');
}

function generateApiKey() {
    const raw = `${API_KEY_PREFIX}${crypto.randomBytes(24).toString('hex')}`;
    return {
        raw,
        prefix: raw.slice(0, 12),
        hash: hashApiKey(raw),
    };
}

function verifyApiKey(rawKey) {
    if (typeof rawKey !== 'string' || !rawKey.startsWith(API_KEY_PREFIX) || rawKey.length < 20) {
        throw new Error('Invalid API key');
    }
    const row = db.prepare(`
        SELECT k.id AS key_id, u.id AS user_id, u.email AS email
        FROM api_keys k
        JOIN users u ON u.id = k.user_id
        WHERE k.key_hash = ?
    `).get(hashApiKey(rawKey));
    if (!row) throw new Error('API key not found or revoked');
    try {
        db.prepare('UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(row.key_id);
    } catch { /* non-fatal */ }
    return { id: row.user_id, email: row.email, authMethod: 'api_key', apiKeyId: row.key_id };
}

function signToken(user) {
    return jwt.sign({ id: user.id, email: user.email, v: user.token_version }, jwtSecret, { expiresIn: '30d', algorithm: ALGORITHM });
}

function verifyToken(token) {
    const claims = jwt.verify(token, jwtSecret, { algorithms: [ALGORITHM] });
    // A password reset bumps token_version, which revokes older tokens
    const user = db.prepare('SELECT token_version FROM users WHERE id = ?').get(claims.id);
    if (!user || user.token_version !== claims.v) throw new Error('Token revoked');
    return claims;
}

function parseCookie(cookieHeader, name) {
    if (!cookieHeader || typeof cookieHeader !== 'string') return null;
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        if (part.slice(0, idx).trim() === name) {
            return decodeURIComponent(part.slice(idx + 1).trim());
        }
    }
    return null;
}

function getSessionTokenFromHeader(cookieHeader) {
    return parseCookie(cookieHeader, SESSION_COOKIE) || parseCookie(cookieHeader, 'token');
}

function setSessionCookie(res, token) {
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
        path: '/',
        maxAge: SESSION_MAX_AGE_SEC * 1000,
    });
}

function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
        path: '/',
    });
}

function extractCredential(req) {
    const authHeader = req.headers['authorization'];
    const bearer = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const xKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : null;
    return bearer || xKey || getSessionTokenFromHeader(req.headers.cookie);
}

function authenticateToken(req, res, next) {
    const token = extractCredential(req);
    if (!token) return res.sendStatus(401);

    try {
        req.user = token.startsWith(API_KEY_PREFIX) ? verifyApiKey(token) : verifyToken(token);
    } catch {
        return res.sendStatus(403);
    }
    next();
}

function authenticateSessionOnly(req, res, next) {
    const authHeader = req.headers['authorization'];
    const bearer = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearer || getSessionTokenFromHeader(req.headers.cookie);
    if (!token) return res.sendStatus(401);
    if (token.startsWith(API_KEY_PREFIX)) {
        return res.status(403).json({ error: 'API keys cannot manage other API keys; sign in via Studio.' });
    }
    try {
        req.user = verifyToken(token);
    } catch {
        return res.sendStatus(403);
    }
    next();
}

module.exports = {
    authenticateToken,
    authenticateSessionOnly,
    signToken,
    verifyToken,
    verifyApiKey,
    generateApiKey,
    hashApiKey,
    setSessionCookie,
    clearSessionCookie,
    getSessionTokenFromHeader,
    SESSION_COOKIE,
    API_KEY_PREFIX,
};
