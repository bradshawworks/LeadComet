// Auth API routes: magic-link login, verify, logout, me, and dev-only quick switch

import { sha256Hex } from '../lib/crypto.js';
import { json, redirect, html, readBody, isValidEmail, isDevMode } from '../lib/http.js';
import { getSessionUser, createSessionCookie, clearSession, issueMagicLink } from '../lib/auth.js';
import { renderEmailShell } from '../lib/templates.js';

export async function handleAuthMe(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ authenticated: false, devMode: isDevMode(env) }, 200);
  return json({
    authenticated: true,
    devMode: isDevMode(env),
    emailProvider: env.EMAIL_PROVIDER || 'simulated',
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      client_id: user.client_id,
      business_name: user.business_name,
      client_slug: user.client_slug,
      client_status: user.client_status,
    },
  });
}

export async function handleRequestMagicLink(request, env) {
  const body = await readBody(request);
  const email = String(body.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    return json({ ok: false, error: 'Please enter a valid email address.' }, 400);
  }

  const user = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.client_id FROM users u WHERE lower(u.email) = ? LIMIT 1`
  ).bind(email).first();

  // Always return a friendly generic message in production so accounts can't be enumerated
  if (!user) {
    if (isDevMode(env)) {
      return json({
        ok: false,
        error: `No account found for ${email}. Try one of the demo accounts below!`,
      }, 404);
    }
    return json({ ok: true, message: 'If an account matches that email, a sign-in link is on the way.' });
  }

  const { loginUrl } = await issueMagicLink(user, request, env);
  return json({
    ok: true,
    message: env.EMAIL_PROVIDER === 'resend'
      ? `Sign-in link sent to ${email}. Check your inbox!`
      : `Simulated email created! Click the link below (or open the Admin Outbox).`,
    ...(isDevMode(env) ? { devLoginUrl: loginUrl } : {}),
  });
}

export async function handleVerifyMagicLink(request, env) {
  const url = new URL(request.url);
  const rawToken = url.searchParams.get('token') || '';
  if (!rawToken) return html(renderSimpleError('Missing sign-in token.'), 400);

  const tokenHash = await sha256Hex(rawToken);
  const tokenRow = await env.DB.prepare(
    `SELECT m.id, m.user_id, u.role
     FROM magic_tokens m
     JOIN users u ON u.id = m.user_id
     WHERE m.token_hash = ? AND m.used_at IS NULL AND m.expires_at > datetime('now')
     LIMIT 1`
  ).bind(tokenHash).first();

  if (!tokenRow) {
    return html(renderSimpleError('This sign-in link has expired or was already used. Please request a fresh one.'), 400);
  }

  await env.DB.prepare(`UPDATE magic_tokens SET used_at = datetime('now') WHERE id = ?`).bind(tokenRow.id).run();
  const cookie = await createSessionCookie(tokenRow.user_id, request, env);
  const target = tokenRow.role === 'admin' ? '/admin' : '/app';
  return redirect(target, 302, { 'Set-Cookie': cookie });
}

export async function handleDevQuickLogin(request, env) {
  if (!isDevMode(env)) {
    return json({ ok: false, error: 'Quick login is disabled outside DEV_MODE.' }, 403);
  }
  const body = await readBody(request);
  const email = String(body.email || '').trim().toLowerCase();
  const user = await env.DB.prepare(`SELECT id, role FROM users WHERE lower(email) = ? LIMIT 1`).bind(email).first();
  if (!user) return json({ ok: false, error: 'Demo user not found. Did you run seed.sql?' }, 404);

  const cookie = await createSessionCookie(user.id, request, env);
  return json(
    { ok: true, redirectTo: user.role === 'admin' ? '/admin' : '/app' },
    200,
    { 'Set-Cookie': cookie }
  );
}

export async function handleDevAccounts(_request, env) {
  if (!isDevMode(env)) return json({ accounts: [] });
  const { results } = await env.DB.prepare(
    `SELECT u.email, u.name, u.role, c.business_name
     FROM users u
     LEFT JOIN clients c ON c.id = u.client_id
     ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.id ASC`
  ).all();
  return json({ accounts: results || [] });
}

export async function handleLogout(request, env) {
  const cookie = await clearSession(request, env);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

function renderSimpleError(msg) {
  return renderEmailShell({
    title: 'Unable to sign in',
    introHtml: `<p>${msg}</p>`,
    buttons: [{ label: 'Back to Sign In', href: '/', primary: true }],
    footerText: 'LeadComet',
  });
}
