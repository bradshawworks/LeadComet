// Admin Console API routes (Bradshaw Works only)

import { json, readBody, slugify, isValidEmail, parseNumberList, getAppUrl, isDevMode } from '../lib/http.js';
import { getSessionUser } from '../lib/auth.js';
import { randomSiteKey } from '../lib/crypto.js';
import { processDueJobs } from '../lib/scheduler.js';
import { formatClientResponse } from './settings.js';

async function requireAdmin(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return { error: json({ error: 'Unauthorized' }, 401) };
  if (user.role !== 'admin') return { error: json({ error: 'Admin access required' }, 403) };
  return { user };
}

export async function handleAdminOverview(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const appUrl = getAppUrl(env, request);
  const { results: clients } = await env.DB.prepare(
    `SELECT c.*,
       (SELECT COUNT(*) FROM leads l WHERE l.client_id = c.id) AS total_leads,
       (SELECT COUNT(*) FROM leads l WHERE l.client_id = c.id AND l.status = 'new') AS new_leads,
       (SELECT COUNT(*) FROM leads l WHERE l.client_id = c.id AND l.status = 'estimate_sent') AS open_estimates,
       (SELECT COALESCE(SUM(l.estimate_amount), 0) FROM leads l WHERE l.client_id = c.id AND l.status = 'won') AS won_value,
       (SELECT COUNT(*) FROM scheduled_jobs j WHERE j.client_id = c.id AND j.status = 'pending') AS pending_jobs
     FROM clients c ORDER BY c.created_at DESC`
  ).all();

  const totals = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM clients) AS total_clients,
       (SELECT COUNT(*) FROM clients WHERE status = 'active') AS active_clients,
       (SELECT COUNT(*) FROM leads) AS total_leads,
       (SELECT COUNT(*) FROM leads WHERE status = 'new') AS unfollowed_leads,
       (SELECT COUNT(*) FROM scheduled_jobs WHERE status = 'pending') AS pending_jobs,
       (SELECT COUNT(*) FROM messages_log WHERE created_at >= datetime('now', '-30 days') AND status IN ('sent','simulated')) AS messages_30d,
       (SELECT COALESCE(SUM(estimate_amount), 0) FROM leads WHERE status = 'won') AS total_won_value`
  ).first();

  return json({
    devMode: isDevMode(env),
    providers: {
      email: env.EMAIL_PROVIDER || 'simulated',
      sms: env.SMS_PROVIDER || 'disabled',
      voice: env.VOICE_PROVIDER || 'disabled',
    },
    totals: totals || {},
    clients: (clients || []).map((c) => ({
      ...formatClientResponse(c, appUrl),
      total_leads: c.total_leads,
      new_leads: c.new_leads,
      open_estimates: c.open_estimates,
      won_value: c.won_value,
      pending_jobs: c.pending_jobs,
    })),
  });
}

export async function handleAdminCreateClient(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const body = await readBody(request);
  const businessName = String(body.business_name || '').trim();
  const ownerName = String(body.owner_name || '').trim();
  const ownerEmail = String(body.owner_email || '').trim().toLowerCase();
  const replyToEmail = String(body.reply_to_email || ownerEmail).trim().toLowerCase();

  if (!businessName || !ownerName || !isValidEmail(ownerEmail)) {
    return json({ ok: false, error: 'Business name, owner name, and valid owner email are required.' }, 400);
  }

  let slug = slugify(businessName);
  const existingSlug = await env.DB.prepare(`SELECT id FROM clients WHERE slug = ?`).bind(slug).first();
  if (existingSlug) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

  const siteKey = randomSiteKey(slug);
  const ownerReminderHours = parseNumberList(body.owner_reminder_hours, [2, 12], { min: 0.25, max: 168 });
  const estimateFollowupDays = parseNumberList(body.estimate_followup_days, [3, 7], { min: 1, max: 90 });

  const res = await env.DB.prepare(
    `INSERT INTO clients
      (slug, site_key, business_name, owner_name, owner_email, reply_to_email, owner_phone, website_url, allowed_origins, status, owner_reminder_hours_json, estimate_followup_days_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
  ).bind(
    slug,
    siteKey,
    businessName.slice(0, 120),
    ownerName.slice(0, 100),
    ownerEmail,
    isValidEmail(replyToEmail) ? replyToEmail : ownerEmail,
    String(body.owner_phone || '').trim().slice(0, 40),
    String(body.website_url || '').trim().slice(0, 240),
    String(body.allowed_origins || '*').trim() || '*',
    JSON.stringify(ownerReminderHours),
    JSON.stringify(estimateFollowupDays)
  ).run();

  const clientId = res.meta?.last_row_id;

  // Create owner login user (if not already present)
  await env.DB.prepare(
    `INSERT OR IGNORE INTO users (email, name, role, client_id) VALUES (?, ?, 'client', ?)`
  ).bind(ownerEmail, ownerName, clientId).run();

  const created = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  return json({ ok: true, client: formatClientResponse(created, getAppUrl(env, request)) }, 201);
}

