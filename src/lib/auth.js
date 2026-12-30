// Authentication helpers: passwordless magic links + HttpOnly session cookies

import { randomToken, sha256Hex } from './crypto.js';
import { buildCookie, parseCookies, sqliteNowPlusMinutes, sqliteNowPlusDays, getAppUrl, isDevMode } from './http.js';
import { sendNotification } from '../providers/index.js';
import { renderEmailShell } from './templates.js';

export const SESSION_COOKIE = 'lc_session';

export async function getSessionUser(request, env) {
  const cookies = parseCookies(request);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at,
            u.id, u.email, u.name, u.role, u.client_id,
            c.business_name, c.slug AS client_slug, c.status AS client_status
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN clients c ON c.id = u.client_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')
     LIMIT 1`
  ).bind(tokenHash).first();

  return row || null;
}

export async function createSessionCookie(userId, request, env) {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = sqliteNowPlusDays(30);

  await env.DB.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)`
  ).bind(userId, tokenHash, expiresAt).run();

  const isHttps = request.url.startsWith('https://');
  return buildCookie(SESSION_COOKIE, rawToken, {
    maxAge: 60 * 60 * 24 * 30,
    httpOnly: true,
    secure: isHttps && !isDevMode(env),
    sameSite: 'Lax',
  });
}

export async function clearSession(request, env) {
  const cookies = parseCookies(request);
  const rawToken = cookies[SESSION_COOKIE];
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run();
  }
  const isHttps = request.url.startsWith('https://');
  return buildCookie(SESSION_COOKIE, '', { maxAge: 0, httpOnly: true, secure: isHttps && !isDevMode(env) });
}

export async function issueMagicLink(user, request, env) {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = sqliteNowPlusMinutes(30);

  await env.DB.prepare(
    `INSERT INTO magic_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`
  ).bind(user.id, tokenHash, expiresAt).run();

  const appUrl = getAppUrl(env, request);
  const loginUrl = `${appUrl}/auth/verify?token=${encodeURIComponent(rawToken)}`;

  const bodyText = `Hi ${user.name},\n\nClick this link to sign in to LeadComet (expires in 30 minutes):\n${loginUrl}\n\nIf you didn't request this, you can safely ignore this email.`;
  const bodyHtml = renderEmailShell({
    title: 'Your LeadComet sign-in link',
    preheader: 'Tap to securely open your LeadComet dashboard.',
    introHtml: `<p style="margin:0 0 12px;">Hi <strong>${escapeHtml(user.name)}</strong>,</p><p style="margin:0 0 18px;">Click the button below to securely sign in to your LeadComet dashboard. This link expires in 30 minutes and can only be used once.</p>`,
    buttons: [{ label: 'Sign In to LeadComet', href: loginUrl, primary: true }],
    footerText: 'Sent by LeadComet • Passwordless sign-in',
  });

  await sendNotification(env, {
    channel: 'email',
    clientId: user.client_id || null,
    leadId: null,
    messageType: 'magic_login',
    to: user.email,
    subject: 'Your LeadComet sign-in link',
    bodyText,
    bodyHtml,
  });

  return { loginUrl };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
