// LeadComet Automation & Follow-Up Scheduler
// Handles:
// 1. Instant lead confirmation (lead) + instant alert (owner) with signed 1-tap buttons
// 2. Adjustable owner reminders (default: 2h, 12h while lead is still "new")
// 3. Adjustable estimate follow-ups (default: Day 3, Day 7 while lead is "estimate_sent")
// 4. Cancellation when status changes (so won/lost leads NEVER get awkward follow-ups!)
// 5. Cron-driven processDueJobs()

import { signActionToken } from './crypto.js';
import { safeJsonParse, sqliteNowPlusHours, sqliteNowPlusDays, formatCurrency } from './http.js';
import { renderMergeTags, renderEmailShell, plainTextToHtml, escapeHtml } from './templates.js';
import { sendNotification } from '../providers/index.js';

export function getClientTiming(client) {
  return {
    ownerReminderHours: safeJsonParse(client.owner_reminder_hours_json, [2, 12]),
    estimateFollowupDays: safeJsonParse(client.estimate_followup_days_json, [3, 7]),
  };
}

export function buildTemplateVars(client, lead) {
  return {
    lead_name: lead.name,
    business_name: client.business_name,
    owner_name: client.owner_name,
    reply_to_email: client.reply_to_email,
    owner_phone: client.owner_phone,
    estimate_amount: lead.estimate_amount,
    service: lead.service,
    message: lead.message,
  };
}

export async function logLeadEvent(env, clientId, leadId, eventType, actor, summary) {
  await env.DB.prepare(
    `INSERT INTO lead_events (client_id, lead_id, event_type, actor, summary) VALUES (?, ?, ?, ?, ?)`
  ).bind(clientId, leadId, eventType, actor || 'system', summary).run();
}

export async function cancelPendingJobs(env, leadId, jobType = null) {
  if (jobType) {
    await env.DB.prepare(
      `UPDATE scheduled_jobs SET status = 'cancelled' WHERE lead_id = ? AND job_type = ? AND status = 'pending'`
    ).bind(leadId, jobType).run();
  } else {
    await env.DB.prepare(
      `UPDATE scheduled_jobs SET status = 'cancelled' WHERE lead_id = ? AND status = 'pending'`
    ).bind(leadId).run();
  }
}

export async function buildOwnerActionButtons(env, appUrl, client, lead) {
  const secret = env.ACTION_SECRET || 'leadcomet-dev-secret-change-in-production';
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 30; // 30 days

  const contactedToken = await signActionToken({ leadId: lead.id, clientId: client.id, action: 'contacted', exp }, secret);
  const estimateToken = await signActionToken({ leadId: lead.id, clientId: client.id, action: 'estimate_sent', exp }, secret);
  const wonToken = await signActionToken({ leadId: lead.id, clientId: client.id, action: 'won', exp }, secret);

  return [
    { label: 'Mark Contacted', href: `${appUrl}/a/${contactedToken}`, primary: true },
    { label: 'Estimate Sent', href: `${appUrl}/a/${estimateToken}`, primary: false },
    { label: 'Mark Won', href: `${appUrl}/a/${wonToken}`, primary: false },
  ];
}

