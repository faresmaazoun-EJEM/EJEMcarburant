// Page chauffeur : bouton Galerie, heure du ticket, plein fait sans réseau puis envoyé tout seul (Chromium).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RACINE = path.join(__dirname, '..');
const API = 'https://script.google.com/macros/s/ESSAI/exec';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ACCUEIL = {
  chauffeur: { prenom: 'Nidhal' },
  vehicule: { nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', age: 3, compteur: 116119, carte: '0602', solde: 1226.016, solde_date: '2026-12-05', objectif: 14.5, budget: 1500, photo: null },
  vidange: { prochaine: 126919, reste: 10800, etat: 'ok' }, docs: [], reste: [],
  mois: { mois: '2026-12', depense: 412, litres: 230, km: 1884, conso: 12.4, pleins: 6, score: 82, scorePrec: 78 }, hist: []
};

test('galerie + envoi sans réseau', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  const p = await ctx.newPage();
  const erreurs = [], appels = [];
  let refus = '';
  p.on('pageerror', (e) => erreurs.push(e.message));
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData()); appels.push(q);
    const rep = {
      visages: { ok: true, gens: [{ id: 'v1', nom: 'Nidhal', vehicule: 'Iveco', cin: false, photo: null }] }, connexion_visage: { ok: true, jeton: 'J1', mail: 'nidhal@ejem.tn', ...ACCUEIL }, accueil: { ok: true, ...ACCUEIL },
      lire: { ok: true, lu: { date: '2026-12-04', heure: '14h32', station: 'Total Radès', litres: 61.2, prix: 2.205, montant: 134.946, solde: 1091.07, compteur: 116581 } },
      controler: { ok: true, problemes: [], doublon: null },
      enregistrer: refus ? { ok: false, erreur: refus } : { ok: true, statut: 'Validé', alertes: [] }
    }[q.action];
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) });
  });
  try {
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.click('[data-v="v1"]');
    for (const k of '1234') await p.click(`[data-k="${k}"]`);
    await p.click('[data-k="OK"]');
    await p.waitForSelector('text=Bonjour Nidhal');

    // 1. Ticket depuis la galerie, compteur à l'appareil photo, heure lue par l'IA
    await p.click('[data-t="p"]');
    assert.equal(await p.locator('.gal').count(), 2);
    assert.equal(await p.getAttribute('[data-gal="ticket"]', 'capture'), null, 'la galerie n\'impose pas l\'appareil photo');
    assert.equal(await p.getAttribute('[data-shot="ticket"]', 'capture'), 'environment');
    await p.setInputFiles('[data-gal="ticket"]', { name: 't.png', mimeType: 'image/png', buffer: png });
    await p.waitForSelector('text=· 🖼️ galerie');
    await p.setInputFiles('[data-shot="compteur"]', { name: 'c.png', mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from([0])]) });
    await p.waitForFunction(() => document.querySelectorAll('.shot.done').length === 2);
    await p.click('#lire');
    await p.waitForSelector('text=Lu par l\'IA');
    assert.equal(await p.inputValue('[data-v="heure"]'), '14:32');
    await p.screenshot({ path: path.join(__dirname, 'page-formulaire.png') });
    await p.click('#env');
    await p.waitForSelector('text=Enregistré');
    const e1 = appels.find((a) => a.action === 'enregistrer');
    assert.deepEqual(e1.sources, { ticket: 'Galerie', compteur: 'Photo' });
    assert.match(e1.empreintes.ticket, /^[0-9a-f]{64}$/); assert.notEqual(e1.empreintes.ticket, e1.empreintes.compteur);
    assert.equal(e1.valeurs.heure, '14:32');
    assert.equal(appels.find((a) => a.action === 'controler').empreintes.ticket, e1.empreintes.ticket);
    assert.equal(await p.locator('.fete span').count(), 30, 'pluie de gouttes à la fin de l\'envoi');
    assert.ok(await p.isVisible('.mascotte'));
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(__dirname, 'page-galerie.png') });

    // 2. Sans réseau : le plein attend dans le téléphone puis part tout seul
    await p.click('#ok');
    await p.waitForSelector('text=Bonjour Nidhal');
    await ctx.setOffline(true);
    await p.click('[data-t="p"]');
    await p.waitForSelector('text=Pas de réseau : remplis les chiffres');
    await p.setInputFiles('[data-shot="ticket"]', { name: 't2.png', mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from([1])]) });
    await p.setInputFiles('[data-gal="compteur"]', { name: 'c2.png', mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from([2])]) });
    await p.waitForFunction(() => document.querySelectorAll('.shot.done').length === 2);
    for (const [k, v] of [['litres', '40'], ['prix', '2,205'], ['montant', '88,2'], ['compteur', '116700']]) await p.fill(`[data-v="${k}"]`, v);
    const avant = appels.length;
    await p.click('#env');
    await p.waitForSelector('text=En attente d\'envoi');
    assert.equal(appels.length, avant, 'aucun appel sans réseau');
    await p.click('#ok');
    await p.waitForSelector('text=En attente d\'envoi : 1 plein');
    await p.screenshot({ path: path.join(__dirname, 'page-attente.png') });
    await ctx.setOffline(false);
    await p.waitForFunction(() => !document.getElementById('attente'));
    const e2 = appels.filter((a) => a.action === 'enregistrer')[1];
    assert.deepEqual(e2.sources, { ticket: 'Photo', compteur: 'Galerie' });
    assert.equal(e2.valeurs.montant, '88,2'); assert.ok(e2.ticket && e2.compteurPhoto);
    assert.equal(await p.evaluate(() => localStorage.getItem('attente')), '[]');

    // 3. Brouillon gardé hors ligne, refusé par le serveur au retour : rendu au chauffeur à corriger
    await ctx.setOffline(true);
    await p.click('[data-t="p"]');
    await p.setInputFiles('[data-gal="ticket"]', { name: 't3.png', mimeType: 'image/png', buffer: png });
    await p.click('#garder');
    await p.waitForSelector('text=Plein gardé pour plus tard');
    await p.click('#ok');
    await p.waitForSelector('text=Carburant du');
    await ctx.setOffline(false);
    await p.click('[data-att]');
    await p.waitForSelector('.shot.done');
    await p.setInputFiles('[data-shot="compteur"]', { name: 'c3.png', mimeType: 'image/png', buffer: Buffer.concat([png, Buffer.from([3])]) });
    await p.waitForFunction(() => document.querySelectorAll('.shot.done').length === 2);
    for (const [k, v] of [['litres', '40'], ['prix', '2,205'], ['montant', '88,2'], ['compteur', '116900']]) await p.fill(`[data-v="${k}"]`, v);
    refus = 'Ce ticket a déjà été envoyé (2026-12-04, 134.946 DT). Pour le corriger, passe par Historique › Modifier.';
    await p.click('#env');
    await p.waitForSelector('text=Ce ticket a déjà été envoyé');
    assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('attente'))).length, 1, 'le brouillon reste tant qu\'il n\'est pas envoyé');
    refus = '';
    await p.click('#env');
    await p.waitForSelector('text=Enregistré');
    assert.equal(await p.evaluate(() => localStorage.getItem('attente')), '[]');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390, 'pas de défilement horizontal');
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
