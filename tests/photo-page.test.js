// Photo du véhicule gardée sur le téléphone (Chromium, serveur simulé) : elle n'est retéléchargée que si elle change.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RACINE = path.join(__dirname, '..');
const API = 'https://script.google.com/macros/s/ESSAI/exec';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const P1 = 'data:image/png;base64,' + PNG, P2 = P1 + '#2';
const ACCUEIL = {
  chauffeur: { prenom: 'Nidhal' },
  vehicule: { nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', age: 3, compteur: 116119, carte: '0602', solde: 1226.016, solde_date: '2026-12-05', objectif: 14.5, budget: 1500, photo: null },
  vidange: { prochaine: 116919, reste: 800, etat: 'warn' },
  docs: [{ nom: 'Assurance', jours: 23, etat: 'bientot' }],
  reste: [],
  mois: { mois: '2026-12', depense: 412, litres: 230, km: 1884, conso: 12.4, pleins: 6, score: 82, scorePrec: 78 },
  hist: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((m, i) => ({ mois: m, conso: [13.1, 12.8, 13.4, 12.6, 12.9, 12.4][i] }))
};

test('la photo du véhicule reste sur le téléphone et n\'est redemandée que si elle change', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const erreurs = [], recus = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  // Le serveur simulé : « photo » est celle du véhicule ; « ancien » imite le serveur d'avant (pas de version).
  const serveur = { photo: P1, version: 'V1', ancien: false, panne: false };
  await p.addInitScript(() => { if (!localStorage.getItem('jeton')) { localStorage.setItem('jeton', 'J1'); localStorage.setItem('mail', 'nidhal@ejem.tn'); } });
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData());
    if (serveur.panne) return r.abort();
    if (q.action !== 'accueil') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    recus.push(q.photo);
    const v = { ...ACCUEIL.vehicule };
    if (serveur.ancien) v.photo = serveur.photo;
    else { v.photo_v = serveur.version; v.photo = serveur.version && q.photo === serveur.version ? null : serveur.photo; }
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, ...ACCUEIL, vehicule: v }) });
  });
  const ouvrir = async () => { await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForSelector('text=Bonjour Nidhal'); await p.waitForSelector('#perime', { state: 'detached' }); };
  const image = () => p.locator('.c.photo img');
  const gardee = () => p.evaluate(() => JSON.parse(localStorage.getItem('photo') || 'null'));
  try {
    // 1) Première ouverture : le téléphone n'a rien, le serveur envoie la photo, le téléphone la garde.
    await ouvrir();
    assert.equal(recus[0], '');
    assert.equal(await image().getAttribute('src'), P1);
    assert.deepEqual(await gardee(), { v: 'V1', d: P1 });
    await p.screenshot({ path: path.join(__dirname, 'page-photo-gardee.png') });

    // 2) Ouverture suivante : le téléphone annonce sa version, le serveur n'envoie plus la photo, elle s'affiche quand même.
    await ouvrir();
    assert.equal(recus[1], 'V1');
    assert.equal(await image().getAttribute('src'), P1);
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('donnees')).data.vehicule.photo), null, 'la copie hors ligne reste légère');

    // 3) L'admin change la photo : le téléphone reçoit et garde la nouvelle.
    serveur.photo = P2; serveur.version = 'V2';
    await ouvrir();
    assert.equal(recus[2], 'V1');
    assert.equal(await image().getAttribute('src'), P2);
    assert.deepEqual(await gardee(), { v: 'V2', d: P2 });

    // 4) Pas de réseau : la photo gardée s'affiche avec les chiffres du dernier chargement.
    serveur.panne = true;
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.waitForSelector('text=Pas de réseau');
    assert.equal(await image().getAttribute('src'), P2);
    serveur.panne = false;

    // 5) Serveur d'avant la mise à jour (pas de version) : la photo reçue s'affiche, comme avant.
    serveur.ancien = true; serveur.photo = P1;
    await ouvrir();
    assert.equal(await image().getAttribute('src'), P1);
    serveur.ancien = false;

    // 6) Le véhicule n'a plus de photo : rien d'affiché, rien de gardé.
    serveur.photo = null; serveur.version = '';
    await ouvrir();
    assert.equal(await image().count(), 0);
    assert.equal(await gardee(), null);
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