export async function triggerNewLeadWorkflow(env, appUrl, client, lead) {
  const vars = buildTemplateVars(client, lead);
  const fromHeader = `${client.business_name} <${extractEmail(env.FROM_EMAIL || 'noreply@mail.bradshawworks.com')}>`;

  // 1. Instant confirmation to the homeowner/lead
  if (client.lead_confirmation_enabled && client.email_enabled && lead.email) {
    const subject = renderMergeTags(client.tpl_lead_confirm_subject, vars);
    const bodyText = renderMergeTags(client.tpl_lead_confirm_body, vars);
    const bodyHtml = renderEmailShell({
      title: `Thanks for reaching out, ${lead.name}!`,
      preheader: `${client.business_name} received your project request.`,
      introHtml: plainTextToHtml(bodyText),
      detailRows: [
        { label: 'Business', value: client.business_name },
        { label: 'Service', value: lead.service },
        { label: 'Your message', value: lead.message },
        { label: 'Contact', value: client.reply_to_email },
      ],
      footerText: `Confirmation sent by ${client.business_name} via LeadComet`,
    });

    const res = await sendNotification(env, {
      channel: 'email',
      clientId: client.id,
      leadId: lead.id,
      messageType: 'lead_confirmation',
      to: lead.email,
      from: fromHeader,
      replyTo: client.reply_to_email,
      subject,
      bodyText,
      bodyHtml,
    });
    await logLeadEvent(env, client.id, lead.id, 'email_sent', 'system', `Confirmation email (${res.status}) to ${lead.email}`);
  }

  // Optional future SMS confirmation (automatically skipped while SMS_PROVIDER=disabled or sms_enabled=0)
  if (client.sms_enabled && lead.phone && lead.sms_consent) {
    await sendNotification(env, {
      channel: 'sms',
      clientId: client.id,
      leadId: lead.id,
      messageType: 'lead_confirmation_sms',
      to: lead.phone,
      from: client.sms_from_number,
      bodyText: renderMergeTags(client.tpl_sms_confirm, vars),
      smsConsent: Boolean(lead.sms_consent),
      smsOptedOut: Boolean(lead.sms_opted_out),
    });
  }

  // 2. Instant alert to the business owner with 1-tap buttons
  if (client.owner_alerts_enabled && client.owner_email) {
    const buttons = await buildOwnerActionButtons(env, appUrl, client, lead);
    const subject = `New Lead: ${lead.name}${lead.service ? ` — ${lead.service}` : ''}`;
    const bodyText = [
      `New website lead for ${client.business_name}!`,
      `Name: ${lead.name}`,
      lead.email ? `Email: ${lead.email}` : '',
      lead.phone ? `Phone: ${lead.phone}` : '',
      lead.service ? `Service: ${lead.service}` : '',
      lead.message ? `Message: ${lead.message}` : '',
      '',
      `Quick action: ${buttons[0].href}`,
      `Dashboard: ${appUrl}/app`,
    ].filter(Boolean).join('\n');

    const bodyHtml = renderEmailShell({
      title: `New Lead: ${lead.name}`,
      preheader: `Speed-to-lead alert for ${client.business_name}`,
      introHtml: `<p style="margin:0 0 12px;">A new customer just submitted a form on your website. Reaching out quickly boosts your close rate!</p>`,
      detailRows: [
        { label: 'Name', value: lead.name },
        { label: 'Phone', value: lead.phone ? `<a href="tel:${escapeHtml(lead.phone)}" style="color:#004aad;text-decoration:none;font-weight:600;">${escapeHtml(lead.phone)}</a>` : '', isHtml: true },
        { label: 'Email', value: lead.email ? `<a href="mailto:${escapeHtml(lead.email)}" style="color:#004aad;text-decoration:none;">${escapeHtml(lead.email)}</a>` : '', isHtml: true },
        { label: 'Service', value: lead.service },
        { label: 'Message', value: lead.message },
      ],
      buttons,
      footerText: `LeadComet alert for ${client.business_name} • Tap a button above to stop reminders`,
    });

    const res = await sendNotification(env, {
      channel: 'email',
      clientId: client.id,
      leadId: lead.id,
      messageType: 'owner_alert',
      to: client.owner_email,
      from: env.FROM_EMAIL || fromHeader,
      replyTo: lead.email || client.reply_to_email,
      subject,
      bodyText,
      bodyHtml,
    });
    await logLeadEvent(env, client.id, lead.id, 'email_sent', 'system', `Owner alert email (${res.status}) to ${client.owner_email}`);
  }

  // 3. Queue adjustable owner reminders while status stays "new" (default: 2h, 12h)
  if (client.owner_reminders_enabled) {
    const { ownerReminderHours } = getClientTiming(client);
    for (let i = 0; i < ownerReminderHours.length; i++) {
      const hrs = ownerReminderHours[i];
      const label = hrs >= 24 && hrs % 24 === 0 ? `${hrs / 24}d reminder` : `${hrs}h reminder`;
      await env.DB.prepare(
        `INSERT INTO scheduled_jobs (client_id, lead_id, job_type, channel, step_index, step_label, run_at, status)
         VALUES (?, ?, 'owner_reminder', 'email', ?, ?, ?, 'pending')`
      ).bind(client.id, lead.id, i, label, sqliteNowPlusHours(hrs)).run();
    }
    if (ownerReminderHours.length > 0) {
      await logLeadEvent(env, client.id, lead.id, 'jobs_queued', 'system', `Queued unfollowed reminders at ${ownerReminderHours.map((h) => `${h}h`).join(', ')}`);
    }
  }
}

