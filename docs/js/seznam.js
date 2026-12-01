/* Veřejný seznam přihlášených – seznam.html?akce=<adresa akce>.
 * Jen údaje jako v listině LOK (jméno, titul, klub, rating), bez ročníků a jmen kapitánů.
 * Načítá se ze statických dat webu (data/lists/<adresa>.json), která se obnovují pár minut po každé
 * přihlášce; když chybí, zeptá se Apps Scriptu. */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = window.escapeHtml;
  const R = window.Rules;

  function playerRow(p, i) {
    return `<tr>
      <td class="num">${i + 1}.</td>
      <td>${esc(p.name)}${p.title ? ` <span class="badge">${esc(p.title)}</span>` : ''}${p.category ? ` <span class="badge muted-badge" title="${esc(R.categoryLabel(p.category))}">kat. ${esc(p.category)}</span>` : ''}</td>
      <td>${esc(p.club)}</td>
      <td class="num">${p.rn || ''}</td>
      <td class="num">${p.rf || ''}</td>
    </tr>`;
  }

  const head = '<thead><tr><th></th><th>Jméno</th><th>Klub</th><th>ELO ČR</th><th>FIDE</th></tr></thead>';
  // na telefonu se řádek tabulky zobrazí jako dva řádky textu (viz .list-table ve style.css)
  const table = (players) => `<div class="table-wrap"><table class="list-table">${head}<tbody>${players.map(playerRow).join('')}</tbody></table></div>`;

  function render(data) {
    const ev = data.event;
    document.title = 'Přihlášení – ' + ev.name;
    $('#event-name').textContent = ev.name;
    $('#privacy-link').href = 'ochrana-udaju.html?akce=' + encodeURIComponent(ev.slug);
    const formLink = $('#form-link');
    if (R.isClosed(ev)) formLink.hidden = true;
    else formLink.href = 'prihlaska.html?akce=' + encodeURIComponent(ev.slug);

    const out = [];
    const toc = [];
    // klubový kalendář: jen turnaje, kam se přes klub přihlašuje, nebo kde už někdo je; podle data
    const count = (t) => (t.type === 'team' ? (data.teams[t.id] || []).length : (data.tournaments[t.id] || []).length);
    const tours = ev.kind === 'club'
      ? R.byDate(ev.tournaments.filter((t) => count(t) || ((t.signup || 'open') === 'open' && !R.tournamentPast(t))))
      : ev.tournaments;
    if (ev.kind === 'club' && !$('#calendar-link')) {
      const cal = $('#form-link');
      cal.insertAdjacentHTML('afterend', ` <a id="calendar-link" href="klub.html">Klubová sekce</a>`);
    }
    tours.forEach((t) => {
      const anchor = 't-' + t.id;
      const cap = t.capacity ? ' / ' + t.capacity : '';
      if (t.type === 'team') {
        const teams = data.teams[t.id] || [];
        toc.push(`<a href="#${esc(anchor)}">${esc(t.short || t.name)} (${teams.length})</a>`);
        out.push(`<section class="card" id="${esc(anchor)}"><h2>${esc(R.tournamentLabel(t))}</h2>
          <p class="muted">Přihlášených družstev: ${teams.length}${cap}</p>
          ${teams.map((tm) => `<h3>${esc(tm.team)}</h3>
            ${tm.players.length ? table(tm.players) : '<p class="muted small">Soupiska bude doplněna.</p>'}`).join('')}
        </section>`);
      } else {
        const players = data.tournaments[t.id] || [];
        toc.push(`<a href="#${esc(anchor)}">${esc(t.short || t.name)} (${players.length})</a>`);
        out.push(`<section class="card" id="${esc(anchor)}"><h2>${esc(R.tournamentLabel(t))}</h2>
          <p class="muted">Přihlášených hráčů: ${players.length}${cap}</p>
          ${players.length ? table(players) : ''}
        </section>`);
      }
    });
    if (tours.length > 1) {
      $('#toc').innerHTML = toc.join('');
      $('#toc').hidden = false;
    }
    $('#lists').innerHTML = out.join('');
    const at = new Date(data.updated).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('#status').textContent = 'Stav k ' + at + '. Seřazeno podle ratingu. Seznam se obnovuje pár minut po každé přihlášce či odhlášce.';
  }

  async function init() {
    const slug = window.Api.param('akce');
    if (!slug) { location.replace('./'); return; }
    // statická data webu: seznam a k němu údaje o akci
    const [list, ev] = await Promise.all([window.Api.staticJson('lists/' + slug + '.json'), window.Api.staticEvent(slug)]);
    if (list && ev) {
      render(Object.assign({}, list, { event: ev }));
      document.getElementById('loading').hidden = true;
      return;
    }
    // statický seznam chybí (akce zveřejněná před chvílí) – poslední známý z prohlížeče a aktuální z Apps Scriptu
    const cached = window.Api.cacheRead('list:' + slug, 7 * 864e5);
    if (cached) {
      render(cached);
      document.getElementById('loading').hidden = true;
      $('#status').textContent += ' Aktualizuji…';
    }
    try {
      const data = await window.Api.get('list', { slug });
      window.Api.cacheWrite('list:' + slug, data);
      render(data);
      document.getElementById('loading').hidden = true;
    } catch (e) {
      document.getElementById('loading').hidden = true;
      if (!cached) $('#status').textContent = 'Seznam se nepodařilo načíst: ' + e.message;
    }
  }

  init();
})();
