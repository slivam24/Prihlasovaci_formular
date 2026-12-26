/* Administrace – editor akce (turnaje, startovné, doplňující otázky, údaje pro doklady). */
(function (A) {
  'use strict';

  const { S, esc, R, app, call, errorBox, loading } = A;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // =====================================================================
  // Editor akce
  // =====================================================================

  const TYPE_LABELS = { individual: 'jednotlivci', team: 'družstva' };
  const EXTRA_TYPE_LABELS = {
    checkboxes: 'zaškrtávací políčka (více možností)',
    select: 'výběr jedné možnosti',
    quantity: 'počet kusů s cenou (obědy, lůžka…)',
    text: 'krátký text',
    textarea: 'delší text',
  };

  function options(map, selected) {
    return Object.keys(map).map((k) => `<option value="${esc(k)}"${k === selected ? ' selected' : ''}>${esc(map[k])}</option>`).join('');
  }

  function numInput(field, label, value, hint) {
    return `<label>${esc(label)}<input data-f="${field}" type="number" inputmode="numeric" value="${value == null ? '' : esc(value)}">${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</label>`;
  }

  function tourCard(t) {
    t = t || { type: 'individual' };
    return `<div class="sub-card tour-card" data-id="${esc(t.id || '')}">
      <div class="sub-card-head">
        <strong class="tour-title">${esc(t.name || 'Nový turnaj')}</strong>
        <span class="spacer"></span>
        <button type="button" class="link" data-move="-1" title="Posunout nahoru">↑</button>
        <button type="button" class="link" data-move="1" title="Posunout dolů">↓</button>
        <button type="button" class="link danger" data-remove>Odebrat</button>
      </div>
      <div class="grid grid-3">
        <label class="wide">Název turnaje <span class="req">*</span><input data-f="name" value="${esc(t.name || '')}" placeholder="např. Open rapid – Grand Prix ČR"></label>
        <label>Krátký název<input data-f="short" value="${esc(t.short || '')}" placeholder="např. Rapid"><span class="hint">do přehledů a exportů</span></label>
        <label class="event-only">Den<input data-f="day" value="${esc(t.day || '')}" placeholder="např. sobota"></label>
        <label class="club-only">Datum od<input type="date" data-f="dateFrom" value="${esc(t.dateFrom || '')}"></label>
        <label class="club-only">Datum do<input type="date" data-f="dateTo" value="${esc(t.dateTo || '')}"><span class="hint">u jednodenního prázdné</span></label>
        <label class="club-only">Místo<input data-f="place" value="${esc(t.place || '')}" placeholder="např. Teplice"></label>
        <label class="club-only">Klubová uzávěrka<input type="date" data-f="deadline" value="${esc(t.deadline || '')}"><span class="hint">do kdy se hlásit klubu; prázdné = do začátku turnaje</span></label>
        <label class="club-only wide">Propozice turnaje<input type="url" data-f="infoUrl" value="${esc(t.infoUrl || '')}" placeholder="https://"></label>
        <label class="club-only">Přihlašování<select data-f="signup">${options(R.SIGNUP_LABELS, t.signup || 'open')}</select></label>
        <label class="club-only wide">Poznámka v kalendáři<input data-f="note" value="${esc(t.note || '')}" placeholder="např. kategorie 2008, 2012 a 2016 a mladší"></label>
        <label>Typ<select data-f="type">${options(TYPE_LABELS, t.type)}</select></label>
        <label>Rating<select data-f="rating">${options(R.RATING_LABELS, t.rating || 'standard')}</select>
          <span class="hint">ELO ČR a FIDE pro nasazení, export a slevy</span></label>
        ${numInput('minBirthYear', 'Jen ročník … a mladší', t.minBirthYear, 'vynucuje se')}
        ${numInput('maxBirthYear', 'Jen ročník … a starší', t.maxBirthYear, 'vynucuje se')}
        ${numInput('warnMaxRating', 'Upozornit nad ELO', t.warnMaxRating, 'jen upozornění')}
        <label class="individual-only">Věkové kategorie<input data-f="categories" value="${esc(R.categoriesOf(t).join(', '))}" placeholder="např. 2016, 2012, 2008">
          <span class="hint">ročníky „… a mladší“; do mladší kategorie hráč nesmí, do starší ano s upozorněním</span></label>
        ${numInput('capacity', 'Kapacita', t.capacity, 'hráčů / družstev, prázdné = bez omezení')}
        <span class="team-only">${numInput('boards', 'Počet šachovnic', t.boards || 4)}</span>
        <span class="team-only">${numInput('reserves', 'Počet náhradníků', t.reserves || 0)}</span>
        ${numInput('fee', 'Startovné (Kč)', t.fee, 'u družstev za celé družstvo; prázdné = neuvádět')}
      </div>
      <div class="fee-rules-box individual-only">
        <div class="small"><strong>Slevy ze startovného</strong> <span class="muted">– platí nejnižší cena, kterou hráč splní</span></div>
        <div class="fee-rules">${(t.feeRules || []).map(feeRuleRow).join('')}</div>
        <button type="button" class="link" data-add-rule>+ přidat slevu</button>
      </div>
    </div>`;
  }

  function feeRuleRow(r) {
    r = r || { type: 'women', value: '', price: '' };
    return `<div class="fee-rule">
      <select data-r="type">${options(R.FEE_RULE_TYPES, r.type)}</select>
      <input data-r="value" value="${esc(r.value == null ? '' : r.value)}" placeholder="${r.type === 'titles' ? 'GM, IM' : 'hodnota'}">
      <label class="inline">cena <input data-r="price" type="number" min="0" value="${r.price == null ? '' : esc(r.price)}"> Kč</label>
      <button type="button" class="link danger" data-del-rule title="Odebrat slevu">✕</button>
    </div>`;
  }

  function bindFeeRule(row) {
    const type = $('[data-r="type"]', row);
    const value = $('[data-r="value"]', row);
    const sync = () => {
      value.hidden = type.value === 'women';
      value.placeholder = { youth: 'např. 2008', senior: 'např. 1961', titles: 'např. GM, IM, WGM', rating: 'např. 2300' }[type.value] || '';
      value.inputMode = type.value === 'titles' ? 'text' : 'numeric';
    };
    type.addEventListener('change', sync);
    sync();
    $('[data-del-rule]', row).addEventListener('click', () => row.remove());
  }

  // Předvolby pro editor akce – pořadatel jen upraví názvy, ceny a termíny.
  const EXTRA_PRESETS = {
    meals: {
      type: 'quantity', label: 'Obědy', unit: 'porce',
      options: ['sobota – oběd', 'neděle – oběd'], prices: [130, 130],
      help: 'Počet porcí pro celou přihlášku (u výpravy za všechny dohromady).', modes: ['individual', 'team'],
    },
    lodging: {
      type: 'quantity', label: 'Ubytování', unit: 'lůžko',
      options: ['pátek–sobota, 2lůžkový pokoj', 'pátek–sobota, 1lůžkový pokoj', 'sobota–neděle, 2lůžkový pokoj', 'sobota–neděle, 1lůžkový pokoj'],
      prices: [450, 600, 450, 600],
      help: 'Počet lůžek za noc pro celou přihlášku. Se kým chcete být na pokoji, napište do poznámky.', modes: ['individual', 'team'],
    },
  };

  function optionsText(x) {
    return (x.options || []).map((o, i) => {
      const p = x.prices && x.prices[i];
      return typeof p === 'number' ? `${o} | ${p}` : o;
    }).join('\n');
  }

  function parseOptionsText(text) {
    const options = [];
    const prices = [];
    text.split('\n').map((l) => l.trim()).filter(Boolean).forEach((l) => {
      const m = l.match(/^(.*?)\s*\|\s*([\d\s]+(?:[.,]\d+)?)\s*(?:kč)?\s*$/i);
      if (m) {
        options.push(m[1].trim());
        prices.push(parseFloat(m[2].replace(/\s/g, '').replace(',', '.')));
      } else {
        options.push(l);
        prices.push(null);
      }
    });
    return { options, prices };
  }

  function extraCard(x) {
    x = x || { type: 'checkboxes', modes: ['individual', 'team'] };
    const modes = (x.modes || []).length === 1 ? x.modes[0] : 'both';
    return `<div class="sub-card extra-card" data-id="${esc(x.id || '')}">
      <div class="sub-card-head">
        <strong>${esc(x.label || 'Nová otázka')}</strong>
        <span class="spacer"></span>
        <button type="button" class="link" data-move="-1">↑</button>
        <button type="button" class="link" data-move="1">↓</button>
        <button type="button" class="link danger" data-remove>Odebrat</button>
      </div>
      <div class="grid">
        <label class="wide">Otázka <span class="req">*</span><input data-f="label" value="${esc(x.label || '')}" placeholder="např. Ubytování"></label>
        <label>Typ odpovědi<select data-f="type">${options(EXTRA_TYPE_LABELS, x.type)}</select></label>
        <label>Zobrazit u<select data-f="modes">${options({ both: 'jednotlivců i družstev', individual: 'jen jednotlivců', team: 'jen družstev' }, modes)}</select></label>
        <label class="wide">Nápověda<input data-f="help" value="${esc(x.help || '')}" placeholder="nepovinné vysvětlení pod otázkou"></label>
        <label class="wide options-field">Možnosti – každá na nový řádek, cena za svislou čarou (nepovinné)
          <textarea data-f="options" rows="4" placeholder="sobota – oběd | 130&#10;neděle – oběd | 130">${esc(optionsText(x))}</textarea>
          <span class="hint">Např. „pátek–sobota, 2lůžkový pokoj | 450“. Bez ceny stačí jen název.</span></label>
        <label class="unit-field">Jednotka<input data-f="unit" value="${esc(x.unit || '')}" placeholder="např. porce, lůžko"></label>
      </div>
    </div>`;
  }

  function bindCard(card) {
    const typeSel = $('[data-f="type"]', card);
    const sync = () => {
      if (card.classList.contains('tour-card')) {
        $$('.team-only', card).forEach((el) => { el.hidden = typeSel.value !== 'team'; });
        $$('.individual-only', card).forEach((el) => { el.hidden = typeSel.value === 'team'; });
      } else {
        $('.options-field', card).hidden = !['checkboxes', 'select', 'quantity'].includes(typeSel.value);
        $('.unit-field', card).hidden = typeSel.value !== 'quantity';
      }
    };
    typeSel.addEventListener('change', sync);
    sync();
    $$('.fee-rule', card).forEach(bindFeeRule);
    const addRule = $('[data-add-rule]', card);
    if (addRule) {
      addRule.addEventListener('click', () => {
        $('.fee-rules', card).insertAdjacentHTML('beforeend', feeRuleRow());
        bindFeeRule($('.fee-rules', card).lastElementChild);
      });
    }
    $('[data-remove]', card).addEventListener('click', () => {
      if (card.dataset.id && !confirm('Odebrat? Turnaj s přihláškami odebrat nejde.')) return;
      card.remove();
    });
    $$('[data-move]', card).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.move === '-1' && card.previousElementSibling) card.parentNode.insertBefore(card, card.previousElementSibling);
      if (b.dataset.move === '1' && card.nextElementSibling) card.parentNode.insertBefore(card.nextElementSibling, card);
    }));
    const name = $('[data-f="name"], [data-f="label"]', card);
    name.addEventListener('input', () => { $('.sub-card-head strong', card).textContent = name.value || '…'; });
  }

  async function viewEditor(id, defaults) {
    loading();
    let ev = {
      kind: (defaults && defaults.kind) || 'event', group: defaults && defaults.kind === 'club' ? 'ostatni' : '',
      status: 'koncept', tournaments: [{ type: 'individual' }],
      extras: [{ type: 'textarea', label: 'Poznámka', modes: ['individual', 'team'] }],
      admins: [],
    };
    if (id) ev = (await call('event', { id })).event;
    let imported = null;
    if (!id && S.pendingImport) {
      imported = S.pendingImport;
      ev = imported.event;
      S.pendingImport = null;
    }
    const isOwner = !id || S.me.role === 'superadmin' || ev.createdBy === S.me.email;
    const iss = ev.issuer || {};
    const statusOpts = {};
    Object.keys(R.STATUS_LABELS).forEach((k) => { statusOpts[k] = R.STATUS_LABELS[k]; });

    app.innerHTML = `
      <p class="back small"><a href="${id ? '#/akce/' + esc(id) : '#/'}">← Zpět</a></p>
      <h1>${id ? 'Upravit akci' : imported ? 'Nová akce z importu' : 'Nová akce'}</h1>
      ${imported ? `<div class="card import-note">
        <strong>Údaje načtené z importu – před uložením je zkontrolujte</strong>, hlavně data, ročníky a limity ELO.
        Akce se uloží jako rozpracovaná, veřejná bude až po otevření přihlašování.
        ${imported.warnings.length ? `<ul>${imported.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      </div>` : ''}
      <form id="event-form" novalidate>
        <section class="card">
          <h2>Základní údaje</h2>
          <div class="grid">
            <label class="wide">Název akce <span class="req">*</span><input name="name" value="${esc(ev.name || '')}" placeholder="např. Šachový festival Chlumec 2027"></label>
            <label>Místo<input name="place" value="${esc(ev.place || '')}"></label>
            <label>Stav<select name="status">${options(statusOpts, ev.status)}</select>
              <span class="hint">Formulář je dostupný jen ve stavu „přihlašování otevřeno“.</span></label>
            <label>Barva v přehledu<select name="group"><option value="">výchozí</option>${options(R.GROUP_LABELS, ev.group || '')}</select>
              <span class="hint">podle značení termínového kalendáře</span></label>
            <label>Druh akce<select name="kind" ${S.me.role === 'organizer' && ev.kind !== 'club' ? 'disabled title="Akce klubové sekce zakládá klubový admin."' : ''}>${options(R.EVENT_KINDS, ev.kind || 'event')}</select>
              <span class="hint club-only">Není v přehledu akcí, odkaz rozešlete členům. Turnaje mají vlastní datum, místo a uzávěrku.</span></label>
            <label>Začátek <span class="req">*</span><input type="date" name="dateFrom" value="${esc(ev.dateFrom || '')}"></label>
            <label>Konec<input type="date" name="dateTo" value="${esc(ev.dateTo || '')}"></label>
            <label>Uzávěrka přihlášek<input type="date" name="deadline" value="${esc(ev.deadline || '')}">
              <span class="hint">Po tomto dni se formulář zavře; prázdné = do začátku akce.</span></label>
            <label>Adresa (v odkazu)<input name="slug" value="${esc(ev.slug || '')}" placeholder="vytvoří se z názvu">
              <span class="hint">prihlaska.html?akce=<b>…</b></span></label>
            <label class="wide">Odkaz na propozice<input name="infoUrl" type="url" value="${esc(ev.infoUrl || '')}" placeholder="https://"></label>
            <label class="wide">Text pod nadpisem formuláře<textarea name="intro" rows="2">${esc(ev.intro || '')}</textarea></label>
            <label>Kontaktní e-mail<input name="contactEmail" type="email" value="${esc(ev.contactEmail || '')}">
              <span class="hint">Sem půjdou odpovědi na potvrzovací e-maily.</span></label>
            <label><span class="event-only">Další správci akce</span><span class="club-only">Správci klubové sekce (plný přístup)</span>
              <textarea name="admins" rows="2" ${isOwner ? '' : 'disabled'}>${esc((ev.admins || []).join(', '))}</textarea>
              <span class="hint">Google účty oddělené čárkou. Musí být zároveň v seznamu správců (menu Správci, role pořadatel).</span></label>
          </div>
        </section>

        <section class="card">
          <h2>Turnaje</h2>
          <div id="tours"></div>
          <button type="button" class="button" id="add-tour">+ Přidat turnaj</button>
        </section>

        <section class="card">
          <h2>Doplňující otázky</h2>
          <p class="muted small">Např. doprava, ubytování, strava, poznámka. Jméno, ročník, klub a e-mail se ptá vždy.</p>
          <div id="extras-edit"></div>
          <p class="actions">
            <button type="button" class="button" id="add-extra">+ Přidat otázku</button>
            <button type="button" class="button" data-preset="meals">+ Obědy (s cenou)</button>
            <button type="button" class="button" data-preset="lodging">+ Ubytování (s cenou)</button>
          </p>
        </section>

        <section class="card">
          <h2>Startovné a doklady o zaplacení</h2>
          <p class="muted small">Startovné a slevy se nastavují u turnajů výše. Údaje níže se tisknou na příjmové pokladní doklady.</p>
          <div class="grid">
            <label class="wide">Příjemce – název klubu / spolku<input name="issuerName" value="${esc(iss.name || '')}" placeholder="např. Šachový klub Chlumec, z.s."></label>
            <label>IČO<input name="issuerIco" value="${esc(iss.ico || '')}"></label>
            <label>Místo vystavení<input name="issuerPlace" value="${esc(iss.place || '')}" placeholder="např. Chlumec"></label>
            <label class="wide">Adresa (sídlo)<input name="issuerAddress" value="${esc(iss.address || '')}"></label>
            <label>Vystavuje (pokladník)<input name="issuerCashier" value="${esc(iss.cashier || '')}"></label>
            <label>Řada čísel dokladů<input name="issuerPrefix" value="${esc(iss.prefix || '')}" placeholder="${esc((ev.kind === 'club' ? 'K' : '') + R.eventYear(ev) + '-')}">
              <span class="hint">Doklady se číslují ${esc((iss.prefix || (ev.kind === 'club' ? 'K' : '') + R.eventYear(ev) + '-') + '0001')}, …</span></label>
            <label class="wide">Poznámka na dokladu<input name="issuerNote" value="${esc(iss.note || '')}" placeholder="např. Nejsme plátci DPH."></label>
          </div>
        </section>

        <div id="form-errors"></div>
        <p class="actions sticky-actions">
          <button type="submit" class="primary">Uložit akci</button>
          <a class="button" href="${id ? '#/akce/' + esc(id) : '#/'}">Zrušit</a>
        </p>
      </form>`;

    const tours = $('#tours');
    const extras = $('#extras-edit');
    const addCard = (box, html) => {
      box.insertAdjacentHTML('beforeend', html);
      bindCard(box.lastElementChild);
    };
    ev.tournaments.forEach((t) => addCard(tours, tourCard(t)));
    (ev.extras || []).forEach((x) => addCard(extras, extraCard(x)));
    $('#add-tour').addEventListener('click', () => { addCard(tours, tourCard()); $('[data-f="name"]', tours.lastElementChild).focus(); });
    // druh akce: klubová sekce ukáže u turnajů datum, místo a uzávěrku
    const form = $('#event-form');
    const syncKind = () => form.classList.toggle('kind-club', form.kind.value === 'club');
    // klubová sekce: k datu turnaje navrhnout uzávěrku 2 dny předem (dá se přepsat)
    tours.addEventListener('change', (e) => {
      if (!e.target.matches('[data-f="dateFrom"]') || form.kind.value !== 'club' || !e.target.value) return;
      const dl = $('[data-f="deadline"]', e.target.closest('.tour-card'));
      if (dl.value) return;
      const d = new Date(e.target.value + 'T12:00:00');
      d.setDate(d.getDate() - 2);
      dl.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    form.kind.addEventListener('change', syncKind);
    syncKind();
    $('#add-extra').addEventListener('click', () => { addCard(extras, extraCard()); $('[data-f="label"]', extras.lastElementChild).focus(); });
    $$('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      addCard(extras, extraCard(JSON.parse(JSON.stringify(EXTRA_PRESETS[b.dataset.preset]))));
      extras.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('[data-f="options"]', extras.lastElementChild).focus();
    }));

    $('#event-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const val = (card, field) => { const el = $(`[data-f="${field}"]`, card); return el ? el.value.trim() : ''; };
      const event = {
        id: id || undefined, updatedAt: ev.updatedAt,
        name: f.name.value, place: f.place.value, status: f.status.value, kind: f.kind.value, group: f.group.value,
        dateFrom: f.dateFrom.value, dateTo: f.dateTo.value, deadline: f.deadline.value,
        slug: f.slug.value, infoUrl: f.infoUrl.value, intro: f.intro.value,
        contactEmail: f.contactEmail.value, admins: f.admins.value,
        issuer: {
          name: f.issuerName.value, ico: f.issuerIco.value, address: f.issuerAddress.value, place: f.issuerPlace.value,
          cashier: f.issuerCashier.value, prefix: f.issuerPrefix.value, note: f.issuerNote.value,
        },
        tournaments: $$('.tour-card', tours).map((c) => ({
          id: c.dataset.id || undefined,
          name: val(c, 'name'), short: val(c, 'short'), day: val(c, 'day'), type: val(c, 'type'), rating: val(c, 'rating'),
          dateFrom: val(c, 'dateFrom'), dateTo: val(c, 'dateTo'), place: val(c, 'place'), deadline: val(c, 'deadline'), infoUrl: val(c, 'infoUrl'),
          signup: val(c, 'signup') || 'open', note: val(c, 'note'), categories: val(c, 'categories'),
          minBirthYear: val(c, 'minBirthYear'), maxBirthYear: val(c, 'maxBirthYear'),
          warnMaxRating: val(c, 'warnMaxRating'), capacity: val(c, 'capacity'),
          boards: val(c, 'boards'), reserves: val(c, 'reserves'), fee: val(c, 'fee'),
          feeRules: $$('.fee-rule', c).map((r) => ({
            type: $('[data-r="type"]', r).value, value: $('[data-r="value"]', r).value.trim(), price: $('[data-r="price"]', r).value,
          })),
        })),
        extras: $$('.extra-card', extras).map((c) => {
          const m = val(c, 'modes');
          return {
            id: c.dataset.id || undefined,
            label: val(c, 'label'), type: val(c, 'type'), help: val(c, 'help'),
            ...parseOptionsText(val(c, 'options')),
            unit: val(c, 'unit'),
            modes: m === 'both' ? ['individual', 'team'] : [m],
          };
        }),
      };
      const btn = $('button[type="submit"]', f);
      btn.disabled = true;
      $('#form-errors').innerHTML = '';
      try {
        const res = await call('saveEvent', { event });
        location.hash = '#/akce/' + res.event.id;
      } catch (err) {
        $('#form-errors').innerHTML = errorBox(err);
      } finally {
        btn.disabled = false;
      }
    });
  }

  Object.assign(A, { options, viewEditor });
})(window.Admin);
