/* Administrace – detail akce: přihlášky, exporty, přepočet ratingu, úpravy a ruční přidání hráče. */
(function (A) {
  'use strict';

  const { S, esc, R, app, dialog, memo, call, statusBadge, systemNotice, loading, download, downloadXlsx, fileSafe, openDialog, getPlayerDb } = A;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // =====================================================================
  // Detail akce – přihlášky
  // =====================================================================

  let showCancelled = false;
  let showAllChanges = false;

  /** Detail akce z paměti hned, čerstvá data z serveru po jejich příchodu. */
  async function loadEventData(id, render) {
    const here = location.hash;
    const cached = memo.event[id];
    if (cached) render(cached, true);
    const data = await call('event', { id });
    const changed = !cached || JSON.stringify(data) !== JSON.stringify(cached);
    memo.event[id] = data;
    if (changed && location.hash === here && !dialog.open) render(data, false);
  }

  async function viewEvent(id) {
    if (!memo.event[id]) loading('Načítám přihlášky…');
    await loadEventData(id, (data) => { S.current = data; renderEvent(); });
  }

  function extrasText(r) {
    let data = {};
    try { data = JSON.parse(r.extras || '{}'); } catch (e) { /* nic */ }
    return (S.current.event.extras || []).map((x) => {
      const t = data[x.id] == null ? '' : R.extraText(x, data[x.id]);
      return t ? `${x.label}: ${t}` : '';
    }).filter(Boolean).join(' · ');
  }

  function changesSection() {
    const list = (S.current.changes || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (!list.length) return '';
    const shown = showAllChanges ? list : list.slice(0, 15);
    return `<section class="card" id="changes">
      <div class="page-head"><h2>Změny přihlášek</h2><span class="muted small">${list.length} záznamů</span></div>
      <div class="table-wrap"><table class="admin-table">
        <thead><tr><th>Kdy</th><th>Kdo</th><th>Co</th><th>Podrobnosti</th><th>Přihláška</th></tr></thead>
        <tbody>${shown.map((c) => `<tr>
          <td class="small">${esc(c.at ? new Date(c.at).toLocaleString('cs-CZ') : '')}</td>
          <td class="small">${esc(c.by)}</td>
          <td><span class="badge ${c.action === 'odhláška' ? 'danger-badge' : ''}">${esc(c.action)}</span></td>
          <td class="small">${esc(c.detail)}</td>
          <td class="small">${esc(c.applicationId)}</td>
        </tr>`).join('')}</tbody></table></div>
      ${list.length > shown.length ? '<p><button type="button" class="link" id="all-changes">Zobrazit všechny změny</button></p>' : ''}
    </section>`;
  }

  function regRow(r, i) {
    const p = window.SM.regToPlayer(r);
    const cancelled = r.status === 'zrušeno';
    return `<tr class="${cancelled ? 'cancelled' : ''}">
      <td class="num">${r.board ? esc(r.board) : i + 1}.</td>
      <td><strong>${esc(p.surname)} ${esc(p.firstName)}</strong>${p.title ? ` <span class="badge">${esc(p.title)}</span>` : ''}
        ${p.registered ? '' : ' <span class="badge muted-badge" title="Hráč není v listině LOK">mimo LOK</span>'}
        ${r.category ? ` <span class="badge" title="${esc(R.categoryLabel(r.category))}">kat. ${esc(r.category)}</span>` : ''}
        ${cancelled ? ' <span class="badge danger-badge">zrušeno</span>' : ''}
        ${cancelled && r.updatedAt ? `<div class="small muted">odhlášeno ${esc(new Date(r.updatedAt).toLocaleDateString('cs-CZ'))} · ${esc(r.updatedBy || '')}</div>` : ''}</td>
      <td class="num">${esc(p.year || '')}</td>
      <td>${esc(p.club)}</td>
      <td class="num">${p.rn || ''}</td>
      <td class="num">${p.rf || ''}</td>
      <td class="small">${esc(r.email || '')}</td>
      <td class="small">${esc(extrasText(r))}${r.orgNote ? `<div class="org-note">${esc(r.orgNote)}</div>` : ''}</td>
      <td class="small">${r.createdAt ? esc(new Date(r.createdAt).toLocaleDateString('cs-CZ')) : ''}</td>
      <td class="row-actions">
        <button type="button" class="link" data-edit="${esc(r.id)}">Upravit</button>
        <button type="button" class="link ${cancelled ? '' : 'danger'}" data-toggle="${esc(r.id)}">${cancelled ? 'Obnovit' : 'Zrušit'}</button>
      </td>
    </tr>`;
  }

  const regHead = '<thead><tr><th></th><th>Jméno</th><th>Ročník</th><th>Klub</th><th>ELO ČR</th><th>FIDE</th><th>E-mail</th><th>Doplňky / poznámka</th><th>Přihlášen</th><th></th></tr></thead>';

  function smOpts() {
    return {
      year: R.eventYear(S.current.event),
      ageCategories: S.cfg.ageCategories || window.SM.DEFAULT_AGE_CATEGORIES,
      unregisteredCategory: S.cfg.unregisteredCategory == null ? 'N' : S.cfg.unregisteredCategory,
    };
  }

  function tournamentTable(t) {
    const all = S.current.registrations.filter((r) => r.tournamentId === t.id);
    const active = all.filter((r) => r.status !== 'zrušeno');
    const shown = showCancelled ? all : active;
    if (t.type === 'team') {
      // družstvo = řádek družstva (bez hráče) + hráči soupisky
      const teams = {};
      shown.forEach((r) => { (teams[r.team] = teams[r.team] || []).push(r); });
      const names = Object.keys(teams).sort((a, b) => a.localeCompare(b, 'cs'));
      return names.length ? names.map((n) => {
        const rows = teams[n];
        const players = rows.filter((r) => r.surname).sort((a, b) => a.board - b.board);
        const first = rows.find((r) => !r.surname) || rows[0];
        const cancelled = rows.every((r) => r.status === 'zrušeno');
        const link = first.editToken ? `zmena.html?t=${encodeURIComponent(first.editToken)}&admin=1` : '';
        return `<div class="team-head">
            <h3>${esc(n)} ${cancelled ? '<span class="badge danger-badge">odhlášeno</span>' : ''}</h3>
            <span class="small muted">kapitán: ${esc(first.captain || '')} · ${esc(first.email || '')} · soupiska ${players.filter((r) => r.status !== 'zrušeno').length}/${t.boards || 4}${t.reserves ? ' + ' + t.reserves : ''}</span>
            ${link ? `<a class="small" href="${link}" target="_blank">Upravit soupisku / odhlásit ↗</a>` : ''}
          </div>
          ${players.length ? `<div class="table-wrap"><table class="admin-table">${regHead}<tbody>${players.map(regRow).join('')}</tbody></table></div>`
            : '<p class="muted small">Soupiska zatím není.</p>'}`;
      }).join('') : '<p class="muted">Zatím žádné přihlášky.</p>';
    }
    const sorted = shown.slice().sort((a, b) => window.SM.byRating(window.SM.regToPlayer(a), window.SM.regToPlayer(b)));
    return sorted.length
      ? `<div class="table-wrap"><table class="admin-table">${regHead}<tbody>${sorted.map(regRow).join('')}</tbody></table></div>`
      : '<p class="muted">Zatím žádné přihlášky.</p>';
  }

  function extrasSummary() {
    const ev = S.current.event;
    // jedna odpověď za přihlášku (doplňky platí pro celou přihlášku, u výpravy za všechny)
    const apps = {};
    S.current.registrations.filter((r) => r.status !== 'zrušeno').forEach((r) => {
      const a = apps[r.applicationId] || (apps[r.applicationId] = { r, names: [], persons: 0 });
      const n = r.surname ? `${r.surname} ${r.firstName}` : r.team;
      if (n && !a.names.includes(n)) { a.names.push(n); if (r.surname) a.persons += 1; }
    });
    const list = Object.keys(apps).map((k) => apps[k]);
    const extrasOf = (r) => { try { return JSON.parse(r.extras || '{}'); } catch (e) { return {}; } };
    const who = (a) => (a.names.length > 2 ? `${a.names[0]} + ${a.names.length - 1}` : a.names.join(', '));
    let grand = 0;
    const parts = (ev.extras || []).filter((x) => ['checkboxes', 'select', 'quantity'].includes(x.type)).map((x) => {
      let sum = 0;
      const rows = x.options.map((o, i) => {
        const price = R.optionPrice(x, i);
        let count = 0;
        const names = [];
        list.forEach((a) => {
          const v = extrasOf(a.r)[x.id];
          const n = x.type === 'quantity' ? parseInt((v || {})[o], 10) || 0
            : (Array.isArray(v) ? v.includes(o) : v === o) ? Math.max(1, a.persons) : 0;
          if (n) { count += n; names.push(n > 1 ? `${who(a)} (${n})` : who(a)); }
        });
        if (price != null) sum += price * count;
        return `<li><strong>${esc(o)}: ${count}${x.type === 'quantity' && x.unit ? ' ' + esc(x.unit) : ''}</strong>
          ${price != null && count ? ` <span class="price">${esc(R.formatMoney(price * count))}</span>` : ''}
          ${names.length ? ` <span class="small muted">(${esc(names.join(', '))})</span>` : ''}</li>`;
      }).join('');
      grand += sum;
      return `<div><h3>${esc(x.label)}</h3><ul>${rows}</ul>${sum ? `<p class="small">Celkem: <strong>${esc(R.formatMoney(sum))}</strong></p>` : ''}</div>`;
    });
    return parts.length ? `<section class="card"><h2>Souhrn doplňujících otázek</h2>
      <div class="summary-grid">${parts.join('')}</div>
      ${grand ? `<p>Celkem za všechny doplňky: <strong>${esc(R.formatMoney(grand))}</strong></p>` : ''}</section>` : '';
  }

  function renderEvent() {
    const ev = S.current.event;
    const club = ev.kind === 'club';
    const allTours = club ? R.byDate(ev.tournaments) : ev.tournaments;
    // klubový kalendář: karty s přihláškami jen u turnajů s otevřeným přihlašováním nebo s přihlášenými
    const tourList = club ? allTours.filter((t) => (t.signup || 'open') === 'open' || t.count) : allTours;
    const calendarUrl = 'klub.html';
    const publicUrl = `prihlaska.html?akce=${encodeURIComponent(ev.slug)}`;
    const listUrl = `seznam.html?akce=${encodeURIComponent(ev.slug)}`;
    const canOpen = ev.status !== 'otevreno';
    app.innerHTML = `
      <p class="back small"><a href="${ev.kind === 'club' ? '#/klub' : '#/'}">← ${ev.kind === 'club' ? 'Klubová sekce' : 'Pořadatelská sekce'}</a></p>
      <div class="page-head">
        <div>
          <h1>${esc(ev.name)}</h1>
          <p class="muted">${esc([R.formatRange(ev.dateFrom, ev.dateTo), ev.place, ev.deadline ? 'uzávěrka ' + R.formatDate(ev.deadline) : ''].filter(Boolean).join(' · '))}
            · ${statusBadge(ev.status)}</p>
        </div>
        <div class="actions">
          <button type="button" class="button ${canOpen ? 'primary' : ''}" id="toggle-status">${canOpen ? 'Otevřít přihlašování' : 'Uzavřít přihlašování'}</button>
          <a class="button" href="#/akce/${esc(ev.id)}/upravit">Upravit akci</a>
          <button type="button" class="button" id="copy-event">Kopírovat akci</button>
          <a class="button" href="#/akce/${esc(ev.id)}/platby">Platby a doklady</a>
          <a class="button" href="#/akce/${esc(ev.id)}/prezence">Seznam k prezenci</a>
        </div>
      </div>
      <p class="links">
        ${club ? `<a href="${calendarUrl}" target="_blank">Termínový kalendář ↗</a>` : ''}
        <a href="${publicUrl}" target="_blank">Formulář ↗</a>
        <a href="${listUrl}" target="_blank">Veřejný seznam ↗</a>
        <button type="button" class="link" id="copy-link">Zkopírovat odkaz na ${club ? 'kalendář' : 'formulář'}</button>
      </p>
      ${ev.status === 'koncept' ? '<p class="notice-inline">Akce je rozpracovaná – formulář ani seznam zatím nejsou veřejné.</p>' : ''}
      ${systemNotice(S.current.system)}

      ${club && allTours.length > 1 ? clubCalendarSection(allTours) : ''}
      ${club && allTours.length === 1 ? `<div class="card signup-bar">
        <label>Přihlašování přes klub <select data-signup="${esc(allTours[0].id)}">${Object.keys(R.SIGNUP_LABELS).map((k) =>
          `<option value="${k}"${(allTours[0].signup || 'open') === k ? ' selected' : ''}>${esc(k === 'open' ? 'otevřené' : R.SIGNUP_LABELS[k])}</option>`).join('')}</select></label>
        <span>${allTours[0].deadline ? 'uzávěrka ' + esc(R.formatDate(allTours[0].deadline)) : 'bez uzávěrky (do začátku)'}</span>
        ${allTours[0].note ? `<span class="muted">${esc(allTours[0].note)}</span>` : ''}
        <button type="button" class="link" data-tour-edit="${esc(allTours[0].id)}">Upravit uzávěrku, poznámku, kategorie</button>
      </div>` : ''}
      ${tourList.length > 1 ? `<nav class="jump" aria-label="Turnaje akce"><span class="small muted">Přejít na:</span>${tourList.map((t) =>
        `<button type="button" class="chip" data-jump="t-${esc(t.id)}">${esc(t.short || t.name)} <strong>${t.count}</strong></button>`).join('')}</nav>` : ''}

      <div class="toolbar">
        <button type="button" class="button primary" id="add-reg">+ Přidat hráče</button>
        <button type="button" class="button" id="export-all">Přihlášky, doplňky a změny (.xlsx)</button>
        <button type="button" class="button" id="recalc-ratings" title="ELO ČR a FIDE podle aktuální LOK (u rapid turnajů rapid LOK)">Přepočítat rating z LOK</button>
        <label class="check"><input type="checkbox" id="show-cancelled" ${showCancelled ? 'checked' : ''}> zobrazit zrušené</label>
      </div>

      ${tourList.map((t) => {
        const cap = t.capacity ? ` / ${t.capacity}` : '';
        const state = !t.dateFrom ? '' : R.tournamentPast(t) ? '<span class="status">proběhl</span>'
          : R.tournamentClosed(t) ? '<span class="status status-koncept">uzávěrka proběhla – poslat pořadateli</span>'
            : '<span class="status status-otevreno">přihlašování otevřeno</span>';
        const info = [t.place ? esc(t.place) : '', t.deadline ? 'klubová uzávěrka ' + esc(R.formatDate(t.deadline)) : '',
          t.infoUrl ? `<a href="${esc(t.infoUrl)}" target="_blank" rel="noopener">propozice ↗</a>` : ''].filter(Boolean).join(' · ');
        return `<section class="card" id="t-${esc(t.id)}">
          <div class="page-head">
            <div><h2>${esc(R.tournamentLabel(t))} ${state}</h2>
              ${info ? `<p class="small">${info}</p>` : ''}
              <p class="muted small">${t.type === 'team' ? 'Družstev' : 'Hráčů'}: <strong>${t.count}${cap}</strong>${R.ruleText(t) ? ' · ' + esc(R.ruleText(t)) : ''}</p></div>
            <div class="actions">
              ${ev.kind === 'club' ? `<span class="small muted">Pro pořadatele:</span>
              <button type="button" class="button small-btn" data-org-xlsx="${esc(t.id)}">Excel</button>
              <button type="button" class="button small-btn" data-org-text="${esc(t.id)}">Text do e-mailu</button>` : ''}
              <span class="small muted">Swiss-Manager:</span>
              ${t.type === 'team' ? `
              <button type="button" class="button small-btn" data-export-txt="${esc(t.id)}" data-part="teams" title="1. krok importu do SM">Družstva .TXT</button>
              <button type="button" class="button small-btn" data-export-txt="${esc(t.id)}" data-part="players" title="2. krok importu do SM">Hráči .TXT</button>
              <button type="button" class="button small-btn" data-export-xlsx="${esc(t.id)}" title="Oba seznamy jako dva listy">.xlsx</button>` : `
              <button type="button" class="button small-btn" data-export-txt="${esc(t.id)}">.TXT</button>
              <button type="button" class="button small-btn" data-export-xlsx="${esc(t.id)}">.xlsx</button>`}
            </div>
          </div>
          ${tournamentTable(t)}
        </section>`;
      }).join('')}
      ${extrasSummary()}
      ${changesSection()}`;

    $('#show-cancelled').addEventListener('change', (e) => { showCancelled = e.target.checked; renderEvent(); });
    $$('[data-jump-card]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const el = document.getElementById(a.dataset.jumpCard);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
      const el = document.getElementById(b.dataset.jump);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    const allChanges = $('#all-changes');
    if (allChanges) allChanges.addEventListener('click', () => { showAllChanges = true; renderEvent(); });
    $('#copy-link').addEventListener('click', () => {
      const url = new URL(club ? calendarUrl : publicUrl, location.href).toString();
      navigator.clipboard.writeText(url).then(() => { $('#copy-link').textContent = 'Zkopírováno ✓'; });
    });
    $('#toggle-status').addEventListener('click', async () => {
      const status = canOpen ? 'otevreno' : 'uzavreno';
      try {
        const res = await call('saveEvent', { event: Object.assign({}, ev, { status }) });
        S.current.event = Object.assign(S.current.event, { status: res.event.status, updatedAt: res.event.updatedAt });
        renderEvent();
      } catch (e) { alert(e.message); }
    });
    $('#add-reg').addEventListener('click', addRegistrationDialog);
    $('#copy-event').addEventListener('click', () => A.copyEventDialog(ev));
    $('#export-all').addEventListener('click', exportAll);
    $('#recalc-ratings').addEventListener('click', recalcRatingsDialog);
    $$('[data-org-xlsx]').forEach((b) => b.addEventListener('click', () => exportForOrganizer(b.dataset.orgXlsx)));
    const tourOf = (id) => S.current.event.tournaments.find((x) => x.id === id);
    $$('[data-signup]').forEach((sel) => sel.addEventListener('change', () => signupChange(sel, S.current.event, tourOf(sel.dataset.signup), savedInDetail)));
    $$('[data-tour-edit]').forEach((b) => b.addEventListener('click', () => tourEditDialog(S.current.event, tourOf(b.dataset.tourEdit), savedInDetail)));
    const calToggle = $('#cal-toggle');
    if (calToggle) calToggle.addEventListener('click', () => { showCalendarAll = !showCalendarAll; renderEvent(); });
    $$('[data-org-text]').forEach((b) => b.addEventListener('click', () => organizerTextDialog(b.dataset.orgText)));
    $$('[data-export-txt]').forEach((b) => b.addEventListener('click', () => exportTournament(b.dataset.exportTxt, 'txt', b.dataset.part)));
    $$('[data-export-xlsx]').forEach((b) => b.addEventListener('click', () => exportTournament(b.dataset.exportXlsx, 'xlsx')));
    $$('[data-toggle]').forEach((b) => b.addEventListener('click', () => toggleRegistration(b.dataset.toggle)));
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => editRegistrationDialog(b.dataset.edit)));
  }

  async function exportTournament(id, kind, part) {
    const t = S.current.event.tournaments.find((x) => x.id === id);
    const regs = S.current.registrations.filter((r) => r.tournamentId === t.id && r.status !== 'zrušeno');
    const name = `${fileSafe(S.current.event.slug)}_${fileSafe(t.short || t.name)}`;
    try {
      if (t.type === 'team') {
        // SM importuje družstva dvěma soubory: nejdřív seznam družstev, pak hráče s číslem družstva
        const exp = window.SM.buildTeamExport(regs, smOpts());
        if (kind === 'txt') download(`${name}_${part === 'teams' ? 'druzstva' : 'hraci'}.TXT`, window.SM.toSmText(part === 'teams' ? exp.teams : exp.players));
        else await downloadXlsx(name + '.xlsx', [{ name: 'Družstva', rows: exp.teams }, { name: 'Hráči', rows: exp.players }]);
        return;
      }
      const table = window.SM.buildSmTable(regs.map(window.SM.regToPlayer), smOpts());
      if (kind === 'txt') download(name + '.TXT', window.SM.toSmText(table));
      else await downloadXlsx(name + '.xlsx', [{ name: t.short || t.name, rows: table }]);
    } catch (e) { alert(e.message); }
  }

  async function exportAll() {
    const ev = S.current.event;
    const tName = (id) => { const t = ev.tournaments.find((x) => x.id === id); return t ? t.short || t.name : id; };
    const extrasOf = (r) => { try { return JSON.parse(r.extras || '{}'); } catch (e) { return {}; } };
    const extraVal = (d, x) => R.extraText(x, d[x.id]);
    const qtyCols = [];
    (ev.extras || []).forEach((x) => { if (x.type === 'quantity') x.options.forEach((o) => qtyCols.push({ x, o })); });
    const hasPrices = (ev.extras || []).some((x) => (x.prices || []).some((p) => typeof p === 'number'));
    const when = (s) => (s ? new Date(s).toLocaleString('cs-CZ') : '');
    const header = ['Turnaj', 'Příjmení', 'Jméno', 'Ročník', 'Klub', 'ELO ČR', 'FIDE', 'ID ČR', 'FIDE ID', 'V LOK',
      'Družstvo', 'Šachovnice', 'Kapitán', 'E-mail', 'Přihlášeno', 'Č. přihlášky', 'Stav', 'Změněno', 'Změnil', 'Poznámka pořadatele']
      .concat((ev.extras || []).map((x) => x.label));
    const rows = S.current.registrations.map((r) => {
      const d = extrasOf(r);
      return [tName(r.tournamentId), r.surname, r.firstName, r.year, r.club, r.rn, r.rf, r.idCr, r.fideId, r.inLok,
        r.team, r.board, r.captain, r.email, when(r.createdAt), r.applicationId, r.status, when(r.updatedAt), r.updatedBy, r.orgNote]
        .concat((ev.extras || []).map((x) => extraVal(d, x)));
    });

    // osoby a doplňky: jeden řádek na hráče v přihlášce (aktuální stav ubytování, obědů…)
    const persons = {};
    S.current.registrations.filter((r) => r.surname).forEach((r) => {
      const key = `${r.applicationId}|${R.norm(r.surname + ' ' + r.firstName)}|${r.year}`;
      const p = persons[key] || (persons[key] = { r, active: [], cancelled: [], last: '', lastBy: '' });
      (r.status === 'zrušeno' ? p.cancelled : p.active).push(tName(r.tournamentId));
      if (String(r.updatedAt || '') > p.last) { p.last = String(r.updatedAt); p.lastBy = r.updatedBy; }
    });
    const pHeader = ['Příjmení', 'Jméno', 'Ročník', 'Klub', 'E-mail', 'Č. přihlášky', 'Stav', 'Přihlášen do', 'Odhlášen z']
      .concat((ev.extras || []).map((x) => x.label), ['Poslední změna', 'Změnil']);
    const pRows = Object.keys(persons).map((k) => persons[k])
      .sort((a, b) => (a.active.length ? 0 : 1) - (b.active.length ? 0 : 1) || `${a.r.surname} ${a.r.firstName}`.localeCompare(`${b.r.surname} ${b.r.firstName}`, 'cs'))
      .map((p) => {
        const d = extrasOf(p.r);
        return [p.r.surname, p.r.firstName, p.r.year, p.r.club, p.r.email, p.r.applicationId,
          p.active.length ? 'přihlášen' : 'odhlášen', p.active.join(', '), p.cancelled.join(', ')]
          .concat((ev.extras || []).map((x) => (p.active.length ? extraVal(d, x) : '')), [when(p.last), p.lastBy || '']);
      });

    // doplňky po přihláškách: počty kusů (obědy, lůžka) a cena za celou přihlášku
    const apps = {};
    S.current.registrations.forEach((r) => {
      const a = apps[r.applicationId] || (apps[r.applicationId] = { r, names: [], active: false });
      if (r.status !== 'zrušeno') {
        a.active = true;
        a.r = r;
        const n = r.surname ? `${r.surname} ${r.firstName}` : '';
        if (n && !a.names.includes(n)) a.names.push(n);
      }
    });
    const aHeader = ['Č. přihlášky', 'E-mail', 'Družstvo', 'Hráči', 'Počet hráčů', 'Stav']
      .concat((ev.extras || []).filter((x) => x.type !== 'quantity').map((x) => x.label),
        qtyCols.map((c) => `${c.x.label}: ${c.o}`), hasPrices ? ['Cena celkem (Kč)'] : []);
    const aRows = Object.keys(apps).map((k) => apps[k]).map((a) => {
      const d = a.active ? extrasOf(a.r) : {};
      return [a.r.applicationId, a.r.email, a.r.team || '', a.names.join(', '), a.names.length, a.active ? 'přihlášena' : 'zrušena']
        .concat((ev.extras || []).filter((x) => x.type !== 'quantity').map((x) => extraVal(d, x)),
          qtyCols.map((c) => parseInt((d[c.x.id] || {})[c.o], 10) || 0),
          hasPrices ? [R.extrasTotal(ev.extras, d)] : []);
    });
    if (aRows.length) {
      /** @type {Array<string|number>} */
      const sums = aHeader.map((h, i) => (i >= aHeader.length - qtyCols.length - (hasPrices ? 1 : 0)
        ? aRows.reduce((t, r) => t + (Number(r[i]) || 0), 0) : ''));
      sums[0] = 'Celkem';
      aRows.push(sums);
    }

    const cHeader = ['Kdy', 'Kdo', 'Co', 'Podrobnosti', 'Č. přihlášky'];
    const cRows = (S.current.changes || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)))
      .map((c) => [when(c.at), c.by, c.action, c.detail, c.applicationId]);
    try {
      await downloadXlsx(`${fileSafe(ev.slug)}_prihlasky.xlsx`, [
        { name: 'Přihlášky', rows: [header].concat(rows) },
        { name: 'Osoby a doplňky', rows: [pHeader].concat(pRows) },
        { name: 'Doplňky po přihláškách', rows: [aHeader].concat(aRows) },
        { name: 'Změny', rows: [cHeader].concat(cRows) },
      ]);
    } catch (e) { alert(e.message); }
  }

  /**
   * Přepočet ratingu přihlášených podle aktuální listiny: u rapid turnajů rapid LOK, jinak klasická LOK.
   * Týká se jen hráčů z LOK (podle ID ČR); nejdřív ukáže náhled změn.
   */
  // ---- klubová sekce: hromadná přihláška za klub pro pořadatele turnaje ----

  function clubName() {
    const ev = S.current.event;
    return (ev.issuer && ev.issuer.name) || ev.name;
  }

  /** Přihlášení do turnaje (bez zrušených), abecedně; u družstev podle družstva a šachovnice. */
  function organizerRows(t) {
    const regs = S.current.registrations.filter((r) => r.tournamentId === t.id && r.status !== 'zrušeno' && r.surname);
    return regs.sort((a, b) => (t.type === 'team'
      ? String(a.team).localeCompare(String(b.team), 'cs') || (Number(a.board) || 0) - (Number(b.board) || 0)
      : String(a.surname).localeCompare(String(b.surname), 'cs') || String(a.firstName).localeCompare(String(b.firstName), 'cs')));
  }

  async function exportForOrganizer(id) {
    const t = S.current.event.tournaments.find((x) => x.id === id);
    const rows = organizerRows(t);
    const team = t.type === 'team';
    const cats = R.categoriesOf(t).length > 0;
    const head = ['Č.', 'Příjmení', 'Jméno', 'Ročník', 'Pohlaví', 'Klub', 'ID ČR', 'FIDE ID', 'ELO ČR', 'FIDE', 'Titul']
      .concat(team ? ['Družstvo', 'Šachovnice'] : []).concat(cats ? ['Kategorie'] : []);
    const data = rows.map((r, i) => [i + 1, r.surname, r.firstName, r.year, r.sex === 'F' ? 'ž' : 'm', r.club, r.idCr || '', r.fideId || '',
      r.rn || '', r.rf || '', r.title || ''].concat(team ? [r.team, r.board] : []).concat(cats ? [r.category ? R.categoryLabel(r.category) : ''] : []));
    const title = [[`Přihláška za klub: ${clubName()}`], [`Turnaj: ${R.tournamentLabel(t)}${t.place ? ', ' + t.place : ''}`],
      [`Počet hráčů: ${rows.length}`], S.current.event.contactEmail ? [`Kontakt: ${S.current.event.contactEmail}`] : [], []];
    const contacts = [['Příjmení', 'Jméno', 'E-mail přihlášky', 'Přihlášeno', 'Doplňky / poznámka', 'Poznámka pořadatele']]
      .concat(rows.map((r) => [r.surname, r.firstName, r.email, r.createdAt ? new Date(r.createdAt).toLocaleString('cs-CZ') : '', extrasText(r), r.orgNote || '']));
    try {
      await downloadXlsx(`${fileSafe(clubName())}_${fileSafe(t.short || t.name)}_prihlaska.xlsx`, [
        { name: 'Přihláška', rows: title.concat([head], data) },
        { name: 'Kontakty (interní)', rows: contacts },
      ]);
    } catch (e) { alert(e.message); }
  }

  function organizerText(t) {
    const rows = organizerRows(t);
    const lines = [
      'Dobrý den,',
      '',
      `za klub ${clubName()} přihlašujeme na turnaj ${t.name}${t.dateFrom ? ' (' + R.formatRange(t.dateFrom, t.dateTo) + (t.place ? ', ' + t.place : '') + ')' : ''} tyto hráče:`,
      '',
    ];
    let lastTeam = null;
    rows.forEach((r, i) => {
      if (t.type === 'team' && r.team !== lastTeam) { lines.push(`Družstvo ${r.team}:`); lastTeam = r.team; }
      const ids = [r.idCr ? 'ID ČR ' + r.idCr : '', r.fideId ? 'FIDE ID ' + r.fideId : '', r.rn ? 'ELO ČR ' + r.rn : '', r.rf ? 'FIDE ' + r.rf : '']
        .filter(Boolean).join(', ');
      lines.push(`${t.type === 'team' ? '  ' + r.board : i + 1}. ${r.surname} ${r.firstName}${r.title ? ' ' + r.title : ''}, ${r.year || '?'}${r.club ? ', ' + r.club : ''}${ids ? ' (' + ids + ')' : ''}${r.category ? ' – kategorie ' + R.categoryLabel(r.category) : ''}`);
    });
    lines.push('', `Celkem ${R.plural(rows.length, 'hráč', 'hráči', 'hráčů')}.`, '', 'Děkujeme a těšíme se,', clubName());
    if (S.current.event.contactEmail) lines.push(S.current.event.contactEmail);
    return lines.join('\n');
  }

  function organizerTextDialog(id) {
    const t = S.current.event.tournaments.find((x) => x.id === id);
    openDialog(`<div class="dialog-form">
      <h2>Přihláška za klub – ${esc(t.short || t.name)}</h2>
      <p class="small muted">Text zkopírujte do e-mailu pořadateli. Před odesláním ho můžete upravit.</p>
      <textarea id="org-text" rows="16" style="width:100%">${esc(organizerText(t))}</textarea>
      <p class="actions"><button type="button" class="primary" id="org-copy">Zkopírovat</button><button type="button" data-close>Zavřít</button></p>
    </div>`, (d) => {
      $('#org-copy', d).addEventListener('click', () => {
        const text = $('#org-text', d).value;
        navigator.clipboard.writeText(text).then(() => { $('#org-copy', d).textContent = 'Zkopírováno ✓'; },
          () => { $('#org-text', d).select(); document.execCommand('copy'); $('#org-copy', d).textContent = 'Zkopírováno ✓'; });
      });
    });
  }

  // ---- klubový kalendář: přehled všech soutěží a otevírání přihlašování ----

  let showCalendarAll = false;

  function clubCalendarSection(tours) {
    const upcoming = tours.filter((t) => !R.tournamentPast(t));
    const list = showCalendarAll ? tours : upcoming;
    const openCount = tours.filter((t) => R.signupState(t).key === 'open').length;
    return `<section class="card">
      <div class="page-head"><div><h2>Termínový kalendář klubu</h2>
        <p class="small muted">${R.plural(tours.length, 'soutěž', 'soutěže', 'soutěží')}, přihlašování otevřeno u ${openCount}.
          Odkaz na kalendář rozešlete členům – na otevřené turnaje se přihlásí odtud.</p></div>
        <button type="button" class="link" id="cal-toggle">${showCalendarAll ? 'jen nadcházející' : `zobrazit i proběhlé (${tours.length - upcoming.length})`}</button></div>
      <div class="table-wrap"><table class="admin-table cal-admin">
        <thead><tr><th>Termín</th><th>Soutěž</th><th>Místo</th><th>Přihlašování</th><th>Uzávěrka</th><th class="num">Přihl.</th><th></th></tr></thead>
        <tbody>${list.map((t) => {
          const st = R.signupState(t);
          return `<tr class="${st.key === 'past' ? 'cancelled-soft' : ''}">
            <td>${esc(R.formatRange(t.dateFrom, t.dateTo) || '—')}</td>
            <td>${t.count || (t.signup || 'open') === 'open' ? `<a href="#" data-jump-card="t-${esc(t.id)}">${esc(t.name)}</a>` : esc(t.name)}
              ${t.note ? `<div class="small muted">${esc(t.note)}</div>` : ''}</td>
            <td>${esc(t.place || '')}</td>
            <td><select data-signup="${esc(t.id)}" aria-label="Přihlašování na ${esc(t.name)}">${Object.keys(R.SIGNUP_LABELS).map((k) =>
              `<option value="${k}"${(t.signup || 'open') === k ? ' selected' : ''}>${esc(k === 'open' ? 'otevřené' : R.SIGNUP_LABELS[k])}</option>`).join('')}</select>
              ${st.key === 'closed' ? '<div class="small muted">po uzávěrce</div>' : ''}</td>
            <td>${t.deadline ? esc(R.formatDate(t.deadline)) : ''}</td>
            <td class="num">${t.count || ''}</td>
            <td><button type="button" class="link" data-tour-edit="${esc(t.id)}" title="Uzávěrka, poznámka, propozice, kategorie">Upravit</button></td>
          </tr>`;
        }).join('')}</tbody></table></div>
    </section>`;
  }

  /** Úprava turnaje v kalendáři: uzávěrka, poznámka, propozice, kategorie (bez otevírání editoru akce). */
  /** Po uložení turnaje v detailu akce. */
  function savedInDetail(res) {
    Object.assign(S.current.event, res.event);
    delete memo.event[S.current.event.id];
    renderEvent();
  }

  function tourEditDialog(ev, t, onSaved) {
    openDialog(`<form class="dialog-form">
      <h2>${esc(R.tournamentLabel(t))}</h2>
      <div class="grid">
        <label>Klubová uzávěrka<input type="date" name="deadline" value="${esc(t.deadline || '')}" ${t.dateFrom ? `max="${esc(t.dateFrom)}"` : ''}>
          <span class="hint">prázdné = do začátku turnaje</span></label>
        ${t.type === 'team' ? '' : `<label>Věkové kategorie<input name="categories" value="${esc(R.categoriesOf(t).join(', '))}" placeholder="např. 2016, 2012, 2008">
          <span class="hint">ročníky „… a mladší“</span></label>`}
        <label class="wide">Poznámka v kalendáři<textarea name="note" rows="3" maxlength="300">${esc(t.note || '')}</textarea>
          <span class="hint">Uvidí ji členové v kalendáři i ve formuláři (např. doprava, sraz, kdo jede).</span></label>
        <label class="wide">Propozice turnaje<input type="url" name="infoUrl" value="${esc(t.infoUrl || '')}" placeholder="https://"></label>
      </div>
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary">Uložit</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      $('form', d).addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const btn = $('button.primary', d);
        btn.disabled = true;
        try {
          const body = { eventId: ev.id, tournamentId: t.id, deadline: f.deadline.value, note: f.note.value, infoUrl: f.infoUrl.value };
          if (f.categories) body.categories = f.categories.value;
          const res = await call('setTournamentSignup', body);
          dialog.close();
          onSaved(res);
        } catch (err) {
          btn.disabled = false;
          const box = $('.errors', d);
          box.textContent = err.message;
          box.hidden = false;
        }
      });
    });
  }

  function signupChange(sel, ev, t, onSaved) {
    const prev = t.signup || 'open';
    const value = sel.value;
    const save = async (body) => {
      sel.disabled = true;
      try {
        const res = await call('setTournamentSignup', Object.assign({ eventId: ev.id, tournamentId: t.id, signup: value }, body || {}));
        onSaved(res);
      } catch (e) {
        alert(e.message);
        sel.value = prev;
        sel.disabled = false;
      }
    };
    if (value !== 'open') { save(); return; }
    // otevření: zeptat se na klubovou uzávěrku (výchozí týden před turnajem, nejdřív za 2 dny)
    const suggest = (() => {
      if (t.deadline) return t.deadline;
      if (!t.dateFrom) return '';
      const d = new Date(t.dateFrom + 'T12:00:00');
      d.setDate(d.getDate() - 2);
      const min = new Date();
      const pick = d < min ? min : d;
      const iso = `${pick.getFullYear()}-${String(pick.getMonth() + 1).padStart(2, '0')}-${String(pick.getDate()).padStart(2, '0')}`;
      return t.dateFrom && iso > t.dateFrom ? t.dateFrom : iso;
    })();
    openDialog(`<form class="dialog-form">
      <h2>Otevřít přihlašování</h2>
      <p><strong>${esc(R.tournamentLabel(t))}</strong>${t.place ? ', ' + esc(t.place) : ''}</p>
      <label class="block">Klubová uzávěrka<input type="date" name="deadline" value="${esc(suggest)}" ${t.dateFrom ? `max="${esc(t.dateFrom)}"` : ''}>
        <span class="hint">Do kdy se mají hráči přihlásit klubu. Prázdné = do začátku turnaje.</span></label>
      <p class="actions"><button class="primary">Otevřít přihlašování</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      d.addEventListener('close', () => { if (!sel.disabled) sel.value = prev; }, { once: true });
      $('form', d).addEventListener('submit', (e) => {
        e.preventDefault();
        const deadline = e.target.deadline.value;
        sel.disabled = true;
        dialog.close();
        sel.disabled = false;
        save({ deadline });
      });
    });
  }

  async function recalcRatingsDialog() {
    const ev = S.current.event;
    let db;
    try { db = await getPlayerDb(); } catch (e) { alert(e.message); return; }
    const byId = new Map(db.players.map((p) => [p.id, p]));
    const changes = [];
    let missing = 0;
    S.current.registrations.forEach((r) => {
      if (!r.surname || r.status === 'zrušeno' || r.inLok !== 'ANO' || !r.idCr) return;
      const t = ev.tournaments.find((x) => x.id === r.tournamentId);
      const p = byId.get(Number(r.idCr));
      if (!t) return;
      if (!p) { missing++; return; }
      const q = R.rated(t, p);
      const rn = q.rn || 0;
      const rf = q.rf || 0;
      if ((Number(r.rn) || 0) !== rn || (Number(r.rf) || 0) !== rf) changes.push({ r, t, rn, rf });
    });
    const when = db.generated ? new Date(db.generated).toLocaleDateString('cs-CZ') : '';
    const rows = changes.map((c) => `<tr><td>${esc(c.r.surname)} ${esc(c.r.firstName)}</td>
      <td>${esc(c.t.short || c.t.name)}${c.t.rating === 'rapid' ? ' <span class="badge">rapid</span>' : ''}</td>
      <td class="num">${esc(c.r.rn || '—')} → <strong>${c.rn || '—'}</strong></td>
      <td class="num">${esc(c.r.rf || '—')} → <strong>${c.rf || '—'}</strong></td></tr>`).join('');
    openDialog(`<div class="dialog-form">
      <h2>Přepočítat rating z LOK</h2>
      <p class="small muted">Podle listiny ${esc(when)}. U turnajů s ratingem „rapid“ se bere rapid LOK, u ostatních klasická LOK.
        Týká se jen hráčů z LOK, ručně zadaní hráči zůstanou beze změny. Každá změna se zapíše do záznamu změn.</p>
      ${changes.length ? `<div class="table-wrap issue-list"><table class="admin-table">
          <thead><tr><th>Hráč</th><th>Turnaj</th><th class="num">ELO ČR</th><th class="num">FIDE</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`
        : '<p><strong>Všichni přihlášení už mají aktuální rating.</strong></p>'}
      ${missing ? `<p class="small muted">Beze změny zůstává ${R.plural(missing, 'přihláška', 'přihlášky', 'přihlášek')} hráčů, kteří v aktuální listině nejsou.</p>` : ''}
      <p class="actions">
        ${changes.length ? `<button type="button" class="primary" id="recalc-save">Uložit ${R.plural(changes.length, 'změnu', 'změny', 'změn')}</button>` : ''}
        <button type="button" data-close>${changes.length ? 'Zrušit' : 'Zavřít'}</button>
      </p>
    </div>`, (d) => {
      const btn = $('#recalc-save', d);
      if (!btn) return;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Ukládám…';
        try {
          const res = await call('updateRatings', { eventId: ev.id, updates: changes.map((c) => ({ id: c.r.id, rn: c.rn, rf: c.rf })) });
          dialog.close();
          delete memo.event[ev.id];
          await viewEvent(ev.id);
          alert(`Hotovo – ${R.plural(res.changed, 'přihláška upravena', 'přihlášky upraveny', 'přihlášek upraveno')}.`);
        } catch (e) {
          btn.disabled = false;
          btn.textContent = 'Zkusit znovu';
          alert(e.message);
        }
      });
    });
  }

  async function toggleRegistration(id) {
    const r = S.current.registrations.find((x) => x.id === id);
    const cancel = r.status !== 'zrušeno';
    if (cancel && !confirm(`Zrušit přihlášku: ${r.surname} ${r.firstName}?`)) return;
    try {
      const res = await call('updateRegistration', { id, changes: { status: cancel ? 'zrušeno' : '' } });
      Object.assign(r, res.registration);
      if (res.changes) S.current.changes = res.changes;
      recount();
      renderEvent();
    } catch (e) { alert(e.message); }
  }

  function recount() {
    S.current.event.tournaments.forEach((t) => {
      const active = S.current.registrations.filter((r) => r.tournamentId === t.id && r.status !== 'zrušeno');
      t.count = t.type === 'team' ? new Set(active.map((r) => R.norm(r.team))).size : active.length;
    });
  }

  function editRegistrationDialog(id) {
    const r = S.current.registrations.find((x) => x.id === id);
    const t = S.current.event.tournaments.find((x) => x.id === r.tournamentId) || {};
    const sameType = S.current.event.tournaments.filter((x) => x.type === t.type);
    const field = (name, label, value, type) => `<label>${esc(label)}<input name="${name}" ${type ? `type="${type}"` : ''} value="${esc(value == null ? '' : value)}"></label>`;
    openDialog(`<form class="dialog-form">
      <h2>Upravit přihlášku</h2>
      <div class="grid">
        ${field('surname', 'Příjmení', r.surname)}
        ${field('firstName', 'Jméno', r.firstName)}
        ${field('year', 'Ročník', r.year, 'number')}
        ${field('club', 'Klub / město', r.club)}
        ${field('rn', 'ELO ČR', r.rn, 'number')}
        ${field('rf', 'FIDE', r.rf, 'number')}
        ${field('idCr', 'ID ČR', r.idCr, 'number')}
        ${field('fideId', 'FIDE ID', r.fideId, 'number')}
        ${field('email', 'E-mail', r.email, 'email')}
        <label>Turnaj<select name="tournamentId">${sameType.map((x) => `<option value="${esc(x.id)}"${x.id === r.tournamentId ? ' selected' : ''}>${esc(x.short || x.name)}</option>`).join('')}</select></label>
        ${t.type === 'team' ? field('team', 'Družstvo', r.team) + field('board', 'Šachovnice', r.board, 'number') + field('captain', 'Kapitán', r.captain) : ''}
        <label class="wide">Poznámka pořadatele<textarea name="orgNote" rows="2">${esc(r.orgNote || '')}</textarea></label>
        ${r.editToken ? `<div class="wide small">Odkaz pro změny (pro hráče):
          <button type="button" class="link" id="copy-edit-link">zkopírovat</button></div>` : ''}
      </div>
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary">Uložit</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      const copyLink = $('#copy-edit-link', d);
      if (copyLink) {
        copyLink.addEventListener('click', () => {
          const url = new URL('zmena.html?t=' + r.editToken, location.href).toString();
          navigator.clipboard.writeText(url).then(() => { copyLink.textContent = 'zkopírováno ✓'; }, () => prompt('Odkaz pro změny:', url));
        });
      }
      $('form', d).addEventListener('submit', async (e) => {
        e.preventDefault();
        const changes = {};
        $$('input, select, textarea', e.target).forEach((el) => { changes[el.name] = el.value; });
        try {
          const res = await call('updateRegistration', { id, changes });
          Object.assign(r, res.registration);
          if (res.changes) S.current.changes = res.changes;
          recount();
          dialog.close();
          renderEvent();
        } catch (err) {
          const box = $('.errors', d);
          box.textContent = err.message;
          box.hidden = false;
        }
      });
    });
  }

  function addRegistrationDialog() {
    const tours = S.current.event.tournaments.filter((t) => t.type === 'individual');
    if (!tours.length) { alert('Akce nemá turnaj jednotlivců. Družstva přihlaste přes veřejný formulář.'); return; }
    openDialog(`<form class="dialog-form" novalidate>
      <h2>Přidat hráče</h2>
      <p class="muted small">Pořadatel může přidat hráče i po uzávěrce a bez ohledu na kapacitu a ročník. Potvrzovací e-mail se neposílá.</p>
      <div id="admin-picker"></div>
      <fieldset class="tournaments"><legend>Turnaje</legend>
        ${tours.map((t) => `<label class="check"><input type="checkbox" name="t" value="${esc(t.id)}" ${tours.length === 1 ? 'checked' : ''}> ${esc(R.tournamentLabel(t))}</label>`).join('')}
      </fieldset>
      <label class="block">E-mail (nepovinné)<input type="email" name="email"></label>
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary">Přidat</button><button type="button" data-close>Zavřít</button></p>
    </form>`, (d) => {
      const picker = window.createPicker($('#admin-picker', d), { label: 'Hráč', required: true });
      getPlayerDb().then((db) => picker.setDB(db)).catch(() => picker.setUnavailable());
      $('form', d).addEventListener('submit', async (e) => {
        e.preventDefault();
        const box = $('.errors', d);
        box.hidden = true;
        const err = picker.validate(R.eventYear(S.current.event));
        const ids = $$('[name="t"]:checked', d).map((i) => i.value);
        if (err || !ids.length) {
          box.textContent = err || 'Vyberte turnaj.';
          box.hidden = false;
          return;
        }
        try {
          await call('addRegistration', {
            eventId: S.current.event.id, mode: 'individual', email: e.target.email.value.trim(),
            player: picker.getValue(), tournaments: ids, extras: {},
          });
          dialog.close();
          viewEvent(S.current.event.id);
        } catch (er) {
          box.textContent = er.message;
          box.hidden = false;
        }
      });
    });
  }

  Object.assign(A, { loadEventData, viewEvent, tourEditDialog, signupChange });
})(window.Admin);
