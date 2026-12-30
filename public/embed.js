/*! LeadComet Embed v1.0 — Drop-in static HTML form connector */
(function () {
  var scriptEl = document.currentScript || document.querySelector('script[src*="embed.js"]');
  var apiBase = '';
  try {
    apiBase = scriptEl && scriptEl.src ? new URL(scriptEl.src).origin : window.location.origin;
  } catch (e) {
    apiBase = window.location.origin;
  }

  function ensureMessageEl(form) {
    var existing = form.querySelector('.lc-embed-msg');
    if (existing) return existing;
    var el = document.createElement('div');
    el.className = 'lc-embed-msg';
    el.setAttribute('role', 'status');
    el.style.cssText = 'margin-top:12px;padding:11px 14px;border-radius:8px;font-size:14px;line-height:1.45;display:none;';
    form.appendChild(el);
    return el;
  }

  function showMsg(el, text, ok) {
    el.textContent = text;
    el.style.display = 'block';
    if (ok) {
      el.style.background = 'rgba(22, 163, 74, 0.12)';
      el.style.color = '#15803d';
      el.style.border = '1px solid rgba(22, 163, 74, 0.35)';
    } else {
      el.style.background = 'rgba(220, 38, 38, 0.10)';
      el.style.color = '#b91c1c';
      el.style.border = '1px solid rgba(220, 38, 38, 0.35)';
    }
  }

  function attachForm(form) {
    if (form.__lcAttached) return;
    form.__lcAttached = true;

    // Inject invisible honeypot field to block simple spam bots for free
    if (!form.querySelector('input[name="_hp"]')) {
      var hp = document.createElement('input');
      hp.type = 'text';
      hp.name = '_hp';
      hp.tabIndex = -1;
      hp.autocomplete = 'off';
      hp.setAttribute('aria-hidden', 'true');
      hp.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0;';
      form.appendChild(hp);
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var siteKey = form.getAttribute('data-leadcomet') || '';
      var endpoint = form.getAttribute('data-endpoint') || (apiBase + '/api/leads');
      var redirectUrl = form.getAttribute('data-redirect') || '';
      var submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
      var originalLabel = submitBtn ? (submitBtn.tagName === 'INPUT' ? submitBtn.value : submitBtn.textContent) : '';
      var msgEl = ensureMessageEl(form);

      if (submitBtn) {
        submitBtn.disabled = true;
        if (submitBtn.tagName === 'INPUT') submitBtn.value = 'Sending...';
        else submitBtn.textContent = 'Sending...';
      }

      var fd = new FormData(form);
      var payload = {
        site_key: siteKey,
        source_url: window.location.href,
      };
      fd.forEach(function (val, key) {
        payload[key] = val;
      });
      var consentBox = form.querySelector('input[name="sms_consent"]');
      if (consentBox) payload.sms_consent = consentBox.checked;

      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (result) {
          if (result.ok && result.data.ok) {
            if (redirectUrl) {
              window.location.href = redirectUrl;
              return;
            }
            form.reset();
            showMsg(msgEl, result.data.message || 'Thanks! We received your request and will be in touch soon.', true);
          } else {
            showMsg(msgEl, result.data.error || 'Sorry, something went wrong. Please try again.', false);
          }
        })
        .catch(function () {
          showMsg(msgEl, 'Unable to send right now. Please check your connection and try again.', false);
        })
        .finally(function () {
          if (submitBtn) {
            submitBtn.disabled = false;
            if (submitBtn.tagName === 'INPUT') submitBtn.value = originalLabel;
            else submitBtn.textContent = originalLabel;
          }
        });
    });
  }

  function init() {
    document.querySelectorAll('form[data-leadcomet]').forEach(attachForm);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
