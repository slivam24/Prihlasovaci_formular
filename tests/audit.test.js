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

test('obnovení družstva: hráč mezitím hraje jinde, nebo je po uzávěrce soutěže', () => {
  const { gas, admin, ev } = setup({ tournaments: [{ name: 'D', type: 'team', boards: 1 }] });
  const t = ev.tournaments[0].id;
  const player = { registered: true, id: 1, surname: 'Novák', firstName: 'Jan', year: 2000, club: 'K' };
  const regTeam = (name) => gas.post({ action: 'register', slug: ev.slug, mode: 'team', email: name + '@x.cz', teams: [{ tournamentId: t, name, captain: 'c', players: [player] }] });
  const change = (token, changes) => gas.post({ action: 'updateApplication', token, changes });
  const a = regTeam('T1');
  const key = gas.get({ action: 'application', token: a.editToken }).application.teams[0].key;
  assert.equal(change(a.editToken, { cancelTeams: [key] }).ok, true);
  const b = regTeam('T2');
  assert.match(change(a.editToken, { restoreTeams: [key] }).error, /už hraje za družstvo „T2“/);
  const rows = admin('event', { id: ev.id }).registrations;
  assert.match(admin('updateRegistration', { id: rows.find((r) => r.team === 'T1' && r.surname).id, changes: { status: '' } }).error, /už v turnaji/);
  const key2 = gas.get({ action: 'application', token: b.editToken }).application.teams[0].key;
  assert.equal(change(b.editToken, { cancelTeams: [key2] }).ok, true);
  admin('setTournamentSignup', { eventId: ev.id, tournamentId: t, signup: 'none' });
  assert.match(change(a.editToken, { restoreTeams: [key] }).error, /uzavřené/);
  admin('setTournamentSignup', { eventId: ev.id, tournamentId: t, signup: 'open' });
  assert.equal(change(a.editToken, { restoreTeams: [key] }).ok, true, 'jinak vrátit jde');
});

test('pořadatel nemůže obnovením ani přesunem zdvojit hráče', () => {
  const { admin, ev, reg } = setup();
  const update = (id, changes) => admin('updateRegistration', { id, changes });
  const rows = () => admin('event', { id: ev.id }).registrations;
  reg(1);
  const first = rows()[0].id;
  update(first, { status: 'zrušeno' });
  reg(1);
  assert.match(update(first, { status: '' }).error, /už v turnaji „A“ je/);
  reg(1, { tournaments: [ev.tournaments[1].id] });
  const inB = rows().find((r) => r.tournamentId === ev.tournaments[1].id).id;
  assert.equal(update(inB, { tournamentId: ev.tournaments[0].id }).ok, false);
  assert.equal(update(inB, { orgNote: 'x' }).ok, true, 'běžná úprava projde');
});

test('texty se v tabulce nepřevádějí na čísla, data ani vzorce', () => {
  const { gas, admin, ev } = setup({ tournaments: [{ name: 'D', type: 'team', boards: 1 }] });
  const names = ['1/2', '007', 'TRUE', '=1+1', "'Rychlíci"];
  names.forEach((name) => assert.equal(gas.post({ action: 'register', slug: ev.slug, mode: 'team', email: 'a@x.cz',
    teams: [{ tournamentId: ev.tournaments[0].id, name, captain: '12', rosterLater: true }] }).ok, true));
  assert.deepEqual(admin('event', { id: ev.id }).registrations.map((r) => r.team), names);
});

test('nedoručené e-maily jsou vidět v administraci', () => {
  const { gas, admin } = setup();
  gas.run(`insert_('mails', [
    { id: 'E', createdAt: new Date(Date.now() - 5 * 864e5).toISOString(), to: 'x', status: MAIL_FAILED },
    { id: 'S', createdAt: new Date(Date.now() - 30 * 864e5).toISOString(), to: 'x', status: MAIL_FAILED }])`);
  assert.equal(admin('events', {}).system.mail.failed, 1, 'jen za posledních 14 dní');
});

test('frontu e-mailů odesílá najednou jen jedna úloha', () => {
  const { gas } = setup();
  gas.run("insert_('mails', [{ id: 'Q', createdAt: new Date().toISOString(), to: 'a@x.cz', subject: 's', body: 'b', status: MAIL_QUEUED }])");
  const send = gas.ctx.MailApp.sendEmail;
  let inner = null;
  gas.ctx.MailApp.sendEmail = (m) => { if (inner === null) { inner = -1; inner = gas.run('processMailQueue_()'); } send(m); };
  assert.equal(gas.run('processMailQueue_()'), 1);
  assert.equal(inner, 0, 'souběžná úloha nic neposlala');
  assert.equal(gas.mails.length, 1);
  gas.run("insert_('mails', [{ id: 'R', createdAt: new Date().toISOString(), to: 'b@x.cz', subject: 's', body: 'b', status: MAIL_QUEUED }])");
  assert.equal(gas.run('processMailQueue_()'), 1, 'fronta se po dokončení uvolní');
});

