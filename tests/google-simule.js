// Services Google simulés en mémoire (Sheets, Drive, Mail…) pour tester le serveur sans compte Google.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

function google(aujourdhui, extra) {
  const feuilles = {}, props = {}, mails = [], fichiers = {};
  // Compteurs d'accès aux services Google : chaque accès coûte du temps sur le vrai serveur (tests/vitesse.test.js).
  const compte = { ouv: 0, lect: 0, lectPlage: 0, ecr: 0, prop: 0, drive: 0, cache: 0 };
  // Mémoire partagée (CacheService) : 100 Ko au plus par valeur, comme la vraie.
  const garde = {};
  const cache = {
    get: (k) => { compte.cache++; return k in garde ? garde[k] : null; },
    getAll: (l) => { compte.cache++; const o = {}; l.forEach((k) => { if (k in garde) o[k] = garde[k]; }); return o; },
    put: (k, v) => { compte.cache++; if (String(v).length > 100000) throw new Error('Argument too large: value'); garde[k] = String(v); },
    remove: (k) => { compte.cache++; delete garde[k]; }
  };
  const feuille = (nom) => {
    const d = [];
    const f = {
      d, getName: () => nom,
      getDataRange: () => ({ getValues: () => { compte.lect++; return d.map(l => l.slice()); } }),
      appendRow: (l) => d.push(l.map(String)),
      getLastRow: () => d.length, getMaxRows: () => 1000, setFrozenRows() {},
      getLastColumn: () => d.reduce((m, l) => Math.max(m, l.length), 0),
      getRange: (r, c, nr = 1, nc = 1) => {
        const g = {
          getValues: () => { compte.lectPlage++; return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (d[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })); },
          setValue: (v) => { compte.ecr++; while (d.length < r) d.push([]); d[r - 1][c - 1] = String(v); return g; },
          setValues: (vals) => { compte.ecr++; vals.forEach((l, i) => l.forEach((v, j) => { while (d.length < r + i) d.push([]); d[r + i - 1][c + j - 1] = String(v); })); return g; },
          setNumberFormat: () => g, setFontWeight: () => g,
          clearContent: () => { compte.ecr++; for (let i = r - 1; i < Math.min(d.length, r - 1 + nr); i++) for (let j = c - 1; j < c - 1 + nc; j++) d[i][j] = ''; return g; }
        };
        return g;
      }
    };
    return f;
  };
  const ss = {
    getId: () => 'SS', getUrl: () => 'https://sheet', setSpreadsheetTimeZone() {},
    getSheetByName: (n) => feuilles[n], insertSheet: (n) => (feuilles[n] = feuille(n)),
    getSheets: () => Object.values(feuilles), deleteSheet() {}
  };
  const copies = [];
  const dossier = (id) => ({ getId: () => id, getFiles: () => { const l = copies.filter((x) => !x.corbeille); let i = 0; return { hasNext: () => i < l.length, next: () => { const x = l[i++]; return { getName: () => x.nom, setTrashed: (t) => { x.corbeille = t; } }; } }; }, getFoldersByName: () => ({ hasNext: () => false }), createFolder: (n) => dossier(n),
    createFile: (b) => { const fid = 'F' + Object.keys(fichiers).length; fichiers[fid] = b; return { getId: () => fid, getBlob: () => b, getUrl: () => 'https://drive/' + fid }; } });
  const ctx = {
    console, JSON, Math, Date, String, Number, Object, Array, parseFloat, isNaN, Error,
    SpreadsheetApp: { create: () => ss, flush() {}, openById: (id) => { compte.ouv++; return id === 'STOCK' ? { getSheetByName: () => ({ getDataRange: () => ({ getValues: () => ctx.stock.map((l) => l.slice()) }) }) } : ss; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => { compte.prop++; return props[k] || null; }, setProperty: (k, v) => { props[k] = v; } }) },
    DriveApp: { createFolder: () => dossier('D'), getFolderById: () => dossier('D'), getFileById: (id) => { compte.drive++; if (ctx.driveEnPanne && id !== 'SS') throw Object.assign(new Error('Fichier introuvable'), { name: 'Exception' }); return { getBlob: () => fichiers[id], makeCopy: (nom) => { copies.push({ nom, corbeille: false }); } }; } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: function blob(bytes, type, name) { const b = { bytes, type, name, getBytes: () => Buffer.from(bytes), getAs: (t) => blob(bytes, t, name), setName: (n) => { b.name = n; return b; }, getName: () => b.name }; return b; },
      DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, s) => crypto.createHash(a).update(s).digest(),
      formatDate: (d) => d.toISOString().slice(0, 10), sleep() {}
    },
    MailApp: { sendEmail: (m) => { if (ctx.mailEnPanne && ctx.mailEnPanne(m)) throw Object.assign(new Error('Quota e-mail dépassé'), { name: 'Exception' }); mails.push(m); } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ atHour: () => ({ everyDays: () => ({ inTimezone: () => ({ create() {} }) }) }) }) }) },
    CacheService: { getScriptCache: () => cache },
    Session: { getActiveUser: () => ({ getEmail: () => ctx.utilisateur || '' }) },
    HtmlService: { createHtmlOutput: (h) => ({ html: h }), createHtmlOutputFromFile: (f) => { const o = { fichier: f, setTitle: () => o, addMetaTag: () => o, setFaviconUrl: () => o }; return o; } },
    UrlFetchApp: { fetch: (u, o) => ctx.reseau ? ctx.reseau(u, o) : ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ date: '2026-12-04', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', solde: 1091.07, compteur: 116119 }) }] } }] }) }) },
    Logger: { log() {} }
  };
  ctx.UrlFetchApp.fetchAll = (l) => l.map((r) => ctx.UrlFetchApp.fetch(r.url, r));
  vm.createContext(ctx);
  const avant = new Set(Object.keys(ctx));
  ['Logique.gs', 'Code.gs', 'Admin.gs', 'Push.gs', 'Personnel.gs', 'Kilometrage.gs'].concat(extra || []).forEach((f) => vm.runInContext(fs.readFileSync(f.includes('/') ? f : __dirname + '/../apps-script/' + f, 'utf8'), ctx));
  vm.runInContext(`aujourdhui_ = function () { return '${aujourdhui}'; }`, ctx);
  // Sur le vrai serveur, chaque appel (téléphone, admin, déclencheur) est une exécution neuve : la mémoire d'un appel (MEMO_) repart de zéro.
  // Ici, toute fonction du serveur appelée par un test compte pour une exécution ; les appels qu'elle fait elle-même n'en ouvrent pas d'autre.
  let niveau = 0;
  const neuf = () => { if (ctx.MEMO_) Object.assign(ctx.MEMO_, { id: null, ss: null, f: {}, d: {} }); };
  const envelopper = () => Object.keys(ctx).filter((k) => !avant.has(k) && typeof ctx[k] === 'function' && !ctx[k].execution).forEach((k) => {
    const f = ctx[k];
    ctx[k] = function (...a) { if (niveau++ === 0) neuf(); try { return f.apply(this, a); } finally { niveau--; } };
    ctx[k].execution = true;
  });
  envelopper();
  /** Ajoute au serveur une fonction écrite par un test : l'appeler compte aussi pour une seule exécution. */
  ctx.ajouterCode = (code) => { vm.runInContext(code, ctx); envelopper(); };
  ctx.appel = (q) => {
    const av = Object.assign({}, compte), r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t);
    // PROFIL=fichier : une ligne par appel avec ses accès aux services Google (pour comparer avant et après une accélération).
    if (process.env.PROFIL) fs.appendFileSync(process.env.PROFIL, JSON.stringify(Object.assign({ a: q.action, ok: r.ok }, ...Object.keys(compte).map((k) => ({ [k]: compte[k] - av[k] })))) + '\n');
    return r;
  };
  /** Entrer dans l'appli comme sur le téléphone : le visage de ce chauffeur, puis son code. */
  ctx.entrer = (email, pin, plus) => {
    const c = ctx.trouver_('Chauffeurs', 'email', ctx.norm_(email));
    return ctx.appel(Object.assign({ action: 'connexion_visage', id: c ? ctx.idVisage_(c) : '', pin }, plus));
  };
  ctx.copies = copies; ctx.mails = mails; ctx.feuilles = feuilles; ctx.props = props; ctx.compte = compte; ctx.garde = garde; ctx.fichiers = fichiers;
  return ctx;
}

module.exports = google;
