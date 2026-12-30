// Email template engine & merge tag renderer
// Brand accent mirrors --brand-hex in public/css/theme.css (#004aad)

import { formatCurrency } from './http.js';

export const EMAIL_BRAND_HEX = '#004aad';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderMergeTags(template, data) {
  const map = {
    lead_name: data.lead_name || 'there',
    business_name: data.business_name || '',
    owner_name: data.owner_name || 'our team',
    reply_to_email: data.reply_to_email || '',
    owner_phone: data.owner_phone || '',
    estimate_amount: data.estimate_amount ? formatCurrency(data.estimate_amount) : '',
    service: data.service || 'your project',
    message: data.message || '',
  };
  return String(template || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key) => {
    const k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : '';
  });
}

export function plainTextToHtml(text) {
  return escapeHtml(text)
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 14px;line-height:1.55;">${para.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function renderEmailShell({ title, preheader = '', introHtml = '', detailRows = [], buttons = [], footerText = 'Sent via LeadComet' }) {
  const detailsBlock = detailRows.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0 20px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
        ${detailRows
          .filter((r) => r.value !== undefined && r.value !== null && String(r.value).trim() !== '')
          .map(
            (r) => `<tr>
              <td style="padding:9px 14px;font-size:13px;color:#64748b;width:120px;border-bottom:1px solid #e2e8f0;vertical-align:top;">${escapeHtml(r.label)}</td>
              <td style="padding:9px 14px;font-size:13px;color:#0f172a;font-weight:500;border-bottom:1px solid #e2e8f0;vertical-align:top;">${r.isHtml ? r.value : escapeHtml(r.value)}</td>
            </tr>`
          )
          .join('')}
      </table>`
    : '';

  const buttonsBlock = buttons.length
    ? `<div style="margin:22px 0 10px;">
        ${buttons
          .map((b) => {
            const bg = b.primary ? EMAIL_BRAND_HEX : '#f1f5f9';
            const fg = b.primary ? '#ffffff' : '#0f172a';
            const border = b.primary ? EMAIL_BRAND_HEX : '#cbd5e1';
            return `<a href="${escapeHtml(b.href)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 18px;border-radius:8px;background:${bg};color:${fg};border:1px solid ${border};text-decoration:none;font-size:14px;font-weight:600;">${escapeHtml(b.label)}</a>`;
          })
          .join('')}
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
        <tr><td style="height:4px;background:${EMAIL_BRAND_HEX};font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:26px 26px 22px;">
          <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#0f172a;">${escapeHtml(title)}</h1>
          <div style="font-size:14px;line-height:1.6;color:#334155;">${introHtml}</div>
          ${detailsBlock}
          ${buttonsBlock}
        </td></tr>
        <tr><td style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
          ${escapeHtml(footerText)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