test('přepočet podle listiny: titul, ročník, pohlaví, jiné jméno pod ID; jeden zápis', () => {
  const R = require('../docs/js/rules.js');
  const { gas, admin, ev } = setup();
  const reg = (id, more) => assert.equal(gas.post({ action: 'register', slug: ev.slug, mode: 'individual', email: id + '@x.cz', tournaments: [ev.tournaments[0].id],
    player: Object.assign({ registered: true, id, surname: 'Hráč' + id, firstName: 'Jan', year: 2000, club: 'K', rn: 1500, title: 'GM' }, more) }).ok, true);
  [1, 2, 3, 4].forEach((id) => reg(id));
  const lok = (id, more) => [id, Object.assign({ id, surname: 'Hráč' + id, firstName: 'Jan', year: 1990, sex: 'F', rn: 1500, rf: 0, title: '' }, more)];
  const byId = new Map([lok(1), lok(2, { rn: 1600 }), lok(3, { surname: 'Velmistr' })]);
  const diff = () => R.lokDiff(ev.tournaments, admin('event', { id: ev.id }).registrations, byId);
  const d = diff();
  assert.deepEqual(d.changes.map((c) => c.r.surname), ['Hráč1', 'Hráč2']);
  assert.deepEqual(d.changes[0].texts, ['titul GM → —', 'ročník 2000 → 1990', 'pohlaví → žena']);
  assert.deepEqual(d.mismatched.map((r) => r.surname), ['Hráč3']);
  assert.deepEqual(d.missing.map((r) => r.surname), ['Hráč4']);
  const sheet = gas.sheets[gas.run('SHEETS.registrations.name')];
  const getRange = sheet.getRange.bind(sheet);
  let writes = 0;
  sheet.getRange = (...a) => { const r = getRange(...a); const set = r.setValues.bind(r); r.setValues = (v) => { writes++; return set(v); }; return r; };
  const updates = d.changes.map((c) => ({ id: c.r.id, rn: c.rn, rf: c.rf, title: c.title, year: c.year, sex: c.sex }));
  assert.equal(admin('updateRatings', { eventId: ev.id, updates }).changed, 2);
  assert.equal(writes, 1, 'sousední řádky jedním zápisem');
  assert.equal(diff().changes.length, 0);
  const r = admin('event', { id: ev.id }).registrations.map((x) => [x.surname, x.rn, x.title, x.year, x.sex]);
  assert.deepEqual(r.slice(0, 3), [['Hráč1', 1500, '', 1990, 'F'], ['Hráč2', 1600, '', 1990, 'F'], ['Hráč3', 1500, 'GM', 2000, '']]);
});

test('číslo přihlášky se v akci neopakuje', () => {
  const { gas, admin, ev, reg } = setup();
  const first = reg(1).id;
  // generátor nejdřív znovu nabídne číslo první přihlášky
  gas.ctx.offered = [first];
  gas.run('const realMakeId = makeId_; makeId_ = (now, len) => (!len && offered.length ? offered.pop() : realMakeId(now, len));');
  assert.equal(reg(2).ok, true);
  assert.equal(gas.ctx.offered.length, 0);
  assert.equal(new Set(admin('event', { id: ev.id }).registrations.map((r) => r.applicationId)).size, 2);
});

test('doklady: každý klub má svou řadu, akce téhož klubu pokračují', () => {
  const { admin } = setup();
  const issue = (name, issuer) => {
    const ev = admin('saveEvent', { event: { name, dateFrom: '2099-05-08', issuer, tournaments: [{ name: 'A' }] } }).event;
    return () => admin('issueReceipts', { eventId: ev.id, receipts: [{ payer: 'X', items: [{ key: 'k' + Math.random(), label: 'l', amount: 1 }] }] }).issued[0].number;
  };
  const alfa = issue('Alfa 1', { name: 'ŠK Alfa', ico: '123 45 678' });
  const beta = issue('Beta 1', { name: 'ŠK Beta' });
  const alfa2 = issue('Alfa 2', { name: 'Šachový klub Alfa', ico: '12345678' });
  const beta2 = issue('Beta 2', { name: 'šk beta', ico: '999' });
  assert.deepEqual([alfa(), beta(), alfa2(), beta2(), alfa()], ['2099-0001', '2099-0001', '2099-0002', '2099-0002', '2099-0003']);
});
