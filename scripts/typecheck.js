#!/usr/bin/env node
/* Kontrola typů bez sestavování (npm run typecheck):
 *   1. web – docs/js/*.js podle tsconfig.json,
 *   2. backend – apps-script/*.gs s typy Google Apps Script. TypeScript soubory .gs nezná, proto se
 *      zkopírují jako .js do dočasné složky a cesty v chybách se přepíšou zpět na apps-script/….
 * Web i backend zůstávají obyčejný JavaScript; kontrola jen hledá překlepy, neznámé funkce a proměnné,
 * špatný počet argumentů apod. */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const tsc = require.resolve('typescript/bin/tsc');

function run(project, label, mapOut) {
  const r = spawnSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { cwd: path.dirname(project), encoding: 'utf8' });
  let out = (r.stdout || '') + (r.stderr || '');
  if (mapOut) out = mapOut(out);
  if (r.status === 0) {
    console.log(`✓ ${label}: bez chyb`);
    return true;
  }
  console.log(`✗ ${label}:\n${out.trim()}`);
  return false;
}

// 1. web
const webOk = run(path.join(root, 'tsconfig.json'), 'web (docs/js)');

// 2. Apps Script
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'typecheck-gas-'));
const gasDir = path.join(root, 'apps-script');
const files = fs.readdirSync(gasDir).filter((f) => f.endsWith('.gs'));
files.forEach((f) => fs.copyFileSync(path.join(gasDir, f), path.join(tmp, f.replace(/\.gs$/, '.js'))));
fs.writeFileSync(path.join(tmp, 'tsconfig.json'), JSON.stringify({
  compilerOptions: {
    allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true,
    target: 'ES2022', lib: ['ES2022'], module: 'none',
    typeRoots: [path.join(root, 'node_modules', '@types')], types: ['google-apps-script'],
  },
  include: ['*.js', path.join(root, 'types', 'apps-script.d.ts')],
}));
const gasOk = run(path.join(tmp, 'tsconfig.json'), 'Apps Script (apps-script/*.gs)', (out) => {
  let s = out;
  files.forEach((f) => {
    s = s.split(f.replace(/\.gs$/, '.js') + '(').join('apps-script/' + f + '(');
  });
  return s;
});
fs.rmSync(tmp, { recursive: true, force: true });

process.exit(webOk && gasOk ? 0 : 1);
