// Bandeau « Activer les messages du bureau » dans un vrai navigateur, OneSignal simulé (Android, iPhone dans Safari, refus, pas configuré).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const RACINE = path.join(__dirname, '..');
const API = 'https://script.google.com/macros/s/ESSAI/exec';
const ABO = '11111111-1111-4111-8111-111111111111';
const ACCUEIL = {
  chauffeur: { prenom: 'Mohamed' },
  vehicule: { nom: 'Fiat Ducato', immat: '8812 TU 240', type: 'camion', unite: 'km', age: 3, compteur: 50000, carte: '0602', solde: 1000, solde_date: '2026-12-18', objectif: 11, budget: 900, photo: null },
  vidange: { prochaine: 60000, reste: 10000, etat: 'ok' }, docs: [], reste: [],
  mois: { mois: '2026-12', depense: 400, litres: 200, km: 1800, conso: 10.8, pleins: 5, score: 85, scorePrec: 80 }, hist: [], problemes: []
};
// Faux programme OneSignal : même interface que le vrai (init, Notifications.requestPermission, User.PushSubscription).
const FAUX_SDK = `(() => {
  const sub = { id: null, optedIn: false, async optIn() { if (Notification.permission === 'granted') { sub.id = '${ABO}'; sub.optedIn = true; } } };
  const OS = { async init(o) { window.__init = o; if (Notification.permission === 'granted') await sub.optIn(); },
    Notifications: { async requestPermission() { window.__demande = (window.__demande || 0) + 1; window.__perm = window.__reponse; if (window.__perm === 'granted') setTimeout(() => sub.optIn(), 300); return window.__perm === 'granted'; } },
    User: { PushSubscription: sub } };
  (window.OneSignalDeferred || []).forEach((f) => f(OS));
  window.OneSignalDeferred = { push: (f) => f(OS) };
})();`;

const NOTIFS = { vu: '2026-12-19T00:00:00.000Z', notifs: [
  { le: '2026-12-20T10:00:00.000Z', type: 'version', texte: 'Version 4.10 : page Notifications.' },
  { le: '2026-12-19T15:42:00.000Z', type: 'bureau', texte: 'Inventaire samedi 8 h.' },
  { le: '2026-12-15T07:30:00.000Z', type: 'rappel', texte: 'Assurance à renouveler.' }] };

async function ouvrir(b, { push = { app: 'app-ejem', id: '' }, perm = 'default', reponse = 'granted', appareil = {}, standalone = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, ...appareil });
  await ctx.addInitScript(({ perm, reponse, standalone }) => {
    window.__perm = perm; window.__reponse = reponse;
    // Permission du navigateur simulée (le vrai Chromium sans écran ne montre pas la fenêtre « Autoriser »).
    window.Notification = { get permission() { return window.__perm; } };
    if (!window.PushManager) window.PushManager = function () { };
    if (standalone) Object.defineProperty(navigator, 'standalone', { get: () => true });
    try { localStorage.setItem('jeton', 'J1'); localStorage.setItem('mail', 'mohamed@ejem.tn'); } catch { }
  }, { perm, reponse, standalone });
  const p = await ctx.newPage(), appels = [], erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route('https://cdn.onesignal.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAUX_SDK }));
  await p.route(API, (r) => {
    const q = JSON.parse(r.request().postData()); appels.push(q);
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(q.action === 'accueil' ? { ok: true, ...ACCUEIL, push } : q.action === 'push' ? { ok: true, id: q.id } : q.action === 'notifs' ? { ok: true, ...NOTIFS } : { ok: true }) });
  });
  return { ctx, p, appels, erreurs };
}