export async function triggerEstimateSentWorkflow(env, client, lead) {
  await cancelPendingJobs(env, lead.id, 'owner_reminder');
  await cancelPendingJobs(env, lead.id, 'estimate_followup');

  if (!client.estimate_followups_enabled || (!lead.email && !(client.sms_enabled && lead.phone && lead.sms_consent))) {
    return;
  }

  const { estimateFollowupDays } = getClientTiming(client);
  for (let i = 0; i < estimateFollowupDays.length; i++) {
    const days = estimateFollowupDays[i];
    const label = `Day ${days} follow-up`;
    await env.DB.prepare(
      `INSERT INTO scheduled_jobs (client_id, lead_id, job_type, channel, step_index, step_label, run_at, status)
       VALUES (?, ?, 'estimate_followup', 'email', ?, ?, ?, 'pending')`
    ).bind(client.id, lead.id, i, label, sqliteNowPlusDays(days)).run();
  }

  if (estimateFollowupDays.length > 0) {
    const amtText = lead.estimate_amount ? ` (${formatCurrency(lead.estimate_amount)})` : '';
    await logLeadEvent(env, client.id, lead.id, 'jobs_queued', 'system', `Queued estimate follow-ups${amtText} at Day ${estimateFollowupDays.join(', Day ')}`);
  }
}

