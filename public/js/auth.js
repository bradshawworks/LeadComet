// Login page controller (public/index.html)
(async function () {
  const brandMark = document.getElementById('brand-mark');
  if (brandMark) brandMark.innerHTML = LC.logoSvg;

  const alertBox = document.getElementById('auth-alert');
  const showAlert = (html, type = '') => {
    alertBox.className = `banner ${type}`;
    alertBox.innerHTML = html;
    alertBox.classList.remove('hidden');
  };

  // Redirect automatically if already signed in
  try {
    const me = await LC.api('/api/auth/me');
    if (me.authenticated) {
      window.location.href = me.user.role === 'admin' ? '/admin' : '/app';
      return;
    }
    if (me.devMode) {
      const { accounts } = await LC.api('/api/auth/dev-accounts');
      if (accounts && accounts.length) {
        const sec = document.getElementById('dev-login-section');
        const list = document.getElementById('dev-account-list');
        sec.classList.remove('hidden');
        list.innerHTML = accounts.map((a) => `
          <button type="button" class="demo-account-btn" data-email="${LC.esc(a.email)}">
            <span>
              <strong style="display:block;font-size:.9rem;">${LC.esc(a.role === 'admin' ? a.name : (a.business_name || a.name))}</strong>
              <span class="xs muted">${LC.esc(a.email)}</span>
            </span>
            <span class="badge ${a.role === 'admin' ? 'badge-simulated' : 'badge-active'}">${a.role === 'admin' ? 'Admin' : 'Client'}</span>
          </button>
        `).join('');

        list.querySelectorAll('.demo-account-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const res = await LC.api('/api/auth/dev-login', {
                method: 'POST',
                body: { email: btn.dataset.email },
              });
              window.location.href = res.redirectTo;
            } catch (err) {
              showAlert(LC.esc(err.message), 'banner-error');
              btn.disabled = false;
            }
          });
        });
      }
    }
  } catch (err) {
    console.error(err);
  }

  // Magic link form submit
  const form = document.getElementById('magic-form');
  const submitBtn = document.getElementById('magic-submit');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending...';
    try {
      const res = await LC.api('/api/auth/request-link', {
        method: 'POST',
        body: { email },
      });
      let msg = LC.esc(res.message);
      if (res.devLoginUrl) {
        msg += `<div style="margin-top:8px;width:100%;"><a class="btn btn-primary btn-sm" href="${LC.esc(res.devLoginUrl)}">Open Simulated Sign-In Link &rarr;</a></div>`;
      }
      showAlert(msg, 'banner-success');
    } catch (err) {
      showAlert(LC.esc(err.message), 'banner-error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send Sign-In Link';
    }
  });
})();
