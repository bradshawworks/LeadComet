// Unified notification dispatcher — logs every attempt to D1 messages_log

import { sendEmail } from './email.js';
import { sendSms } from './sms.js';
import { initiateCall } from './voice.js';

export async function sendNotification(env, params) {
  const {
    channel = 'email',
    clientId = null,
    leadId = null,
    messageType = 'generic',
    to,
    from = '',
    replyTo = '',
    subject = '',
    bodyText = '',
    bodyHtml = '',
    smsConsent = true,
    smsOptedOut = false,
  } = params;

  let result;
  if (channel === 'email') {
    result = await sendEmail(env, { to, from, replyTo, subject, bodyText, bodyHtml });
  } else if (channel === 'sms') {
    result = await sendSms(env, { to, from, bodyText, smsConsent, smsOptedOut });
  } else if (channel === 'voice') {
    result = await initiateCall(env, { to, from, forwardTo: replyTo });
  } else {
    result = { ok: false, provider: 'unknown', status: 'failed', error: `Unsupported channel: ${channel}` };
  }

  await env.DB.prepare(
    `INSERT INTO messages_log
      (client_id, lead_id, channel, provider, direction, message_type, to_address, reply_to, subject, body_text, body_html, status, provider_message_id, error)
     VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    clientId,
    leadId,
    channel,
    result.provider || 'unknown',
    messageType,
    String(to || ''),
    String(replyTo || ''),
    String(subject || ''),
    String(bodyText || ''),
    String(bodyHtml || ''),
    result.status || (result.ok ? 'sent' : 'failed'),
    result.providerMessageId || null,
    result.error || null
  ).run();

  return result;
}
