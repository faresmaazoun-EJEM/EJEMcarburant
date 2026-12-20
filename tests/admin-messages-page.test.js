// Onglet Messages de l'admin dans Chromium (google.script.run simulé) : ✓/✗, envoi avec confirmation, liste « reçu par X sur Y ».
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { chromium } = require('playwright');

const DONNEES = { aujourdhui: '2026-12-20', moisClos: [], moi: 'fares@ejem.tn', registre: 'https://sheet', cles: { gemini: true, mistral: false, onesignal: true },
  params: { email_notif: 'vehicule@ejem.tn', email_problemes: 'emballages@ejem.tn' }, vehicules: [], chauffeurs: [], pleins: [], recharges: [], documents: [], problemes: [] };
const chauffeurs = [{ prenom: 'Mohamed', nom: 'A', vehicule: 'Fiat Ducato', actif: true, depuis: '2026-12-20' }, { prenom: 'Nidhal', nom: 'B', vehicule: 'Iveco Daily', actif: false, depuis: '' }];
const VERSION = { num: '4.10', notes: 'Nouvelle page Notifications.', annoncee: false, max: 300 };
const MESSAGES = { configure: true, version: VERSION, chauffeurs, messages: [{ le: '2026-12-18T15:42:00Z', par: 'fares@ejem.tn', type: 'bureau', texte: 'Inventaire samedi 8 h', nb: 2, envoyes: 1, recus: 1, erreur: '' }] };

test('admin : onglet Messages', async () => {
  const b = await chromium.launch(), erreurs = [], appels = [];
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    p.on('pageerror', (e) => erreurs.push(e.message)); p.setDefaultTimeout(8000);
    const dialogues = []; p.on('dialog', (d) => { dialogues.push(d.message()); d.accept(); });
    await p.route('https://**', (r) => r.abort());
    await p.exposeFunction('serveur', (f, args) => {
      appels.push([f, args]);
      if (f === 'adminVersion') return { ...MESSAGES, version: { ...VERSION, annoncee: true }, messages: [{ le: '2026-12-20T11:05:00Z', par: 'fares@ejem.tn', type: 'version', texte: args[0], nb: 2, envoyes: 0, recus: null, erreur: 'Aucun téléphone abonné' }, ...MESSAGES.messages], avertissement: 'Gardé dans la page Notifications des chauffeurs, mais aucune notification n\'est partie : Aucun téléphone abonné' };
      if (f === 'adminMessage') return { ...MESSAGES, messages: [{ le: '2026-12-20T11:00:00Z', par: 'fares@ejem.tn', texte: args[0], nb: 2, envoyes: 1, recus: null, erreur: '' }, ...MESSAGES.messages] };
      return { adminDonnees: DONNEES, adminMessages: MESSAGES }[f];
    });
    await p.addInitScript(() => {
      const run = (ok, ko) => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? (f) => run(f, ko) : k === 'withFailureHandler' ? (f) => run(ok, f) : (...a) => window.serveur(k, a).then((r) => ok && ok(r)) });
      window.google = { script: { get run() { return run(null, null); } } };
    });
    await p.goto('file://' + path.join(__dirname, '../apps-script/Admin.html'));
    await p.click('[data-o="m"]');
    await p.waitForSelector('#mtxt');
    const page = await p.textContent('#page');
    assert.match(page, /Mohamed.*✓ activé.*Nidhal.*✗ pas activé/s);
    assert.match(page, /Inventaire samedi 8 h.*reçu par 1 sur 2/s);
    assert.equal(await p.isDisabled('#menv'), true);
    await p.fill('#mtxt', 'Demain chargement à 6 h 30');
    assert.match(await p.textContent('#mcnt'), /^26 \/ 200/);
    await p.screenshot({ path: process.env.CAPTURE || '/dev/null' }).catch(() => { });
    await p.click('#menv');
    await p.waitForSelector('text=Message envoyé.');
    assert.match(dialogues[0], /Envoyer à 2 chauffeurs \?.*Demain chargement à 6 h 30.*1 sur 2 ont activé/s);
    assert.deepEqual(appels.filter((a) => a[0] === 'adminMessage').map((a) => a[1]), [['Demain chargement à 6 h 30']]);
    assert.match(await p.textContent('#page'), /en cours \(1 envoyé\)/);
    assert.equal(await p.inputValue('#mtxt'), '');
    // Nouvelle version : texte préparé, corrigé, annoncé ; l'avertissement s'affiche.
    assert.equal(await p.inputValue('#vtxt'), 'Nouvelle page Notifications.');
    await p.fill('#vtxt', 'Version 4.10 : page Notifications.');
    assert.match(await p.textContent('#vcnt'), /^34 \/ 300/);
    await p.click('#venv');
    await p.waitForSelector('text=Version 4.10 annoncée');
    assert.match(dialogues[1], /Annoncer la nouvelle version à 2 chauffeurs \?.*Version 4.10 : page Notifications/s);
    assert.deepEqual(appels.filter((a) => a[0] === 'adminVersion').map((a) => a[1]), [['Version 4.10 : page Notifications.']]);
    const apres = await p.textContent('#page');
    assert.match(apres, /aucune notification n'est partie/);
    assert.match(apres, /Nouvelle version.*Version 4.10 : page Notifications.*dans la page seulement/s);
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); }
});
