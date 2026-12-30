// HTTP, Cookie, CORS, and Validation helpers

export function isDevMode(env) {
  return String(env.DEV_MODE || 'false').toLowerCase() === 'true';
}

export function getAppUrl(env, request) {
  if (env.APP_URL && !env.APP_URL.includes('localhost')) return env.APP_URL.replace(/\/+$/, '');
  if (request) {
    try {
      const u = new URL(request.url);
      return `${u.protocol}//${u.host}`;
    } catch {
      // ignore
    }
  }
  return (env.APP_URL || 'http://localhost:8787').replace(/\/+$/, '');
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function redirect(location, status = 302, extraHeaders = {}) {
  return new Response(null, {
    status,
    headers: { Location: location, ...extraHeaders },
  });
}

export function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-LeadComet-Key',
    'Access-Control-Max-Age': '86400',
  };
}

export function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function buildCookie(name, value, { maxAge = 60 * 60 * 24 * 30, secure = false, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAge}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export async function readBody(request) {
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    return await request.json();
  }
  if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
    const fd = await request.formData();
    const obj = {};
    for (const [k, v] of fd.entries()) obj[k] = typeof v === 'string' ? v : '';
    return obj;
  }
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export function parseNumberList(raw, fallback, { min = 0.25, max = 365, maxItems = 6 } = {}) {
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      arr = raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (!Array.isArray(arr)) return fallback;
  const cleaned = [...new Set(
    arr
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n >= min && n <= max)
      .map((n) => Math.round(n * 100) / 100)
  )].sort((a, b) => a - b).slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'client';
}

export function formatCurrency(amount) {
  if (amount === null || amount === undefined || amount === '' || Number.isNaN(Number(amount))) return '';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(amount));
}

export function sqliteNowPlusMinutes(minutes) {
  const d = new Date(Date.now() + minutes * 60 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

export function sqliteNowPlusHours(hours) {
  return sqliteNowPlusMinutes(hours * 60);
}

export function sqliteNowPlusDays(days) {
  return sqliteNowPlusHours(days * 24);
}