test('bandeau des messages du bureau : activation, iPhone, refus, déjà activé, pas configuré', async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
    r.end(fs.readFileSync(f));
  }).listen(0);
  const URL = `http://localhost:${srv.address().port}/`;
  // Le bandeau « Activer » n'est que dans la page Notifications (choix de Fares, 20/12/2026), jamais sur l'accueil.
  const versNotifs = async (p) => { await p.waitForSelector('[data-t="n"]'); assert.equal(await p.$('#ban-push'), null, 'pas de bandeau sur l\'accueil'); await p.click('[data-t="n"]'); };
  const b = await chromium.launch();
  try {
    // 1. Android : bandeau, appui sur Activer, le serveur reçoit l'abonnement, le bandeau disparaît.
    let o = await ouvrir(b);
    await o.p.goto(URL); await versNotifs(o.p);
    await o.p.waitForSelector('#push-act');
    assert.match(await o.p.textContent('#ban-push'), /Activer les messages du bureau/);
    const init = await o.p.evaluate(() => window.__init);
    assert.equal(init.appId, 'app-ejem');
    assert.equal(init.serviceWorkerPath, 'push/onesignal/OneSignalSDKWorker.js');
    assert.deepEqual(init.serviceWorkerParam, { scope: '/push/onesignal/' });
    await o.p.click('#push-act');
    await o.p.waitForSelector('#ban-push', { state: 'detached' });
    assert.deepEqual(o.appels.filter((q) => q.action === 'push').map((q) => q.id), [ABO]);
    assert.match(await o.p.textContent('.toast'), /activés/);
    assert.deepEqual(o.erreurs, []);
    await o.ctx.close();

    // 2. Refus dans la fenêtre du téléphone : bandeau rouge avec la marche à suivre.
    o = await ouvrir(b, { reponse: 'denied' });
    await o.p.goto(URL); await versNotifs(o.p); await o.p.click('#push-act');
    await o.p.waitForSelector('#ban-push.bad');
    assert.match(await o.p.textContent('#ban-push'), /bloqués.*Infos sur l'appli/s);
    assert.equal(o.appels.filter((q) => q.action === 'push').length, 0);
    await o.ctx.close();

    // 3. iPhone dans Safari (pas sur l'écran d'accueil) : explication en 3 étapes, pas de bouton, OneSignal pas chargé.
    o = await ouvrir(b, { appareil: { userAgent: devices['iPhone 13'].userAgent } });
    await o.p.goto(URL); await versNotifs(o.p); await o.p.waitForSelector('#ban-push');
    assert.match(await o.p.textContent('#ban-push'), /Sur l'écran d'accueil/);
    assert.equal(await o.p.$('#push-act'), null);
    assert.equal(await o.p.evaluate(() => !!window.__init), false);
    await o.ctx.close();
    // iPhone, appli ouverte depuis l'écran d'accueil : bouton Activer.
    o = await ouvrir(b, { appareil: { userAgent: devices['iPhone 13'].userAgent }, standalone: true });
    await o.p.goto(URL); await versNotifs(o.p); await o.p.waitForSelector('#push-act');
    await o.ctx.close();

    // 4. Déjà activé et toujours autorisé : pas de bandeau, pas de nouvel envoi au serveur.
    o = await ouvrir(b, { push: { app: 'app-ejem', id: ABO }, perm: 'granted' });
    await o.p.goto(URL); await o.p.waitForSelector('.top');
    await o.p.waitForFunction(() => !!window.__init);
    await o.p.waitForTimeout(300);
    assert.equal(await o.p.$('#ban-push'), null);
    assert.equal(o.appels.filter((q) => q.action === 'push').length, 0);
    await o.ctx.close();

    // 5. Notifications coupées depuis les réglages : le serveur est prévenu (✗ dans l'admin) et le bandeau revient.
    o = await ouvrir(b, { push: { app: 'app-ejem', id: ABO }, perm: 'denied' });
    await o.p.goto(URL); await versNotifs(o.p); await o.p.waitForSelector('#ban-push.bad');
    await o.p.waitForTimeout(200);
    assert.deepEqual(o.appels.filter((q) => q.action === 'push').map((q) => q.id), ['']);
    await o.ctx.close();

    // 6. OneSignal pas encore configuré : rien ne change pour le chauffeur, mais la page Notifications marche (pastille, liste, filtres).
    o = await ouvrir(b, { push: { app: '', id: '', nonLus: 2 } });
    await o.p.goto(URL); await o.p.waitForSelector('.top');
    assert.equal(await o.p.$('#ban-push'), null);
    assert.equal(await o.p.textContent('[data-t="n"] .dot'), '2');
    await o.p.click('[data-t="n"]'); await o.p.waitForSelector('.nf');
    assert.equal(await o.p.locator('.nf').count(), 3);
    assert.equal(await o.p.locator('.nf.neuf').count(), 2);
    assert.match(await o.p.textContent('.scr'), /Nouvelle version.*Version 4.10.*Message du bureau.*Inventaire.*Rappel.*Assurance/s);
    assert.equal(await o.p.$('[data-t="n"] .dot'), null, 'pastille disparue');
    await o.p.screenshot({ path: process.env.CAPTURE_N || '/dev/null' }).catch(() => { });
    await o.p.click('[data-fn="rappel"]');
    assert.equal(await o.p.locator('.nf').count(), 1);
    assert.equal(o.erreurs.length, 0, o.erreurs.join());
    await o.ctx.close();

    // 7. Notification touchée : l'appli s'ouvre sur #notifs et montre directement la page.
    o = await ouvrir(b, { push: { app: '', id: '', nonLus: 1 } });
    await o.p.goto(URL + '#notifs'); await o.p.waitForSelector('.nf');
    assert.ok(o.appels.some((q) => q.action === 'notifs'));
    await o.ctx.close();
  } finally { await b.close(); srv.close(); }
});
