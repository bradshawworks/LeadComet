// Email provider adapter: supports "simulated" (free local outbox) and "resend" (free tier 3,000/mo, 100/day)

export async function sendEmail(env, { to, from, replyTo, subject, bodyText, bodyHtml }) {
  const provider = String(env.EMAIL_PROVIDER || 'simulated').toLowerCase();
  const sender = from || env.FROM_EMAIL || 'LeadComet <noreply@mail.bradshawworks.com>';

  if (provider === 'resend' && env.RESEND_API_KEY) {
    const payload = {
      from: sender,
      to: Array.isArray(to) ? to : [to],
      subject,
      text: bodyText,
      html: bodyHtml,
    };
    if (replyTo) payload.reply_to = replyTo;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        provider: 'resend',
        status: 'failed',
        error: data?.message || `Resend HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      provider: 'resend',
      status: 'sent',
      providerMessageId: data?.id || null,
    };
  }

  // Zero-cost local / staging simulation mode (writes to messages_log so you can inspect & click links)
  return {
    ok: true,
    provider: 'simulated',
    status: 'simulated',
    providerMessageId: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  };
}
