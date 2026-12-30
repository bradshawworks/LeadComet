# LeadComet v1

Multi-tenant automated lead follow-up & estimate tracking for static contractor websites — built specifically for **Bradshaw Works** (`leadcomet.bradshawworks.com`).

Runs **100% on free tiers**:
- **Cloudflare Workers** (API, `embed.js`, dashboard hosting, and Cron Triggers)
- **Cloudflare D1** (SQLite database — free up to 5M reads/day, 100K writes/day, 5 GB)
- **Resend** (email sending — free up to 3,000 emails/mo, 100/day, up to 3 domains)
- **Zero runtime npm dependencies** (only `wrangler` for dev/deploy)

---

## 1. Change Your Brand Color (1 File)

Open [`public/css/theme.css`](public/css/theme.css) and change the 3 hex values at the top:

```css
:root {
  --brand-hex: #004aad;           /* Exact Bradshaw Works logo blue */
  --brand-hex-hover: #003a8c;     /* Hover / pressed state */
  --brand-hex-text: #004aad;      /* High-contrast blue text on light mode */
  --brand-hex-dark-text: #6ea8fe; /* Readable lighter tint on dark mode */
}
```

Both **light mode** and **dark mode** update automatically. To match outgoing email buttons too, update `EMAIL_BRAND_HEX` at the top of [`src/lib/templates.js`](src/lib/templates.js).

---

## 2. Test Locally Right Now (\$0, No Accounts Needed)

```bash
cd leadcomet
npm install
cp .dev.vars.example .dev.vars
npm run db:init:local
npm run db:seed:local
npm run dev
```

Open **`http://localhost:8787`**:
- Click **Bradshaw Works Admin** to manage clients, copy embed snippets, inspect the simulated **Outbox**, preview HTML emails with clickable 1-tap action buttons, and click **Fast-Forward Next Job & Send** to watch reminders & estimate follow-ups fire instantly.
- Click **Summit Remodeling LLC** to see the contractor client dashboard (Leads pipeline, 30-day Report, adjustable `2h / 12h` reminders & `Day 3 / Day 7` estimate follow-ups, editable message templates).
- Open **`http://localhost:8787/demo.html`** to submit a real form through `/embed.js` just like a client's static site would!

---

## 3. Deploy Live to `leadcomet.bradshawworks.com` (\$0/mo)

### A. Push to GitHub
Create a new **private** GitHub repo (e.g., `leadcomet`) and push this folder:

```bash
git init
git add .
git commit -m "LeadComet v1"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/leadcomet.git
git push -u origin main
```

### B. Create the Cloudflare D1 Database
```bash
npx wrangler login
npm run db:create
```
Copy the printed `database_id` into `wrangler.toml` under `[[d1_databases]]`, then apply the schema:

```bash
npm run db:init:remote
```

*(Optional: edit `scripts/seed.sql` or run one SQL command to add your real admin login email — replace `you@bradshawworks.com`):*

```bash
npx wrangler d1 execute leadcomet-db --remote \
  --command "INSERT INTO users (email, name, role) VALUES ('you@bradshawworks.com', 'Bradshaw Works', 'admin');"
```

### C. Connect Your Subdomain (`leadcomet.bradshawworks.com`)
Make sure `bradshawworks.com` DNS is managed in Cloudflare, then uncomment the `routes` block in `wrangler.toml`:

```toml
routes = [
  { pattern = "leadcomet.bradshawworks.com", custom_domain = true }
]
```

### D. Turn On Free Real Emails (Resend)
1. Sign up free at **resend.com** (no card required — 3,000 emails/mo, 100/day).
2. Add **one** sending domain: `mail.bradshawworks.com`.
3. Paste the DNS records Resend shows into Cloudflare DNS and wait a minute for **Verified**.
   *(Tip: Using one subdomain means you NEVER have to verify each client's domain! Emails go out with `Reply-To` set directly to the contractor's real email.)*
4. Create a Resend API key and store secrets safely in Cloudflare:

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put ACTION_SECRET   # generate with: openssl rand -hex 32
```

5. Update `[vars]` in `wrangler.toml` for production:

```toml
APP_URL = "https://leadcomet.bradshawworks.com"
FROM_EMAIL = "LeadComet <noreply@mail.bradshawworks.com>"
ADMIN_EMAIL = "you@bradshawworks.com"
DEV_MODE = "false"
EMAIL_PROVIDER = "resend"
```

6. Deploy!
```bash
npm run deploy
```

*(Or connect the GitHub repo in Cloudflare Dashboard → Workers & Pages so every `git push` deploys automatically.)*

---

## 4. Attach LeadComet to Any Client's Static HTML Site

1. Sign in to `https://leadcomet.bradshawworks.com` as **Admin**.
2. Click **+ New Client**, fill in the business & owner email, and copy their snippet.
3. Paste `data-leadcomet="THEIR_KEY"` on their existing `<form>` and add one script tag before `</body>`:

```html
<form data-leadcomet="lc_mikespainting_abc123">
  <input name="name" required placeholder="Your Name" />
  <input name="email" type="email" required placeholder="Email" />
  <input name="phone" placeholder="Phone" />
  <input name="service" placeholder="Service Needed" />
  <textarea name="message" placeholder="Tell us about your project"></textarea>
  <button type="submit">Request Free Estimate</button>
</form>
<script src="https://leadcomet.bradshawworks.com/embed.js" defer></script>
```

Optional attributes on `<form>`:
- `data-redirect="/thanks.html"` — redirect to a custom thank-you page instead of showing inline text.
- Include `<input type="checkbox" name="sms_consent" />` whenever you're ready to collect SMS opt-in consent.

If a client cancels their subscription, simply click **Pause** in the Admin Console — leads keep saving safely, and automated emails stop immediately without touching their site.

---

## 5. How to Plug In SMS & Calling Later (Phase 2)

The codebase is already structured for paid add-ons:
- **Database ready:** `clients` has `sms_enabled`, `sms_from_number`, `a2p_status`, `voice_enabled`, `voice_forward_number`, `missed_call_textback_enabled`; `leads` has `sms_consent`, `sms_opted_out`, `preferred_channel`.
- **SMS adapter:** [`src/providers/sms.js`](src/providers/sms.js) already includes the Twilio REST API call and consent/opt-out guardrails. Complete **US A2P 10DLC** registration per contractor (+ add Privacy Policy, Terms & Conditions, and opt-in checkbox on their site), set `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN`, and set `SMS_PROVIDER = "twilio"`.
- **Voice / Calling hook:** [`src/providers/voice.js`](src/providers/voice.js) + `POST /api/webhooks/voice` are stubbed for click-to-call and missed-call text-back.

---

## Architecture Quick Reference

```text
migrations/0001_init.sql     D1 SQLite schema (clients, users, sessions, leads, scheduled_jobs, messages_log, lead_events)
scripts/seed.sql             Sample contractors & leads for local testing
src/index.js                 Worker fetch router + scheduled() cron handler
src/lib/scheduler.js         Instant confirm/alert + adjustable reminders & estimate follow-ups
src/lib/templates.js         Merge tags & branded HTML email shell
src/lib/auth.js              Passwordless magic links + HttpOnly session cookies
src/lib/crypto.js            Web Crypto SHA-256 & HMAC-SHA256 1-tap tokens
src/providers/               Pluggable email (Resend/sim), sms (Twilio stub), voice (stub)
src/routes/                  leads, auth, settings, actions (/a/:token), admin
public/                      Static dashboard UI, light/dark theme.css, demo.html, embed.js
```
