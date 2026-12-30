// LeadComet Main Cloudflare Worker Entry Point
// - Serves API routes (/api/*), 1-tap action links (/a/:token), magic link verification (/auth/verify)
// - Serves static dashboard UI & drop-in /embed.js from ./public via ASSETS binding
// - Runs scheduled() Cron Trigger to send overdue owner reminders & estimate follow-ups

import { json, corsHeaders, getAppUrl } from './lib/http.js';
import { processDueJobs } from './lib/scheduler.js';
import { handleAuthMe, handleRequestMagicLink, handleVerifyMagicLink, handleDevQuickLogin, handleDevAccounts, handleLogout } from './routes/auth.js';
import { handlePublicLeadSubmit, handleListLeads, handleGetLead, handleUpdateLead, handleDeleteLead, handleExportLeadsCsv } from './routes/leads.js';
import { handleActionGet, handleActionPost } from './routes/actions.js';
import { handleGetSettings, handleUpdateSettings, handleMonthlyReport } from './routes/settings.js';
import { handleAdminOverview, handleAdminCreateClient, handleAdminUpdateClient, handleAdminDeleteClient, handleAdminOutbox, handleAdminRunCron } from './routes/admin.js';
import { handleMissedCallWebhook } from './providers/voice.js';

export default {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    try {
      // CORS preflight for static client website form submissions
      if (method === 'OPTIONS' && path === '/api/leads') {
        return new Response(null, { status: 204, headers: corsHeaders('*') });
      }

      // Public health check
      if (method === 'GET' && path === '/api/health') {
        return json({ ok: true, app: 'LeadComet', emailProvider: env.EMAIL_PROVIDER || 'simulated' });
      }

      // Public form capture endpoint
      if (method === 'POST' && path === '/api/leads') {
        return await handlePublicLeadSubmit(request, env);
      }

      // Future Voice / Missed-call webhook hook
      if (method === 'POST' && path === '/api/webhooks/voice') {
        const payload = await request.json().catch(() => ({}));
        return json(await handleMissedCallWebhook(env, payload));
      }

      // Magic-link verification & 1-tap email action routes
      if (method === 'GET' && path === '/auth/verify') {
        return await handleVerifyMagicLink(request, env);
      }
      const actionMatch = path.match(/^\/a\/([^/]+)$/);
      if (actionMatch) {
        const token = decodeURIComponent(actionMatch[1]);
        if (method === 'GET') return await handleActionGet(request, env, token);
        if (method === 'POST') return await handleActionPost(request, env, token);
      }

      // Auth API
      if (method === 'GET' && path === '/api/auth/me') return await handleAuthMe(request, env);
      if (method === 'GET' && path === '/api/auth/dev-accounts') return await handleDevAccounts(request, env);
      if (method === 'POST' && path === '/api/auth/request-link') return await handleRequestMagicLink(request, env);
      if (method === 'POST' && path === '/api/auth/dev-login') return await handleDevQuickLogin(request, env);
      if (method === 'POST' && path === '/api/auth/logout') return await handleLogout(request, env);

      // Leads API (authenticated)
      if (method === 'GET' && path === '/api/leads') return await handleListLeads(request, env);
      if (method === 'GET' && path === '/api/leads/export.csv') return await handleExportLeadsCsv(request, env);
      const leadMatch = path.match(/^\/api\/leads\/(\d+)$/);
      if (leadMatch) {
        const leadId = Number(leadMatch[1]);
        if (method === 'GET') return await handleGetLead(request, env, leadId);
        if (method === 'PATCH') return await handleUpdateLead(request, env, leadId);
        if (method === 'DELETE') return await handleDeleteLead(request, env, leadId);
      }

      // Settings & Monthly Report API
      if (method === 'GET' && path === '/api/settings') return await handleGetSettings(request, env);
      if (method === 'PATCH' && path === '/api/settings') return await handleUpdateSettings(request, env);
      if (method === 'GET' && path === '/api/report/monthly') return await handleMonthlyReport(request, env);

      // Admin Console API
      if (method === 'GET' && path === '/api/admin/overview') return await handleAdminOverview(request, env);
      if (method === 'POST' && path === '/api/admin/clients') return await handleAdminCreateClient(request, env);
      const adminClientMatch = path.match(/^\/api\/admin\/clients\/(\d+)$/);
      if (adminClientMatch) {
        const clientId = Number(adminClientMatch[1]);
        if (method === 'PATCH') return await handleAdminUpdateClient(request, env, clientId);
        if (method === 'DELETE') return await handleAdminDeleteClient(request, env, clientId);
      }
      if (method === 'GET' && path === '/api/admin/outbox') return await handleAdminOutbox(request, env);
      if (method === 'POST' && path === '/api/admin/run-cron') return await handleAdminRunCron(request, env);

      // Fall through to static assets (/, /app.html, /admin.html, /demo.html, /embed.js, /css/*, /js/*)
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error('LeadComet error:', err);
      return json({ ok: false, error: err?.message || 'Internal server error' }, 500);
    }
  },

  async scheduled(_event, env, ctx) {
    const appUrl = getAppUrl(env, null);
    ctx.waitUntil(processDueJobs(env, appUrl, 50));
  },
};
