// Future-ready Voice / Calling provider adapter (click-to-call & missed-call text-back)
// Kept disabled in v1 for $0 cost.
//
// Plug-in points for Phase 2 / 3:
// - initiateClickToCall(): connect contractor's cell to lead's phone via Twilio Voice API
// - handleMissedCallWebhook(): receive Twilio call status="no-answer" and trigger instant SMS/email follow-up

export async function initiateCall(env, { to, from, forwardTo }) {
  const provider = String(env.VOICE_PROVIDER || 'disabled').toLowerCase();
  if (provider === 'disabled' || !provider) {
    return { ok: false, provider: 'disabled', status: 'skipped', error: 'Voice calling disabled in v1 ($0 mode).' };
  }
  return {
    ok: false,
    provider,
    status: 'skipped',
    error: `Voice bridge not configured yet (target=${to}, from=${from}, forward=${forwardTo}).`,
  };
}

export async function handleMissedCallWebhook(_env, _payload) {
  return { ok: true, handled: false, note: 'Missed-call text-back hook reserved for Phase 2.' };
}
