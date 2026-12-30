-- LeadComet v1 Demo Seed Data
-- Run locally with: npm run db:seed:local

-- 1. Two sample contractor clients
INSERT OR IGNORE INTO clients (
  id, slug, site_key, business_name, owner_name, owner_email, reply_to_email, owner_phone, website_url,
  status, owner_reminder_hours_json, estimate_followup_days_json, a2p_status
) VALUES
(
  1,
  'summit-remodeling',
  'lc_summit_demo_8f2a',
  'Summit Remodeling LLC',
  'Mike Carter',
  'mike@summitremodeling.demo',
  'mike@summitremodeling.demo',
  '(503) 555-0142',
  'http://localhost:8787/demo.html',
  'active',
  '[2, 12]',
  '[3, 7]',
  'not_started'
),
(
  2,
  'apex-painting',
  'lc_apex_demo_4c9d',
  'Apex Painting & Drywall',
  'Elena Rivera',
  'elena@apexpainting.demo',
  'elena@apexpainting.demo',
  '(503) 555-0188',
  'https://apexpainting.example',
  'active',
  '[1, 6, 24]',
  '[2, 5, 10]',
  'pending'
);

-- 2. Admin user (you) + two client owner logins
INSERT OR IGNORE INTO users (id, email, name, role, client_id) VALUES
  (1, 'admin@bradshawworks.com', 'Bradshaw Works Admin', 'admin', NULL),
  (2, 'mike@summitremodeling.demo', 'Mike Carter', 'client', 1),
  (3, 'elena@apexpainting.demo', 'Elena Rivera', 'client', 2);

-- 3. Realistic contractor leads
INSERT OR IGNORE INTO leads (
  id, client_id, name, email, phone, service, message, source_url, status, estimate_amount, notes,
  contacted_at, estimate_sent_at, closed_at, created_at, updated_at
) VALUES
  (
    1, 1, 'Sarah Jenkins', 'sarah.jenkins@example.com', '(503) 555-0211',
    'Kitchen Remodel', 'Looking to update cabinets, quartz countertops, and backsplash in our 1998 kitchen. Hoping to start in February.',
    'http://localhost:8787/demo.html', 'new', NULL, '',
    NULL, NULL, NULL, datetime('now', '-3 hours'), datetime('now', '-3 hours')
  ),
  (
    2, 1, 'David Thompson', 'dthompson@example.com', '(503) 555-0244',
    'Bathroom Remodel', 'Master bath walk-in tile shower conversion + double vanity.',
    'http://localhost:8787/demo.html', 'estimate_sent', 14800, 'Sent itemized quote with tile allowance options.',
    datetime('now', '-5 days'), datetime('now', '-4 days'), NULL, datetime('now', '-6 days'), datetime('now', '-4 days')
  ),
  (
    3, 1, 'Hannah Morales', 'hmorales@example.com', '(503) 555-0278',
    'Deck / Patio Build', 'Need a 14x18 composite deck replacing our old cedar one.',
    'http://localhost:8787/demo.html', 'won', 11250, 'Deposit paid! Scheduled for March 10.',
    datetime('now', '-18 days'), datetime('now', '-16 days'), datetime('now', '-10 days'), datetime('now', '-19 days'), datetime('now', '-10 days')
  ),
  (
    4, 1, 'Greg Peterson', 'greg.p@example.com', '(503) 555-0299',
    'Basement Finishing', 'Unfinished 650 sq ft basement — interested in framing, drywall, and recessed lights.',
    'http://localhost:8787/demo.html', 'contacted', NULL, 'Left voicemail, scheduled walkthrough for Friday 10am.',
    datetime('now', '-1 day'), NULL, NULL, datetime('now', '-1 day', '-4 hours'), datetime('now', '-1 day')
  ),
  (
    5, 2, 'Marcus Lee', 'marcus.lee@example.com', '(503) 555-0312',
    'Exterior Painting', 'Two-story craftsman exterior repaint, minor trim repair needed.',
    'https://apexpainting.example/quote', 'estimate_sent', 6400, 'Sent two options: Duration vs Emerald paint.',
    datetime('now', '-3 days'), datetime('now', '-2 days'), NULL, datetime('now', '-4 days'), datetime('now', '-2 days')
  ),
  (
    6, 2, 'Rachel Bennett', 'rachel.b@example.com', '(503) 555-0335',
    'Interior Painting', 'Living room, hallway, and 3 bedrooms — moving in next month.',
    'https://apexpainting.example', 'won', 3850, 'Signed contract, color samples picked.',
    datetime('now', '-12 days'), datetime('now', '-11 days'), datetime('now', '-7 days'), datetime('now', '-12 days'), datetime('now', '-7 days')
  );

