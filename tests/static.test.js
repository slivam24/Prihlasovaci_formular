// Statická veřejná data webu: ?action=snapshot, spouštění sestavení webu, opakované odeslání přihlášky.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGas, fakeToken } = require('./gas-mock.js');
const { snapshotFiles, validate } = require('../scripts/static-data.js');

const OWNER = 'owner@example.cz';
const DISPATCH = /api\.github\.com\/repos\/slivam24\/Prihlasovaci_formular\/actions\/workflows\/web\.yml\/dispatches$/;

/** opts.github: odpověď GitHubu na spuštění workflow, opts.meta: data/meta.json na webu */
function setup(opts) {
  opts = opts || {};
  const state = { meta: opts.meta || null };
  const gas = createGas({
    owner: OWNER,
    props: Object.assign({ SITE_URL: 'https://web.example/' }, opts.props || {}),
    fetch: (url) => {
      if (DISPATCH.test(url)) return opts.github || { code: 204, body: '' };
      if (url.startsWith('https://web.example/data/meta.json')) return state.meta ? { code: 200, body: state.meta } : { code: 404, body: '' };
      return { code: 404, body: '' };
    },
  });
  const admin = (action, body, who) => gas.post(Object.assign({ action: 'admin.' + action, idToken: fakeToken(who || OWNER) }, body));
  const dispatches = () => gas.fetches.filter((f) => DISPATCH.test(f.url)).length;
  return { gas, admin, state, dispatches };
}

const player = (id, surname, year, extra) => Object.assign({
  registered: true, id, surname, firstName: 'Jan', year, rn: 1500 + id, rf: 1600 + id, fide: 1000 + id,
  clubNo: 16310, club: 'ŠK Spartak Ústí nad Labem', fed: 'CZE', status: 'A',
}, extra || {});

function makeEvent(admin, more) {
  const res = admin('saveEvent', { event: Object.assign({
    name: 'Krajský přebor 2027', dateFrom: '2027-03-14', deadline: '2027-03-10', status: 'otevreno',
    tournaments: [{ name: 'Rapid open', short: 'Rapid' }, { name: 'Družstva', short: 'Družstva', type: 'team', boards: 2 }],
  }, more || {}) });
  assert.equal(res.ok, true, res.error);
  return res.event;
}

test('snapshot: jen veřejné akce a seznamy bez ročníků, kapitánů a e-mailů', () => {
  const { gas, admin } = setup();
  admin('saveUser', { user: { email: OWNER, name: 'Jan Pořadatel', role: 'superadmin', active: 'ANO' } });
  const ev = makeEvent(admin);
  makeEvent(admin, { name: 'Rozpracovaná akce', status: 'koncept' });
  const [rapid, teams] = ev.tournaments;
  assert.equal(gas.post({ action: 'register', slug: ev.slug, mode: 'individual', email: 'tajny@example.cz',
    player: player(1, 'Novák', 2012), tournaments: [rapid.id] }).ok, true);
  assert.equal(gas.post({ action: 'register', slug: ev.slug, mode: 'team', email: 'kapitan@example.cz',
    team: { tournamentId: teams.id, name: 'Spartak A', captain: 'Petr Rodič', players: [player(2, 'Alfa', 2013), player(3, 'Beta', 2014)] } }).ok, true);

  const snap = gas.get({ action: 'snapshot' });
  assert.equal(snap.ok, true, snap.error);
  validate(snap);
  assert.deepEqual(snap.events.map((e) => e.slug), [ev.slug], 'koncept není veřejný');
  assert.deepEqual(snap.clubEvents, []);
  assert.equal(snap.events[0].createdByName, 'Jan Pořadatel');
  const text = JSON.stringify(snap);
  ['tajny@', 'kapitan@', OWNER, 'Petr Rodič', '2012', '2013', 'editToken', 'admins'].forEach((secret) => {
    assert.ok(!text.includes(secret), 've veřejných datech nesmí být ' + secret);
  });
  const list = snap.lists[ev.slug];
  assert.equal(list.tournaments[rapid.id][0].name, 'Novák Jan');
  assert.equal(list.tournaments[rapid.id][0].club, 'ŠK Spartak Ústí nad Labem');
  assert.equal(list.tournaments[rapid.id][0].year, undefined);
  assert.deepEqual(Object.keys(list.teams[teams.id][0]).sort(), ['players', 'team']);
  assert.equal(list.event, undefined, 'údaje o akci jsou v seznamu akcí');

  // stejná data → stejný otisk (podle něj hodinová kontrola pozná, jestli je web aktuální)
  assert.equal(gas.get({ action: 'snapshot' }).hash, snap.hash);

  // soubory pro web
  const files = snapshotFiles(snap);
  assert.deepEqual(Object.keys(files).sort(), ['club-events.json', 'events.json', 'lists/' + ev.slug + '.json', 'meta.json']);
  assert.equal(files['events.json'].ok, true);
  assert.equal(files['lists/' + ev.slug + '.json'].updated, snap.generatedAt);
  assert.deepEqual(files['meta.json'], { generatedAt: snap.generatedAt, hash: snap.hash });

  // veřejné API (záloha, když statická data chybí) vrací totéž bez ročníků a kapitánů
  const apiList = gas.get({ action: 'list', slug: ev.slug });
  assert.ok(!JSON.stringify(apiList).includes('Petr Rodič'));
  assert.equal(apiList.tournaments[rapid.id][0].year, undefined);
  assert.equal(apiList.event.createdByName, 'Jan Pořadatel');
});

