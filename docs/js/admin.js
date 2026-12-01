/* Administrace – směrování podle adresy (#/…) a spuštění. Načítá se jako poslední. */
(function (A) {
  'use strict';

  const { S, app, dialog, getToken, call, showLogin, updateBar, errorBox } = A;

  // =====================================================================
  // Směrování
  // =====================================================================

  async function route() {
    if (!getToken()) { showLogin(); return; }
    const h = location.hash.replace(/^#/, '') || '/';
    if (dialog.open) dialog.close();
    document.querySelectorAll('#nav a[href^="#"]').forEach((a) => {
      const target = a.getAttribute('href').slice(1);
      const inClub = h.startsWith('/klub') || h === '/akce/nova-klub' || (S.current && S.current.event && S.current.event.kind === 'club' && h.startsWith('/akce/'));
      const on = target === '/' ? !h.startsWith('/spravci') && !inClub : target === '/klub' ? inClub : h.startsWith(target);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.body.classList.remove('print-receipts');
    try {
      if (!S.me && h !== '/') {
        S.me = (await call('me')).user;
        updateBar();
      }
      let m;
      if (h === '/') await A.viewEvents('events');
      else if (h === '/klub') await A.viewEvents('club');
      else if (h === '/akce/nova') await A.viewEditor(null);
      else if (h === '/akce/nova-klub') await A.viewEditor(null, { kind: 'club' });
      else if ((m = h.match(/^\/akce\/([^/]+)\/upravit$/))) await A.viewEditor(m[1]);
      else if ((m = h.match(/^\/akce\/([^/]+)\/platby$/))) await A.viewPayments(m[1]);
      else if ((m = h.match(/^\/akce\/([^/]+)\/prezence(?:\/([a-z]+))?$/))) await A.viewPresence(m[1], m[2]);
      else if ((m = h.match(/^\/akce\/([^/]+)\/doklady\/([^/]+)$/))) await A.viewReceipts(m[1], m[2]);
      else if ((m = h.match(/^\/akce\/([^/]+)\/prazdne-doklady\/(\d+)\/([01]{2})$/))) await A.viewBlankReceipts(m[1], m[2], m[3]);
      else if ((m = h.match(/^\/akce\/([^/]+)$/))) await A.viewEvent(m[1]);
      else if (h === '/spravci') await A.viewUsers();
      else location.hash = '#/';
      window.scrollTo(0, 0);
    } catch (e) {
      if (e.code !== 'auth') app.innerHTML = errorBox(e) + '<p><a href="#/">← Zpět na přehled</a></p>';
    }
  }

  window.addEventListener('hashchange', route);
  window.Api.loadConfig().then((c) => { S.cfg = c; route(); }).catch((e) => { app.innerHTML = errorBox(e); });

  Object.assign(A, { route });
})(window.Admin);
