// Future-ready SMS provider adapter (Twilio / Telnyx plug-in point)
// Kept disabled in v1 for $0 cost and zero A2P 10DLC paperwork.
//
// To enable later:
// 1. Complete US A2P 10DLC Brand + Campaign registration for each contractor client
// 2. Add Privacy Policy + Terms URLs & explicit SMS opt-in checkbox on their static form
// 3. Set secrets: npx wrangler secret put TWILIO_ACCOUNT_SID && npx wrangler secret put TWILIO_AUTH_TOKEN
// 4. Set var SMS_PROVIDER = "twilio" in wrangler.toml

export async function sendSms(env, { to, from, bodyText, smsConsent = true, smsOptedOut = false }) {
  const provider = String(env.SMS_PROVIDER || 'disabled').toLowerCase();

  if (smsOptedOut) {
    return { ok: false, provider, status: 'skipped', error: 'Recipient opted out (STOP).' };
  }
  if (!smsConsent) {
    return { ok: false, provider, status: 'skipped', error: 'No TCPA/SMS opt-in consent recorded.' };
  }
  if (provider === 'disabled' || !provider) {
    return { ok: false, provider: 'disabled', status: 'skipped', error: 'SMS provider disabled in v1 ($0 mode).' };
  }

  if (provider === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && from) {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`;
    const auth = btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`);
    const body = new URLSearchParams({ To: to, From: from, Body: bodyText });

    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, provider: 'twilio', status: 'failed', error: data?.message || `Twilio HTTP ${res.status}` };
    }
    return { ok: true, provider: 'twilio', status: 'sent', providerMessageId: data?.sid || null };
  }

  return { ok: true, provider: 'simulated_sms', status: 'simulated', providerMessageId: `sms_sim_${Date.now()}` };
}
