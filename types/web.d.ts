// Globální objekty webu pro kontrolu typů (npm run typecheck). Web se nesestavuje – soubory v docs/js
// jsou obyčejné skripty, které si navzájem předávají funkce přes window.
// Moduly s module.exports (pravidla, export SM, …) mají skutečné typy podle svého kódu.

// Objekty z JS souborů jsou pro TypeScript „otevřené“ (překlep v názvu funkce by nehlásil);
// Closed<> z nich udělá pevný typ, takže window.Rules.formatDat(…) je chyba.
type Closed<T> = { [K in keyof T]: T[K] };

interface Window {
  Rules: Closed<typeof import('../docs/js/rules.js')>;
  SM: Closed<typeof import('../docs/js/sm.js')>;
  Players: Closed<typeof import('../docs/js/players.js')>;
  Payments: Closed<typeof import('../docs/js/payments.js')>;
  EventImport: Closed<typeof import('../docs/js/import.js')>;
  Api: any;
  Extras: any;
  Admin: any;
  Home: any;
  escapeHtml: (s: unknown) => string;
  createPicker: (root: Element, opts?: any) => any;
  createRoster: (root: Element, opts?: any) => any;
  playerKey: (p: any) => string;
  google: any; // přihlášení Googlem (accounts.google.com/gsi/client)
  XLSX: any; // knihovna pro Excel, načítá se až při exportu
}

// rules.js, sm.js, … se v testech načítají přes require()
declare var module: { exports: any } | undefined;
declare function require(path: string): any;

// Prvky stránky: querySelector/closest vracejí any – skripty pracují s poli formulářů, dialogy apod.
// a přesné typy prvků by kód jen zahltily. Kontroluje se vše ostatní (názvy funkcí, proměnné, moduly).
interface ParentNode {
  querySelector(selectors: string): any;
  querySelectorAll(selectors: string): NodeListOf<any>;
}
interface Element {
  closest(selectors: string): any;
}
