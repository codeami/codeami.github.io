// Cloudflare Worker: saves a waitlist sign-up into the D1 table online_clients.
// Stores only the columns in ../schema.sql. It never reads, logs or stores the visitor's IP address,
// sets no cookie, and keeps no raw user agent. Country and city come from request.cf.

const MAX_BODY = 4096;
const RATE_LIMIT = 30; // new sign-ups allowed per window, across all visitors (no per-visitor key, so no IP)
const RATE_WINDOW_MS = 60_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\p{Cc}/gu, ' ').trim().slice(0, max);
  return s || null;
};

// Keep only origin + path: query strings and fragments can carry tracking ids.
const cleanUrl = (v) => {
  if (typeof v !== 'string' || !v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return (u.origin + u.pathname).slice(0, 300);
  } catch {
    return null;
  }
};

export function readUserAgent(ua = '') {
  const device = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? 'tablet'
    : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'mobile' : 'desktop';
  const os = /Windows/i.test(ua) ? 'Windows'
    : /Android/i.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
    : /CrOS/i.test(ua) ? 'ChromeOS'
    : /Mac OS X|Macintosh/i.test(ua) ? 'macOS'
    : /Linux/i.test(ua) ? 'Linux' : 'Other';
  const browser = /Edg(e|A|iOS)?\//i.test(ua) ? 'Edge'
    : /OPR\/|Opera/i.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//i.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//i.test(ua) ? 'Chrome'
    : /Safari\//i.test(ua) ? 'Safari' : 'Other';
  return { device, os, browser };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origin || !env.ALLOWED_ORIGIN.split(',').includes(origin)) return reply(403, { error: 'origin not allowed' });
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'POST') return reply(405, { error: 'POST only' }, cors);

    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, { error: 'too large' }, cors);
    let body;
    try { body = JSON.parse(raw); } catch { return reply(400, { error: 'bad json' }, cors); }
    if (!body || typeof body !== 'object') return reply(400, { error: 'bad json' }, cors);

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !EMAIL.test(email)) return reply(400, { error: 'bad email' }, cors);

    const now = Date.now();
    const since = new Date(now - RATE_WINDOW_MS).toISOString().slice(0, 19) + 'Z';
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM online_clients WHERE created_at >= ?').bind(since).first('n');
    if (recent >= RATE_LIMIT) return reply(429, { error: 'slow down' }, { ...cors, 'Retry-After': '60' });

    const ua = readUserAgent(request.headers.get('User-Agent') || '');
    const cf = request.cf || {};
    const screen = typeof body.screen_size === 'string' && /^\d{2,5}x\d{2,5}$/.test(body.screen_size) ? body.screen_size : null;
    // OR IGNORE: a repeat email keeps its first row and its first created_at.
    await env.DB.prepare(
      `INSERT OR IGNORE INTO online_clients
       (email, use_for, country, city, device_type, os, browser, screen_size, language, time_zone, referrer, page_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      email, text(body.use_for, 300), text(cf.country, 8), text(cf.city, 100), ua.device, ua.os, ua.browser, screen,
      text(body.language, 35), text(body.time_zone, 64), cleanUrl(body.referrer), cleanUrl(body.page_url),
      new Date(now).toISOString().slice(0, 19) + 'Z',
    ).run();

    return reply(200, { ok: true }, cors);
  },
};

function reply(status, data, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}
