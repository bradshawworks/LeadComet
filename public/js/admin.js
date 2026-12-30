// LeadComet Admin Console controller (public/admin.html)
(async function () {
  document.getElementById('brand-mark').innerHTML = LC.logoSvg;

  let isDev = false;
  let clientsCache = [];

  const me = await LC.api('/api/auth/me').catch(() => ({ authenticated: false }));
  if (!me.authenticated) {
    window.location.href = '/';
    return;
  }
  if (me.user.role !== 'admin') {
    window.location.href = '/app';
    return;
  }

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await LC.api('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  });

  // Tabs
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.nav-tab').forEach((t) => t.classList.toggle('active', t === btn));
      ['clients', 'outbox'].forEach((id) => {
        document.getElementById(`tab-${id}`).classList.toggle('hidden', id !== tab);
      });
      if (tab === 'outbox') loadOutbox();
      else loadOverview();
    });
  });

  async function loadOverview() {
    const data = await LC.api('/api/admin/overview');
    isDev = data.devMode;
    clientsCache = data.clients || [];

    const banner = document.getElementById('mode-banner');
    const emailMode = data.providers.email === 'resend' ? 'Resend Live' : 'Simulated ($0 Test Mode)';
    banner.innerHTML = `<span><strong>Email:</strong> ${LC.esc(emailMode)} &nbsp;&bull;&nbsp; <strong>SMS:</strong> ${LC.esc(data.providers.sms)} &nbsp;&bull;&nbsp; <strong>Voice:</strong> ${LC.esc(data.providers.voice)}</span><span class="xs muted">Set live keys in Cloudflare when ready to charge clients.</span>`;
    banner.classList.remove('hidden');

    document.getElementById('ff-cron-btn').classList.toggle('hidden', !isDev);

    const t = data.totals || {};
    document.getElementById('adm-active').textContent = t.active_clients || 0;
    document.getElementById('adm-total-clients').textContent = `${t.total_clients || 0} total accounts`;
    document.getElementById('adm-leads').textContent = t.total_leads || 0;
    document.getElementById('adm-unfollowed').textContent = `${t.unfollowed_leads || 0} awaiting reply`;
    document.getElementById('adm-jobs').textContent = t.pending_jobs || 0;
    document.getElementById('adm-won').textContent = LC.currency(t.total_won_value);
    document.getElementById('adm-msgs').textContent = `${t.messages_30d || 0} emails (30d)`;

    const tbody = document.getElementById('clients-tbody');
    if (!clientsCache.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty">No clients yet. Click <strong>+ New Client</strong> to add your first site!</td></tr>`;
      return;
    }

    tbody.innerHTML = clientsCache.map((c) => `
      <tr>
        <td>
          <div class="cell-primary">${LC.esc(c.business_name)}</div>
          <div class="cell-sub">${LC.esc(c.owner_name)} &bull; ${LC.esc(c.owner_email)}</div>
        </td>
        <td><span class="badge badge-${LC.esc(c.status)}">${LC.esc(c.status)}</span></td>
        <td class="small muted">${c.owner_reminder_hours.map((h) => `${h}h`).join('/')} &bull; Day ${c.estimate_followup_days.join('/')}</td>
        <td class="small"><strong>${c.total_leads}</strong> <span class="muted">(${c.new_leads} new)</span></td>
        <td class="fw-600">${LC.currency(c.won_value)}</td>
        <td class="small muted">${c.sms_enabled ? 'Live' : LC.esc(c.a2p_status.replace('_', ' '))}</td>
        <td class="text-right" style="white-space:nowrap;">
          <a class="btn btn-secondary btn-sm" href="/app?client_id=${c.id}">Dashboard</a>
          <button type="button" class="btn btn-ghost btn-sm" data-snippet="${c.id}">Snippet</button>
          <button type="button" class="btn btn-ghost btn-sm" data-toggle="${c.id}" data-next="${c.status === 'active' ? 'paused' : 'active'}">${c.status === 'active' ? 'Pause' : 'Resume'}</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-snippet]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const c = clientsCache.find((x) => x.id === Number(btn.dataset.snippet));
        if (!c) return;
        document.getElementById('snip-title').textContent = `${c.business_name} — Embed Snippet`;
        document.getElementById('snip-code').textContent = c.embed_snippet;
        document.getElementById('snippet-modal-backdrop').classList.remove('hidden');
      });
    });

    tbody.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await LC.api(`/api/admin/clients/${btn.dataset.toggle}`, {
          method: 'PATCH',
          body: { status: btn.dataset.next },
        });
        LC.toast(`Client ${btn.dataset.next === 'paused' ? 'paused' : 'resumed'}.`);
        loadOverview();
      });
    });
  }

  // Modals
  const cModal = document.getElementById('client-modal-backdrop');
  document.getElementById('new-client-btn').addEventListener('click', () => cModal.classList.remove('hidden'));
  document.getElementById('close-client-modal').addEventListener('click', () => cModal.classList.add('hidden'));
  cModal.addEventListener('click', (e) => { if (e.target === cModal) cModal.classList.add('hidden'); });

  const sModal = document.getElementById('snippet-modal-backdrop');
  document.getElementById('close-snippet-modal').addEventListener('click', () => sModal.classList.add('hidden'));
  sModal.addEventListener('click', (e) => { if (e.target === sModal) sModal.classList.add('hidden'); });
  document.getElementById('copy-modal-snip').addEventListener('click', () => {
    LC.copyText(document.getElementById('snip-code').textContent, 'Embed snippet copied!');
  });

  document.getElementById('new-client-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await LC.api('/api/admin/clients', {
        method: 'POST',
        body: {
          business_name: document.getElementById('c-biz').value,
          owner_name: document.getElementById('c-owner').value,
          owner_phone: document.getElementById('c-phone').value,
          owner_email: document.getElementById('c-email').value,
          website_url: document.getElementById('c-site').value,
          owner_reminder_hours: document.getElementById('c-rem').value,
          estimate_followup_days: document.getElementById('c-est').value,
        },
      });
      cModal.classList.add('hidden');
      e.target.reset();
      document.getElementById('c-rem').value = '2, 12';
      document.getElementById('c-est').value = '3, 7';
      await loadOverview();
      document.getElementById('snip-title').textContent = `${res.client.business_name} — Embed Snippet`;
      document.getElementById('snip-code').textContent = res.client.embed_snippet;
      sModal.classList.remove('hidden');
      LC.toast('Client created!');
    } catch (err) {
      LC.toast(err.message);
    }
  });

  // Outbox & Scheduler
  async function loadOutbox() {
    const data = await LC.api('/api/admin/outbox');
    const pBody = document.getElementById('pending-tbody');
    document.getElementById('pending-count').textContent = `${data.pendingJobs.length} queued`;

    if (!data.pendingJobs.length) {
      pBody.innerHTML = `<tr><td colspan="5" class="empty">No pending follow-up jobs right now.</td></tr>`;
    } else {
      pBody.innerHTML = data.pendingJobs.map((j) => `
        <tr>
          <td>${LC.esc(j.business_name)}</td>
          <td><strong>${LC.esc(j.lead_name)}</strong> <span class="xs muted">(${LC.esc(j.lead_status)})</span></td>
          <td class="small">${j.job_type === 'owner_reminder' ? 'Owner reminder' : 'Estimate follow-up'}</td>
          <td><span class="badge badge-pending">${LC.esc(j.step_label)}</span></td>
          <td class="small muted">${LC.relativeTime(j.run_at)}</td>
        </tr>
      `).join('');
    }

    const list = document.getElementById('outbox-list');
    if (!data.messages.length) {
      list.innerHTML = `<div class="empty">No outbound messages logged yet. Submit a test form on the demo site!</div>`;
      return;
    }

    list.innerHTML = data.messages.map((m) => `
      <div class="outbox-item">
        <div class="outbox-meta">
          <span class="badge badge-${LC.esc(m.status)}">${LC.esc(m.status)}</span>
          <span class="badge badge-lost">${LC.esc(m.message_type)}</span>
          <span>To: <strong>${LC.esc(m.to_address)}</strong></span>
          ${m.business_name ? `<span class="muted">&bull; ${LC.esc(m.business_name)}</span>` : ''}
          <span class="muted" style="margin-left:auto;">${LC.relativeTime(m.created_at)}</span>
        </div>
        <div class="outbox-subject">${LC.esc(m.subject || '(no subject)')}</div>
        <div class="outbox-preview">${LC.esc(m.body_text)}</div>
        ${m.body_html ? `<button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px;" data-preview="${m.id}">Preview HTML Email &amp; Action Buttons</button><div id="html-prev-${m.id}" class="hidden"></div>` : ''}
      </div>
    `).join('');

    list.querySelectorAll('[data-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = data.messages.find((x) => x.id === Number(btn.dataset.preview));
        const slot = document.getElementById(`html-prev-${btn.dataset.preview}`);
        if (!slot.classList.contains('hidden')) {
          slot.classList.add('hidden');
          btn.textContent = 'Preview HTML Email & Action Buttons';
          return;
        }
        const iframe = document.createElement('iframe');
        iframe.className = 'outbox-frame';
        iframe.setAttribute('sandbox', 'allow-top-navigation');
        iframe.srcdoc = msg.body_html;
        slot.innerHTML = '';
        slot.appendChild(iframe);
        slot.classList.remove('hidden');
        btn.textContent = 'Hide HTML Preview';
      });
    });
  }

  document.getElementById('refresh-outbox-btn').addEventListener('click', loadOutbox);
  document.getElementById('run-due-btn').addEventListener('click', async () => {
    const res = await LC.api('/api/admin/run-cron', { method: 'POST', body: { fast_forward: false } });
    LC.toast(`Checked ${res.checked} due job(s): ${res.sent} sent, ${res.skipped} skipped.`);
    loadOutbox();
  });
  document.getElementById('ff-cron-btn').addEventListener('click', async () => {
    const res = await LC.api('/api/admin/run-cron', { method: 'POST', body: { fast_forward: true } });
    LC.toast(`Fast-forwarded & sent ${res.sent} job(s)! Check the Outbox below.`);
    loadOutbox();
  });

  await loadOverview();
})();
