#!/usr/bin/env node
/* Stáhne veřejná data z Apps Scriptu (?action=snapshot) a uloží je do webu jako statické soubory:
 *   data/events.json, data/club-events.json – akce (stejný tvar jako odpověď ?action=events)
 *   data/lists/<adresa akce>.json           – veřejný seznam přihlášených
 *   data/meta.json                          – čas a otisk dat (administrace podle něj pozná, jestli je web aktuální)
 * Do gitu se neukládají, jen do nasazovaného webu.
 *
 *   node scripts/static-data.js <apiUrl> <cílová složka data> [--fallback <adresa webu>]
 *
 * Když se data nepodaří stáhnout a je zadané --fallback, zkopírují se soubory z právě nasazeného webu
 * (web zůstane, jak byl). Jinak skript skončí chybou. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;

async function getJson(url, timeoutMs) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs || 90000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

function validate(d) {
  if (!d || d.ok !== true) throw new Error('Apps Script nevrátil data: ' + (d && d.error ? d.error : 'neznámá odpověď'));
  if (!Array.isArray(d.events) || !Array.isArray(d.clubEvents) || !d.lists || typeof d.lists !== 'object') {
    throw new Error('Odpověď nemá očekávaný tvar (je nasazený aktuální kód Apps Scriptu?).');
  }
  if (!d.generatedAt || !d.hash) throw new Error('V odpovědi chybí čas nebo otisk dat.');
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

/** Soubory ze snapshotu: { 'events.json': {...}, 'lists/<adresa>.json': {...}, … } (cesty uvnitř data/). */
function snapshotFiles(d) {
  const files = {
    'events.json': { ok: true, generatedAt: d.generatedAt, events: d.events },
    'club-events.json': { ok: true, generatedAt: d.generatedAt, events: d.clubEvents },
    'meta.json': { generatedAt: d.generatedAt, hash: d.hash },
  };
  Object.keys(d.lists).forEach((slug) => {
    if (SLUG.test(slug)) files['lists/' + slug + '.json'] = Object.assign({ ok: true, updated: d.generatedAt }, d.lists[slug]);
  });
  return files;
}

/** Zapíše soubory ze snapshotu. Vrací počet seznamů přihlášených. */
function writeSnapshot(d, outDir) {
  const files = snapshotFiles(d);
  Object.keys(files).forEach((f) => write(path.join(outDir, f), files[f]));
  return Object.keys(files).filter((f) => f.startsWith('lists/')).length;
}

/** Zkopíruje data z nasazeného webu (když Apps Script neodpovídá). */
async function copyDeployed(site, outDir) {
  const base = site.replace(/\/?$/, '/') + 'data/';
  const events = await getJson(base + 'events.json', 30000);
  const club = await getJson(base + 'club-events.json', 30000).catch(() => ({ ok: true, events: [] }));
  const meta = await getJson(base + 'meta.json', 30000).catch(() => null);
  if (meta) write(path.join(outDir, 'meta.json'), meta);
  write(path.join(outDir, 'events.json'), events);
  write(path.join(outDir, 'club-events.json'), club);
  let n = 0;
  for (const ev of (events.events || []).concat(club.events || [])) {
    if (!SLUG.test(String(ev.slug))) continue;
    try {
      write(path.join(outDir, 'lists', ev.slug + '.json'), await getJson(base + 'lists/' + ev.slug + '.json', 30000));
      n++;
    } catch (e) { /* seznam chybí – stránka se zeptá Apps Scriptu */ }
  }
  return n;
}

async function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--fallback');
  const fallback = fi >= 0 ? args.splice(fi, 2)[1] : '';
  const [api, outDir] = args;
  if (!api || !outDir) {
    console.error('Použití: node scripts/static-data.js <apiUrl> <složka> [--fallback <adresa webu>]');
    process.exit(2);
  }
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const d = await getJson(api + (api.includes('?') ? '&' : '?') + 'action=snapshot');
      validate(d);
      const n = writeSnapshot(d, outDir);
      console.log(`Statická data: ${d.events.length} akcí, ${d.clubEvents.length} v klubové sekci, ${n} seznamů přihlášených (${d.generatedAt}).`);
      return;
    } catch (e) {
      lastErr = e;
      console.error(`Pokus ${attempt}: ${e.message}`);
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
  if (!fallback) {
    console.error('Statická data se nepodařilo stáhnout: ' + lastErr.message);
    process.exit(1);
  }
  try {
    const n = await copyDeployed(fallback, outDir);
    console.log(`::warning::Data z Apps Scriptu se nepodařilo stáhnout (${lastErr.message}), web použije poslední nasazená data (${n} seznamů).`);
  } catch (e) {
    console.log(`::warning::Data z Apps Scriptu ani z nasazeného webu se nepodařilo získat (${e.message}). Stránky se budou ptát Apps Scriptu.`);
  }
}

if (require.main === module) main();

module.exports = { snapshotFiles, writeSnapshot, validate };
