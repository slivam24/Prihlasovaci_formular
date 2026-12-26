// Opravy z auditu: doplatky, souběžné úpravy akce, mazání osobních údajů, limit na e-mail, zámek.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGas, fakeToken } = require('./gas-mock.js');
const P = require('../docs/js/payments.js');

const OWNER = 'owner@example.cz';

function setup(event) {
  const gas = createGas({ owner: OWNER });
  const admin = (action, body) => gas.post(Object.assign({ action: 'admin.' + action, idToken: fakeToken(OWNER) }, body));
  const res = admin('saveEvent', { event: Object.assign({
    name: 'Akce', dateFrom: '2099-05-08', deadline: '2099-05-01', status: 'otevreno',
    tournaments: [{ name: 'A' }, { name: 'B' }], issuer: { name: 'Klub' },
  }, event) });
  assert.equal(res.ok, true, res.error);
  const ev = res.event;
  const reg = (id, more) => gas.post(Object.assign({
    action: 'register', slug: ev.slug, mode: 'individual', email: 'hrac@x.cz', tournaments: [ev.tournaments[0].id],
    player: { registered: true, id, surname: 'Hráč' + id, firstName: 'Jan', year: 2000, club: 'K' },
  }, more));
  const payments = () => {
    const d = admin('event', { id: ev.id });
    return { items: P.buildItems(d.event, d.registrations, d.receipts), paid: P.paidMap(d.receipts), due: P.presenceList(d.event, d.registrations, d.receipts).total };
  };
  const pay = (items) => admin('issueReceipts', { eventId: ev.id, receipts: [{ payer: 'X', items }] });
  return { gas, admin, ev, reg, payments, pay };
}
const copy = (x) => JSON.parse(JSON.stringify(x));

test('zvýšený počet po zaplacení = doplatek, i opakovaně a po stornu', () => {
  const { gas, admin, reg, payments, pay } = setup({ extras: [{ label: 'Oběd', type: 'quantity', options: ['so'], prices: [130] }] });
  const { editToken } = reg(1, { extras: { obed: { so: 1 } } });
  const order = (n) => assert.equal(gas.post({ action: 'updateApplication', token: editToken, changes: { extras: { obed: { so: n } } } }).ok, true);
  const unpaid = () => { const p = payments(); return p.items.filter((it) => !p.paid[it.key]); };

  const first = pay(payments().items);
  assert.equal(payments().due, 0);
  order(5);
  assert.equal(payments().due, 520);
  assert.deepEqual(unpaid().map((it) => it.amount), [520]);
  assert.match(unpaid()[0].label, /doplatek/);
  assert.equal(pay(unpaid()).ok, true);
  assert.equal(payments().due, 0);
  order(6);
  assert.equal(pay(unpaid()).issued[0].total, 130, 'druhý doplatek');
  assert.equal(payments().due, 0);
  order(2);
  assert.equal(payments().due, 0, 'snížení nevytvoří dluh');
  order(6);
  admin('cancelReceipt', { id: first.issued[0].id });
  assert.equal(payments().due, 130, 'storno prvního dokladu vrátí jen jeho částku');
  assert.equal(pay(unpaid()).ok, true);
  assert.equal(payments().due, 0);
});

test('zdražené startovné se doplácí i u hráče v seznamu k prezenci', () => {
  const ev = { tournaments: [{ id: 'T', name: 'T', type: 'individual', fee: 300, feeRules: [] }], extras: [] };
  const regs = [{ id: '1', applicationId: 'A', tournamentId: 'T', surname: 'Novák', firstName: 'Jan', year: 2000, status: '', extras: '{}' }];
  const p = P.presenceList(ev, regs, [{ status: '', items: [{ key: 'fee:1', amount: 200 }] }]).people[0];
  assert.equal(p.fee, 100);
  assert.equal(p.paidSomething, true);
});

test('položka s dlouhým názvem je po vystavení dokladu zaplacená', () => {
  const o = 'o'.repeat(100);
  const { reg, payments, pay } = setup({ extras: [{ label: 'Ubytování v hotelu včetně snídaně', type: 'quantity', options: [o], prices: [500] }] });
  const id = 'ubytovani-v-hotelu-vcetne-snid';
  assert.equal(reg(1, { extras: { [id]: { [o]: 1 } } }).ok, true);
  assert.equal(payments().due, 500);
  assert.equal(pay(payments().items).ok, true);
  assert.equal(payments().due, 0);
});

