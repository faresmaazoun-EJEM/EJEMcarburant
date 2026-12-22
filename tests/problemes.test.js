// Signaler un problème sur mon véhicule : signalement, compte à rebours, rappel chaque semaine, réparation avec facture, annulation.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const google = require('./google-simule.js');

function preparer(jour) {
  const g = google(jour);
  g.installer();
  g.ajouter_('Vehicules', { id: '7', nom: 'Citroën Jumper Fourgon', immat: '3270 TU 263', type: 'camion', unite: 'km', carburant: 'Diesel', annee_modele: '2025',
    compteur: '14364', reservoir: '90', objectif: '9', solde_desire: '1100', solde: '631', solde_date: '2026-12-19', vid_intervalle: '10000', vid_compteur: '10000', statut: 'Actif' });
  g.ajouter_('Vehicules', { id: '3', nom: 'Iveco Daily', immat: '4212 TU 240', type: 'camion', unite: 'km', compteur: '115752', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'moheddine@ejem.tn', prenom: 'Moheddine', nom: 'Dhaouadi', vehicule_id: '7', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'B', vehicule_id: '3', statut: 'Actif' });
  g.definirPin('moheddine@ejem.tn', '1234'); g.definirPin('nidhal@ejem.tn', '5678');
  return g;
}
const photo = Buffer.from('jpeg').toString('base64');

test('signalement : e-mail à emballages@, objet demandé, photos jointes, compte à rebours selon l\'urgence', () => {
  const g = preparer('2026-12-19');
  const j = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' }).jeton;
  const ref = g.appel({ action: 'problemes', jeton: j });
  assert.deepEqual(ref.urgences.map((u) => [u.k, u.delai]), [['panne', 1], ['urgent', 7], ['mois', 30]]);
  assert.match(ref.urgences[0].texte, /immédiatement/);
  assert.equal(g.appel({ action: 'signaler', jeton: j, urgence: 'urgent', problemes: [] }).erreur, 'Coche au moins un problème');
  assert.equal(g.appel({ action: 'signaler', jeton: j, problemes: ['Crevaison'] }).erreur, 'Choisis l\'urgence');
  assert.match(g.appel({ action: 'signaler', jeton: j, urgence: 'mois', problemes: ['Autre'] }).erreur, /Autre/);
  g.mails.length = 0;
  const r = g.appel({ action: 'signaler', jeton: j, urgence: 'urgent', problemes: ['Freins faibles ou bruyants', 'Bruit anormal', 'Inventé'], photos: [photo, photo, 'null'], details: 'Bruit au freinage', compteur: '14400' });
  assert.equal(r.ok, true, r.erreur);
  assert.deepEqual(r.probleme.problemes, ['Freins faibles ou bruyants', 'Bruit anormal']);
  assert.equal(r.probleme.echeance, '2026-12-26'); assert.equal(r.probleme.reste, 7); assert.equal(r.probleme.nb_photos, 2);
  const m = g.mails[0];
  assert.equal(m.to, 'emballages@ejem.tn'); assert.equal(m.cc, 'moheddine@ejem.tn'); assert.equal(m.attachments.length, 2);
  assert.equal(m.subject, '[URGENT 7 j] Problème sur Citroën Jumper Fourgon 3270 TU 263, signalé par Moheddine Dhaouadi');
  const p = g.appel({ action: 'signaler', jeton: j, urgence: 'panne', problemes: ['Ne démarre pas'] });
  assert.equal(p.probleme.echeance, '2026-12-20');
  assert.match(g.mails[1].subject, /^\[EN PANNE\] Problème sur/);
  // L'accueil montre les problèmes ouverts, le plus récent d'abord.
  assert.deepEqual(g.appel({ action: 'accueil', jeton: j }).problemes.map((x) => x.urgence), ['panne', 'urgent']);
  // Délais modifiables dans l'admin.
  g.utilisateur = 'contact@ejem.tn'; g.adminParametres({ delai_urgent: '5' });
  assert.equal(g.appel({ action: 'signaler', jeton: j, urgence: 'urgent', problemes: ['Pneu usé'] }).probleme.echeance, '2026-12-24');
});

