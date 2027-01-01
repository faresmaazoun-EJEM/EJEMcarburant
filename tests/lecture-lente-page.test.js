// Panne du 24/12/2026 : l'IA a mis plus de 7 min à lire, le chauffeur a attendu puis tout tapé à la main.
// Au-delà du délai, la page rend la main avec un message clair, et la réponse tardive ne remplace pas ce qu'il a tapé.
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
  vehicule: { nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', age: 7, compteur: 117790, carte: '0602', solde: 788.016, solde_date: '2026-12-18', objectif: 14, budget: 1500, photo: null },
  vidange: { prochaine: 127790, reste: 9527, etat: 'ok' }, docs: [], reste: [],
  mois: { mois: '2026-12', depense: 412, litres: 230, km: 1884, conso: 12.4, pleins: 6, score: 82, scorePrec: 78 }, hist: [{ mois: '2026-12', conso: 12.4 }]
};

test('lecture trop longue : message après le délai, saisie à la main possible, réponse tardive ignorée', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  await p.addInitScript(() => { localStorage.setItem('jeton', 'J1'); localStorage.setItem('mail', 'nidhal@ejem.tn'); });
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}'; window.DELAI_LECTURE=800;` }));
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData());
    if (q.action === 'lire') await new Promise((ok) => setTimeout(ok, 2000));
    const rep = { accueil: { ok: true, ...ACCUEIL }, lire: { ok: true, lu: { montant: 999, litres: 1 } } }[q.action] || { ok: true };
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) }).catch(() => {});
  });
  try {
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.waitForSelector('text=Bonjour Nidhal');
    await p.click('[data-t="p"]');
    await p.setInputFiles('[data-shot="ticket"]', { name: 't.png', mimeType: 'image/png', buffer: photoPng });
    await p.waitForSelector('.shot.done');
    await p.setInputFiles('[data-shot="compteur"]', { name: 'c.png', mimeType: 'image/png', buffer: photoPng });
    const t0 = Date.now(); // depuis le 30/12/2026, la lecture part seule après la 2e photo
    await p.waitForFunction(() => document.querySelectorAll('.shot.done').length === 2);
    await p.waitForSelector('text=Lecture trop longue');
    assert.ok(Date.now() - t0 < 1900, 'la main est rendue avant la réponse du serveur');
    assert.equal(await p.locator('.wait').count(), 0, 'plus d\'écran d\'attente');
    await p.fill('[data-v="montant"]', '130');
    await p.waitForTimeout(1800); // la réponse tardive arrive
    assert.equal(await p.inputValue('[data-v="montant"]'), '130', 'ce que le chauffeur a tapé reste');
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
