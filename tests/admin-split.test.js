// Administrace je rozdělená do více souborů (docs/js/admin-*.js + admin.js), které si funkce předávají
// přes window.Admin. Test hlídá, že každá funkce, kterou si některá část bere, jiná část opravdu dává,
// a že admin.html načítá všechny části ve správném pořadí.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../docs/js');
const files = fs.readdirSync(dir).filter((f) => /^admin(-[a-z]+)?\.js$/.test(f));
const src = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));

function exportsOf(text) {
  const out = [];
  for (const m of text.matchAll(/Object\.assign\(A, \{([^}]*)\}\)/g)) out.push(...m[1].split(',').map((s) => s.trim()).filter(Boolean));
  if (/A\.S = /.test(text)) out.push('S');
  return out;
}

function importsOf(text) {
  const out = new Set();
  for (const m of text.matchAll(/const \{([^}]*)\} = A;/g)) m[1].split(',').map((s) => s.trim()).filter(Boolean).forEach((n) => out.add(n));
  for (const m of text.matchAll(/(?<![\w$.])A\.(\w+)/g)) if (m[1] !== 'S') out.add(m[1]);
  return out;
}

test('každá část administrace dostane všechny funkce, které používá', () => {
  const provided = new Map();
  files.forEach((f) => exportsOf(src[f]).forEach((n) => {
    assert.ok(!provided.has(n), `${n} exportuje ${provided.get(n)} i ${f}`);
    provided.set(n, f);
  }));
  files.forEach((f) => importsOf(src[f]).forEach((n) => {
    assert.ok(provided.has(n), `${f} používá A.${n}, ale žádná část ho neexportuje`);
  }));
});

test('části z jádra se destrukturují jen z admin-core.js (načítá se první)', () => {
  const core = new Set(exportsOf(src['admin-core.js']));
  files.filter((f) => f !== 'admin-core.js').forEach((f) => {
    const m = src[f].match(/const \{([^}]*)\} = A;/);
    if (!m) return;
    m[1].split(',').map((s) => s.trim()).filter(Boolean).forEach((n) => {
      assert.ok(core.has(n), `${f}: ${n} se bere při načtení, musí být v admin-core.js (jinak volat A.${n} až za běhu)`);
    });
  });
});

test('admin.html načítá jádro první, směrování poslední a žádná část nechybí', () => {
  const html = fs.readFileSync(path.join(__dirname, '../docs/admin.html'), 'utf8');
  const loaded = [...html.matchAll(/<script src="js\/(admin[^"]*\.js)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual([...loaded].sort(), [...files].sort());
  assert.equal(loaded[0], 'admin-core.js');
  assert.equal(loaded[loaded.length - 1], 'admin.js');
});
