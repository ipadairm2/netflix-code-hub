import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './env.js';
import { filterActiveItems } from './parser.js';

loadEnvFile();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const PORT = Number(process.env.PORT || 4060);
const HOST = process.env.HOST || '0.0.0.0';
const ACCESS_PIN = (process.env.ACCESS_PIN || '2468').trim();
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const APPS_SCRIPT_URL = (process.env.APPS_SCRIPT_URL || '').trim();
const APPS_SCRIPT_SECRET = (process.env.APPS_SCRIPT_SECRET || '').trim();
const DEMO_MODE =
  String(process.env.DEMO_MODE || '').toLowerCase() === 'true' || !APPS_SCRIPT_URL;
const CACHE_TTL_MS = Math.max(2, Number(process.env.CACHE_TTL_SECONDS || 5)) * 1000;
const SITE_TITLE = (process.env.SITE_TITLE || 'Netflix Family Hub').trim();
const COOKIE_SECURE_MODE = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();

function isSecureRequest(req) {
  if (COOKIE_SECURE_MODE === 'true') return true;
  if (COOKIE_SECURE_MODE === 'false') return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

const SESSION_COOKIE_NAME = 'nf_hub_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const loginAttempts = new Map();
let upstreamCache = {
  fetchedAt: 0,
  payload: null
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function hashText(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function safeEqual(a, b) {
  return crypto.timingSafeEqual(hashText(a), hashText(b));
}

function createSessionToken(expiresAtMs) {
  const payload = Buffer.from(JSON.stringify({ exp: expiresAtMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return false;
  }
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  if (!safeEqual(sig, expectedSig)) {
    return false;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(decoded.exp) && Date.now() < decoded.exp;
  } catch {
    return false;
  }
}

function parseCookies(headerValue = '') {
  const cookies = {};
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

function isAuthenticated(req) {
  if (!ACCESS_PIN) {
    return true;
  }
  const cookies = parseCookies(req.headers.cookie || '');
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogins(ip) {
  loginAttempts.delete(ip);
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function buildDemoPayload() {
  const now = Date.now();
  const receivedSignIn = now - 2 * 60 * 1000 - 18 * 1000; // 2m 18s ago
  const receivedTemp = now - 6 * 60 * 1000 - 45 * 1000; // 6m 45s ago

  return {
    ok: true,
    demo: true,
    checkedAt: new Date(now).toISOString(),
    activeItems: [
      {
        id: 'demo-signin-0675',
        type: 'sign_in_code',
        subject: 'Netflix: Mã đăng nhập của bạn',
        code: '0675',
        actionUrl: null,
        receivedAt: new Date(receivedSignIn).toISOString(),
        expiresAt: new Date(receivedSignIn + 15 * 60 * 1000).toISOString(),
        expiresInMinutes: 15,
        language: 'vi'
      },
      {
        id: 'demo-temp-access',
        type: 'temp_access',
        subject: 'Your Netflix temporary access code',
        code: null,
        actionUrl: 'https://www.netflix.com/account/travel/verify?nftoken=demo-preview-token',
        receivedAt: new Date(receivedTemp).toISOString(),
        expiresAt: new Date(receivedTemp + 15 * 60 * 1000).toISOString(),
        expiresInMinutes: 15,
        language: 'en'
      }
    ],
    lastExpiredAt: new Date(now - 38 * 60 * 1000).toISOString(),
    lastExpiredType: 'sign_in_code'
  };
}

async function fetchFromAppsScript(forceRefresh = false) {
  if (DEMO_MODE) {
    return buildDemoPayload();
  }

  const now = Date.now();
  const minForceIntervalMs = 2000;
  const cacheAge = now - upstreamCache.fetchedAt;

  if (
    upstreamCache.payload &&
    ((!forceRefresh && cacheAge < CACHE_TTL_MS) ||
      (forceRefresh && cacheAge < minForceIntervalMs))
  ) {
    const filtered = filterActiveItems(upstreamCache.payload.activeItems, now);
    return {
      ...upstreamCache.payload,
      cached: true,
      activeItems: filtered.activeItems,
      lastExpiredAt: filtered.lastExpiredAt || upstreamCache.payload.lastExpiredAt || null,
      lastExpiredType: filtered.lastExpiredType || upstreamCache.payload.lastExpiredType || null
    };
  }

  const targetUrl = new URL(APPS_SCRIPT_URL);
  targetUrl.searchParams.set('token', APPS_SCRIPT_SECRET);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'application/json'
      }
    });

    const text = await response.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        `Apps Script returned non-JSON (HTTP ${response.status}). Check that Web App access is set to "Anyone".`
      );
    }

    if (!response.ok || !parsed.ok) {
      throw new Error(parsed.error || `Apps Script error (HTTP ${response.status})`);
    }

    const filtered = filterActiveItems(parsed.activeItems || [], Date.now());
    const cleanPayload = {
      ok: true,
      demo: false,
      cached: false,
      checkedAt: parsed.checkedAt || new Date().toISOString(),
      activeItems: filtered.activeItems,
      lastExpiredAt: filtered.lastExpiredAt || parsed.lastExpiredAt || null,
      lastExpiredType: filtered.lastExpiredType || parsed.lastExpiredType || null
    };

    upstreamCache = {
      fetchedAt: Date.now(),
      payload: cleanPayload
    };

    return cleanPayload;
  } finally {
    clearTimeout(timeout);
  }
}

function serveStaticFile(reqPath, res) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const safePath = path.normalize(normalized).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, `.${safePath.startsWith(path.sep) ? safePath : path.sep + safePath}`);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    setSecurityHeaders(res);
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      setSecurityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const isFontOrIcon = ext === '.woff2' || ext === '.svg' || ext === '.png' || ext === '.ico';
    setSecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': isFontOrIcon ? 'public, max-age=604800' : 'no-cache',
      ...(isFontOrIcon ? {} : { 'CDN-Cache-Control': 'no-store' })
    });
    res.end(content);
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        mode: DEMO_MODE ? 'demo' : 'live',
        uptimeSec: Math.round(process.uptime())
      });
    }

    if (pathname === '/api/config' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        siteTitle: SITE_TITLE,
        demoMode: DEMO_MODE,
        pinRequired: Boolean(ACCESS_PIN),
        authenticated: isAuthenticated(req)
      });
    }

    if (pathname === '/api/login' && req.method === 'POST') {
      const ip = getClientIp(req);
      const limit = checkRateLimit(ip);
      if (!limit.allowed) {
        return sendJson(res, 429, {
          ok: false,
          error: `Too many attempts. Try again in ${limit.retryAfterSec}s.`
        });
      }

      try {
        const body = await readJsonBody(req);
        const pin = String(body.pin || '').trim();
        const remember = body.remember !== false;

        if (!ACCESS_PIN || safeEqual(pin, ACCESS_PIN)) {
          clearFailedLogins(ip);
          const expiresAt = Date.now() + SESSION_TTL_MS;
          const token = createSessionToken(expiresAt);
          const cookieParts = [
            `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
            'Path=/',
            'HttpOnly',
            'SameSite=Lax'
          ];
          if (remember) {
            cookieParts.push(`Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
          }
          if (isSecureRequest(req)) {
            cookieParts.push('Secure');
          }

          return sendJson(
            res,
            200,
            { ok: true, authenticated: true },
            { 'Set-Cookie': cookieParts.join('; ') }
          );
        }

        recordFailedLogin(ip);
        return sendJson(res, 401, { ok: false, error: 'Incorrect PIN.' });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      const clearCookie = [
        `${SESSION_COOKIE_NAME}=`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        'Max-Age=0'
      ].join('; ');
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
    }

    if (pathname === '/api/codes' && req.method === 'GET') {
      if (!isAuthenticated(req)) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
      }

      const forceRefresh = url.searchParams.get('force') === '1';
      try {
        const payload = await fetchFromAppsScript(forceRefresh);
        return sendJson(res, 200, payload);
      } catch (err) {
        return sendJson(res, 500, {
          ok: false,
          error: err.message || 'Failed to fetch codes from Google Apps Script.'
        });
      }
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStaticFile(pathname, res);
    }

    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    const modeLabel = DEMO_MODE ? 'DEMO MODE (set APPS_SCRIPT_URL in .env for live Gmail)' : 'LIVE GMAIL MODE';
    console.log(`[netflix-code-hub] Listening on http://${HOST}:${PORT} — ${modeLabel}`);
  });
}
