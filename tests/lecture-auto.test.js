// Plein du chariot du 30/12/2026 : bouton « Lire » jamais touché, tout tapé à la main, aucune lecture IA.
// 1) La page lit seule dès que les deux photos sont prises. 2) Un plein envoyé sans lecture est relu par le serveur.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const google = require('./google-simule.js');

const photo = Buffer.from('jpeg').toString('base64');
function preparer(g) {
  g.installer();
  g.ajouter_('Vehicules', { id: '7', nom: 'Citroën Jumper Fourgon', immat: '3270 TU 263', type: 'camion', unite: 'km', carburant: 'Diesel', annee_modele: '2025',
    compteur: '13472', reservoir: '90', objectif: '9', solde_desire: '1100', solde: '789', solde_date: '2026-12-11', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'moheddine@ejem.tn', prenom: 'Moheddine', nom: 'Dhaouadi', vehicule_id: '7', statut: 'Actif' });
  g.definirPin('moheddine@ejem.tn', '1234');
}
const mistral = (o) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }] }) });
const val = { date: '2026-12-30', litres: 47.37, prix: 2.205, montant: 104.451, compteur: 13900, solde: 600 };

test('serveur : plein sans lecture relu à l\'envoi, chiffres justes = Validé, lecture gardée', () => {
  const g = google('2026-12-30'); preparer(g);
  g.props.MISTRAL_KEY = 'cle-m';
  let n = 0;
  g.reseau = () => { n++; return mistral({ date: '2026-12-30', litres: 47.37, prix: 2.205, montant: 104.451, compteur: 13900, solde: 600 }); };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: val, ticket: photo, compteurPhoto: photo });
  assert.equal(e.ok, true, e.erreur); assert.equal(e.statut, 'Validé'); assert.deepEqual(e.alertes, []);
  assert.equal(n, 1);
  const p = g.lire_onglet_('Pleins')[0];
  assert.equal(JSON.parse(p.ia).montant, 104.451); assert.equal(JSON.parse(p.ia).relu_a_l_envoi, true);
  assert.equal(p.corrige, 'non');
});

test('serveur : montant tapé différent du ticket = À vérifier avec l\'écart', () => {
  const g = google('2026-12-30'); preparer(g);
  g.props.MISTRAL_KEY = 'cle-m';
  g.reseau = () => mistral({ litres: 47.37, prix: 2.205, montant: 140.451, compteur: 13900 });
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: val, ticket: photo, compteurPhoto: photo });
  assert.equal(e.statut, 'À vérifier');
  assert.ok(e.alertes.some((a) => /Relecture IA à l'envoi : montant lu 140,451, tapé 104,451/.test(a)), e.alertes.join(' | '));
  assert.equal(g.lire_onglet_('Pleins')[0].corrige, 'oui');
});

test('serveur : IA en panne à l\'envoi = plein enregistré quand même ; lecture déjà faite = pas de relecture', () => {
  const g = google('2026-12-30'); preparer(g);
  g.props.MISTRAL_KEY = 'cle-m';
  let n = 0;
  g.reseau = () => { n++; return { getResponseCode: () => 503, getContentText: () => 'saturé' }; };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: val, ticket: photo, compteurPhoto: photo });
  assert.equal(e.ok, true, e.erreur); assert.equal(e.statut, 'Validé');
  const avant = n;
  const e2 = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: Object.assign({}, val, { date: '2026-12-31', compteur: 14100 }), ia: { montant: 104.451 }, ticket: photo, compteurPhoto: photo });
  assert.equal(e2.ok, true, e2.erreur); assert.equal(n, avant, 'pas d\'appel IA quand la page a déjà lu');
});

const RACINE = path.join(__dirname, '..');
const API = 'https://serveur.test/exec';
const photoPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ACCUEIL = {
  chauffeur: { prenom: 'Nidhal' },
  vehicule: { nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', age: 7, compteur: 117790, carte: '0602', solde: 788.016, solde_date: '2026-12-18', objectif: 14, budget: 1500, photo: null },
  vidange: { prochaine: 127790, reste: 9527, etat: 'ok' }, docs: [], reste: [],
  mois: { mois: '2026-12', depense: 412, litres: 230, km: 1884, conso: 12.4, pleins: 6, score: 82, scorePrec: 78 }, hist: [{ mois: '2026-12', conso: 12.4 }]
};

test('page : lecture lancée seule après les deux photos, sans toucher « Lire », ce qui est déjà tapé reste', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const erreurs = [], lectures = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  await p.addInitScript(() => { localStorage.setItem('jeton', 'J1'); localStorage.setItem('mail', 'nidhal@ejem.tn'); });
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData());
    if (q.action === 'lire') lectures.push(q);
    const rep = { accueil: { ok: true, ...ACCUEIL }, lire: { ok: true, lu: { date: '2026-12-30', station: 'Total Radès', litres: 47.37, prix: 1.985, montant: 94.029, compteur: 1008 } } }[q.action] || { ok: true };
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) }).catch(() => {});
  });
  try {
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.waitForSelector('text=Bonjour Nidhal');
    await p.click('[data-t="p"]');
    await p.setInputFiles('[data-shot="ticket"]', { name: 't.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForSelector('.shot.done');
    assert.equal(lectures.length, 0, 'pas de lecture avec une seule photo');
    await p.fill('[data-v="station"]', 'El andalous');
    await p.setInputFiles('[data-shot="compteur"]', { name: 'c.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForSelector('text=Lu par l\'IA');
    assert.equal(lectures.length, 1);
    assert.equal(await p.inputValue('[data-v="montant"]'), '94.029');
    assert.equal(await p.inputValue('[data-v="station"]'), 'El andalous', 'ce que le chauffeur a tapé reste');
    assert.equal(await p.textContent('#lire'), 'Relire les photos');
    await p.click('#lire');
    await p.waitForFunction(() => document.querySelector('[data-v="station"]').value === 'Total Radès');
    assert.equal(lectures.length, 2, 'Relire remplace tout');
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
