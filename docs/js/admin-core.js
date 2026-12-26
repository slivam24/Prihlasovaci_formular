/* Administrace – jádro: přihlášení a volání API, sdílený stav (A.S) a pomocné funkce.
 * Ostatní části administrace (admin-*.js) a směrování (admin.js) používají window.Admin. */
(function () {
  'use strict';

  /** @type {any} */
  const A = (window.Admin = window.Admin || {});
  // stav sdílený mezi částmi administrace
  const S = (A.S = { cfg: {}, me: null, pendingImport: null, current: null, playerDb: null });


  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = window.escapeHtml;
  const R = window.Rules;
  const app = $('#app');
  const dialog = $('#dialog');
  const TOKEN_KEY = 'adminIdToken';

  // Data už jednou načtená v této záložce: stránka se ukáže hned a na pozadí se obnoví.
  const memo = { events: null, event: {} };

  // =====================================================================
  // Přihlášení (Google) a volání API
  // =====================================================================

  function tokenPayload(t) {
    try {
      return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    } catch (e) {
      return null;
    }
  }

  function getToken() {
    let t = null;
    try { t = localStorage.getItem(TOKEN_KEY); } catch (e) { /* soukromé okno */ }
    if (!t) return null;
    const p = tokenPayload(t);
    if (!p || p.exp * 1000 < Date.now() + 30000) {
      clearToken();
      return null;
    }
    return t;
  }

  function setToken(t) { try { localStorage.setItem(TOKEN_KEY, t); } catch (e) { /* nic */ } }
  function clearToken() { try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* nic */ } }

  async function call(action, body) {
    const idToken = getToken();
    if (!idToken) {
      showLogin();
      throw new Error('Přihlaste se prosím.');
    }
    try {
      const res = await window.Api.post('admin.' + action, Object.assign({ idToken }, body || {}));
      if (PUBLIC_WRITES.indexOf(action) >= 0) publicChanged();
      return res;
    } catch (e) {
      if (e.code === 'auth' || (e.code === 'forbidden' && (action === 'events' || action === 'me'))) {
        clearToken();
        showLogin(e.message);
      }
      throw e;
    }
  }

  function waitForGsi() {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      (function poll() {
        if (window.google && window.google.accounts && window.google.accounts.id) resolve();
        else if (Date.now() - start > 10000) reject(new Error('Nepodařilo se načíst přihlášení Google.'));
        else setTimeout(poll, 100);
      })();
    });
  }

  function showLogin(message) {
    S.me = null;
    updateBar();
    app.innerHTML = `<div class="card login">
      <h1>Správa turnajů</h1>
      ${message ? `<p class="errors">${esc(message)}</p>` : ''}
      <p>Přihlaste se Google účtem, který vám správce přidal do administrace.</p>
      <div id="gsi-btn"></div>
    </div>`;
    if (S.cfg.devLogin) {
      // jen pro lokální vývojový server (tests/dev-server.js) – skutečný backend takový token odmítne
      $('#gsi-btn').innerHTML = `<form class="actions" id="dev-login">
        <input name="email" type="email" value="owner@example.cz" aria-label="E-mail">
        <button class="primary">Přihlásit (vývoj)</button></form>`;
      $('#dev-login').addEventListener('submit', (e) => {
        e.preventDefault();
        const payload = { email: e.target.email.value, aud: S.cfg.googleClientId, exp: Math.floor(Date.now() / 1000) + 3600 };
        setToken('fake.' + btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.sig');
        A.route();
      });
      return;
    }
    if (!S.cfg.googleClientId) {
      $('#gsi-btn').innerHTML = '<p class="errors">V config.json chybí googleClientId – viz README.</p>';
      return;
    }
    waitForGsi().then(() => {
      window.google.accounts.id.initialize({
        client_id: S.cfg.googleClientId,
        callback: (resp) => { setToken(resp.credential); A.route(); },
      });
      window.google.accounts.id.renderButton($('#gsi-btn'), { theme: 'outline', size: 'large', locale: 'cs' });
    }).catch((e) => { $('#gsi-btn').textContent = e.message; });
  }

  function updateBar() {
    $('#nav').hidden = !S.me;
    $('#nav-users').hidden = !S.me || S.me.role !== 'superadmin';
    const hasClub = memo.events && memo.events.events && memo.events.events.some((e) => e.kind === 'club');
    $('#nav-club').hidden = !S.me || !(S.me.role === 'superadmin' || S.me.role === 'clubadmin' || hasClub);
    $('#who').textContent = S.me ? S.me.email : '';
    $('#logout').hidden = !S.me;
  }

  $('#logout').addEventListener('click', () => {
    clearToken();
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
    showLogin('Byli jste odhlášeni.');
  });

  // =====================================================================
  // Pomocné funkce
  // =====================================================================

  function statusBadge(s) {
    return `<span class="status status-${esc(s)}">${esc(R.STATUS_LABELS[s] || s)}</span>`;
  }

  // =====================================================================
  // Aktualizace veřejného webu (statická data se obnovují pár minut po změně)
  // =====================================================================

  // akce, po kterých se mění veřejná data (akce, turnaje, seznamy přihlášených, jméno tvůrce akce)
  const PUBLIC_WRITES = ['saveEvent', 'copyEvent', 'deleteEvent', 'addRegistration', 'updateRegistration',
    'setTournamentSignup', 'updateRatings', 'saveUser'];
  let publishInfo = null; // stav z posledního system (configured, changedAt, error)
  let localChangeAt = 0; // změna uložená v této záložce (ms)
  let webStatusTimer = null;

  function toast(text) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(el.hideTimer);
    el.hideTimer = setTimeout(() => { el.hidden = true; }, 6000);
  }

  function publicChanged() {
    localChangeAt = Date.now();
    toast(publishInfo && publishInfo.configured === false
      ? 'Uloženo. Na veřejném webu se změna projeví při příští aktualizaci webu (nejpozději druhý den).'
      : 'Uloženo. Na veřejném webu se změna projeví do 2 minut.');
    refreshWebStatus();
  }

  const hhmm = (ms) => new Date(ms).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });

  /** Vyplní ukazatele stavu veřejného webu ([data-web-status]) podle data/meta.json. */
  async function refreshWebStatus() {
    clearTimeout(webStatusTimer);
    if (!$$('[data-web-status]').length || !publishInfo) return;
    let meta = null;
    try {
      const r = await fetch('data/meta.json', { cache: 'no-cache' });
      if (r.ok) meta = await r.json();
    } catch (e) { /* web bez statických dat */ }
    const p = publishInfo;
    const builtAt = meta && meta.generatedAt ? Date.parse(meta.generatedAt) : 0;
    const serverChange = p.changedAt ? Date.parse(p.changedAt) : 0;
    // změna z této záložky: čas prohlížeče se může o chvilku lišit od serveru
    const changeAt = Math.max(serverChange, localChangeAt ? localChangeAt - 60000 : 0);
    let html;
    let pending = false;
    if (!p.configured) {
      html = `<p class="small muted">Veřejný web (akce a seznamy přihlášených) se aktualizuje jednou denně${builtAt ? `, naposledy ${esc(hhmm(builtAt))}` : ''}.
        ${S.me && S.me.role === 'superadmin' ? 'Pro aktualizaci do 2 minut po každé změně nastavte GitHub token (menu Turnaje → Nastavení, viz README).' : ''}</p>`;
    } else if (!changeAt || builtAt >= changeAt) {
      html = `<p class="small muted">✓ Veřejný web je aktuální${builtAt ? ` (data z ${esc(hhmm(builtAt))})` : ''}.</p>`;
    } else if (Date.now() - Math.max(changeAt, localChangeAt) < 6 * 60000) {
      pending = true;
      html = '<p class="small muted">⟳ Veřejný web se aktualizuje – změny se tam projeví do 2 minut. Přihlášky a administrace jsou aktuální vždy.</p>';
    } else {
      pending = true;
      html = `<p class="notice-inline">Veřejný web se od ${esc(hhmm(changeAt))} neaktualizoval – návštěvníci vidí starší údaje o akcích
        a seznamy přihlášených. Přihlášky se ukládají normálně a server je kontroluje podle aktuálních údajů.
        Web se zkusí aktualizovat znovu do hodiny${p.error ? `. Chyba: ${esc(p.error)}` : ''}.</p>`;
    }
    $$('[data-web-status]').forEach((el) => { el.innerHTML = html; });
    if (pending) webStatusTimer = setTimeout(refreshWebStatus, 20000);
  }

  /** Upozornění na denní limit e-mailů, frontu a vypnuté zálohy. */
  function systemNotice(sys) {
    if (!sys) return '';
    const out = [];
    if (sys.publish) {
      publishInfo = sys.publish;
      out.push('<div data-web-status></div>');
      setTimeout(refreshWebStatus, 0);
    }
    const m = sys.mail || {};
    if (m.queued) {
      out.push(`<p class="notice-inline">${R.plural(m.queued, 'e-mail čeká', 'e-maily čekají', 'e-mailů čeká')} na odeslání – denní limit
        Google účtu je vyčerpaný. Odešlou se automaticky, jakmile se limit obnoví (do 24 hodin)${sys.jobs === false ? ', <strong>ale nejdřív je potřeba zapnout automatické odesílání</strong> (viz níže)' : ''}.
        Přihlášky se ukládají normálně.</p>`);
    } else if (m.provider === 'gmail' && m.remaining != null && m.remaining < 20) {
      out.push(`<p class="notice-inline">Dnes lze odeslat už jen ${R.plural(m.remaining, 'e-mail', 'e-maily', 'e-mailů')}
        (limit Google účtu je 100 denně). Další potvrzení se uloží a odešlou později automaticky.</p>`);
    }
    if (m.failed) {
      out.push(`<p class="notice-inline">${R.plural(m.failed, 'e-mail se nepodařilo', 'e-maily se nepodařilo', 'e-mailů se nepodařilo')} odeslat
        (za posledních 14 dní). Zkouší se znovu 3 dny. Adresy a důvod najde hlavní správce v tabulce, list E-maily.</p>`);
    }
    if (sys.jobs === false) {
      out.push(`<p class="notice-inline">Automatické zálohy a odesílání čekajících e-mailů nejsou zapnuté. V tabulce s daty
        spusťte menu <strong>Turnaje → Zapnout zálohy a frontu e-mailů</strong> a potvrďte oprávnění.</p>`);
    }
    return out.join('');
  }

  function errorBox(e) {
    return `<div class="errors" role="alert">${esc(e.message || e)}</div>`;
  }

  function loading(text) {
    app.innerHTML = `<p class="muted">${esc(text || 'Načítám…')}</p>`;
  }

  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  let xlsxPromise = null;
  function loadXlsx() {
    if (!xlsxPromise) {
      xlsxPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        // podvržený soubor prohlížeč nespustí (stránka má přihlášení správce)
        s.integrity = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
        s.crossOrigin = 'anonymous';
        s.onload = () => resolve(window.XLSX);
        s.onerror = () => { xlsxPromise = null; reject(new Error('Knihovnu pro Excel se nepodařilo načíst.')); };
        document.head.appendChild(s);
      });
    }
    return xlsxPromise;
  }

  async function downloadXlsx(name, sheets) {
    const XLSX = await loadXlsx();
    const wb = XLSX.utils.book_new();
    sheets.forEach((s) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name.slice(0, 31)));
    XLSX.writeFile(wb, name);
  }

  function fileSafe(s) {
    return R.norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';
  }

  function openDialog(html, onReady) {
    dialog.innerHTML = html;
    dialog.showModal();
    $$('[data-close]', dialog).forEach((b) => b.addEventListener('click', () => dialog.close()));
    if (onReady) onReady(dialog);
  }

  async function getPlayerDb() {
    if (!S.playerDb) {
      const res = await fetch('data/players.json');
      if (!res.ok) throw new Error('Seznam hráčů se nepodařilo načíst.');
      S.playerDb = new window.Players.PlayerDB(await res.json());
    }
    return S.playerDb;
  }

  Object.assign(A, { esc, R, app, dialog, memo, getToken, call, showLogin, updateBar, statusBadge, systemNotice, errorBox, loading, download, downloadXlsx, fileSafe, openDialog, getPlayerDb });
})();
