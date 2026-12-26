// Page d'administration dans Chromium, avec google.script.run simulé : chaque écran s'affiche et appelle le bon serveur.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { chromium } = require('playwright');

const DONNEES = {
  aujourdhui: '2026-12-05', moisClos: [], moi: 'fares@ejem.tn', registre: 'https://sheet', cles: { gemini: true, mistral: false },
  params: { email_notif: 'vehicule@ejem.tn', ia_modele: 'gemini-flash-latest', commerciale_total: '', commerciale_total_email: '' },
  vehicules: [
    { id: '3', nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', chauffeur_email: 'nidhal@ejem.tn', annee_modele: '2023', age: 3, compteur: '116119', reservoir: '90', objectif: '14.5', carte: '791351009788000602', solde_desire: '1500', solde: '1226.016', solde_date: '2026-12-05', vid_intervalle: '10000', vid_compteur: '106200', doc_assurance: '2026-12-28', statut: 'Actif', vidange: { prochaine: 116200, reste: 81, etat: 'warn' } },
    { id: '5', nom: 'Chariot Hangcha 30', immat: 'ES 36252', type: 'chariot', unite: 'h', chauffeur_email: 'louay@ejem.tn', annee_modele: '2022', age: 4, compteur: '977', objectif: '3', carte: '791351009788000503', solde_desire: '230', solde: '247.701', vid_intervalle: '250', vid_compteur: '977', statut: 'Actif', vidange: { prochaine: 1227, reste: 250, etat: 'ok' } }
  ],
  chauffeurs: [
    { email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'Zouaoui', vehicule_id: '3', statut: 'Actif', pin: true, code: '4821', bloque: true },
    { email: 'louay@ejem.tn', prenom: 'Louay', nom: 'Ben Hareb', vehicule_id: '5', statut: 'Actif', pin: false }
  ],
  pleins: [
    { id: 'a1', envoye_le: '2026-11-03T08:00:00Z', date: '2026-11-03', mois: '2026-11', vehicule_id: '3', chauffeur_email: 'nidhal@ejem.tn', type: 'Carburant', litres: 60, prix: 2.205, montant: 132.3, compteur: 115000, solde_lu: 1366.7, statut: 'Validé', alertes: '' },
    { id: 'a2', envoye_le: '2026-12-03T08:00:00Z', date: '2026-12-03', mois: '2026-12', vehicule_id: '3', chauffeur_email: 'nidhal@ejem.tn', type: 'Carburant', litres: 61.2, prix: 2.205, montant: 124.946, compteur: 115500, statut: 'À vérifier', alertes: 'Montant incohérent : 61.2 L × 2.205 = 134.946 DT', ia: '{"montant":134.946,"litres":61.2}', corrige: 'oui' }
  ],
  recharges: [],
  documents: [
    { id: 'd1', envoye_le: '2026-12-05T08:00:00Z', type: 'assurance', vehicule_id: '3', chauffeur_email: 'nidhal@ejem.tn', par: 'nidhal@ejem.tn', date_fin: '2026-12-28', date_ia: '2026-12-28', date_prec: '2025-12-28', statut: 'À valider' },
    { id: 'd2', envoye_le: '2026-12-04T08:00:00Z', type: 'permis', vehicule_id: '3', chauffeur_email: 'nidhal@ejem.tn', par: 'fares@ejem.tn', date_fin: '2029-06-30', categories: 'B', statut: 'Validé' }
  ]
};
DONNEES.params.km_mode = 'Envoi'; DONNEES.params.km_email = 'alerte@exemple.tn';
DONNEES.km = { mode: 'Envoi', relie: true, le: '2026-12-06T06:10:00Z', reussi: '2026-12-06T06:10:00Z', essai: false, erreur: '', nb: 0, attente: 1, signal: [], releves: [],
  vehicules: [{ id: '3', nom: 'Iveco Daily 35C15', immat: '4212 TU 240', appli: 118263, date: '2026-12-05', odoo: 116119, relie: false, envoye: false }] };
const RECHARGES = [{ id: '3', nom: 'Iveco Daily 35C15', immat: '4212 TU 240', carte: '0602', solde_desire: 1500, solde: 1226.016, solde_date: '2026-12-05', conso: 412.5, besoin: 274 },
  { id: '5', nom: 'Chariot Hangcha 30', immat: 'ES 36252', carte: '0503', solde_desire: 230, solde: 47.701, solde_date: '2026-12-02', conso: 93.1, besoin: 183 }];

test('admin : les 6 onglets, sur PC et téléphone, et les bons appels serveur', async () => {
  const b = await chromium.launch(), erreurs = [];
  try {
  for (const largeur of [1280, 400]) {
    const p = await b.newPage({ viewport: { width: largeur, height: 900 } }), appels = [];
    p.on('pageerror', (e) => erreurs.push(largeur + ' ' + e.message));
    p.on('dialog', (d) => d.accept()); p.setDefaultTimeout(8000);
    await p.route('https://**', (r) => r.abort());
    p.on('console', (m) => process.env.DBG && console.log(m.text()));
    await p.exposeFunction('serveur', (f, args) => {
      appels.push([f, args]);
      return { adminDonnees: DONNEES, adminKmRattrapage: DONNEES.km, adminKmSynchro: DONNEES.km, adminRecharges: RECHARGES, adminPhotos: { ticket: '', compteur: '' }, adminPhotoDocument: { mime: 'image/jpeg', photo: 'data:image/jpeg;base64,AAAA' }, adminPdf: { nom: 'Recap.pdf', b64: 'JVBERg==' }, adminScores: [{ id: '3', score: 82 }],
        adminDemandeRecharge: { nom: 'DR-2026-12.pdf', b64: 'JVBERg==' } }[f] ?? '3';
    });
    await p.addInitScript(() => {
      const run = (ok, ko) => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? (f) => run(f, ko) : k === 'withFailureHandler' ? (f) => run(ok, f) : (...a) => window.serveur(k, a).then((r) => ok && ok(r)) });
      window.google = { script: { get run() { return run(null, null); } } };
    });
    await p.goto('file://' + path.join(__dirname, '../apps-script/Admin.html'));
    await p.waitForSelector('text=Iveco Daily 35C15');
    assert.ok(await p.isVisible('text=Vidange dans 81 km'));
    for (const [o, texte] of [['c', '4821'], ['a', 'Lu par l\'IA'], ['h', 'opérations'], ['t', 'Par véhicule'], ['r', 'Consommation du mois'], ['p', 'E-mail en cas d']]) {
      await p.click(`[data-o="${o}"]`);
      await p.waitForSelector(`text=${texte}`);
      const sw = await p.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(sw <= largeur, `onglet ${o} déborde à ${largeur}px (${sw})`);
    }
    if (largeur === 1280) {
      await p.click('[data-o="t"]'); await p.waitForSelector('text=Kilométrage vers Odoo');
      if (process.env.CAPTURE) await (await p.$('#km')).screenshot({ path: process.env.CAPTURE });
      await p.click('[data-km="3"]');
      await p.waitForSelector('text=/118.263 km envoyé dans Odoo/');
      assert.deepEqual(appels.filter((x) => x[0] === 'adminKmRattrapage').map((x) => x[1]), [['3', 118263]]);
      await p.click('#kmgo'); await p.waitForSelector('text=Kilométrage synchronisé');
      await p.click('[data-o="a"]'); await p.waitForSelector('text=Documents à valider (1)');
      assert.equal(await p.textContent('.cnt'), '2', 'pleins + documents à vérifier');
      await p.click('[data-dd="refuser"]'); await p.waitForSelector('text=Écris le motif');
      await p.fill('[data-dm="d1"]', 'Photo floue'); await p.click('[data-dd="refuser"]'); await p.waitForSelector('text=Document refusé');
      // Historique : correction d'une opération (tous les champs) et annulation
      await p.click('[data-o="h"]'); await p.selectOption('#hm', 'tout'); await p.click('[data-h="a1"]');
      await p.waitForSelector('[data-op="modifier"]');
      await p.fill('[data-of="a1"][data-k="prix"]', '2,205'); await p.click('[data-op="modifier"]'); await p.waitForSelector('text=Écris le motif');
      await p.fill('[data-of="a1"][data-k="station"]', 'Total Lac'); await p.fill('[data-om="a1"]', 'relu');
      await p.click('[data-op="modifier"]'); await p.waitForSelector('text=Opération corrigée');
      const mo = appels.find((a) => a[0] === 'adminModifierOperation')[1];
      assert.equal(mo[0], 'a1'); assert.equal(mo[1].station, 'Total Lac'); assert.equal(mo[2], 'relu');
      await p.fill('[data-om="a1"]', 'doublon'); await p.click('[data-op="annuler"]'); await p.waitForSelector('text=Opération annulée');
      assert.deepEqual(appels.find((a) => a[0] === 'adminAnnulerOperation')[1], ['a1', 'doublon']);
      assert.deepEqual(appels.find((a) => a[0] === 'adminDocument')[1], ['d1', 'refuser', 'Photo floue']);
      await p.click('[data-o="t"]'); await p.waitForSelector('text=82 / 100');
      assert.equal(await p.isVisible('text=CA HT'), false, 'plus de CA Odoo');
      await p.click('#pdf'); await p.waitForSelector('text=Recap.pdf');
      assert.match(appels.find((a) => a[0] === 'adminPdf')[1][1], /Tableau de bord du parc/);
      assert.ok(await p.isVisible('th:has-text("Dernier solde lu")'));
      await p.selectOption('#rv', '3'); await p.waitForSelector('text=Récap Iveco Daily 35C15'); await p.waitForSelector('th:has-text("Prix/L")');
      await p.selectOption('#rv', '');
      await p.click('[data-o="r"]'); await p.waitForSelector('text=Recharge retenue');
      assert.equal(await p.isVisible('text=Recharger quand même'), false); assert.ok(await p.isVisible('text=est clôturé'), 'le 5 décembre, novembre est clôturé');
      await p.fill('[data-m="5"]', '150'); await p.press('[data-m="5"]', 'Tab'); await p.waitForSelector('text=424 DT');
      await p.click('#dr'); await p.waitForSelector('text=DR-2026-12.pdf');
      const dr = appels.find((a) => a[0] === 'adminDemandeRecharge');
      assert.deepEqual(dr[1][0].map((l) => [l.vehicule_id, l.montant]), [['3', 274], ['5', 150]]);
      await p.screenshot({ path: path.join(__dirname, 'admin-recharges.png'), fullPage: true });
      await p.click('[data-o="v"]'); await p.fill('[data-k="reservoir"]', '95'); await p.fill('[data-k="vid_compteur"]', '110500'); await p.click('#save');
      await p.waitForSelector('text=Véhicule enregistré');
      assert.equal(appels.find((a) => a[0] === 'adminEnregistrerVehicule')[1][0].reservoir, '95');
      assert.equal(appels.find((a) => a[0] === 'adminEnregistrerVehicule')[1][0].vid_compteur, '110500');
      assert.equal(await p.isVisible('[data-k="vid_prochaine"]'), false);
      await p.fill('#vc', '116500'); await p.fill('#vd', '2026-12-04'); await p.click('#vok'); await p.waitForSelector('text=Vidange enregistrée');
      assert.deepEqual(appels.find((a) => a[0] === 'adminVidange')[1], ['3', 116500, '2026-12-04']);
      await p.waitForSelector('text=Visite technique'); await p.click('[data-dv="d1"]'); await p.waitForSelector('.vu img'); await p.click('.vu button');
      await p.setInputFiles('[data-df="vignette"]', { name: 'v.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
      await p.waitForSelector('text=Renseigne d\'abord la date');
      await p.fill('[data-k="doc_vignette"]', '2027-12-31');
      await p.setInputFiles('[data-df="vignette"]', { name: 'v2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF2') });
      await p.waitForSelector('text=Vignette enregistré');
      const ev = appels.find((a) => a[0] === 'adminEnvoyerDocument')[1];
      assert.deepEqual([ev[0], ev[1], ev[2], ev[4]], ['vignette', '3', '2027-12-31', 'application/pdf']);
    }
    await p.close();
  }
  } finally { await b.close(); }
  assert.deepEqual(erreurs, []);
});
