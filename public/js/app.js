// LeadComet Client Dashboard controller (public/app.html)
(async function () {
  document.getElementById('brand-mark').innerHTML = LC.logoSvg;

  const params = new URLSearchParams(window.location.search);
  const adminClientId = params.get('client_id');
  const querySuffix = adminClientId ? `?client_id=${encodeURIComponent(adminClientId)}` : '';

  let me = null;
  let currentStatus = '';
  let activeLeadId = null;
  let reminderHours = [2, 12];
  let followupDays = [3, 7];

  try {
    me = await LC.api('/api/auth/me');
    if (!me.authenticated) {
      window.location.href = '/';
      return;
    }
    if (me.user.role === 'admin' && !adminClientId) {
      window.location.href = '/admin';
      return;
    }
    if (me.user.role === 'admin') {
      document.getElementById('admin-back-link').classList.remove('hidden');
    }
    document.getElementById('export-csv-btn').href = `/api/leads/export.csv${querySuffix}`;
  } catch {
    window.location.href = '/';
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
      ['leads', 'report', 'settings'].forEach((id) => {
        document.getElementById(`tab-${id}`).classList.toggle('hidden', id !== tab);
      });
      if (tab === 'report') loadReport();
      if (tab === 'settings') loadSettings();
      if (tab === 'leads') loadLeads();
    });
  });

  // Merge tags helper
  const MERGE_TAGS = ['{{lead_name}}', '{{business_name}}', '{{owner_name}}', '{{reply_to_email}}', '{{owner_phone}}', '{{estimate_amount}}', '{{service}}'];
  document.getElementById('merge-tags').innerHTML = MERGE_TAGS.map((t) => `<button type="button" class="tag-chip" data-tag="${t}">${t}</button>`).join('');
  document.querySelectorAll('.tag-chip').forEach((chip) => {
    chip.addEventListener('click', () => LC.copyText(chip.dataset.tag, `Copied ${chip.dataset.tag}`));
  });

  // Status filter pills & search
  document.querySelectorAll('#status-filters .pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      currentStatus = pill.dataset.status;
      document.querySelectorAll('#status-filters .pill').forEach((p) => p.classList.toggle('active', p === pill));
      loadLeads();
    });
  });

  let searchTimer = null;
  document.getElementById('lead-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadLeads, 200);
  });
  document.getElementById('refresh-leads-btn').addEventListener('click', loadLeads);

  async function loadLeads() {
    const q = document.getElementById('lead-search').value.trim();
    const qs = new URLSearchParams();
    if (adminClientId) qs.set('client_id', adminClientId);
    if (currentStatus) qs.set('status', currentStatus);
    if (q) qs.set('q', q);

    const data = await LC.api(`/api/leads?${qs.toString()}`);
    const s = data.stats || {};
    document.getElementById('kpi-new').textContent = s.new_count || 0;
    document.getElementById('kpi-open-value').textContent = LC.currency(s.open_estimate_value);
    document.getElementById('kpi-open-count').textContent = `${s.estimate_count || 0} estimate${s.estimate_count === 1 ? '' : 's'} awaiting reply`;
    document.getElementById('kpi-won-value').textContent = LC.currency(s.won_value);
    document.getElementById('kpi-won-count').textContent = `${s.won_count || 0} closed job${s.won_count === 1 ? '' : 's'}`;
    document.getElementById('kpi-30d').textContent = s.last_30d_leads || 0;
    document.getElementById('kpi-total').textContent = `${s.total || 0} total all time`;

    const tbody = document.getElementById('leads-tbody');
    if (!data.leads || !data.leads.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">No leads match this filter yet. Try submitting one on the <a href="/demo">demo website</a>!</td></tr>`;
      return;
    }

    tbody.innerHTML = data.leads.map((l) => `
      <tr data-lead-id="${l.id}">
        <td>
          <div class="cell-primary">${LC.esc(l.name)}</div>
          <div class="cell-sub">${LC.esc(l.email || l.phone || '')}</div>
        </td>
        <td>${LC.esc(l.service || 'General Inquiry')}</td>
        <td><span class="badge badge-${LC.esc(l.status)}">${LC.esc(LC.statusLabel(l.status))}</span></td>
        <td class="fw-600">${l.estimate_amount ? LC.currency(l.estimate_amount) : '<span class="muted">—</span>'}</td>
        <td class="small muted">${l.pending_jobs > 0 ? `${l.pending_jobs} queued (${LC.relativeTime(l.next_job_at)})` : '—'}</td>
        <td class="small muted">${LC.relativeTime(l.created_at)}</td>
      </tr>
    `).join('');

    tbody.querySelectorAll('tr[data-lead-id]').forEach((row) => {
      row.addEventListener('click', () => openLeadDrawer(Number(row.dataset.leadId)));
    });
  }

  // Lead detail drawer
  const backdrop = document.getElementById('lead-drawer-backdrop');
  document.getElementById('d-close').addEventListener('click', () => backdrop.classList.add('hidden'));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.classList.add('hidden'); });

  async function openLeadDrawer(leadId) {
    activeLeadId = leadId;
    const data = await LC.api(`/api/leads/${leadId}`);
    const l = data.lead;
    document.getElementById('d-name').textContent = l.name;
    document.getElementById('d-contact').textContent = [l.email, l.phone].filter(Boolean).join(' • ') || 'No contact info';
    document.getElementById('d-status').value = l.status;
    document.getElementById('d-amount').value = l.estimate_amount ?? '';
    document.getElementById('d-notes').value = l.notes || '';
    document.getElementById('d-service').textContent = l.service || 'General Inquiry';
    document.getElementById('d-message').textContent = l.message || '(No message included)';

    const qa = document.getElementById('d-quick-actions');
    qa.innerHTML = [
      l.phone ? `<a class="btn btn-secondary btn-sm" href="tel:${LC.esc(l.phone)}">Call ${LC.esc(l.phone)}</a>` : '',
      l.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${LC.esc(l.email)}">Email Lead</a>` : '',
    ].join('');

    const jobsBox = document.getElementById('d-jobs');
    if (!data.jobs || !data.jobs.length) {
      jobsBox.innerHTML = `<p class="small muted">No automations queued for this lead.</p>`;
    } else {
      jobsBox.innerHTML = data.jobs.map((j) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);font-size:.83rem;">
          <span><strong>${LC.esc(j.step_label || j.job_type)}</strong> <span class="muted">(${j.job_type === 'owner_reminder' ? 'Owner reminder' : 'Estimate follow-up'})</span></span>
          <span style="display:flex;align-items:center;gap:8px;">
            <span class="muted xs">${LC.relativeTime(j.run_at)}</span>
            <span class="badge badge-${LC.esc(j.status)}">${LC.esc(j.status)}</span>
          </span>
        </div>
      `).join('');
    }

    const evBox = document.getElementById('d-events');
    evBox.innerHTML = (data.events || []).map((e) => `
      <li><span class="timeline-dot"></span><span>${LC.esc(e.summary)} <span class="muted xs">• ${LC.relativeTime(e.created_at)}</span></span></li>
    `).join('') || `<li class="muted">No events recorded yet.</li>`;

    backdrop.classList.remove('hidden');
  }

  document.getElementById('d-save-btn').addEventListener('click', async () => {
    if (!activeLeadId) return;
    const btn = document.getElementById('d-save-btn');
    btn.disabled = true;
    try {
      await LC.api(`/api/leads/${activeLeadId}`, {
        method: 'PATCH',
        body: {
          status: document.getElementById('d-status').value,
          estimate_amount: document.getElementById('d-amount').value,
          notes: document.getElementById('d-notes').value,
        },
      });
      LC.toast('Lead updated!');
      await openLeadDrawer(activeLeadId);
      await loadLeads();
    } catch (err) {
      LC.toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('d-delete-btn').addEventListener('click', async () => {
    if (!activeLeadId || !confirm('Delete this lead permanently?')) return;
    await LC.api(`/api/leads/${activeLeadId}`, { method: 'DELETE' });
    backdrop.classList.add('hidden');
    LC.toast('Lead deleted.');
    loadLeads();
  });

  // Report tab
  async function loadReport() {
    const r = await LC.api(`/api/report/monthly${querySuffix}`);
    const total = r.leads_30d || 0;
    const followed = r.followed_up_30d || 0;
    const rate = total > 0 ? Math.round((followed / total) * 100) : 0;
    document.getElementById('rep-leads').textContent = total;
    document.getElementById('rep-rate').textContent = `${rate}%`;
    document.getElementById('rep-followed').textContent = `${followed} of ${total} followed up`;
    document.getElementById('rep-msgs').textContent = r.automated_messages_sent || 0;
    document.getElementById('rep-won').textContent = LC.currency(r.revenue_won);
    document.getElementById('rep-jobs').textContent = `${r.jobs_won || 0} job${r.jobs_won === 1 ? '' : 's'} closed`;
    document.getElementById('rep-open-copy').textContent = `${r.business_name} currently has ${r.estimates_open || 0} open estimate(s) totaling ${LC.currency(r.open_estimate_value)} from the past 30 days.`;
  }

  // Timing chip editors
  function renderStepChips() {
    document.getElementById('reminder-chips').innerHTML = reminderHours.map((h, i) => `
      <span class="step-chip">${h}h <button type="button" data-rm-rem="${i}" aria-label="Remove">&times;</button></span>
    `).join('');
    document.getElementById('followup-chips').innerHTML = followupDays.map((d, i) => `
      <span class="step-chip">Day ${d} <button type="button" data-rm-est="${i}" aria-label="Remove">&times;</button></span>
    `).join('');

    document.querySelectorAll('[data-rm-rem]').forEach((b) => {
      b.addEventListener('click', () => {
        if (reminderHours.length <= 1) return LC.toast('Keep at least 1 reminder or turn off the toggle.');
        reminderHours.splice(Number(b.dataset.rmRem), 1);
        renderStepChips();
      });
    });
    document.querySelectorAll('[data-rm-est]').forEach((b) => {
      b.addEventListener('click', () => {
        if (followupDays.length <= 1) return LC.toast('Keep at least 1 follow-up or turn off the toggle.');
        followupDays.splice(Number(b.dataset.rmEst), 1);
        renderStepChips();
      });
    });
  }

  document.getElementById('add-reminder-btn').addEventListener('click', () => {
    const val = Number(document.getElementById('add-reminder-hour').value);
    if (!Number.isFinite(val) || val < 0.25 || val > 168) return LC.toast('Enter hours between 0.25 and 168.');
    reminderHours = [...new Set([...reminderHours, val])].sort((a, b) => a - b).slice(0, 6);
    document.getElementById('add-reminder-hour').value = '';
    renderStepChips();
  });

  document.getElementById('add-followup-btn').addEventListener('click', () => {
    const val = Math.round(Number(document.getElementById('add-followup-day').value));
    if (!Number.isFinite(val) || val < 1 || val > 90) return LC.toast('Enter days between 1 and 90.');
    followupDays = [...new Set([...followupDays, val])].sort((a, b) => a - b).slice(0, 6);
    document.getElementById('add-followup-day').value = '';
    renderStepChips();
  });

  // Settings tab
  async function loadSettings() {
    const data = await LC.api(`/api/settings${querySuffix}`);
    const c = data.client;
    document.getElementById('nav-business-name').textContent = c.business_name;
    document.getElementById('leads-heading').textContent = c.business_name;
    document.getElementById('paused-banner').classList.toggle('hidden', c.status === 'active');

    document.getElementById('s-business-name').value = c.business_name;
    document.getElementById('s-owner-name').value = c.owner_name;
    document.getElementById('s-owner-phone').value = c.owner_phone || '';
    document.getElementById('s-owner-email').value = c.owner_email;
    document.getElementById('s-reply-to').value = c.reply_to_email;
    document.getElementById('s-confirm-enabled').checked = c.lead_confirmation_enabled;
    document.getElementById('s-alert-enabled').checked = c.owner_alerts_enabled;
    document.getElementById('s-reminders-enabled').checked = c.owner_reminders_enabled;
    document.getElementById('s-followups-enabled').checked = c.estimate_followups_enabled;
    document.getElementById('s-confirm-subject').value = c.tpl_lead_confirm_subject;
    document.getElementById('s-confirm-body').value = c.tpl_lead_confirm_body;
    document.getElementById('s-est-subject').value = c.tpl_estimate_subject;
    document.getElementById('s-est-body').value = c.tpl_estimate_body;
    document.getElementById('s-sms-confirm').value = c.tpl_sms_confirm;
    document.getElementById('s-voice-forward').value = c.voice_forward_number || '';
    document.getElementById('s-embed-snippet').textContent = c.embed_snippet;

    const emailBadge = document.getElementById('ch-email-badge');
    emailBadge.textContent = data.providers.email === 'resend' ? 'Resend Live' : 'Simulated ($0)';
    document.getElementById('ch-sms-badge').textContent = c.sms_enabled ? 'Enabled' : `A2P: ${c.a2p_status.replace('_', ' ')}`;
    document.getElementById('ch-voice-badge').textContent = c.voice_enabled ? 'Enabled' : 'Phase 2';

    reminderHours = [...c.owner_reminder_hours];
    followupDays = [...c.estimate_followup_days];
    renderStepChips();
  }

  document.getElementById('copy-snippet-btn').addEventListener('click', () => {
    LC.copyText(document.getElementById('s-embed-snippet').textContent, 'Embed snippet copied!');
  });

  document.getElementById('save-settings-btn').addEventListener('click', async () => {
    const btn = document.getElementById('save-settings-btn');
    btn.disabled = true;
    try {
      await LC.api('/api/settings', {
        method: 'PATCH',
        body: {
          ...(adminClientId ? { client_id: Number(adminClientId) } : {}),
          business_name: document.getElementById('s-business-name').value,
          owner_name: document.getElementById('s-owner-name').value,
          owner_phone: document.getElementById('s-owner-phone').value,
          owner_email: document.getElementById('s-owner-email').value,
          reply_to_email: document.getElementById('s-reply-to').value,
          owner_reminder_hours: reminderHours,
          estimate_followup_days: followupDays,
          lead_confirmation_enabled: document.getElementById('s-confirm-enabled').checked,
          owner_alerts_enabled: document.getElementById('s-alert-enabled').checked,
          owner_reminders_enabled: document.getElementById('s-reminders-enabled').checked,
          estimate_followups_enabled: document.getElementById('s-followups-enabled').checked,
          tpl_lead_confirm_subject: document.getElementById('s-confirm-subject').value,
          tpl_lead_confirm_body: document.getElementById('s-confirm-body').value,
          tpl_estimate_subject: document.getElementById('s-est-subject').value,
          tpl_estimate_body: document.getElementById('s-est-body').value,
          tpl_sms_confirm: document.getElementById('s-sms-confirm').value,
          voice_forward_number: document.getElementById('s-voice-forward').value,
        },
      });
      LC.toast('Settings saved!');
    } catch (err) {
      LC.toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Boot
  await Promise.all([loadSettings(), loadLeads()]);
})();