test('rappel chaque semaine après le délai, jusqu\'à la clôture', () => {
  const g = preparer('2026-12-19');
  const j = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' }).jeton;
  const id = g.appel({ action: 'signaler', jeton: j, urgence: 'urgent', problemes: ['Crevaison'] }).probleme.id;
  const rappels = () => g.mails.filter((m) => /^\[RAPPEL/.test(m.subject));
  const jour = (d) => { g.aujourdhui_ = () => d; g.alertesQuotidiennes(); };
  ['2026-12-20', '2026-12-26'].forEach(jour); assert.equal(rappels().length, 0, 'pas de rappel avant la fin du délai');
  jour('2026-12-27'); assert.equal(rappels().length, 1);
  assert.equal(rappels()[0].subject, '[RAPPEL 1 · retard 1 j] Problème sur Citroën Jumper Fourgon 3270 TU 263, signalé par Moheddine Dhaouadi');
  assert.equal(rappels()[0].to, 'emballages@ejem.tn');
  ['2026-12-28', '2027-01-02'].forEach(jour); assert.equal(rappels().length, 1, 'un seul par semaine');
  jour('2027-01-03'); assert.equal(rappels().length, 2); assert.match(rappels()[1].subject, /RAPPEL 2 · retard 8 j/);
  // Réparé : plus de rappels.
  assert.equal(g.appel({ action: 'reparer', jeton: j, id, factures: [], montant: '50' }).erreur, 'La facture est obligatoire (photo ou PDF)');
  assert.equal(g.appel({ action: 'reparer', jeton: j, id, factures: [{ b64: photo, mime: 'image/jpeg' }], montant: '' }).erreur, 'Indique le montant de la facture');
  const r = g.appel({ action: 'reparer', jeton: j, id, factures: [{ b64: photo, mime: 'image/jpeg' }, { b64: photo, mime: 'application/pdf' }], montant: '120,500', garage: 'Garage Ben Ali', travaux: 'Pneu réparé' });
  assert.equal(r.ok, true, r.erreur);
  const fin = g.mails[g.mails.length - 1];
  assert.match(fin.subject, /^\[RÉPARÉ\] Problème sur/); assert.equal(fin.attachments.length, 2); assert.match(fin.htmlBody, /120\.500 DT/);
  jour('2027-01-20'); assert.equal(rappels().length, 2);
  assert.equal(g.appel({ action: 'reparer', jeton: j, id, factures: [{ b64: photo, mime: 'image/jpeg' }], montant: '1' }).erreur, 'Ce signalement est déjà clôturé');
});

test('annulation par le chauffeur, sécurité entre véhicules, onglet Problèmes de l\'admin', () => {
  const g = preparer('2026-12-19');
  const j = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' }).jeton;
  const autre = g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '5678' }).jeton;
  const id = g.appel({ action: 'signaler', jeton: j, urgence: 'mois', problemes: ['Rétroviseur cassé'], photos: [photo] }).probleme.id;
  assert.equal(g.appel({ action: 'annulerProbleme', jeton: autre, id, motif: 'Signalé par erreur' }).erreur, 'Signalement introuvable');
  assert.equal(g.appel({ action: 'annulerProbleme', jeton: j, id, motif: 'Autre' }).erreur, 'Explique pourquoi tu annules');
  const r = g.appel({ action: 'annulerProbleme', jeton: j, id, motif: 'Problème disparu tout seul' });
  assert.equal(r.ok, true, r.erreur); assert.equal(r.problemes[0].statut, 'Annulé');
  assert.match(g.mails[g.mails.length - 1].subject, /^\[ANNULÉ\]/);
  assert.equal(g.appel({ action: 'accueil', jeton: j }).problemes.length, 0);
  g.utilisateur = 'contact@ejem.tn';
  const id2 = g.appel({ action: 'signaler', jeton: autre, urgence: 'panne', problemes: ['Batterie faible'], photos: [photo] }).probleme.id;
  const d = g.adminDonnees();
  assert.equal(d.problemes.length, 2); assert.equal(d.params.email_problemes, 'emballages@ejem.tn'); assert.equal(d.params.delai_panne, '1');
  assert.equal(g.adminFichiersProbleme(id2).photos.length, 1);
  g.adminAnnulerProbleme(id2, 'Chauffeur parti');
  assert.match(g.adminDonnees().problemes.find((x) => x.id === id2).motif, /Clôturé par l'admin : Chauffeur parti/);
  g.utilisateur = 'pirate@gmail.com'; assert.throws(() => g.adminDonnees());
});

