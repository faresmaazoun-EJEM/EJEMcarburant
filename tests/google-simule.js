// Services Google simulés en mémoire (Sheets, Drive, Mail…) pour tester le serveur sans compte Google.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

function google(aujourdhui, extra) {
  const feuilles = {}, props = {}, mails = [], fichiers = {};
  const feuille = (nom) => {
    const d = [];
    const f = {
      d, getName: () => nom,
      getDataRange: () => ({ getValues: () => d.map(l => l.slice()) }),
      appendRow: (l) => d.push(l.map(String)),
      getLastRow: () => d.length, getMaxRows: () => 1000, setFrozenRows() {},
      getRange: (r, c, nr = 1, nc = 1) => {
        const g = {
          setValue: (v) => { while (d.length < r) d.push([]); d[r - 1][c - 1] = String(v); return g; },
          setValues: (vals) => { vals.forEach((l, i) => l.forEach((v, j) => { while (d.length < r + i) d.push([]); d[r + i - 1][c + j - 1] = String(v); })); return g; },
          setNumberFormat: () => g, setFontWeight: () => g,
          clearContent: () => { for (let i = r - 1; i < Math.min(d.length, r - 1 + nr); i++) for (let j = c - 1; j < c - 1 + nc; j++) d[i][j] = ''; return g; }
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
  const dossier = (id) => ({ getId: () => id, getFoldersByName: () => ({ hasNext: () => false }), createFolder: (n) => dossier(n),
    createFile: (b) => { const fid = 'F' + Object.keys(fichiers).length; fichiers[fid] = b; return { getId: () => fid, getBlob: () => b, getUrl: () => 'https://drive/' + fid }; } });
  const ctx = {
    console, JSON, Math, Date, String, Number, Object, Array, parseFloat, isNaN, Error,
    SpreadsheetApp: { create: () => ss, openById: (id) => id === 'STOCK' ? { getSheetByName: () => ({ getDataRange: () => ({ getValues: () => ctx.stock.map((l) => l.slice()) }) }) } : ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    DriveApp: { createFolder: () => dossier('D'), getFolderById: () => dossier('D'), getFileById: (id) => ({ getBlob: () => fichiers[id] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'),
      newBlob: function blob(bytes, type, name) { const b = { bytes, type, name, getBytes: () => Buffer.from(bytes), getAs: (t) => blob(bytes, t, name), setName: (n) => { b.name = n; return b; }, getName: () => b.name }; return b; },
      DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, s) => crypto.createHash(a).update(s).digest(),
      formatDate: (d) => d.toISOString().slice(0, 10), sleep() {}
    },
    MailApp: { sendEmail: (m) => mails.push(m) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ atHour: () => ({ everyDays: () => ({ inTimezone: () => ({ create() {} }) }) }) }) }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => ctx.utilisateur || '' }) },
    HtmlService: { createHtmlOutput: (h) => ({ html: h }), createHtmlOutputFromFile: (f) => { const o = { fichier: f, setTitle: () => o, addMetaTag: () => o, setFaviconUrl: () => o }; return o; } },
    UrlFetchApp: { fetch: (u, o) => ctx.reseau ? ctx.reseau(u, o) : ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ date: '2026-12-04', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', solde: 1091.07, compteur: 116119 }) }] } }] }) }) },
    Logger: { log() {} }
  };
  ctx.UrlFetchApp.fetchAll = (l) => l.map((r) => ctx.UrlFetchApp.fetch(r.url, r));
  vm.createContext(ctx);
  ['Logique.gs', 'Code.gs', 'Admin.gs', 'Push.gs', 'Personnel.gs'].concat(extra || []).forEach((f) => vm.runInContext(fs.readFileSync(f.includes('/') ? f : __dirname + '/../apps-script/' + f, 'utf8'), ctx));
  vm.runInContext(`aujourdhui_ = function () { return '${aujourdhui}'; }`, ctx);
  ctx.appel = (q) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).t);
  ctx.mails = mails; ctx.feuilles = feuilles; ctx.props = props;
  return ctx;
}

module.exports = google;
