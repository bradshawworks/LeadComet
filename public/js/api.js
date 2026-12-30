// Shared frontend utilities: API fetch wrapper, HTML escaping, formatting, toasts, brand mark

window.LC = {
  logoSvg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="16.5" cy="7.5" r="3.5" fill="currentColor" stroke="none"/><path d="M13 11 4 20"/><path d="M10.5 7.5 3 15"/><path d="M16.5 13.5 9 21"/></svg>`,

  esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  async api(path, options = {}) {
    const { headers: extraHeaders, body: rawBody, ...rest } = options;
    const res = await fetch(path, {
      credentials: 'same-origin',
      ...rest,
      headers: {
        ...(rawBody ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders || {}),
      },
      body: rawBody && typeof rawBody !== 'string' ? JSON.stringify(rawBody) : rawBody,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  currency(val) {
    const num = Number(val || 0);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(num);
  },

  statusLabel(status) {
    const map = {
      new: 'New',
      contacted: 'Contacted',
      estimate_sent: 'Estimate Sent',
      won: 'Won',
      lost: 'Lost',
    };
    return map[status] || status;
  },

  relativeTime(sqliteTs) {
    if (!sqliteTs) return '';
    const d = new Date(sqliteTs.replace(' ', 'T') + (sqliteTs.endsWith('Z') ? '' : 'Z'));
    if (Number.isNaN(d.getTime())) return sqliteTs;
    const diffSec = Math.round((d.getTime() - Date.now()) / 1000);
    const abs = Math.abs(diffSec);
    const future = diffSec > 0;
    const fmt = (n, unit) => (future ? `in ${n}${unit}` : `${n}${unit} ago`);
    if (abs < 60) return future ? 'due now' : 'just now';
    if (abs < 3600) return fmt(Math.round(abs / 60), 'm');
    if (abs < 86400) return fmt(Math.round(abs / 3600), 'h');
    return fmt(Math.round(abs / 86400), 'd');
  },

  toast(message) {
    let box = document.getElementById('lc-toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'lc-toasts';
      box.className = 'toast-container';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.remove(); }, 3200);
  },

  async copyText(text, label = 'Copied to clipboard!') {
    try {
      await navigator.clipboard.writeText(text);
      window.LC.toast(label);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      window.LC.toast(label);
    }
  },
};
