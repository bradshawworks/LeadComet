// Client & Admin settings routes — adjustable timing, templates, embed config, SMS/Voice readiness

import { json, readBody, parseNumberList, safeJsonParse, isValidEmail, getAppUrl } from '../lib/http.js';
import { getSessionUser } from '../lib/auth.js';

export function formatClientResponse(client, appUrl) {
  return {
    id: client.id,
    slug: client.slug,
    site_key: client.site_key,
    business_name: client.business_name,
    owner_name: client.owner_name,
    owner_email: client.owner_email,
    reply_to_email: client.reply_to_email,
    owner_phone: client.owner_phone,
    website_url: client.website_url,
    allowed_origins: client.allowed_origins,
    timezone: client.timezone,
    status: client.status,
    owner_reminder_hours: safeJsonParse(client.owner_reminder_hours_json, [2, 12]),
    estimate_followup_days: safeJsonParse(client.estimate_followup_days_json, [3, 7]),
    email_enabled: Boolean(client.email_enabled),
    lead_confirmation_enabled: Boolean(client.lead_confirmation_enabled),
    owner_alerts_enabled: Boolean(client.owner_alerts_enabled),
    owner_reminders_enabled: Boolean(client.owner_reminders_enabled),
    estimate_followups_enabled: Boolean(client.estimate_followups_enabled),
    sms_enabled: Boolean(client.sms_enabled),
    sms_from_number: client.sms_from_number || '',
    a2p_status: client.a2p_status || 'not_started',
    voice_enabled: Boolean(client.voice_enabled),
    voice_forward_number: client.voice_forward_number || '',
    missed_call_textback_enabled: Boolean(client.missed_call_textback_enabled),
    tpl_lead_confirm_subject: client.tpl_lead_confirm_subject,
    tpl_lead_confirm_body: client.tpl_lead_confirm_body,
    tpl_estimate_subject: client.tpl_estimate_subject,
    tpl_estimate_body: client.tpl_estimate_body,
    tpl_sms_confirm: client.tpl_sms_confirm,
    tpl_sms_estimate: client.tpl_sms_estimate,
    embed_snippet: `<form data-leadcomet="${client.site_key}">\n  <input name="name" required placeholder="Your Name">\n  <input name="email" type="email" required placeholder="Email">\n  <input name="phone" placeholder="Phone">\n  <input name="service" placeholder="Service Needed">\n  <textarea name="message" placeholder="Tell us about your project"></textarea>\n  <button type="submit">Request Free Estimate</button>\n</form>\n<script src="${appUrl}/embed.js" defer></script>`,
  };
}

export async function handleGetSettings(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const url = new URL(request.url);
  const clientId = user.role === 'admin' && url.searchParams.get('client_id') ? Number(url.searchParams.get('client_id')) : user.client_id;
  if (!clientId) return json({ error: 'No client selected.' }, 400);

  const client = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  if (!client) return json({ error: 'Client not found.' }, 404);

  return json({
    client: formatClientResponse(client, getAppUrl(env, request)),
    providers: {
      email: env.EMAIL_PROVIDER || 'simulated',
      sms: env.SMS_PROVIDER || 'disabled',
      voice: env.VOICE_PROVIDER || 'disabled',
    },
  });
}