test('page chauffeur : signaler, compte à rebours, réparation avec facture, annulation (Chromium, serveur simulé)', async () => {
  const { chromium } = require('playwright');
  const RACINE = path.join(__dirname, '..'), API = 'https://serveur.test/exec';
  const g = preparer('2026-12-19');
  const srv = http.createServer((q, r) => {
    const f = path.join(RACINE, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    if (!f.startsWith(RACINE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.end(fs.readFileSync(f));
  }).listen(0);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  const erreurs = [];
  p.on('pageerror', (e) => erreurs.push(e.message));
  p.on('dialog', (d) => d.dismiss());
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.API_URL='${API}';` }));
  await p.route(API, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(g.appel(JSON.parse(r.request().postData()))) }));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  try {
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.click('[data-v]:has-text("Moheddine")');
    for (const k of '1234') await p.click(`[data-k="${k}"]`);
    await p.click('[data-k="OK"]');
    await p.click('#sig');
    await p.click('#envsig');
    assert.match(await p.textContent('.err'), /grave/);
    await p.click('[data-u="urgent"]');
    await p.click('[data-p="Crevaison"]'); await p.click('[data-p="Bruit anormal"]');
    await p.setInputFiles('[data-ph] >> nth=0', { name: 'pneu.png', mimeType: 'image/png', buffer: png });
    await p.waitForSelector('.vign img');
    await p.fill('#det', 'Pneu avant droit à plat');
    await p.screenshot({ path: path.join(__dirname, 'page-signaler.png'), fullPage: true });
    await p.click('#envsig');
    await p.waitForSelector('text=Signalement envoyé');
    assert.match(await p.textContent('.scr'), /Reste 7 jours/);
    assert.match(g.mails.at(-1).subject, /^\[URGENT 7 j\] Problème sur Citroën Jumper Fourgon 3270 TU 263, signalé par Moheddine Dhaouadi$/);
    await p.click('#ok');
    await p.waitForSelector('[data-pb]');
    await p.screenshot({ path: path.join(__dirname, 'page-problemes-accueil.png') });
    await p.click('[data-pb]');
    await p.click('#rep');
    await p.click('#clore');
    assert.match(await p.textContent('.err'), /facture/);
    await p.setInputFiles('[data-fa] >> nth=1', { name: 'facture.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await p.waitForSelector('.vign .pdf');
    await p.fill('#mt', '120,500'); await p.fill('#gar', 'Garage Ben Ali');
    await p.click('#clore');
    await p.waitForSelector('text=Problème résolu');
    const m = g.mails.at(-1);
    assert.match(m.subject, /^\[RÉPARÉ\]/); assert.equal(m.attachments[0].type, 'application/pdf');
    await p.click('#ok');
    await p.waitForSelector('#sig');
    assert.equal(await p.$('[data-pb]'), null, 'plus de problème en cours');
    // Annulation d'un 2e signalement.
    await p.click('#sig'); await p.click('[data-u="panne"]'); await p.click('[data-p="Batterie faible"]'); await p.click('#envsig');
    await p.waitForSelector('text=Signalement envoyé'); await p.click('#ok');
    await p.click('[data-pb]'); await p.click('#ann'); await p.click('[data-m="Signalé par erreur"]'); await p.click('#okann');
    await p.waitForSelector('#mespb');
    assert.match(g.mails.at(-1).subject, /^\[ANNULÉ\]/);
    await p.click('#mespb');
    await p.waitForSelector('h2:has-text("Mes signalements")');
    assert.match(await p.textContent('.scr'), /Réparé le/);
    assert.deepEqual(erreurs, []);
  } finally { await b.close(); srv.close(); }
});