test('po změně se spustí sestavení webu – nejvýš jednou, dokud si data nestáhne', () => {
  const { gas, admin, dispatches } = setup({ props: { GITHUB_TOKEN: 'ghp_test' } });
  const ev = makeEvent(admin);
  assert.equal(dispatches(), 1, 'uložení akce');
  const call = gas.fetches.find((f) => DISPATCH.test(f.url));
  assert.equal(call.params.headers.Authorization, 'Bearer ghp_test');
  assert.deepEqual(JSON.parse(call.params.payload), { ref: 'main', inputs: { data_only: 'true' } });

  const reg = (id) => gas.post({ action: 'register', slug: ev.slug, mode: 'individual', email: 'a@b.cz',
    player: player(id, 'Hráč' + id, 2000), tournaments: [ev.tournaments[0].id] });
  assert.equal(reg(1).ok, true);
  assert.equal(reg(2).ok, true);
  assert.equal(dispatches(), 1, 'čekající sestavení zahrne i nové přihlášky');

  // sestavení si stáhlo data → další změna spustí nové
  gas.get({ action: 'snapshot' });
  assert.equal(reg(3).ok, true);
  assert.equal(dispatches(), 2);

  // čtení ani odmítnutá přihláška sestavení nespouští
  gas.get({ action: 'snapshot' });
  gas.get({ action: 'events' });
  gas.get({ action: 'list', slug: ev.slug });
  assert.equal(reg(3).ok, false);
  assert.equal(dispatches(), 2);

  const status = admin('event', { id: ev.id }).system.publish;
  assert.equal(status.configured, true);
  assert.ok(status.changedAt);
  assert.equal(status.error, '');
});

test('bez tokenu se GitHub nevolá; chybný token se ukáže hlavnímu správci', () => {
  const plain = setup();
  makeEvent(plain.admin);
  assert.equal(plain.dispatches(), 0);
  assert.equal(plain.admin('events').system.publish.configured, false);

  const bad = setup({ props: { GITHUB_TOKEN: 'spatny' }, github: { code: 401, body: { message: 'Bad credentials' } } });
  const res = bad.admin('saveEvent', { event: { name: 'Akce', dateFrom: '2027-01-01', status: 'otevreno', tournaments: [{ name: 'Open' }] } });
  assert.equal(res.ok, true, 'chyba GitHubu nepokazí uložení');
  const st = bad.admin('events').system.publish;
  assert.match(st.error, /neplatný nebo vypršel/);
  assert.match(st.error, /Bad credentials/);
});

