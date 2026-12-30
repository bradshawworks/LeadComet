// Public lead capture endpoint (POST /api/leads) + authenticated Lead CRUD

import { json, readBody, corsHeaders, getAppUrl, isValidEmail } from '../lib/http.js';
import { getSessionUser } from '../lib/auth.js';
import { triggerNewLeadWorkflow, triggerEstimateSentWorkflow, cancelPendingJobs, logLeadEvent } from '../lib/scheduler.js';

const VALID_STATUSES = ['new', 'contacted', 'estimate_sent', 'won', 'lost'];

export async function handlePublicLeadSubmit(request, env) {
  const body = await readBody(request);
  const cors = corsHeaders('*');

  // Honeypot spam guard (silently succeed so bots don't retry)
  if (body._hp && String(body._hp).trim() !== '') {
    return json({ ok: true, message: 'Thank you! Your message has been received.' }, 200, cors);
  }

  const siteKey = String(body.site_key || request.headers.get('X-LeadComet-Key') || '').trim();
  if (!siteKey) {
    return json({ ok: false, error: 'Missing site_key.' }, 400, cors);
  }

  const client = await env.DB.prepare(
    `SELECT * FROM clients WHERE site_key = ? LIMIT 1`
  ).bind(siteKey).first();

  if (!client) {
    return json({ ok: false, error: 'Unknown LeadComet site key.' }, 404, cors);
  }

  // Origin restriction (optional per client)
  const origin = request.headers.get('Origin') || '';
  if (client.allowed_origins && client.allowed_origins.trim() !== '*' && origin) {
    const allowed = client.allowed_origins.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
    if (allowed.length > 0 && !allowed.includes(origin.replace(/\/+$/, ''))) {
      return json({ ok: false, error: 'Origin not allowed for this site key.' }, 403, cors);
    }
  }

  const name = String(body.name || body.full_name || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const phone = String(body.phone || body.tel || '').trim().slice(0, 40);
  const service = String(body.service || body.project_type || body.subject || '').trim().slice(0, 120);
  const message = String(body.message || body.details || body.comments || '').trim().slice(0, 4000);
  const sourceUrl = String(body.source_url || request.headers.get('Referer') || '').trim().slice(0, 500);
  const smsConsent = body.sms_consent === true || body.sms_consent === 'true' || body.sms_consent === '1' || body.sms_consent === 'on' ? 1 : 0;

  if (!name) return json({ ok: false, error: 'Please include your name.' }, 400, cors);
  if (!email && !phone) return json({ ok: false, error: 'Please provide an email address or phone number.' }, 400, cors);
  if (email && !isValidEmail(email)) return json({ ok: false, error: 'Please enter a valid email address.' }, 400, cors);

  const preferredChannel = smsConsent && phone && !email ? 'sms' : 'email';

  const insert = await env.DB.prepare(
    `INSERT INTO leads (client_id, name, email, phone, service, message, source_url, status, preferred_channel, sms_consent)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`
  ).bind(client.id, name, email, phone, service, message, sourceUrl, preferredChannel, smsConsent).run();

  const leadId = insert.meta?.last_row_id;
  const lead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(leadId).first();

  await logLeadEvent(env, client.id, lead.id, 'created', 'website', `Lead captured from ${sourceUrl || 'website form'}${smsConsent ? ' (SMS consent given)' : ''}`);

  // If client subscription is paused, still store lead safely but skip automations
  if (client.status === 'active') {
    const appUrl = getAppUrl(env, request);
    await triggerNewLeadWorkflow(env, appUrl, client, lead);
  } else {
    await logLeadEvent(env, client.id, lead.id, 'paused', 'system', 'Client account paused — automated messages skipped.');
  }

  return json(
    {
      ok: true,
      leadId: lead.id,
      message: `Thanks, ${name}! ${client.business_name} received your request and will reach out shortly.`,
    },
    201,
    cors
  );
}

export async function handleListLeads(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status') || '';
  const search = (url.searchParams.get('q') || '').trim().toLowerCase();
  const requestedClientId = url.searchParams.get('client_id');

  const clientId = user.role === 'admin' && requestedClientId ? Number(requestedClientId) : user.client_id;
  if (!clientId) return json({ error: 'No client selected.' }, 400);

  let sql = `SELECT l.*,
    (SELECT COUNT(*) FROM scheduled_jobs j WHERE j.lead_id = l.id AND j.status = 'pending') AS pending_jobs,
    (SELECT MIN(j.run_at) FROM scheduled_jobs j WHERE j.lead_id = l.id AND j.status = 'pending') AS next_job_at
    FROM leads l WHERE l.client_id = ?`;
  const binds = [clientId];

  if (VALID_STATUSES.includes(statusFilter)) {
    sql += ` AND l.status = ?`;
    binds.push(statusFilter);
  }
  if (search) {
    sql += ` AND (lower(l.name) LIKE ? OR lower(l.email) LIKE ? OR lower(l.service) LIKE ? OR lower(l.phone) LIKE ?)`;
    const pat = `%${search}%`;
    binds.push(pat, pat, pat, pat);
  }
  sql += ` ORDER BY CASE l.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 WHEN 'estimate_sent' THEN 2 WHEN 'won' THEN 3 ELSE 4 END, l.created_at DESC`;

  const { results: leads } = await env.DB.prepare(sql).bind(...binds).all();

  const statsRow = await env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS new_count,
       SUM(CASE WHEN status = 'contacted' THEN 1 ELSE 0 END) AS contacted_count,
       SUM(CASE WHEN status = 'estimate_sent' THEN 1 ELSE 0 END) AS estimate_count,
       SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS won_count,
       SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lost_count,
       COALESCE(SUM(CASE WHEN status = 'estimate_sent' THEN estimate_amount ELSE 0 END), 0) AS open_estimate_value,
       COALESCE(SUM(CASE WHEN status = 'won' THEN estimate_amount ELSE 0 END), 0) AS won_value,
       SUM(CASE WHEN created_at >= datetime('now', '-30 days') THEN 1 ELSE 0 END) AS last_30d_leads
     FROM leads WHERE client_id = ?`
  ).bind(clientId).first();

  return json({ leads: leads || [], stats: statsRow || {} });
}

export async function handleGetLead(request, env, leadId) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const lead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(leadId).first();
  if (!lead) return json({ error: 'Lead not found' }, 404);
  if (user.role !== 'admin' && lead.client_id !== user.client_id) return json({ error: 'Forbidden' }, 403);

  const [{ results: events }, { results: jobs }, { results: messages }] = await Promise.all([
    env.DB.prepare(`SELECT * FROM lead_events WHERE lead_id = ? ORDER BY created_at DESC LIMIT 50`).bind(leadId).all(),
    env.DB.prepare(`SELECT * FROM scheduled_jobs WHERE lead_id = ? ORDER BY run_at ASC`).bind(leadId).all(),
    env.DB.prepare(`SELECT id, channel, provider, message_type, to_address, subject, body_text, status, error, created_at FROM messages_log WHERE lead_id = ? ORDER BY created_at DESC LIMIT 30`).bind(leadId).all(),
  ]);

  return json({ lead, events: events || [], jobs: jobs || [], messages: messages || [] });
}

export async function handleUpdateLead(request, env, leadId) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const lead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(leadId).first();
  if (!lead) return json({ error: 'Lead not found' }, 404);
  if (user.role !== 'admin' && lead.client_id !== user.client_id) return json({ error: 'Forbidden' }, 403);

  const body = await readBody(request);
  const nextStatus = body.status && VALID_STATUSES.includes(body.status) ? body.status : lead.status;
  const nextAmount = body.estimate_amount === '' || body.estimate_amount === null
    ? null
    : body.estimate_amount !== undefined
      ? Number(body.estimate_amount)
      : lead.estimate_amount;
  const nextNotes = body.notes !== undefined ? String(body.notes).slice(0, 4000) : lead.notes;

  const contactedAt = !lead.contacted_at && ['contacted', 'estimate_sent', 'won'].includes(nextStatus)
    ? new Date().toISOString().replace('T', ' ').slice(0, 19)
    : lead.contacted_at;
  const estimateSentAt = nextStatus === 'estimate_sent' && lead.status !== 'estimate_sent'
    ? new Date().toISOString().replace('T', ' ').slice(0, 19)
    : lead.estimate_sent_at;
  const closedAt = ['won', 'lost'].includes(nextStatus) && !['won', 'lost'].includes(lead.status)
    ? new Date().toISOString().replace('T', ' ').slice(0, 19)
    : ['won', 'lost'].includes(nextStatus) ? lead.closed_at : null;

  await env.DB.prepare(
    `UPDATE leads
     SET status = ?, estimate_amount = ?, notes = ?, contacted_at = ?, estimate_sent_at = ?, closed_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).bind(nextStatus, Number.isFinite(nextAmount) ? nextAmount : null, nextNotes, contactedAt, estimateSentAt, closedAt, leadId).run();

  const updatedLead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(leadId).first();
  const client = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(lead.client_id).first();

  if (nextStatus !== lead.status) {
    if (nextStatus === 'contacted') {
      await cancelPendingJobs(env, leadId, 'owner_reminder');
      await logLeadEvent(env, lead.client_id, leadId, 'status_change', user.email, 'Marked Contacted — owner reminders stopped.');
    } else if (nextStatus === 'estimate_sent') {
      await logLeadEvent(env, lead.client_id, leadId, 'status_change', user.email, `Marked Estimate Sent${nextAmount ? ` ($${Number(nextAmount).toLocaleString()})` : ''}.`);
      await triggerEstimateSentWorkflow(env, client, updatedLead);
    } else if (nextStatus === 'won' || nextStatus === 'lost') {
      await cancelPendingJobs(env, leadId);
      await logLeadEvent(env, lead.client_id, leadId, 'status_change', user.email, `Marked ${nextStatus === 'won' ? 'Won' : 'Lost'} — all pending follow-ups cancelled.`);
    } else if (nextStatus === 'new') {
      await logLeadEvent(env, lead.client_id, leadId, 'status_change', user.email, 'Moved back to New.');
    }
  } else if (body.notes !== undefined && body.notes !== lead.notes) {
    await logLeadEvent(env, lead.client_id, leadId, 'note', user.email, 'Updated lead notes.');
  }

  return json({ ok: true, lead: updatedLead });
}