export async function handleAdminUpdateClient(request, env, clientId) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const existing = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  if (!existing) return json({ error: 'Client not found.' }, 404);

  const body = await readBody(request);
  const nextStatus = body.status === 'paused' ? 'paused' : body.status === 'active' ? 'active' : existing.status;
  const nextKey = body.regenerate_key ? randomSiteKey(existing.slug) : existing.site_key;
  const nextA2p = ['not_started', 'pending', 'approved', 'rejected'].includes(body.a2p_status) ? body.a2p_status : existing.a2p_status;

  await env.DB.prepare(
    `UPDATE clients SET
       status = ?,
       site_key = ?,
       allowed_origins = ?,
       sms_enabled = ?,
       sms_from_number = ?,
       a2p_status = ?,
       voice_enabled = ?,
       voice_forward_number = ?,
       updated_at = datetime('now')
     WHERE id = ?`
  ).bind(
    nextStatus,
    nextKey,
    body.allowed_origins !== undefined ? String(body.allowed_origins).trim() || '*' : existing.allowed_origins,
    body.sms_enabled !== undefined ? (body.sms_enabled ? 1 : 0) : existing.sms_enabled,
    body.sms_from_number !== undefined ? String(body.sms_from_number).trim() : existing.sms_from_number,
    nextA2p,
    body.voice_enabled !== undefined ? (body.voice_enabled ? 1 : 0) : existing.voice_enabled,
    body.voice_forward_number !== undefined ? String(body.voice_forward_number).trim() : existing.voice_forward_number,
    clientId
  ).run();

  const updated = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  return json({ ok: true, client: formatClientResponse(updated, getAppUrl(env, request)) });
}

export async function handleAdminDeleteClient(request, env, clientId) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  await env.DB.prepare(`DELETE FROM clients WHERE id = ?`).bind(clientId).run();
  return json({ ok: true });
}

export async function handleAdminOutbox(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get('limit') || 60), 150);
  const { results: messages } = await env.DB.prepare(
    `SELECT m.*, c.business_name
     FROM messages_log m
     LEFT JOIN clients c ON c.id = m.client_id
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ?`
  ).bind(limit).all();

  const { results: pendingJobs } = await env.DB.prepare(
    `SELECT j.id, j.job_type, j.step_label, j.run_at, j.status, l.name AS lead_name, l.status AS lead_status, c.business_name
     FROM scheduled_jobs j
     JOIN leads l ON l.id = j.lead_id
     JOIN clients c ON c.id = j.client_id
     WHERE j.status = 'pending'
     ORDER BY j.run_at ASC
     LIMIT 30`
  ).all();

  return json({ messages: messages || [], pendingJobs: pendingJobs || [] });
}

export async function handleAdminRunCron(request, env) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  const body = await readBody(request).catch(() => ({}));
  // In DEV_MODE, allow optional "fast_forward" to immediately mark the next pending job due so you can test reminders & follow-ups in 1 click!
  let fastForwarded = 0;
  if (body.fast_forward && isDevMode(env)) {
    const nextJob = await env.DB.prepare(
      `SELECT id FROM scheduled_jobs WHERE status = 'pending' ORDER BY run_at ASC LIMIT 1`
    ).first();
    if (nextJob) {
      await env.DB.prepare(`UPDATE scheduled_jobs SET run_at = datetime('now', '-1 minute') WHERE id = ?`).bind(nextJob.id).run();
      fastForwarded = 1;
    }
  }

  const summary = await processDueJobs(env, getAppUrl(env, request), 50);
  return json({ ok: true, fastForwarded, ...summary });
}