test('denní úloha sestaví web i s listinou LOK, bez tokenu nic nespouští', () => {
  const { gas, dispatches } = setup({ props: { GITHUB_TOKEN: 'ghp_test' } });
  gas.run('dailyJobs()');
  assert.equal(dispatches(), 1);
  const call = gas.fetches.find((f) => DISPATCH.test(f.url));
  assert.deepEqual(JSON.parse(call.params.payload), { ref: 'main', inputs: { data_only: 'false' } });

  const plain = setup();
  plain.gas.run('dailyJobs()');
  assert.equal(plain.dispatches(), 0);
});

test('hodinová kontrola: sestaví web, jen když neodpovídá aktuálním datům', () => {
  const { gas, admin, state, dispatches } = setup({ props: { GITHUB_TOKEN: 'ghp_test' } });
  makeEvent(admin);
  const snap = gas.get({ action: 'snapshot' }); // sestavení stáhlo data
  // spuštění a stažení o chvíli dřív, aby se v testu nesešly ve stejné milisekundě s dalším spuštěním
  gas.props.PUBLISH_DISPATCHED_AT = String(Date.now() - 2000);
  gas.props.PUBLISH_FETCHED_AT = String(Date.now() - 1000);
  assert.equal(dispatches(), 1);

  state.meta = { generatedAt: snap.generatedAt, hash: snap.hash };
  assert.equal(gas.run('publishCheck_()'), false, 'web je aktuální');
  assert.equal(dispatches(), 1);

  state.meta = { generatedAt: snap.generatedAt, hash: 'stary' };
  assert.equal(gas.run('publishCheck_()'), true, 'web je pozadu (např. ruční úprava tabulky)');
  assert.equal(dispatches(), 2);
  assert.equal(gas.run('publishCheck_()'), false, 'sestavení už běží');
  assert.equal(dispatches(), 2);
});

test('opakované odeslání se stejným submissionId přihlášku nezdvojí', () => {
  const { gas, admin } = setup();
  const ev = makeEvent(admin);
  const body = { action: 'register', slug: ev.slug, mode: 'individual', email: 'a@b.cz', submissionId: 'abc-123',
    player: player(1, 'Novák', 2000), tournaments: [ev.tournaments[0].id] };
  const first = gas.post(body);
  assert.equal(first.ok, true, first.error);
  const again = gas.post(body);
  assert.equal(again.ok, true, 'opakování vrátí výsledek prvního odeslání');
  assert.equal(again.id, first.id);
  assert.equal(again.editToken, first.editToken);
  assert.equal(gas.mails.length, 1, 'e-mail jen jednou');
  assert.equal(admin('event', { id: ev.id }).registrations.length, 1);
  // bez submissionId se duplicita odmítne jako dřív
  assert.match(gas.post(Object.assign({}, body, { submissionId: '' })).error, /už přihlášen/);
});

test('odmítnutá přihláška vrátí aktuální údaje o akci', () => {
  const { gas, admin } = setup();
  const ev = makeEvent(admin, { deadline: '2020-01-01' });
  const res = gas.post({ action: 'register', slug: ev.slug, mode: 'individual', email: 'a@b.cz',
    player: player(1, 'Novák', 2000), tournaments: [ev.tournaments[0].id] });
  assert.equal(res.ok, false);
  assert.match(res.error, /uzavřeno/);
  assert.equal(res.event.slug, ev.slug);
  assert.equal(res.event.deadline, '2020-01-01');
  assert.equal(res.event.admins, undefined);
});

test('přetížený server vrátí kód busy (formulář to zkusí znovu)', () => {
  const { gas } = setup();
  gas.ctx.LockService.getScriptLock = () => ({ tryLock: () => false, releaseLock() {} });
  const res = gas.post({ action: 'register', slug: 'x', mode: 'individual', email: 'a@b.cz' });
  assert.equal(res.code, 'busy');
});
