/* Administrace – platby a pokladní doklady, seznam k prezenci. */
(function (A) {
  'use strict';

  const { S, esc, R, app, dialog, memo, call, loading, downloadXlsx, fileSafe, openDialog } = A;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // =====================================================================
  // Platby a doklady
  // =====================================================================

  /** @type {any} { event, registrations, receipts, items, filter, selected:Set } */
  let pay = null;

  async function viewPayments(id) {
    if (!memo.event[id]) loading('Načítám platby…');
    const keep = pay && pay.event.id === id ? { filter: pay.filter, selected: pay.selected } : null;
    await A.loadEventData(id, (data) => {
      const prev = pay && pay.event.id === id ? pay : keep;
      pay = {
        event: data.event, registrations: data.registrations, receipts: data.receipts || [],
        filter: prev ? prev.filter : { club: '', q: '', category: '', state: 'unpaid' },
        selected: prev ? prev.selected : new Set(),
      };
      if (/\/platby$/.test(location.hash)) renderPayments();
    });
  }

  function payFiltered() {
    const paid = window.Payments.paidMap(pay.receipts);
    const f = pay.filter;
    const q = R.norm(f.q);
    return pay.items.filter((it) => {
      if (f.club && it.club !== f.club) return false;
      if (f.category && it.category !== f.category) return false;
      if (f.state === 'unpaid' && paid[it.key]) return false;
      if (f.state === 'paid' && !paid[it.key]) return false;
      if (q && !R.norm([it.person, it.label, it.club, it.applicationId, it.email].join(' ')).includes(q)) return false;
      return true;
    }).sort((a, b) => String(a.club).localeCompare(String(b.club), 'cs')
      || String(a.applicationId).localeCompare(String(b.applicationId)) || String(a.person).localeCompare(String(b.person), 'cs'));
  }

  function renderPayments() {
    const ev = pay.event;
    pay.items = window.Payments.buildItems(ev, pay.registrations, pay.receipts); // po stornu se doplatky přepočítají
    const paid = window.Payments.paidMap(pay.receipts);
    const items = payFiltered();
    const sum = (list) => list.reduce((a, it) => a + it.amount, 0);
    const allPaid = pay.items.filter((it) => paid[it.key]);
    const clubs = Array.from(new Set(pay.items.map((it) => it.club).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'cs'));
    const cats = Array.from(new Set(pay.items.map((it) => it.category)));
    const sel = (opts, value) => opts.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const iss = ev.issuer || {};

    app.innerHTML = `
      <p class="back small"><a href="#/akce/${esc(ev.id)}">← ${esc(ev.name)}</a></p>
      <div class="page-head"><h1>Platby a doklady</h1>
        <div class="actions">
          <a class="button" href="#/akce/${esc(ev.id)}/prezence">Seznam k prezenci</a>
          <button type="button" class="button" id="pay-blank">Prázdné doklady k tisku</button>
          <button type="button" class="button" id="pay-export">Export plateb (.xlsx)</button>
        </div></div>
      ${iss.name ? '' : `<p class="notice-inline">Pro vystavování dokladů nejdřív vyplňte údaje klubu v <a href="#/akce/${esc(ev.id)}/upravit">nastavení akce</a> (sekce Startovné a doklady).</p>`}
      ${pay.items.length ? '' : '<p class="notice-inline">Akce nemá žádné placené položky – nastavte startovné u turnajů nebo ceny u doplňujících otázek.</p>'}
      <div class="stats">
        <div><span class="muted small">K úhradě celkem</span><strong>${esc(R.formatMoney(sum(pay.items)))}</strong></div>
        <div class="${sum(allPaid) > 0 ? 'stat-ok' : ''}"><span class="muted small">Zaplaceno</span><strong>${esc(R.formatMoney(sum(allPaid)))}</strong></div>
        <div class="${sum(pay.items) - sum(allPaid) > 0 ? 'stat-warn' : 'stat-ok'}"><span class="muted small">Zbývá</span><strong>${esc(R.formatMoney(sum(pay.items) - sum(allPaid)))}</strong></div>
      </div>

      <section class="card">
        <div class="filters">
          <label>Klub<select id="pf-club">${sel([['', 'všechny kluby']].concat(clubs.map((c) => [c, c])), pay.filter.club)}</select></label>
          <label>Položky<select id="pf-cat">${sel([['', 'všechny']].concat(cats.map((c) => [c, c])), pay.filter.category)}</select></label>
          <label>Stav<select id="pf-state">${sel([['unpaid', 'nezaplacené'], ['paid', 'zaplacené'], ['', 'vše']], pay.filter.state)}</select></label>
          <label class="grow">Hledat<input id="pf-q" value="${esc(pay.filter.q)}" placeholder="jméno, číslo přihlášky, e-mail"></label>
        </div>
        <p class="small muted">Zobrazeno ${items.length} položek za ${esc(R.formatMoney(sum(items)))}.</p>
        ${items.length ? `<div class="table-wrap"><table class="admin-table pay-table">
          <thead><tr><th><input type="checkbox" id="pf-all" title="Vybrat všechny nezaplacené zobrazené"></th>
            <th>Za koho</th><th>Klub</th><th>Položka</th><th class="num">Kč</th><th>Přihláška</th><th>Stav</th></tr></thead>
          <tbody>${items.map((it) => {
            const rc = paid[it.key];
            return `<tr class="${rc ? 'paid' : ''}">
              <td>${rc ? '' : `<input type="checkbox" data-item="${esc(it.key)}" ${pay.selected.has(it.key) ? 'checked' : ''}>`}</td>
              <td>${esc(it.person)}</td><td class="small">${esc(it.club)}</td><td>${esc(it.label)}</td>
              <td class="num">${esc(R.formatMoney(it.amount))}</td>
              <td class="small">${esc(it.applicationId)}<br><span class="muted">${esc(it.email || '')}</span></td>
              <td class="small">${rc ? `<a href="#/akce/${esc(ev.id)}/doklady/${esc(rc.id)}">✓ ${esc(rc.number)}</a>` : '<span class="muted">nezaplaceno</span>'}</td>
            </tr>`;
          }).join('')}</tbody></table></div>` : '<p class="muted">Žádné položky neodpovídají filtru.</p>'}
      </section>

      <div class="pay-bar" id="pay-bar" hidden>
        <span id="pay-sel"></span>
        <button type="button" class="primary" data-issue="one">Vystavit jeden doklad</button>
        <button type="button" class="button" data-issue="person">Doklady po hráčích</button>
        <button type="button" class="button" data-issue="app">Doklady po přihláškách</button>
        <button type="button" class="link" id="pay-clear">zrušit výběr</button>
      </div>

      <section class="card">
        <h2>Vystavené doklady</h2>
        ${pay.receipts.length ? `<div class="table-wrap"><table class="admin-table">
          <thead><tr><th>Číslo</th><th>Datum</th><th>Přijato od</th><th class="num">Kč</th><th>Vystavil</th><th></th></tr></thead>
          <tbody>${pay.receipts.slice().sort((a, b) => String(b.number).localeCompare(String(a.number))).map((r) => `
            <tr class="${r.status ? 'cancelled' : ''}">
              <td><a href="#/akce/${esc(ev.id)}/doklady/${esc(r.id)}">${esc(r.number)}</a> ${r.status ? '<span class="badge danger-badge">stornováno</span>' : ''}</td>
              <td class="small">${esc(new Date(r.issuedAt).toLocaleString('cs-CZ'))}</td>
              <td>${esc(r.payer)}${r.payerClub ? `<div class="small muted">${esc(r.payerClub)}</div>` : ''}</td>
              <td class="num">${esc(R.formatMoney(r.total))}</td>
              <td class="small">${esc(r.issuedBy)}</td>
              <td class="row-actions"><a href="#/akce/${esc(ev.id)}/doklady/${esc(r.id)}">Tisk</a>
                ${r.status ? '' : `<button type="button" class="link danger" data-storno="${esc(r.id)}">Storno</button>`}</td>
            </tr>`).join('')}</tbody></table></div>` : '<p class="muted">Zatím žádné doklady.</p>'}
      </section>`;

    const setF = (k, v) => { pay.filter[k] = v; pay.selected.clear(); renderPayments(); };
    $('#pf-club').addEventListener('change', (e) => setF('club', e.target.value));
    $('#pf-cat').addEventListener('change', (e) => setF('category', e.target.value));
    $('#pf-state').addEventListener('change', (e) => setF('state', e.target.value));
    let timer = null;
    $('#pf-q').addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => { pay.filter.q = e.target.value; renderPayments(); const q = $('#pf-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 300);
    });
    const all = $('#pf-all');
    if (all) {
      const unpaid = items.filter((it) => !paid[it.key]);
      all.checked = unpaid.length > 0 && unpaid.every((it) => pay.selected.has(it.key));
      all.addEventListener('change', () => {
        unpaid.forEach((it) => { if (all.checked) pay.selected.add(it.key); else pay.selected.delete(it.key); });
        renderPayments();
      });
    }
    $$('[data-item]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) pay.selected.add(c.dataset.item); else pay.selected.delete(c.dataset.item);
      updatePayBar();
    }));
    $$('[data-issue]').forEach((b) => b.addEventListener('click', () => issueDialog(b.dataset.issue)));
    $('#pay-clear').addEventListener('click', () => { pay.selected.clear(); renderPayments(); });
    $$('[data-storno]').forEach((b) => b.addEventListener('click', async () => {
      const r = pay.receipts.find((x) => x.id === b.dataset.storno);
      if (!confirm(`Stornovat doklad ${r.number} (${r.payer}, ${R.formatMoney(r.total)})? Položky budou znovu nezaplacené.`)) return;
      try {
        pay.receipts = (await call('cancelReceipt', { id: r.id })).receipts;
        if (memo.event[pay.event.id]) memo.event[pay.event.id].receipts = pay.receipts;
        renderPayments();
      } catch (e) { alert(e.message); }
    }));
    $('#pay-export').addEventListener('click', exportPayments);
    $('#pay-blank').addEventListener('click', blankDialog);
    updatePayBar();
  }

  function updatePayBar() {
    const chosen = pay.items.filter((it) => pay.selected.has(it.key));
    $('#pay-bar').hidden = !chosen.length;
    $('#pay-sel').innerHTML = `Vybráno <strong>${chosen.length}</strong> položek za <strong>${esc(R.formatMoney(chosen.reduce((a, it) => a + it.amount, 0)))}</strong>`;
  }

  /** Návrh, od koho platba je: jeden hráč → hráč; jinak společný klub. */
  function suggestPayer(list) {
    const persons = Array.from(new Set(list.map((it) => it.person)));
    const clubs = Array.from(new Set(list.map((it) => it.club).filter(Boolean)));
    return {
      payer: persons.length === 1 && !/^přihláška /.test(persons[0]) ? persons[0] : (clubs.length === 1 ? clubs[0] : ''),
      payerClub: clubs.length === 1 ? clubs[0] : '',
    };
  }

  function issueDialog(kind) {
    const chosen = pay.items.filter((it) => pay.selected.has(it.key));
    if (!chosen.length) return;
    let groups;
    if (kind === 'one') groups = [chosen];
    else {
      const by = {};
      chosen.forEach((it) => { const k = kind === 'person' ? it.person : it.applicationId; (by[k] = by[k] || []).push(it); });
      groups = Object.keys(by).map((k) => by[k]);
    }
    const total = (list) => list.reduce((a, it) => a + it.amount, 0);
    openDialog(`<form class="dialog-form" novalidate>
      <h2>${groups.length > 1 ? `Vystavit ${groups.length} dokladů` : 'Vystavit doklad'}</h2>
      <p class="muted small">Příjmový pokladní doklad, platba hotově. Položky se označí jako zaplacené.</p>
      <div class="issue-list">${groups.map((g, i) => {
        const sug = suggestPayer(g);
        return `<fieldset class="issue-group">
          <legend>${groups.length > 1 ? `${i + 1}. doklad – ` : ''}${esc(R.formatMoney(total(g)))}</legend>
          <ul class="small">${g.map((it) => `<li>${esc(it.label)} – ${esc(it.person)}: ${esc(R.formatMoney(it.amount))}</li>`).join('')}</ul>
          <div class="grid">
            <label>Přijato od <span class="req">*</span><input name="payer${i}" value="${esc(sug.payer)}"></label>
            <label>Klub / organizace<input name="club${i}" value="${esc(sug.payerClub)}"></label>
          </div>
        </fieldset>`;
      }).join('')}</div>
      <label class="block">Poznámka na doklad (nepovinné)<input name="note"></label>
      <div class="errors" hidden></div>
      <p class="actions"><button class="primary">Vystavit a vytisknout</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      $('form', d).addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const box = $('.errors', d);
        const receipts = groups.map((g, i) => ({
          payer: f['payer' + i].value.trim(), payerClub: f['club' + i].value.trim(), note: f.note.value.trim(),
          items: g.map((it) => ({ key: it.key, label: it.label, person: it.person, amount: it.amount })),
        }));
        if (receipts.some((r) => !r.payer)) { box.textContent = 'Vyplňte u každého dokladu, od koho byla platba přijata.'; box.hidden = false; return; }
        try {
          const res = await call('issueReceipts', { eventId: pay.event.id, receipts });
          pay.receipts = res.receipts;
          if (memo.event[pay.event.id]) memo.event[pay.event.id].receipts = res.receipts;
          pay.selected.clear();
          dialog.close();
          location.hash = `#/akce/${pay.event.id}/doklady/${res.issued.map((r) => r.id).join(',')}`;
        } catch (err) {
          box.textContent = err.message;
          box.hidden = false;
        }
      });
    });
  }

  function receiptHtml(r) {
    const iss = r.issuer || {};
    const P = window.Payments;
    const date = new Date(r.issuedAt);
    return `<article class="receipt${r.status ? ' storno' : ''}">
      ${r.status ? '<div class="storno-mark">STORNOVÁNO</div>' : ''}
      <header class="rc-head"><h2>PŘÍJMOVÝ POKLADNÍ DOKLAD</h2><div>č. <strong>${esc(r.number)}</strong></div></header>
      <div class="rc-parties">
        <div><span class="rc-label">Příjemce</span><strong>${esc(iss.name || '')}</strong><br>${esc(iss.address || '')}${iss.ico ? `<br>IČO: ${esc(iss.ico)}` : ''}</div>
        <div><span class="rc-label">Přijato od</span><strong>${esc(r.payer)}</strong>${r.payerClub ? `<br>${esc(r.payerClub)}` : ''}</div>
      </div>
      <table class="rc-items"><thead><tr><th>Účel platby</th><th>Za koho</th><th class="num">Částka</th></tr></thead>
        <tbody>${r.items.map((it) => `<tr><td>${esc(it.label)}</td><td>${esc(it.person)}</td><td class="num">${esc(R.formatMoney(it.amount))}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">Celkem</td><td class="num">${esc(R.formatMoney(r.total))}</td></tr></tfoot></table>
      <p><span class="rc-label">Slovy</span>${esc(P.amountWords(r.total))}</p>
      <p class="rc-meta">Způsob úhrady: ${esc(r.method || 'hotově')} · Datum: ${esc(date.toLocaleDateString('cs-CZ'))}${iss.place ? ` · Místo: ${esc(iss.place)}` : ''}</p>
      ${r.note ? `<p class="small">${esc(r.note)}</p>` : ''}
      ${iss.note ? `<p class="small">${esc(iss.note)}</p>` : ''}
      <div class="rc-sign">
        <div>Vystavil: ${esc(iss.cashier || '')}<span>podpis</span></div>
        <div>Přijal (pokladník)<span>podpis</span></div>
        <div>Zaplatil<span>podpis</span></div>
      </div>
    </article>`;
  }

  function blankDialog() {
    const ev = pay.event;
    openDialog(`<form class="dialog-form">
      <h2>Prázdné doklady k tisku</h2>
      <p class="muted small">Příjmové pokladní doklady bez vyplněných údajů – pro ruční vyplnění u prezence.
        Neevidují se v aplikaci, číslo dokladu napíšete ručně.</p>
      <label class="block">Počet dokladů<input type="number" name="count" min="1" max="100" value="10"></label>
      <label class="check"><input type="checkbox" name="issuer" ${ev.issuer && ev.issuer.name ? 'checked' : 'disabled'}> předvyplnit příjemce (údaje klubu z nastavení akce)</label>
      <label class="check"><input type="checkbox" name="half" checked> dva doklady na jednu stránku A4</label>
      <p class="actions"><button class="primary">Zobrazit k tisku</button><button type="button" data-close>Zrušit</button></p>
    </form>`, (d) => {
      $('form', d).addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        const n = Math.min(100, Math.max(1, parseInt(f.count.value, 10) || 1));
        dialog.close();
        location.hash = `#/akce/${ev.id}/prazdne-doklady/${n}/${f.issuer.checked ? 1 : 0}${f.half.checked ? 1 : 0}`;
      });
    });
  }

  function blankReceiptHtml(iss, half) {
    const lines = Array.from({ length: half ? 4 : 7 }, () => '<tr><td>&nbsp;</td><td></td><td></td></tr>').join('');
    const fill = (v) => (v ? esc(v) : '<span class="blank-line"></span>');
    return `<article class="receipt blank${half ? ' half' : ''}">
      <header class="rc-head"><h2>PŘÍJMOVÝ POKLADNÍ DOKLAD</h2><div>č. <span class="blank-line short"></span></div></header>
      <div class="rc-parties">
        <div><span class="rc-label">Příjemce</span>${iss ? `<strong>${esc(iss.name)}</strong><br>${esc(iss.address || '')}${iss.ico ? `<br>IČO: ${esc(iss.ico)}` : ''}`
          : '<span class="blank-line"></span><span class="blank-line"></span><span class="blank-line"></span>'}</div>
        <div><span class="rc-label">Přijato od</span><span class="blank-line"></span><span class="blank-line"></span></div>
      </div>
      <table class="rc-items"><thead><tr><th>Účel platby</th><th>Za koho</th><th class="num">Částka</th></tr></thead>
        <tbody>${lines}</tbody>
        <tfoot><tr><td colspan="2">Celkem</td><td class="num"></td></tr></tfoot></table>
      <p><span class="rc-label">Slovy</span><span class="blank-line"></span></p>
      <p class="rc-meta">Způsob úhrady: hotově · Datum: <span class="blank-line short"></span> · Místo: ${fill(iss && iss.place)}</p>
      ${iss && iss.note ? `<p class="small">${esc(iss.note)}</p>` : ''}
      <div class="rc-sign">
        <div>Vystavil: ${iss && iss.cashier ? esc(iss.cashier) : ''}<span>podpis</span></div>
        <div>Přijal (pokladník)<span>podpis</span></div>
        <div>Zaplatil<span>podpis</span></div>
      </div>
    </article>`;
  }

  async function viewBlankReceipts(eventId, count, flags) {
    loading('Připravuji doklady…');
    if (!pay || pay.event.id !== eventId) await viewPayments(eventId);
    const iss = flags[0] === '1' ? pay.event.issuer : null;
    const half = flags[1] === '1';
    document.body.classList.add('print-receipts');
    const n = Math.min(100, Math.max(1, parseInt(count, 10) || 1));
    app.innerHTML = `
      <div class="no-print actions print-bar">
        <a href="#/akce/${esc(eventId)}/platby">← Platby a doklady</a>
        <button type="button" class="primary" id="print">Vytisknout / uložit jako PDF</button>
        <span class="small muted">${n} prázdných dokladů${half ? ', dva na stránku' : ''}.</span>
      </div>
      <div class="${half ? 'half-pages' : ''}">${Array.from({ length: n }, () => blankReceiptHtml(iss, half)).join('')}</div>`;
    $('#print').addEventListener('click', () => window.print());
  }

  const PRESENCE_MODES = [
    { id: 'jmena', label: 'Po jménech', hint: 'Abecední seznam hráčů; výpravy a družstva platí dohromady (písmeno odkazuje na souhrn na konci)' },
    { id: 'prihlasky', label: 'Po přihláškách', hint: 'Každá přihláška zvlášť s hráči, doplňky a celkovou částkou' },
    { id: 'kluby', label: 'Po klubech', hint: 'Hráči a přihlášky seskupené podle klubu s částkou za klub' },
  ];

  async function viewPresence(eventId, mode) {
    mode = PRESENCE_MODES.some((m) => m.id === mode) ? mode : 'jmena';
    loading('Připravuji seznam…');
    await A.loadEventData(eventId, (data) => { S.current = data; });
    const ev = S.current.event;
    const list = window.Payments.presenceList(ev, S.current.registrations, S.current.receipts || []);
    const money = (n) => (n ? esc(R.formatMoney(n)) : '');
    const due = (n, paidSomething) => (n ? money(n) : (paidSomething ? 'zaplaceno' : '–'));
    const nameCell = (p) => `<strong>${esc(p.surname)}</strong> ${esc(p.firstName)}${p.title ? ` <small>${esc(p.title)}</small>` : ''}`;

    // tabulka hráčů uvnitř bloku (přihláška / klub)
    const personsTable = (persons, opts) => `<table class="pr-table pr-inner"><thead><tr><th class="pr-box-h">Přít.</th><th>Hráč</th>
        <th class="num">Ročník</th>${opts.club ? '<th>Klub</th>' : ''}${opts.app ? '<th>Přihláška</th>' : ''}<th>Turnaje</th><th class="num">Startovné</th></tr></thead>
      <tbody>${persons.map((p) => `<tr><td class="pr-box"></td><td>${nameCell(p)}</td><td class="num">${esc(p.year)}</td>
        ${opts.club ? `<td>${esc(p.club)}</td>` : ''}${opts.app ? `<td class="pr-group">${esc(p.applicationId)}</td>` : ''}
        <td>${esc(p.tournaments.join(', '))}</td><td class="num">${money(p.ownFee) || '–'}</td></tr>`).join('')}</tbody></table>`;
    const itemsTable = (rows) => (rows.length ? `<table class="pr-items"><tbody>${rows.map((it) =>
      `<tr><td>${esc(it.label)}</td><td class="num">${money(it.amount)}</td></tr>`).join('')}</tbody></table>` : '');
    const card = (o) => `<div class="pr-group-card">
      <div class="pr-group-head">${o.letter ? `<span class="pr-letter-badge">${esc(o.letter)}</span>` : ''}
        <div class="pr-title"><strong>${esc(o.title)}</strong><div class="small">${o.sub}</div></div>
        <div class="pr-total">${due(o.total, o.paidSomething)}</div>
        <div class="pr-box big" title="zaplaceno"></div>
      </div>${o.body}</div>`;
    const appSub = (a) => [`přihláška ${esc(a.applicationId)}`, a.email ? esc(a.email) : '', R.plural(a.persons.length, 'hráč', 'hráči', 'hráčů'),
      a.teams.length ? 'družstva: ' + esc(a.teams.join(', ')) : ''].filter(Boolean).join(' · ');
    const teamOnlyNote = (a) => (a.teams.length && !a.persons.length ? '<p class="small">Soupiska zatím není vyplněná.</p>' : '');

    let body = '';
    let count = list.people.length;
    if (mode === 'jmena') {
      let lastLetter = '';
      const rows = list.people.map((p) => {
        const letter = p.surname.charAt(0).toLocaleUpperCase('cs');
        const head = letter !== lastLetter ? `<tr class="pr-letter"><td colspan="8">${esc(letter)}</td></tr>` : '';
        lastLetter = letter;
        const amount = p.group ? `<span class="pr-sub">${money(p.fee) || '–'}</span>` : (p.fee ? `<strong>${money(p.fee)}</strong>` : (p.paidSomething ? 'zaplaceno' : '–'));
        return `${head}<tr>
          <td class="pr-box"></td><td>${nameCell(p)}</td><td class="num">${esc(p.year)}</td><td>${esc(p.club)}</td>
          <td>${esc(p.tournaments.join(', '))}${p.extras && p.extras.length ? `<div class="pr-extras">${esc(p.extras.join(', '))}</div>` : ''}</td>
          <td class="num">${amount}</td>
          <td class="pr-group">${p.group ? `výprava <strong>${esc(p.group)}</strong>` : ''}</td>
          <td class="pr-box"></td></tr>`;
      }).join('');
      const groups = list.groups.map((g) => card({
        letter: g.letter, title: g.club || g.teams.join(', ') || 'přihláška ' + g.applicationId, sub: appSub(g),
        total: g.total, paidSomething: g.paidSomething,
        body: teamOnlyNote(g) + itemsTable((g.playersFee ? [{ label: `Startovné hráčů (${g.persons.filter((p) => p.ownFee).length})`, amount: g.playersFee }] : []).concat(g.items)),
      })).join('');
      body = `<table class="pr-table">
          <thead><tr><th class="pr-box-h">Přít.</th><th>Hráč</th><th class="num">Ročník</th><th>Klub</th><th>Turnaje / doplňky</th>
            <th class="num">K úhradě</th><th>Platí</th><th class="pr-box-h">Zapl.</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8">Zatím nikdo není přihlášený.</td></tr>'}</tbody>
        </table>
        ${groups ? `<section class="pr-groups"><h2>Výpravy a družstva – platí vedoucí za celou přihlášku</h2>
          <p class="small">U hráčů výpravy je v seznamu jen jejich startovné (šedě). Celková částka výpravy vč. obědů a ubytování je tady.</p>
          ${groups}</section>` : ''}`;
    } else if (mode === 'prihlasky') {
      count = list.applications.length;
      body = list.applications.map((a) => card({
        title: a.single ? a.persons[0].name : (a.club || a.teams.join(', ') || 'přihláška ' + a.applicationId),
        sub: appSub(a), total: a.total, paidSomething: a.paidSomething,
        body: (a.persons.length ? personsTable(a.persons, { club: !a.single }) : teamOnlyNote(a)) + itemsTable(a.items),
      })).join('') || '<p>Zatím nikdo není přihlášený.</p>';
    } else {
      count = list.clubs.length;
      body = list.clubs.map((c) => {
        const multi = c.applications.length > 1;
        const items = [];
        c.applications.forEach((a) => a.items.forEach((it) => items.push({ label: (multi ? `přihl. ${a.applicationId}: ` : '') + it.label, amount: it.amount })));
        const subtotals = multi ? c.applications.filter((a) => a.total).map((a) => `${esc(a.applicationId)}${a.email ? ' (' + esc(a.email) + ')' : ''}: ${money(a.total)}`).join(' · ') : '';
        return card({
          title: c.club || 'bez klubu', total: c.total, paidSomething: c.paidSomething,
          sub: [R.plural(c.persons.length, 'hráč', 'hráči', 'hráčů'), R.plural(c.applications.length, 'přihláška', 'přihlášky', 'přihlášek'),
            c.applications.some((a) => a.teams.length) ? 'družstva: ' + esc([].concat(...c.applications.map((a) => a.teams)).join(', ')) : ''].filter(Boolean).join(' · '),
          body: (c.persons.length ? personsTable(c.persons, { app: multi, club: c.persons.some((p) => p.club !== c.club) }) : '')
            + itemsTable(items) + (subtotals ? `<p class="small pr-subtotals">Po přihláškách: ${subtotals}</p>` : ''),
        });
      }).join('') || '<p>Zatím nikdo není přihlášený.</p>';
    }

    const m = PRESENCE_MODES.find((x) => x.id === mode);
    document.body.classList.add('print-receipts');
    app.innerHTML = `
      <div class="no-print print-bar">
        <p class="back small"><a href="#/akce/${esc(eventId)}">← ${esc(ev.name)}</a></p>
        <div class="actions">
          <span class="small muted">Seznam:</span>
          ${PRESENCE_MODES.map((x) => `<a class="chip${x.id === mode ? ' active' : ''}" href="#/akce/${esc(eventId)}/prezence/${x.id}"
            ${x.id === mode ? 'aria-current="page"' : ''}>${esc(x.label)}</a>`).join('')}
          <button type="button" class="primary" id="print">Vytisknout / uložit jako PDF</button>
        </div>
        <p class="small muted">${esc(m.hint)}. Částky jsou bez položek, na které už byl vystaven doklad – vytiskněte těsně před prezencí.</p>
      </div>
      <article class="presence">
        <header class="pr-head">
          <h1>${esc(ev.name)} – prezence (${esc(m.label.toLowerCase())})</h1>
          <p>${esc([R.formatRange(ev.dateFrom, ev.dateTo), ev.place].filter(Boolean).join(' · '))} ·
            ${R.plural(list.people.length, 'hráč', 'hráči', 'hráčů')}${mode === 'prihlasky' ? ' · ' + R.plural(count, 'přihláška', 'přihlášky', 'přihlášek') : ''}${mode === 'kluby' ? ' · ' + R.plural(count, 'klub', 'kluby', 'klubů') : ''}
            · k úhradě celkem ${money(list.total) || '0 Kč'} · stav k ${esc(new Date().toLocaleString('cs-CZ'))}</p>
        </header>
        ${body}
      </article>`;
    $('#print').addEventListener('click', () => window.print());
  }

  async function viewReceipts(eventId, ids) {
    loading('Připravuji doklady…');
    if (!pay || pay.event.id !== eventId) await viewPayments(eventId);
    const list = ids.split(',').map((id) => pay.receipts.find((r) => r.id === id)).filter(Boolean);
    document.body.classList.add('print-receipts');
    app.innerHTML = `
      <div class="no-print actions print-bar">
        <a href="#/akce/${esc(eventId)}/platby">← Platby a doklady</a>
        <button type="button" class="primary" id="print">Vytisknout / uložit jako PDF</button>
        <span class="small muted">${list.length > 1 ? `${list.length} dokladů – každý vyjde na samostatné stránce.` : ''}</span>
      </div>
      ${list.map(receiptHtml).join('')}`;
    $('#print').addEventListener('click', () => window.print());
  }

  async function exportPayments() {
    const paid = window.Payments.paidMap(pay.receipts);
    const head = ['Za koho', 'Klub', 'Kategorie', 'Položka', 'Kč', 'Přihláška', 'E-mail', 'Zaplaceno dokladem'];
    const rows = payFiltered().map((it) => [it.person, it.club, it.category, it.label, it.amount, it.applicationId, it.email, paid[it.key] ? paid[it.key].number : '']);
    const rHead = ['Číslo', 'Datum', 'Přijato od', 'Klub', 'Kč', 'Stav', 'Vystavil', 'Položky'];
    const rRows = pay.receipts.map((r) => [r.number, new Date(r.issuedAt).toLocaleString('cs-CZ'), r.payer, r.payerClub, r.total, r.status || 'platný', r.issuedBy,
      r.items.map((it) => `${it.label} (${it.person}) ${it.amount}`).join('; ')]);
    try {
      await downloadXlsx(`${fileSafe(pay.event.slug)}_platby.xlsx`, [
        { name: 'Položky', rows: [head].concat(rows) }, { name: 'Doklady', rows: [rHead].concat(rRows) },
      ]);
    } catch (e) { alert(e.message); }
  }

  Object.assign(A, { viewPayments, viewBlankReceipts, viewPresence, viewReceipts });
})(window.Admin);
