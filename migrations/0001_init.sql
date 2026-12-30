-- LeadComet v1 Schema (Cloudflare D1 / SQLite)
-- Designed for multi-tenant contractor websites with future-ready SMS & Voice hooks.

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  site_key TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  reply_to_email TEXT NOT NULL,
  owner_phone TEXT DEFAULT '',
  website_url TEXT DEFAULT '',
  allowed_origins TEXT DEFAULT '*',
  timezone TEXT DEFAULT 'America/Los_Angeles',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),

  -- Adjustable automation timing (JSON arrays)
  -- Defaults: owner reminders at 2h & 12h while lead is still "new"
  --           estimate follow-ups at 3d & 7d after status becomes "estimate_sent"
  owner_reminder_hours_json TEXT NOT NULL DEFAULT '[2, 12]',
  estimate_followup_days_json TEXT NOT NULL DEFAULT '[3, 7]',

  -- Notification channels (email active in v1; sms & voice ready to enable later)
  email_enabled INTEGER NOT NULL DEFAULT 1,
  lead_confirmation_enabled INTEGER NOT NULL DEFAULT 1,
  owner_alerts_enabled INTEGER NOT NULL DEFAULT 1,
  owner_reminders_enabled INTEGER NOT NULL DEFAULT 1,
  estimate_followups_enabled INTEGER NOT NULL DEFAULT 1,

  -- Future SMS / A2P 10DLC & Voice / Calling readiness columns
  sms_enabled INTEGER NOT NULL DEFAULT 0,
  sms_from_number TEXT DEFAULT '',
  a2p_status TEXT NOT NULL DEFAULT 'not_started' CHECK (a2p_status IN ('not_started', 'pending', 'approved', 'rejected')),
  voice_enabled INTEGER NOT NULL DEFAULT 0,
  voice_forward_number TEXT DEFAULT '',
  missed_call_textback_enabled INTEGER NOT NULL DEFAULT 0,

  -- Editable message templates (merge tags: {{lead_name}}, {{business_name}}, {{owner_name}}, {{reply_to_email}}, {{owner_phone}}, {{estimate_amount}}, {{service}}, {{message}})
  tpl_lead_confirm_subject TEXT NOT NULL DEFAULT 'We got your request — {{business_name}}',
  tpl_lead_confirm_body TEXT NOT NULL DEFAULT 'Hi {{lead_name}},

Thanks for reaching out to {{business_name}}! We received your request and {{owner_name}} will follow up with you shortly.

If you need anything urgent, just reply to this email or reach us at {{reply_to_email}}.

Best,
{{business_name}}',
  tpl_estimate_subject TEXT NOT NULL DEFAULT 'Checking in on your estimate from {{business_name}}',
  tpl_estimate_body TEXT NOT NULL DEFAULT 'Hi {{lead_name}},

Just wanted to check in and see if you had any questions about the estimate {{owner_name}} sent over from {{business_name}}.

Happy to walk through any details, adjust the scope, or get you on the schedule whenever you''re ready. Just reply to this email!

Best,
{{owner_name}}
{{business_name}}',
  tpl_sms_confirm TEXT NOT NULL DEFAULT 'Hi {{lead_name}}, thanks for contacting {{business_name}}! {{owner_name}} received your request and will reach out soon. Reply STOP to opt out.',
  tpl_sms_estimate TEXT NOT NULL DEFAULT 'Hi {{lead_name}}, checking in on your estimate from {{business_name}}. Any questions we can help with? Reply STOP to opt out.',

  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'client')),
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS magic_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  service TEXT DEFAULT '',
  message TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'estimate_sent', 'won', 'lost')),
  estimate_amount REAL,
  notes TEXT DEFAULT '',
  preferred_channel TEXT NOT NULL DEFAULT 'email' CHECK (preferred_channel IN ('email', 'sms', 'voice')),
  sms_consent INTEGER NOT NULL DEFAULT 0,
  sms_opted_out INTEGER NOT NULL DEFAULT 0,
  contacted_at TEXT,
  estimate_sent_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('owner_reminder', 'estimate_followup')),
  channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'sms', 'voice')),
  step_index INTEGER NOT NULL DEFAULT 0,
  step_label TEXT NOT NULL DEFAULT '',
  run_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'sms', 'voice')),
  provider TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'outbound' CHECK (direction IN ('outbound', 'inbound')),
  message_type TEXT NOT NULL,
  to_address TEXT NOT NULL,
  reply_to TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  body_text TEXT DEFAULT '',
  body_html TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent',
  provider_message_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lead_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_leads_client_status ON leads(client_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_due ON scheduled_jobs(status, run_at);
CREATE INDEX IF NOT EXISTS idx_jobs_lead ON scheduled_jobs(lead_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_client ON messages_log(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_lead ON lead_events(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_magic_hash ON magic_tokens(token_hash);