-- 4. Sample pending scheduled jobs (so you can see & fast-forward them right away!)
INSERT OR IGNORE INTO scheduled_jobs (
  client_id, lead_id, job_type, channel, step_index, step_label, run_at, status
) VALUES
  (1, 1, 'owner_reminder', 'email', 0, '2h reminder', datetime('now', '-1 hour'), 'pending'),
  (1, 1, 'owner_reminder', 'email', 1, '12h reminder', datetime('now', '+9 hours'), 'pending'),
  (1, 2, 'estimate_followup', 'email', 0, 'Day 3 follow-up', datetime('now', '-1 day'), 'pending'),
  (1, 2, 'estimate_followup', 'email', 1, 'Day 7 follow-up', datetime('now', '+3 days'), 'pending'),
  (2, 5, 'estimate_followup', 'email', 0, 'Day 2 follow-up', datetime('now', '+2 hours'), 'pending'),
  (2, 5, 'estimate_followup', 'email', 1, 'Day 5 follow-up', datetime('now', '+3 days'), 'pending');

-- 5. Sample activity events
INSERT OR IGNORE INTO lead_events (client_id, lead_id, event_type, actor, summary, created_at) VALUES
  (1, 1, 'created', 'website', 'New lead submitted from demo.html', datetime('now', '-3 hours')),
  (1, 1, 'email_sent', 'system', 'Confirmation email sent to sarah.jenkins@example.com', datetime('now', '-3 hours')),
  (1, 1, 'email_sent', 'system', 'Instant alert email sent to mike@summitremodeling.demo', datetime('now', '-3 hours')),
  (1, 2, 'status_change', 'mike@summitremodeling.demo', 'Marked Estimate Sent ($14,800) — queued Day 3 & Day 7 follow-ups', datetime('now', '-4 days')),
  (1, 3, 'status_change', 'mike@summitremodeling.demo', 'Marked Won ($11,250) — cancelled remaining follow-ups', datetime('now', '-10 days'));

-- 6. Sample outbox log entries
INSERT OR IGNORE INTO messages_log (
  client_id, lead_id, channel, provider, direction, message_type, to_address, reply_to, subject, body_text, status, created_at
) VALUES
  (
    1, 1, 'email', 'simulated', 'outbound', 'lead_confirmation',
    'sarah.jenkins@example.com', 'mike@summitremodeling.demo',
    'We got your request — Summit Remodeling LLC',
    'Hi Sarah Jenkins,

Thanks for reaching out to Summit Remodeling LLC! We received your request and Mike Carter will follow up with you shortly.

If you need anything urgent, just reply to this email or reach us at mike@summitremodeling.demo.

Best,
Summit Remodeling LLC',
    'simulated', datetime('now', '-3 hours')
  ),
  (
    1, 1, 'email', 'simulated', 'outbound', 'owner_alert',
    'mike@summitremodeling.demo', 'sarah.jenkins@example.com',
    'New Lead: Sarah Jenkins — Kitchen Remodel',
    'New website lead for Summit Remodeling LLC!
Name: Sarah Jenkins
Email: sarah.jenkins@example.com
Phone: (503) 555-0211
Service: Kitchen Remodel
Message: Looking to update cabinets, quartz countertops, and backsplash in our 1998 kitchen.',
    'simulated', datetime('now', '-3 hours')
  );
