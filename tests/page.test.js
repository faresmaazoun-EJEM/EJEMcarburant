// Parcours chauffeur dans un vrai navigateur (Chromium), serveur Apps Script simulé : node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RACINE = path.join(__dirname, '..');
const API = 'https://script.google.com/macros/s/ESSAI/exec';
const photoPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ACCUEIL = {
  chauffeur: { prenom: 'Nidhal' },
  vehicule: { nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', age: 3, compteur: 116119, carte: '0602', solde: 1226.016, solde_date: '2026-12-05', objectif: 14.5, budget: 1500, photo: null },
  vidange: { prochaine: 116919, reste: 800, etat: 'warn' },
  docs: [{ nom: 'Assurance', jours: 23, etat: 'bientot' }],
  reste: ['Vignette', 'Permis de conduire'],
  mois: { mois: '2026-12', depense: 412, litres: 230, km: 1884, conso: 12.4, pleins: 6, score: 82, scorePrec: 78 },
  hist: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((m, i) => ({ mois: m, conso: [13.1, 12.8, 13.4, 12.6, 12.9, 12.4][i] }))
};

const DOCS = [
  { k: 'visite', nom: 'Visite technique', date: '2027-03-15', jours: 99, etat: 'ok', modifiable: false, categories: '', refus: '' },
  { k: 'assurance', nom: 'Assurance', date: '2026-12-28', jours: 23, etat: 'bientot', modifiable: true, categories: '', refus: '' },
  { k: 'vignette', nom: 'Vignette', date: '', jours: null, etat: 'manquant', modifiable: true, categories: '', refus: '' },
  { k: 'permis', nom: 'Permis de conduire', date: '', jours: null, etat: 'manquant', modifiable: true, categories: '', refus: 'Photo floue' }
];

test('connexion, accueil, plein lu par l\'IA, envoi, historique, sur téléphone', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const erreurs = [], appels = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData()); appels.push(q);
    const rep = {
      visages: { ok: true, gens: [{ id: 'v1', nom: 'Nidhal', vehicule: 'Iveco Daily 35C15', cin: true, photo: null }, { id: 'v2', nom: 'Riadh', vehicule: 'Fiat Doblo', cin: false, photo: 'data:image/png;base64,' + photoPng.toString('base64') }] },
      connexion_visage: q.pin === '01234567' ? { ok: true, jeton: 'J1', mail: 'nidhal@ejem.tn', ...ACCUEIL } : { ok: false, erreur: 'Code incorrect (4 essais restants)' },
      accueil: { ok: true, ...ACCUEIL },
      lire: { ok: true, lu: { date: '2026-12-04', station: 'Total Radès', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', solde: 1091.07, compteur: 116581 } },
      controler: { ok: true, problemes: +String(q.valeurs && q.valeurs.montant).replace(',', '.') > 1000 ? [{ champ: 'montant', propose: 124.946, texte: 'Montant 124946 DT impossible. Voulais-tu dire 124,946 ?' }] : [], doublon: null },
      enregistrer: { ok: true, statut: 'Validé', alertes: [] },
      modifier: { ok: true, statut: 'À vérifier', alertes: [] },
      annuler: { ok: true, statut: 'Annulé' },
      documents: { ok: true, docs: DOCS },
      lireDocument: { ok: true, lu: { date: '2029-06-30', categories: ['B'] } },
      envoyerDocument: { ok: true, docs: DOCS.map((d) => d.k === q.k ? { ...d, etat: 'avalider', date: q.date, modifiable: true, categories: (q.categories || []).join(', ') } : d) },
      historique: { ok: true, mois: q.mois || '2026-12', verrouille: q.mois === '2026-11', unite: 'km', resume: [{ mois: '2026-12', pleins: 1, litres: 61.2, km: 462, conso: 13.2, montant: 134.946, verrouille: false }, { mois: '2026-11', pleins: 9, litres: 233.56, km: 1884, conso: 12.4, montant: 515, verrouille: true }], operations: [{ id: 'a1', date: '2026-12-04', type: 'Carburant', station: 'Total', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', compteur: 116581, solde_lu: 1091.07, statut: 'Validé', motif: '', modifiable: true }] }
    }[q.action];
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) });
  });
  try {
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.waitForSelector('[data-v="v1"]');
    assert.equal(await p.locator('#mail').count(), 0, 'plus d\'e-mail à taper');
    assert.equal(await p.locator('[data-v="v2"] img').count(), 1);
    await p.screenshot({ path: path.join(__dirname, 'page-visages.png') });
    await p.click('[data-v="v1"]');
    await p.click('[data-k="0"]'); await p.click('[data-k="OK"]'); await p.waitForSelector('text=Il faut 8 chiffres');
    await p.screenshot({ path: path.join(__dirname, 'page-code.png') });
    for (const k of '0000000') await p.click(`[data-k="${k}"]`);
    await p.waitForSelector('text=4 essais restants');
    for (const k of '01234567') await p.click(`[data-k="${k}"]`);
    await p.waitForSelector('text=Bonjour Nidhal');
    assert.deepEqual(appels.filter((a) => a.action === 'connexion_visage').map((a) => a.id), ['v1', 'v1']);
    assert.equal(await p.evaluate(() => localStorage.getItem('mail')), 'nidhal@ejem.tn');
    assert.ok(await p.isVisible('text=Iveco Daily 35C15 · 4212 TU 240 · 3 ans'));
    assert.ok(await p.isVisible('text=Vidange dans 800 km'));
    assert.ok(await p.isVisible('text=1 226,016'));

    await p.click('[data-t="p"]');
    await p.click('#env');
    await p.waitForSelector('text=Les deux photos sont obligatoires');
    await p.setInputFiles('[data-shot="ticket"]', { name: 't.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForSelector('.shot.done');
    await p.setInputFiles('[data-shot="compteur"]', { name: 'c.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForFunction(() => document.querySelectorAll('.shot.done').length === 2);
    await p.waitForSelector('text=Lu par l\'IA'); // lecture lancée seule (30/12/2026)
    await p.waitForFunction(() => !document.querySelector('.wait'));
    assert.equal(await p.inputValue('[data-v="montant"]'), '134.946');
    await p.fill('[data-v="montant"]', '124946');
    assert.equal(await p.textContent('[data-n="montant"]'), '= 124 946');
    await p.click('#env');
    await p.waitForSelector('text=Voulais-tu dire 124,946');
    await p.click('#corr');
    assert.equal(await p.inputValue('[data-v="montant"]'), '124.946');
    await p.click('#env');
    await p.waitForSelector('text=Enregistré');
    const env = appels.find((a) => a.action === 'enregistrer');
    assert.equal(env.valeurs.montant, '124.946'); assert.equal(env.ia.montant, 134.946);
    assert.equal(env.jeton, 'J1'); assert.ok(env.ticket && env.compteurPhoto);

    await p.click('[data-t="h"]');
    await p.waitForSelector('text=Opérations de déc. 2026');
    // Le chauffeur corrige puis annule son ticket
    await p.click('[data-mod="0"]');
    await p.waitForSelector('text=Correction d\'un ticket déjà envoyé');
    assert.equal(await p.inputValue('[data-v="prix"]'), '2.205');
    await p.fill('[data-v="prix"]', '2,205');
    await p.click('#env');
    await p.waitForSelector('text=Correction enregistrée');
    const mod = appels.find((a) => a.action === 'modifier');
    assert.equal(mod.id, 'a1'); assert.equal(mod.valeurs.prix, '2,205'); assert.equal(mod.valeurs.solde, '1091.07'); assert.ok(!mod.ticket);
    await p.click('[data-t="h"]');
    await p.waitForSelector('[data-ann="0"]');
    p.once('dialog', (d) => d.accept());
    await p.click('[data-ann="0"]');
    await p.waitForFunction(() => document.querySelectorAll('[data-ann]').length === 1);
    assert.equal(appels.filter((a) => a.action === 'annuler')[0].id, 'a1');
    await p.click('#b12');
    await p.waitForSelector('text=12 derniers mois');
    await p.click('[data-m="2026-11"]');
    await p.waitForFunction(() => document.body.innerText.includes('🔒 Opérations de nov. 2026'));
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390, 'pas de défilement horizontal');
    await p.screenshot({ path: path.join(__dirname, 'page-historique.png') });

    // Documents : bandeau, liste, verrou, envoi du permis avec lecture de la date
    await p.click('[data-t="a"]');
    await p.waitForSelector('text=Il te reste à envoyer : vignette, permis de conduire');
    await p.click('#vers-docs');
    await p.waitForSelector('text=Refusé : Photo floue');
    assert.ok(await p.isVisible('text=Validé par l\'administrateur : non modifiable'));
    assert.ok(await p.isVisible('text=Expire dans 23 j'));
    await p.click('[data-env="permis"]');
    await p.click('#envd'); await p.waitForSelector('text=La photo est obligatoire');
    await p.setInputFiles('[data-ph="photo"]', { name: 'p.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForSelector('.shot.done');
    await p.click('#lire'); await p.waitForSelector('text=Date lue sur la photo');
    assert.equal(await p.inputValue('#dd'), '2029-06-30');
    assert.ok(await p.isChecked('.cats input[value="B"]'));
    await p.check('.cats input[value="C"]');
    await p.click('#envd'); await p.waitForSelector('text=Permis de conduire envoyé');
    const ed = appels.find((a) => a.action === 'envoyerDocument');
    assert.deepEqual([ed.k, ed.date, ed.categories, !!ed.photo, ed.ia.date], ['permis', '2029-06-30', ['B', 'C'], true, '2029-06-30']);
    assert.ok(await p.isVisible('text=Il te reste à envoyer : vignette.'));
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390, 'pas de défilement horizontal (documents)');
    await p.screenshot({ path: path.join(__dirname, 'page-documents.png') });

    await p.click('#out');
    await p.waitForSelector('[data-v="v1"]');
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
