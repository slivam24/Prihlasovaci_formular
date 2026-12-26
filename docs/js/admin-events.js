/* Administrace – přehled akcí (pořadatelská i klubová sekce), kopie akce a import z propozic. */
(function (A) {
  'use strict';

  const { S, esc, R, app, dialog, memo, call, updateBar, statusBadge, systemNotice, loading, openDialog } = A;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // =====================================================================
  // Přehled akcí
  // =====================================================================

  let landed = false; // první otevření přehledu v této záložce

  async function viewEvents(section) {
    eventsTab = section || 'events';
    const here = location.hash || '#/';
    if (memo.events) renderEvents(memo.events);
    else loading('Načítám akce…');
    const data = await call('events');
    const changed = !memo.events || JSON.stringify(data.events) !== JSON.stringify(memo.events.events);
    memo.events = data;
    // klubový admin bez vlastních akcí: rovnou do klubové sekce
    const landing = !landed;
    landed = true;
    if (landing && eventsTab === 'events' && data.user && data.user.role === 'clubadmin' && !data.events.some((e) => e.kind !== 'club')) {
      location.replace('#/klub');
      return;
    }
    if (changed && (location.hash || '#/') === here && !dialog.open) renderEvents(data);
  }

  let eventsTab = 'events';
  let clubShowPast = false;
  let clubShowHidden = false;

  /** Přehled klubové sekce: každá akce = soutěž z kalendáře, přepínač přihlašování a úpravy přímo v tabulce. */
  function clubListHtml(events) {
    const today = new Date().toISOString().slice(0, 10);
    const all = events.slice().sort((a, b) => String(a.dateFrom).localeCompare(String(b.dateFrom)));
    // skryté (archiv) nejsou ve veřejné klubové sekci a v přehledu jen na požádání
    const hidden = all.filter((ev) => ev.status === 'archiv');
    const sorted = clubShowHidden ? all : all.filter((ev) => ev.status !== 'archiv');
    const past = sorted.filter((ev) => (ev.dateTo || ev.dateFrom) < today);
    const list = clubShowPast ? sorted : sorted.filter((ev) => (ev.dateTo || ev.dateFrom) >= today);
    const open = sorted.filter((ev) => R.eventState(ev).key === 'open').length;
    return `<div class="card">
      <div class="page-head"><p class="small muted">${R.plural(sorted.length, 'akce', 'akce', 'akcí')} v klubové sekci, přihlašování otevřeno u ${open}.
        Veřejný přehled: <a href="klub.html" target="_blank">klubová sekce ↗</a></p>
        <span class="actions">
          ${hidden.length ? `<button type="button" class="link" id="club-hidden">${clubShowHidden ? 'bez skrytých' : `zobrazit skryté (${hidden.length})`}</button>` : ''}
          <button type="button" class="link" id="club-past">${clubShowPast ? 'jen nadcházející' : `zobrazit i proběhlé (${past.length})`}</button>
        </span></div>
      <div class="table-wrap"><table class="admin-table cal-admin">
        <thead><tr><th>Termín</th><th>Akce</th><th>Místo</th><th>Přihlašování</th><th>Uzávěrka</th><th class="num">Přihl.</th><th></th></tr></thead>
        <tbody>${list.map((ev) => {
          const t = ev.tournaments[0];
          const st = R.eventState(ev);
          return `<tr class="${st.key === 'past' ? 'cancelled-soft' : ''} ${ev.group ? 'grp-' + ev.group : ''}">
            <td>${ev.group ? '<span class="group-dot"></span>' : ''}${esc(R.formatRange(ev.dateFrom, ev.dateTo))}</td>
            <td><a href="#/akce/${esc(ev.id)}">${esc(ev.name)}</a>${ev.status !== 'otevreno' ? ' ' + statusBadge(ev.status) : ''}
              ${t && t.note ? `<div class="small muted">${esc(t.note)}</div>` : ''}</td>
            <td>${esc(ev.place || '')}</td>
            <td>${t && ev.tournaments.length === 1 ? `<select data-club-signup="${esc(ev.id)}" aria-label="Přihlašování na ${esc(ev.name)}">${Object.keys(R.SIGNUP_LABELS).map((k) =>
              `<option value="${k}"${(t.signup || 'open') === k ? ' selected' : ''}>${esc(k === 'open' ? 'otevřené' : R.SIGNUP_LABELS[k])}</option>`).join('')}</select>
              ${st.key === 'closed' ? '<div class="small muted">po uzávěrce</div>' : ''}` : esc(st.text)}</td>
            <td>${t && t.deadline ? esc(R.formatDate(t.deadline)) : ''}</td>
            <td class="num">${ev.registrations || ''}</td>
            <td class="row-actions">${t && ev.tournaments.length === 1 ? `<button type="button" class="link" data-club-edit="${esc(ev.id)}">Upravit</button>` : ''}
              <a href="#/akce/${esc(ev.id)}/upravit">Editor</a>
              ${ev.status === 'archiv'
                ? `<button type="button" class="link" data-club-show="${esc(ev.id)}" title="Znovu zobrazit v klubové sekci">Zobrazit</button>`
                : ev.registrations
                  ? `<button type="button" class="link danger" data-club-hide="${esc(ev.id)}" title="Má přihlášky – turnaj se jen skryje z klubové sekce">Skrýt</button>`
                  : `<button type="button" class="link danger" data-club-delete="${esc(ev.id)}">Smazat</button>`}</td>
          </tr>`;
        }).join('')}</tbody></table></div></div>`;
  }

  function renderEvents(data) {
    S.me = data.user;
    updateBar();
    const clubEvents = data.events.filter((ev) => ev.kind === 'club');
    const mainEvents = data.events.filter((ev) => ev.kind !== 'club');
    const club = eventsTab === 'club';
    const rows = mainEvents.map((ev) => `<tr>
      <td><a href="#/akce/${esc(ev.id)}"><strong>${esc(ev.name)}</strong></a>${ev.kind === 'club' ? ' <span class="badge kind-badge">klubová sekce</span>' : ''}
        <div class="small muted">${esc(ev.tournaments.map((t) => `${t.short || t.name} (${t.count})`).join(' · '))}</div></td>
      <td>${esc(R.formatRange(ev.dateFrom, ev.dateTo))}</td>
      <td>${statusBadge(ev.status)}</td>
      <td class="num">${ev.registrations}</td>
      <td class="row-actions">
        <a href="#/akce/${esc(ev.id)}">Přihlášky</a>
        <a href="#/akce/${esc(ev.id)}/upravit">Upravit</a>
        <button type="button" class="link" data-copy="${esc(ev.id)}">Kopírovat</button>
        ${ev.registrations ? '' : `<button type="button" class="link danger" data-delete="${esc(ev.id)}">Smazat</button>`}
      </td>
    </tr>`).join('');
    app.innerHTML = `
      <div class="page-head">
        <div><h1>${club ? 'Klubová sekce' : 'Pořadatelská sekce'}</h1>
          <p class="small muted">${club ? 'Turnaje z termínového kalendáře, na které se členové hlásí klubu.' : 'Turnaje a festivaly, které pořádáte – veřejné na úvodní stránce.'}</p></div>
        <div class="actions">
          <button type="button" class="button" id="import-event">Importovat z propozic (AI)</button>
          <a class="button primary" href="${club ? '#/akce/nova-klub' : '#/akce/nova'}">+ Nová akce</a>
        </div>
      </div>
      ${systemNotice(data.system)}
      ${club ? (clubEvents.length ? clubListHtml(clubEvents) : '<div class="card"><p>Klubová sekce zatím nemá žádné akce.</p></div>') : mainEvents.length ? `<div class="card table-wrap"><table class="admin-table events-table">
        <thead><tr><th>Akce</th><th>Termín</th><th>Stav</th><th>Přihlášek</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
        : '<div class="card"><p>Zatím tu nejsou žádné akce. Začněte tlačítkem „Nová akce“.</p></div>'}`;

    const hiddenBtn = $('#club-hidden');
    if (hiddenBtn) hiddenBtn.addEventListener('click', () => { clubShowHidden = !clubShowHidden; renderEvents(data); });
    const setStatus = async (id, status) => {
      const ev = data.events.find((e) => e.id === id);
      try {
        const res = await call('saveEvent', { event: Object.assign({}, ev, { status }) });
        ev.status = res.event.status;
        ev.updatedAt = res.event.updatedAt;
        delete memo.event[id];
        renderEvents(data);
      } catch (e) { alert(e.message); }
    };
    $$('[data-club-hide]').forEach((b) => b.addEventListener('click', () => {
      const ev = data.events.find((e) => e.id === b.dataset.clubHide);
      if (confirm(`Skrýt „${ev.name}“ z klubové sekce? Turnaj má přihlášky, ty zůstanou zachované. Zobrazit ho půjde přes „zobrazit skryté“.`)) setStatus(ev.id, 'archiv');
    }));
    $$('[data-club-show]').forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.clubShow, 'otevreno')));
    $$('[data-club-delete]').forEach((b) => b.addEventListener('click', async () => {
      const ev = data.events.find((e) => e.id === b.dataset.clubDelete);
      if (!confirm(`Smazat „${ev.name}“ (${R.formatRange(ev.dateFrom, ev.dateTo)}) z klubové sekce? Nejde to vrátit.`)) return;
      try {
        await call('deleteEvent', { id: ev.id });
        data.events = data.events.filter((e) => e.id !== ev.id);
        delete memo.event[ev.id];
        renderEvents(data);
      } catch (e) { alert(e.message); }
    }));
    const pastBtn = $('#club-past');
    if (pastBtn) pastBtn.addEventListener('click', () => { clubShowPast = !clubShowPast; renderEvents(data); });
    const savedInList = (res) => {
      const i = data.events.findIndex((e) => e.id === res.event.id);
      if (i >= 0) data.events[i] = res.event;
      delete memo.event[res.event.id];
      renderEvents(data);
    };
    const clubEv = (id) => data.events.find((e) => e.id === id);
    $$('[data-club-signup]').forEach((sel) => sel.addEventListener('change', () => {
      const ev = clubEv(sel.dataset.clubSignup);
      A.signupChange(sel, ev, ev.tournaments[0], savedInList);
    }));
    $$('[data-club-edit]').forEach((b) => b.addEventListener('click', () => {
      const ev = clubEv(b.dataset.clubEdit);
      A.tourEditDialog(ev, ev.tournaments[0], savedInList);
    }));

    $('#import-event').addEventListener('click', importDialog);
    $$('[data-copy]').forEach((b) => b.addEventListener('click', () => copyEventDialog(data.events.find((e) => e.id === b.dataset.copy))));
    $$('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
      const ev = data.events.find((e) => e.id === b.dataset.delete);
      if (!confirm(`Opravdu smazat akci „${ev.name}“?`)) return;
      try {
        await call('deleteEvent', { id: ev.id });
        viewEvents();
      } catch (e) { alert(e.message); }
    }));
  }

  function importDialog() {
    const EI = window.EventImport;
    openDialog(`<form class="dialog-form import-form" novalidate>
      <h2>Import akce z propozic</h2>
      <ol class="steps">
        <li>Zkopírujte zadání a vložte ho do ChatGPT, Clauda nebo jiné AI. Přiložte propozice (PDF, nebo jejich text).
          <p class="actions"><button type="button" class="button" id="copy-prompt">Zkopírovat zadání pro AI</button>
          <span class="small muted" id="copy-state"></span></p>
          <details><summary class="small">Zobrazit zadání</summary><textarea id="prompt-text" rows="8" readonly>${esc(EI.PROMPT)}</textarea></details>
        </li>
        <li>Odpověď AI (JSON) vložte sem:
          <textarea name="json" rows="10" placeholder='{ "name": "…", "dateFrom": "…", "tournaments": [ … ] }' spellcheck="false"></textarea>
          <label class="small">…nebo načtěte soubor .json <input type="file" name="file" accept=".json,application/json,text/plain"></label>
        </li>
        <li>Akce se otevře v editoru. <strong>Zkontrolujete údaje</strong> a teprve pak ji uložíte.</li>
      </ol>
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary">Načíst do editoru</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      $('#copy-prompt', d).addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(EI.PROMPT);
        } catch (e) {
          const ta = $('#prompt-text', d);
          ta.closest('details').open = true;
          ta.select();
          document.execCommand('copy');
        }
        $('#copy-state', d).textContent = 'Zkopírováno ✓';
      });
      $('[name="file"]', d).addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) $('[name="json"]', d).value = await f.text();
      });
      $('form', d).addEventListener('submit', (e) => {
        e.preventDefault();
        const box = $('.errors', d);
        try {
          S.pendingImport = EI.parseImport(e.target.json.value);
          // import v klubové sekci zakládá akci klubové sekce, v pořadatelské sekci pořadatelskou
          S.pendingImport.event.kind = eventsTab === 'club' ? 'club' : 'event';
        } catch (err) {
          box.textContent = err.message;
          box.hidden = false;
          return;
        }
        dialog.close();
        if (location.hash === '#/akce/nova') A.route();
        else location.hash = '#/akce/nova';
      });
    });
  }

  function copyEventDialog(ev) {
    const addDays = (iso, n) => {
      const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
      return d.toISOString().slice(0, 10);
    };
    const daysBetween = (x, y) => Math.round((Date.parse(y + 'T00:00:00Z') - Date.parse(x + 'T00:00:00Z')) / 864e5);
    const nextName = ev.name.replace(/\b(20\d\d)\b/, (y) => String(+y + 1));
    // stejný den v týdnu o rok později (52 týdnů)
    const nextFrom = ev.dateFrom ? addDays(ev.dateFrom, 364) : '';
    const hasYears = (ev.tournaments || []).some((t) => t.minBirthYear || t.maxBirthYear);
    openDialog(`<form method="dialog" class="dialog-form">
      <h2>Kopírovat akci</h2>
      <p class="muted small">Zkopíruje se vše kromě přihlášek: turnaje, ročníky, doplňující otázky s cenami, texty a správci.
        Kopie bude rozpracovaná a hned se otevře k úpravám.</p>
      <label class="block">Název nové akce<input name="name" value="${esc(nextName)}"></label>
      <label class="block">Začátek nové akce<input type="date" name="dateFrom" value="${esc(nextFrom)}">
        <span class="hint" id="copy-preview"></span></label>
      ${hasYears ? '<label class="check"><input type="checkbox" name="shiftBirthYears" checked> posunout ročníky u turnajů podle roku akce</label>' : ''}
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary" value="ok">Kopírovat a upravit</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      const f = $('form', d);
      const preview = () => {
        const from = f.dateFrom.value;
        if (!from || !ev.dateFrom) { $('#copy-preview', d).textContent = ''; return; }
        const n = daysBetween(ev.dateFrom, from);
        const parts = [`posun o ${n} dní`];
        if (ev.dateTo) parts.push('konec ' + R.formatDate(addDays(ev.dateTo, n)));
        if (ev.deadline) parts.push('uzávěrka ' + R.formatDate(addDays(ev.deadline, n)));
        const years = +from.slice(0, 4) - +ev.dateFrom.slice(0, 4);
        if (hasYears && years && f.shiftBirthYears && f.shiftBirthYears.checked) parts.push(`ročníky o ${years > 0 ? '+' : ''}${years}`);
        $('#copy-preview', d).textContent = parts.join(' · ');
      };
      f.addEventListener('input', preview);
      f.addEventListener('change', preview);
      preview();
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await call('copyEvent', {
            id: ev.id, name: f.name.value, dateFrom: f.dateFrom.value,
            shiftBirthYears: f.shiftBirthYears ? f.shiftBirthYears.checked : true,
          });
          dialog.close();
          location.hash = `#/akce/${res.event.id}/upravit`;
        } catch (err) {
          const box = $('.errors', d);
          box.textContent = err.message;
          box.hidden = false;
        }
      });
    });
  }

  Object.assign(A, { viewEvents, copyEventDialog });
})(window.Admin);