test('uložení ze zastaralé stránky nepřepíše cizí změny', () => {
  const { gas, admin, ev } = setup();
  gas.run("table_('events').rows.forEach((r) => { r.updatedAt = '2026-01-01T00:00:00.000Z'; update_('events', r); })");
  const fresh = admin('event', { id: ev.id }).event;
  const stale = copy(fresh);
  fresh.tournaments.push({ name: 'C' });
  const saved = admin('saveEvent', { event: fresh });
  assert.equal(saved.ok, true, saved.error);
  assert.equal(admin('saveEvent', { event: Object.assign(stale, { status: 'uzavreno' }) }).code, 'conflict');
  assert.equal(admin('event', { id: ev.id }).event.tournaments.length, 3);
  assert.equal(admin('saveEvent', { event: Object.assign(saved.event, { status: 'uzavreno' }) }).ok, true, 'z aktuální stránky uložit jde');
  assert.ok(!('updatedAt' in gas.get({ action: 'event', slug: ev.slug }).event), 'čas úpravy není veřejný');
});

test('změna přihlašování na turnaj zneplatní dříve načtenou akci', () => {
  const { gas, admin, ev } = setup();
  gas.run("table_('events').rows.forEach((r) => { r.updatedAt = '2026-01-01T00:00:00.000Z'; update_('events', r); })");
  const stale = admin('event', { id: ev.id }).event;
  const res = admin('setTournamentSignup', { eventId: ev.id, tournamentId: ev.tournaments[0].id, signup: 'none' });
  assert.equal(admin('saveEvent', { event: stale }).code, 'conflict');
  assert.equal(admin('saveEvent', { event: res.event }).ok, true);
});

test('odmítnuté uložení akce nezapíše nic', () => {
  const { admin, ev, reg } = setup();
  reg(1);
  const x = copy(ev);
  x.name = 'Přejmenovaná';
  x.tournaments.shift();
  assert.match(admin('saveEvent', { event: x }).error, /nelze smazat/);
  assert.equal(admin('event', { id: ev.id }).event.name, 'Akce');
});

test('anonymizace smaže i podrobnosti změn a neodeslané e-maily', () => {
  const { gas, admin, ev, reg } = setup();
  reg(1);
  const { id } = admin('event', { id: ev.id }).registrations[0];
  admin('updateRegistration', { id, changes: { email: 'novy@x.cz', orgNote: 'má alergii' } });
  gas.run(`insert_('mails', [
    { id: 'E', createdAt: '2026-01-01T00:00:00Z', to: 'chyba@x.cz', body: 'text', status: MAIL_FAILED },
    { id: 'Q', createdAt: '2026-01-01T00:00:00Z', to: 'ceka@x.cz', body: 'text', status: MAIL_QUEUED },
    { id: 'N', createdAt: '2099-12-01T00:00:00Z', to: 'novy@x.cz', body: 'text', status: MAIL_QUEUED }])`);
  gas.run("anonymizeOldApplications_(new Date('2100-08-01'))");
  const d = admin('event', { id: ev.id });
  assert.ok(d.changes.length && d.changes.every((c) => c.detail === '' && c.action));
  assert.deepEqual(JSON.parse(gas.run("JSON.stringify(table_('mails').rows.map((m) => [m.id, m.to, m.status]))")),
    [['E', '', 'chyba'], ['Q', '', 'chyba'], ['N', 'novy@x.cz', 'čeká']]);
});

test('jedna adresa: nejvýš 10 přihlášek a 10 změn, ostatních se to netýká', () => {
  const { gas, reg } = setup({ extras: [{ label: 'Pozn', type: 'text' }] });
  const tokens = [];
  for (let i = 1; i <= 10; i++) tokens.push(reg(i).editToken);
  assert.equal(reg(1).ok, false, 'chybná přihláška');
  assert.equal(reg(11, { email: 'HRAC@x.cz' }).code, 'limit');
  assert.equal(reg(11, { email: 'jiny@x.cz' }).ok, true);
  const change = (i) => gas.post({ action: 'updateApplication', token: tokens[0], changes: { extras: { pozn: 'text ' + i } } });
  for (let i = 0; i < 10; i++) assert.equal(change(i).ok, true);
  assert.equal(change(10).code, 'limit');
});

test('po získání zámku se data načtou znovu a zápisy se provedou před uvolněním', () => {
  const { gas, admin, ev } = setup({ tournaments: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  const sheet = gas.sheets[gas.run('SHEETS.tournaments.name')];
  const steps = [];
  gas.ctx.SpreadsheetApp.flush = () => steps.push('flush');
  // jiný požadavek smaže první turnaj, zatímco tento čeká na zámek
  gas.ctx.LockService.getScriptLock = () => ({ tryLock() { sheet.deleteRow(2); return true; }, releaseLock() { steps.push('release'); } });
  assert.equal(admin('setTournamentSignup', { eventId: ev.id, tournamentId: ev.tournaments[1].id, signup: 'none' }).ok, true);
  const col = sheet.data[0].indexOf('name');
  assert.deepEqual(sheet.data.slice(1).map((r) => r[col]), ['B', 'C']);
  assert.deepEqual(steps, ['flush', 'release']);
});
