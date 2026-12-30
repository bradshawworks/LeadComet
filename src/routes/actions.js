// Signed 1-tap action link handler (/a/:token)
// GET renders a clean branded confirmation card (protects against email-scanner prefetching)
// POST actually performs the status change immediately without requiring login

import { verifyActionToken } from '../lib/crypto.js';
import { html } from '../lib/http.js';
import { cancelPendingJobs, triggerEstimateSentWorkflow, logLeadEvent } from '../lib/scheduler.js';
import { escapeHtml } from '../lib/templates.js';

const ACTION_LABELS = {
  contacted: { verb: 'Mark Contacted', doneTitle: 'Lead Marked Contacted', note: 'Owner reminders for this lead have been stopped.' },
  estimate_sent: { verb: 'Start Estimate Follow-Ups', doneTitle: 'Estimate Follow-Ups Started', note: 'Automated estimate check-ins are now queued according to your schedule.' },
  won: { verb: 'Mark Job Won', doneTitle: 'Marked as Won!', note: 'All pending reminders and follow-ups have been cancelled. Congrats!' },
  lost: { verb: 'Mark Lost', doneTitle: 'Marked as Lost', note: 'All pending reminders and follow-ups have been cancelled.' },
};

export async function handleActionGet(request, env, token) {
  const payload = await verifyActionToken(token, env.ACTION_SECRET);
  if (!payload || !ACTION_LABELS[payload.action]) {
    return html(renderPage('Link Expired', 'This quick-action link is invalid or has expired. Sign in to your LeadComet dashboard to update the lead.', ''), 400);
  }

  const lead = await env.DB.prepare(
    `SELECT l.id, l.name, l.service, l.status, c.business_name
     FROM leads l JOIN clients c ON c.id = l.client_id
     WHERE l.id = ? AND l.client_id = ? LIMIT 1`
  ).bind(payload.leadId, payload.clientId).first();

  if (!lead) return html(renderPage('Lead Not Found', 'This lead may have been deleted.', ''), 404);

  const meta = ACTION_LABELS[payload.action];
  const body = `
    <p class="lead-meta"><strong>${escapeHtml(lead.name)}</strong>${lead.service ? ` &bull; ${escapeHtml(lead.service)}` : ''}<br>
    <span class="muted">${escapeHtml(lead.business_name)} &bull; Current status: ${escapeHtml(lead.status.replace('_', ' '))}</span></p>
    <form method="POST" action="/a/${escapeHtml(token)}">
      <button type="submit" class="btn-primary">Confirm: ${escapeHtml(meta.verb)}</button>
    </form>
  `;
  return html(renderPage(meta.verb, 'Tap below to update this lead immediately — no login required.', body));
}

export async function handleActionPost(request, env, token) {
  const payload = await verifyActionToken(token, env.ACTION_SECRET);
  if (!payload || !ACTION_LABELS[payload.action]) {
    return html(renderPage('Link Expired', 'This quick-action link is invalid or has expired.', ''), 400);
  }

  const lead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ? AND client_id = ? LIMIT 1`)
    .bind(payload.leadId, payload.clientId).first();
  if (!lead) return html(renderPage('Lead Not Found', 'This lead may have been deleted.', ''), 404);

  const client = await env.DB.prepare(`SELECT * FROM clients WHERE id = ?`).bind(payload.clientId).first();
  const action = payload.action;

  await env.DB.prepare(
    `UPDATE leads
     SET status = ?,
         contacted_at = COALESCE(contacted_at, datetime('now')),
         estimate_sent_at = CASE WHEN ? = 'estimate_sent' THEN COALESCE(estimate_sent_at, datetime('now')) ELSE estimate_sent_at END,
         closed_at = CASE WHEN ? IN ('won', 'lost') THEN datetime('now') ELSE closed_at END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).bind(action, action, action, lead.id).run();

  const updatedLead = await env.DB.prepare(`SELECT * FROM leads WHERE id = ?`).bind(lead.id).first();

  if (action === 'contacted') {
    await cancelPendingJobs(env, lead.id, 'owner_reminder');
    await logLeadEvent(env, client.id, lead.id, 'quick_action', 'email-tap', 'Marked Contacted via quick-action link.');
  } else if (action === 'estimate_sent') {
    await logLeadEvent(env, client.id, lead.id, 'quick_action', 'email-tap', 'Marked Estimate Sent via quick-action link.');
    await triggerEstimateSentWorkflow(env, client, updatedLead);
  } else {
    await cancelPendingJobs(env, lead.id);
    await logLeadEvent(env, client.id, lead.id, 'quick_action', 'email-tap', `Marked ${action} via quick-action link.`);
  }

  const meta = ACTION_LABELS[action];
  return html(renderPage(meta.doneTitle, meta.note, `<p class="lead-meta"><strong>${escapeHtml(lead.name)}</strong> is now <strong>${escapeHtml(action.replace('_', ' '))}</strong>.</p>`));
}

function renderPage(title, subtitle, innerHtml) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)} — LeadComet</title>
  <style>
    :root { --brand: #004aad; --brand-hover: #003a8c; --brand-text: #6ea8fe; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0b111b; color: #f1f5f9; min-height: 100vh; display: grid; place-items: center; padding: 20px; }
    .card { width: 100%; max-width: 440px; background: #111a28; border: 1px solid #223047; border-radius: 16px; padding: 30px; box-shadow: 0 24px 60px rgba(0,0,0,.4); text-align: center; }
    .logo { font-weight: 700; font-size: 14px; color: var(--brand-text); letter-spacing: .04em; text-transform: uppercase; margin-bottom: 14px; }
    h1 { margin: 0 0 8px; font-size: 22px; }
    p { margin: 0 0 18px; color: #94a3b8; line-height: 1.5; font-size: 14px; }
    .lead-meta { background: #0d1522; border: 1px solid #1e293b; border-radius: 10px; padding: 12px 14px; color: #e2e8f0; }
    .muted { color: #94a3b8; font-size: 13px; }
    .btn-primary { width: 100%; padding: 13px 18px; border-radius: 10px; border: 0; background: var(--brand); color: #ffffff; font-size: 15px; font-weight: 700; cursor: pointer; }
    .btn-primary:hover { background: var(--brand-hover); color: #fff; }
    .dash-link { display: inline-block; margin-top: 16px; color: var(--brand-text); text-decoration: none; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <main class="card">
    <div class="logo">LeadComet</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(subtitle)}</p>
    ${innerHtml}
    <a class="dash-link" href="/app">Open Dashboard &rarr;</a>
  </main>
</body>
</html>`;
}
