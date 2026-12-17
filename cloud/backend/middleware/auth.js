const jwt = require('jsonwebtoken');
const db = require('../db');
const { jwtSecret, isProduction } = require('../config');

const ALGORITHM = 'HS256';
const SESSION_COOKIE = 'shawnty_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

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

function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const bearer = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearer || getSessionTokenFromHeader(req.headers.cookie);
    if (!token) return res.sendStatus(401);

    try {
        req.user = verifyToken(token);
    } catch {
        return res.sendStatus(403);
    }
    next();
}

module.exports = {
    authenticateToken,
    signToken,
    verifyToken,
    setSessionCookie,
    clearSessionCookie,
    getSessionTokenFromHeader,
    SESSION_COOKIE,
};