export async function processDueJobs(env, appUrl, limit = 25) {
  const { results: jobs } = await env.DB.prepare(
    `SELECT j.*,
            c.business_name, c.owner_name, c.owner_email, c.reply_to_email, c.owner_phone, c.status AS client_status,
            c.email_enabled, c.owner_reminders_enabled, c.estimate_followups_enabled,
            c.sms_enabled, c.sms_from_number, c.tpl_estimate_subject, c.tpl_estimate_body, c.tpl_sms_estimate,
            l.name AS lead_name, l.email AS lead_email, l.phone AS lead_phone, l.service AS lead_service,
            l.message AS lead_message, l.status AS lead_status, l.estimate_amount, l.sms_consent, l.sms_opted_out
     FROM scheduled_jobs j
     JOIN clients c ON c.id = j.client_id
     JOIN leads l ON l.id = j.lead_id
     WHERE j.status = 'pending' AND j.run_at <= datetime('now')
     ORDER BY j.run_at ASC
     LIMIT ?`
  ).bind(limit).all();

  const summary = { checked: jobs.length, sent: 0, skipped: 0, failed: 0, details: [] };

  for (const job of jobs) {
    // Pause guard: skip if client is paused
    if (job.client_status !== 'active') {
      await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'skipped', last_error = 'Client paused' WHERE id = ?`).bind(job.id).run();
      summary.skipped++;
      continue;
    }

    if (job.job_type === 'owner_reminder') {
      if (job.lead_status !== 'new' || !job.owner_reminders_enabled) {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'cancelled', last_error = 'Lead already handled' WHERE id = ?`).bind(job.id).run();
        summary.skipped++;
        continue;
      }

      const clientObj = { id: job.client_id, business_name: job.business_name, owner_name: job.owner_name, owner_email: job.owner_email, reply_to_email: job.reply_to_email };
      const leadObj = { id: job.lead_id, name: job.lead_name, email: job.lead_email, phone: job.lead_phone, service: job.lead_service, message: job.lead_message };
      const buttons = await buildOwnerActionButtons(env, appUrl, clientObj, leadObj);

      const subject = `Reminder (${job.step_label}): Follow up with ${job.lead_name}`;
      const bodyText = `Quick nudge from LeadComet — ${job.lead_name} (${job.lead_service || 'website inquiry'}) is still marked NEW for ${job.business_name}.\n\nMark Contacted: ${buttons[0].href}\nDashboard: ${appUrl}/app`;
      const bodyHtml = renderEmailShell({
        title: `Still waiting: ${job.lead_name}`,
        preheader: `${job.step_label} — lead hasn't been marked contacted yet.`,
        introHtml: `<p style="margin:0 0 12px;">Hi <strong>${escapeHtml(job.owner_name)}</strong>, this lead is still marked <strong>New</strong> in LeadComet. Tap below once you've reached out and we'll stop reminding you.</p>`,
        detailRows: [
          { label: 'Lead', value: job.lead_name },
          { label: 'Phone', value: job.lead_phone },
          { label: 'Email', value: job.lead_email },
          { label: 'Service', value: job.lead_service },
          { label: 'Reminder', value: job.step_label },
        ],
        buttons,
        footerText: `LeadComet automated reminder for ${job.business_name}`,
      });

      const res = await sendNotification(env, {
        channel: 'email',
        clientId: job.client_id,
        leadId: job.lead_id,
        messageType: 'owner_reminder',
        to: job.owner_email,
        from: env.FROM_EMAIL,
        replyTo: job.lead_email || job.reply_to_email,
        subject,
        bodyText,
        bodyHtml,
      });

      if (res.ok) {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'sent', sent_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`).bind(job.id).run();
        await logLeadEvent(env, job.client_id, job.lead_id, 'reminder_sent', 'cron', `Sent ${job.step_label} to ${job.owner_email} (${res.status})`);
        summary.sent++;
        summary.details.push({ jobId: job.id, type: job.job_type, label: job.step_label, lead: job.lead_name, status: res.status });
      } else {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'failed', last_error = ?, attempts = attempts + 1 WHERE id = ?`).bind(res.error || 'Send failed', job.id).run();
        summary.failed++;
      }
    } else if (job.job_type === 'estimate_followup') {
      if (job.lead_status !== 'estimate_sent' || !job.estimate_followups_enabled || !job.lead_email) {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'cancelled', last_error = 'Lead no longer awaiting estimate reply' WHERE id = ?`).bind(job.id).run();
        summary.skipped++;
        continue;
      }

      const vars = buildTemplateVars(
        { business_name: job.business_name, owner_name: job.owner_name, reply_to_email: job.reply_to_email, owner_phone: job.owner_phone },
        { name: job.lead_name, service: job.lead_service, message: job.lead_message, estimate_amount: job.estimate_amount }
      );
      const fromHeader = `${job.business_name} <${extractEmail(env.FROM_EMAIL || 'noreply@mail.bradshawworks.com')}>`;
      const subject = renderMergeTags(job.tpl_estimate_subject, vars);
      const bodyText = renderMergeTags(job.tpl_estimate_body, vars);
      const bodyHtml = renderEmailShell({
        title: `Checking in from ${job.business_name}`,
        preheader: `Quick follow-up on your ${job.lead_service || 'project'} estimate`,
        introHtml: plainTextToHtml(bodyText),
        detailRows: [
          { label: 'Project', value: job.lead_service },
          { label: 'Estimate', value: job.estimate_amount ? formatCurrency(job.estimate_amount) : '' },
          { label: 'Questions?', value: `Reply to ${job.reply_to_email}` },
        ],
        footerText: `Sent by ${job.business_name} via LeadComet (${job.step_label})`,
      });

      const res = await sendNotification(env, {
        channel: 'email',
        clientId: job.client_id,
        leadId: job.lead_id,
        messageType: 'estimate_followup',
        to: job.lead_email,
        from: fromHeader,
        replyTo: job.reply_to_email,
        subject,
        bodyText,
        bodyHtml,
      });

      if (res.ok) {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'sent', sent_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`).bind(job.id).run();
        await logLeadEvent(env, job.client_id, job.lead_id, 'followup_sent', 'cron', `Sent ${job.step_label} email to ${job.lead_email} (${res.status})`);
        summary.sent++;
        summary.details.push({ jobId: job.id, type: job.job_type, label: job.step_label, lead: job.lead_name, status: res.status });
      } else {
        await env.DB.prepare(`UPDATE scheduled_jobs SET status = 'failed', last_error = ?, attempts = attempts + 1 WHERE id = ?`).bind(res.error || 'Send failed', job.id).run();
        summary.failed++;
      }
    }
  }

  return summary;
}

function extractEmail(fromValue) {
  const match = String(fromValue || '').match(/<([^>]+)>/);
  return match ? match[1] : String(fromValue || 'noreply@mail.bradshawworks.com').trim();
}