export async function handleUpdateSettings(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const body = await readBody(request);
  const clientId = user.role === 'admin' && body.client_id ? Number(body.client_id) : user.client_id;
  if (!clientId) return json({ error: 'No client selected.' }, 400);

  const existing = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  if (!existing) return json({ error: 'Client not found.' }, 404);

  const ownerReminderHours = parseNumberList(body.owner_reminder_hours, safeJsonParse(existing.owner_reminder_hours_json, [2, 12]), { min: 0.25, max: 168, maxItems: 6 });
  const estimateFollowupDays = parseNumberList(body.estimate_followup_days, safeJsonParse(existing.estimate_followup_days_json, [3, 7]), { min: 1, max: 90, maxItems: 6 });

  const ownerEmail = body.owner_email && isValidEmail(body.owner_email) ? body.owner_email.trim().toLowerCase() : existing.owner_email;
  const replyToEmail = body.reply_to_email && isValidEmail(body.reply_to_email) ? body.reply_to_email.trim().toLowerCase() : existing.reply_to_email;

  const toBoolInt = (val, fallback) => (val === undefined ? fallback : val ? 1 : 0);

  await env.DB.prepare(
    `UPDATE clients SET
       business_name = ?,
       owner_name = ?,
       owner_email = ?,
       reply_to_email = ?,
       owner_phone = ?,
       website_url = ?,
       owner_reminder_hours_json = ?,
       estimate_followup_days_json = ?,
       lead_confirmation_enabled = ?,
       owner_alerts_enabled = ?,
       owner_reminders_enabled = ?,
       estimate_followups_enabled = ?,
       voice_forward_number = ?,
       missed_call_textback_enabled = ?,
       tpl_lead_confirm_subject = ?,
       tpl_lead_confirm_body = ?,
       tpl_estimate_subject = ?,
       tpl_estimate_body = ?,
       tpl_sms_confirm = ?,
       tpl_sms_estimate = ?,
       updated_at = datetime('now')
     WHERE id = ?`
  ).bind(
    body.business_name !== undefined ? String(body.business_name).trim().slice(0, 120) : existing.business_name,
    body.owner_name !== undefined ? String(body.owner_name).trim().slice(0, 100) : existing.owner_name,
    ownerEmail,
    replyToEmail,
    body.owner_phone !== undefined ? String(body.owner_phone).trim().slice(0, 40) : existing.owner_phone,
    body.website_url !== undefined ? String(body.website_url).trim().slice(0, 240) : existing.website_url,
    JSON.stringify(ownerReminderHours),
    JSON.stringify(estimateFollowupDays),
    toBoolInt(body.lead_confirmation_enabled, existing.lead_confirmation_enabled),
    toBoolInt(body.owner_alerts_enabled, existing.owner_alerts_enabled),
    toBoolInt(body.owner_reminders_enabled, existing.owner_reminders_enabled),
    toBoolInt(body.estimate_followups_enabled, existing.estimate_followups_enabled),
    body.voice_forward_number !== undefined ? String(body.voice_forward_number).trim().slice(0, 40) : existing.voice_forward_number,
    toBoolInt(body.missed_call_textback_enabled, existing.missed_call_textback_enabled),
    body.tpl_lead_confirm_subject !== undefined ? String(body.tpl_lead_confirm_subject).slice(0, 200) : existing.tpl_lead_confirm_subject,
    body.tpl_lead_confirm_body !== undefined ? String(body.tpl_lead_confirm_body).slice(0, 4000) : existing.tpl_lead_confirm_body,
    body.tpl_estimate_subject !== undefined ? String(body.tpl_estimate_subject).slice(0, 200) : existing.tpl_estimate_subject,
    body.tpl_estimate_body !== undefined ? String(body.tpl_estimate_body).slice(0, 4000) : existing.tpl_estimate_body,
    body.tpl_sms_confirm !== undefined ? String(body.tpl_sms_confirm).slice(0, 500) : existing.tpl_sms_confirm,
    body.tpl_sms_estimate !== undefined ? String(body.tpl_sms_estimate).slice(0, 500) : existing.tpl_sms_estimate,
    clientId
  ).run();

  const updated = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(clientId).first();
  return json({ ok: true, client: formatClientResponse(updated, getAppUrl(env, request)) });
}

export async function handleMonthlyReport(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const url = new URL(request.url);
  const clientId = user.role === 'admin' && url.searchParams.get('client_id') ? Number(url.searchParams.get('client_id')) : user.client_id;
  if (!clientId) return json({ error: 'No client selected.' }, 400);

  const client = await env.DB.prepare(`SELECT business_name FROM clients WHERE id = ?`).bind(clientId).first();
  if (!client) return json({ error: 'Client not found.' }, 404);

  const summary = await env.DB.prepare(
    `SELECT
       COUNT(*) AS leads_30d,
       SUM(CASE WHEN status IN ('contacted','estimate_sent','won','lost') THEN 1 ELSE 0 END) AS followed_up_30d,
       SUM(CASE WHEN status = 'estimate_sent' THEN 1 ELSE 0 END) AS estimates_open,
       COALESCE(SUM(CASE WHEN status = 'estimate_sent' THEN estimate_amount ELSE 0 END), 0) AS open_estimate_value,
       SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS jobs_won,
       COALESCE(SUM(CASE WHEN status = 'won' THEN estimate_amount ELSE 0 END), 0) AS revenue_won
     FROM leads
     WHERE client_id = ? AND created_at >= datetime('now', '-30 days')`
  ).bind(clientId).first();

  const messages = await env.DB.prepare(
    `SELECT COUNT(*) AS sent_30d FROM messages_log WHERE client_id = ? AND created_at >= datetime('now', '-30 days') AND status IN ('sent','simulated')`
  ).bind(clientId).first();

  return json({
    business_name: client.business_name,
    period: 'Last 30 Days',
    ...summary,
    automated_messages_sent: messages?.sent_30d || 0,
  });
}
