/* Komunikace s backendem (Google Apps Script). */
(function (global) {
  'use strict';

  let configPromise = null;

  function loadConfig() {
    if (!configPromise) {
      configPromise = fetch('config.json', { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error('Nepodařilo se načíst config.json.');
        return r.json();
      });
    }
    return configPromise;
  }

  async function apiUrl() {
    const cfg = await loadConfig();
    if (!cfg.apiUrl) throw new Error('Aplikace zatím není propojená s Google tabulkou (v config.json chybí apiUrl).');
    return cfg.apiUrl;
  }

  /**
   * Chyba z API s doplňujícími údaji (code, data, retryable).
   * @param {string} message
   * @returns {Error & {code?: string, data?: any, retryable?: boolean}}
   */
  function apiError(message) {
    return new Error(message);
  }

  async function handle(res) {
    let data;
    try {
      data = await res.json();
    } catch (e) {
      const err = apiError('Server vrátil neplatnou odpověď.');
      err.retryable = true; // výpadek nebo přetížení Googlu (stránka s chybou místo JSONu)
      throw err;
    }
    if (!data.ok) {
      const err = apiError(data.error || 'Neznámá chyba serveru.');
      err.code = data.code;
      err.data = data; // např. aktuální údaje o akci, když server přihlášku odmítl
      if (data.code === 'busy') err.retryable = true;
      throw err;
    }
    return data;
  }

  async function get(action, params) {
    const url = new URL(await apiUrl());
    url.searchParams.set('action', action);
    Object.keys(params || {}).forEach((k) => url.searchParams.set(k, params[k]));
    let res;
    try {
      res = await fetch(url.toString());
    } catch (e) {
      throw new Error('Nepodařilo se spojit se serverem. Zkontrolujte připojení k internetu.');
    }
    return handle(res);
  }

  async function post(action, body) {
    let res;
    try {
      res = await fetch(await apiUrl(), {
        method: 'POST',
        // text/plain = bez CORS preflightu, který Apps Script neumí
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action }, body || {})),
      });
    } catch (e) {
      const err = apiError('Nepodařilo se spojit se serverem. Zkontrolujte připojení k internetu.');
      err.retryable = true;
      throw err;
    }
    return handle(res);
  }

  /**
   * POST, který se při výpadku spojení nebo přetížení serveru sám zopakuje (2× po 2 a 5 s).
   * Server podle body.submissionId pozná opakované odeslání a nic nezdvojí.
   */
  async function postRetry(action, body, onRetry) {
    const waits = [2000, 5000];
    for (let i = 0; ; i++) {
      try {
        return await post(action, body);
      } catch (err) {
        if (!err.retryable || i >= waits.length) throw err;
        if (onRetry) onRetry(i + 1);
        await new Promise((r) => setTimeout(r, waits[i]));
      }
    }
  }

  // ---- statická veřejná data (data/*.json) ----
  // Akce, turnaje a seznamy přihlášených se po každé změně uloží do webu (workflow Web) – načtou se hned
  // a Apps Script se při prohlížení nevolá. Jsou pozadu nejvýš pár minut; při odeslání přihlášky vše
  // kontroluje server podle aktuálních údajů. Když statický soubor chybí, stránky se zeptají Apps Scriptu.
  const staticFiles = {};

  function staticJson(file) {
    if (!staticFiles[file]) {
      staticFiles[file] = fetch('data/' + file, { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d && d.ok ? d : null))
        .catch(() => null);
    }
    return staticFiles[file];
  }

  /** {events, generatedAt} z data/events.json (club = klubová sekce), nebo null. */
  function staticEvents(club) {
    return staticJson(club ? 'club-events.json' : 'events.json')
      .then((d) => (d && Array.isArray(d.events) ? d : null));
  }

  /** Akce podle adresy ze statických dat (běžné akce i klubová sekce), nebo null. */
  async function staticEvent(slug) {
    const lists = await Promise.all([staticEvents(false), staticEvents(true)]);
    for (const d of lists) {
      const hit = d && d.events.find((e) => e.slug === slug);
      if (hit) return hit;
    }
    return null;
  }

  /** Údaje o akci: ze statických dat, jinak z Apps Scriptu (např. akce zveřejněná před chvílí). */
  async function loadEvent(slug) {
    const hit = await staticEvent(slug);
    if (hit) return hit;
    return (await get('event', { slug })).event;
  }

  function param(name) {
    return new URLSearchParams(global.location.search).get(name);
  }

  // Lokální kopie posledních dat (akce) – stránka se ukáže hned a na pozadí se obnoví.
  function cacheRead(key, maxAgeMs) {
    try {
      const raw = global.localStorage.getItem('cache:' + key);
      if (!raw) return null;
      const item = JSON.parse(raw);
      if (maxAgeMs && Date.now() - item.at > maxAgeMs) return null;
      return item.data;
    } catch (e) {
      return null;
    }
  }

  function cacheWrite(key, data) {
    try {
      global.localStorage.setItem('cache:' + key, JSON.stringify({ at: Date.now(), data }));
    } catch (e) { /* plné úložiště / soukromé okno – nevadí */ }
  }

  // Pruh nahoře na každé stránce (např. „Testovací provoz“) – text v config.json → testBanner,
  // prázdný nebo chybějící = bez pruhu.
  function showBanner() {
    loadConfig().then((cfg) => {
      const text = String(cfg.testBanner || '').trim();
      if (!text || document.getElementById('test-banner')) return;
      const el = document.createElement('div');
      el.id = 'test-banner';
      el.className = 'test-banner';
      el.setAttribute('role', 'note');
      el.textContent = text;
      document.body.insertBefore(el, document.body.firstChild);
    }).catch(() => {});
  }
  if (global.document) {
    if (document.body) showBanner();
    else document.addEventListener('DOMContentLoaded', showBanner);
  }

  global.Api = { loadConfig, get, post, postRetry, param, cacheRead, cacheWrite, staticJson, staticEvents, staticEvent, loadEvent };
})(window);
