// Téléphone : accueil affiché tout de suite, serveur lent, plein gardé et jamais compté deux fois, appli ouverte sans réseau (Chromium, vrai serveur simulé).
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const google = require('./google-simule.js');
const RACINE = path.join(__dirname, '..'), API = 'https://script.google.com/macros/s/ESSAI/exec', photo = path.join(RACINE, 'icon-192.png');

test('réseau lent', async () => {
  const auj = new Date().toLocaleDateString('sv-SE'), g = google(auj);
  g.installer(); g.utilisateur = 'fares@ejem.tn';
  const v = g.adminEnregistrerVehicule({ nom: 'Doblo', immat: '1 TU 1', type: 'camion', annee_modele: '2020', reservoir: '60', objectif: '7', carte: '0107', solde_desire: '500', vid_intervalle: '10000', compteur: '115000' });
  g.adminEnregistrerChauffeur({ email: 'riadh@ejem.tn', prenom: 'Riadh', nom: 'S', vehicule_id: v }, ''); g.adminPin('riadh@ejem.tn', '1234');
  const srv = http.createServer((q, r) => { const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : ''); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' }), p = await ctx.newPage(), erreurs = [], recus = [], attente = {};
  p.on('pageerror', (e) => erreurs.push(e.message)); p.on('console', (m) => { if (/Content Security/.test(m.text())) erreurs.push(m.text()); });
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}'; window.DELAI_MAX=1500;` }));
  let muet = '', retard = 0;
  await p.route(API, async (r) => {
    const q = JSON.parse(r.request().postData()), rep = g.appel(q); recus.push(q);
    if (q.action === 'lire') return r.fulfill({ body: JSON.stringify({ ok: false, erreur: 'non' }) });
    if (q.action === muet) return;                                     // le serveur a tout fait, mais la réponse n'arrive jamais
    if (retard) await new Promise((ok) => setTimeout(ok, retard));
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(rep) }).catch(() => { });
  });
  const url = `http://localhost:${srv.address().port}/`;
  try {
    await p.goto(url); await p.click('.vis button'); for (const k of '1234') await p.click(`[data-k="${k}"]`); await p.click('[data-k="OK"]');
    await p.waitForSelector('text=Bonjour Riadh');
    // 1) Réouverture avec un serveur lent : les chiffres gardés s'affichent avant la réponse, puis se mettent à jour.
    retard = 1000; g.majLigne_('Vehicules', 'id', v, { solde: '777' });
    await p.goto(url); await p.waitForSelector('text=mise à jour en cours', { timeout: 700 }); assert.ok(!(await p.textContent('#app')).includes('777,000'));
    await p.waitForSelector('text=777,000'); assert.equal(await p.locator('#perime').count(), 0);
    // 2) Le chauffeur est déjà dans « Nouveau plein » quand la réponse arrive : rien n'est effacé.
    await p.goto(url); await p.waitForSelector('#perime'); await p.click('[data-t="p"]'); await p.fill('[data-v="montant"]', '88,2'); await p.waitForTimeout(1300);
    assert.equal(await p.inputValue('[data-v="montant"]'), '88,2'); retard = 0;
    // 3) Plein enregistré mais réponse perdue : gardé, revérifié tout seul, une seule ligne au registre.
    await p.setInputFiles('[data-shot="ticket"]', photo); await p.setInputFiles('[data-shot="compteur"]', photo);
    await p.waitForTimeout(400);
    for (const [k, x] of [['montant', '88,2'], ['litres', '40'], ['prix', '2,205'], ['compteur', '115400']]) await p.fill(`[data-v="${k}"]`, x);
    muet = 'enregistrer'; await p.click('#env'); await p.waitForSelector('text=ne le refais pas'); assert.equal(g.lire_onglet_('Pleins').length, 1);
    await p.screenshot({ path: path.join(__dirname, 'page-serveur-lent.png') });
    muet = ''; await p.click('#ok'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('attente') || '[]').length === 0);
    assert.equal(g.lire_onglet_('Pleins').length, 1); const e = recus.filter((q) => q.action === 'enregistrer'); assert.equal(e.length, 2); assert.equal(e[0].envoi_id, e[1].envoi_id);
    // 4) Signalement sans réponse : le même bouton renvoie le même numéro.
    await p.waitForSelector('#sig'); await p.waitForTimeout(300); await p.click('#sig'); await p.click('[data-u="urgent"]'); await p.locator('[data-p]').first().click();
    muet = 'signaler'; await p.click('#envsig'); await p.waitForSelector('text=rien ne sera envoyé deux fois'); muet = '';
    await p.click('#envsig'); await p.waitForSelector('text=Signalement envoyé'); assert.equal(g.lire_onglet_('Problemes').length, 1);
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});

test('l\'appli s\'ouvre depuis le téléphone, même sans réseau', async () => {
  let coupe = false;
  const srv = http.createServer((q, r) => { if (coupe) return q.socket.destroy(); const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : ''); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await chromium.launch(), p = await b.newPage();
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(async () => (await (await caches.open('carburant-v14')).keys()).length >= 8);
    coupe = true; await p.reload(); await p.waitForSelector('.marque');
  } finally { await b.close(); srv.close(); }
});