export async function handleDeleteLead(request, env, leadId) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const lead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(leadId).first();
  if (!lead) return json({ error: 'Lead not found' }, 404);
  if (user.role !== 'admin' && lead.client_id !== user.client_id) return json({ error: 'Forbidden' }, 403);

  await env.DB.prepare(`DELETE FROM leads WHERE id = ?`).bind(leadId).run();
  return json({ ok: true });
}

export async function handleExportLeadsCsv(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return new Response('Unauthorized', { status: 401 });

  const url = new URL(request.url);
  const clientId = user.role === 'admin' && url.searchParams.get('client_id') ? Number(url.searchParams.get('client_id')) : user.client_id;
  if (!clientId) return new Response('No client selected', { status: 400 });

  const { results: leads } = await env.DB.prepare(
    `SELECT name, email, phone, service, status, estimate_amount, sms_consent, notes, created_at FROM leads WHERE client_id = ? ORDER BY created_at DESC`
  ).bind(clientId).all();

  const header = ['Name', 'Email', 'Phone', 'Service', 'Status', 'Estimate Amount', 'SMS Consent', 'Notes', 'Submitted At'];
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [header.join(',')];
  for (const l of leads || []) {
    lines.push([l.name, l.email, l.phone, l.service, l.status, l.estimate_amount ?? '', l.sms_consent ? 'Yes' : 'No', l.notes, l.created_at].map(csvCell).join(','));
  }

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="leadcomet-leads-${clientId}.csv"`,
    },
  });
}
