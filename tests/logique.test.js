// Tests des règles de calcul : node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const L = require('../apps-script/Logique.gs');

const iveco = { reservoir: 90, objectif: 14.5, carte: '791351009788000602', compteur: 115649, unite: 'km' };
const plein = (x) => Object.assign({ type: 'Carburant', date: '2026-12-04', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', compteur: 116119 }, x);

test('verrouillage le 2 du mois suivant, ou plus tôt si clôturé', () => {
  assert.equal(L.moisVerrouille('2026-11', '2026-12-01', []), false);
  assert.equal(L.moisVerrouille('2026-11', '2026-12-02', []), true);
  assert.equal(L.moisVerrouille('2026-12', '2027-01-02', []), true);
  assert.equal(L.moisVerrouille('2026-12', '2026-12-05', ['2026-12']), true);
});

test('plein normal : aucune alerte', () => {
  assert.deepEqual(L.controles(plein(), iveco, { compteur: 115649 }, '2026-12-05'), []);
});

test('montant corrigé qui ne colle plus au ticket', () => {
  const a = L.controles(plein({ montant: 124.946 }), iveco, { compteur: 115649 }, '2026-12-05');
  assert.equal(a.length, 1); assert.match(a[0], /Montant incohérent/);
});

test('carte contrôlée par les soldes (cas Iveco 30/11 → 03/12 : 160 DT sortis sans ticket)', () => {
  const precs = [{ compteur: 115234, montant: 62, solde_lu: 1498.016 }];
  assert.match(L.controles(plein({ compteur: 116119, litres: 50.79, montant: 112, solde_lu: 1226.016 }), iveco, precs, '2026-12-05')[0], /plus bas que prévu de 160\.000 DT/);
  assert.ok(!L.controles(plein({ compteur: 116119, litres: 50.79, montant: 112, solde_lu: 1386.016 }), iveco, precs, '2026-12-05').some((a) => /Solde/.test(a)));
  assert.ok(!L.controles(plein({ compteur: 116119, litres: 50.79, montant: 112, solde_lu: 1900 }), iveco, precs, '2026-12-05').some((a) => /Solde/.test(a))); // recharge
  // plein intermédiaire sans solde lu : son montant est déduit
  const p2 = [{ compteur: 115752, montant: 160, solde_lu: '' }, { compteur: 115234, montant: 62, solde_lu: 1498.016 }];
  assert.ok(!L.controles(plein({ compteur: 116119, litres: 50.79, montant: 112, solde_lu: 1226.016 }), iveco, p2, '2026-12-05').some((a) => /Solde/.test(a)));
});

test('compteur qui recule, réservoir dépassé', () => {
  assert.match(L.controles(plein({ compteur: 115000 }), iveco, { compteur: 115649 }, '2026-12-05')[0], /Compteur/);
  assert.ok(L.controles(plein({ litres: 100, montant: 220.5 }), iveco, { compteur: 115649 }, '2026-12-05').some(a => /réservoir/.test(a)));
});

test('consommation anormale ou très basse', () => {
  // 61,2 L pour 300 km = 20,4 L/100 > 14,5 × 1,3
  assert.match(L.controles(plein({ compteur: 115949 }), iveco, { compteur: 115649 }, '2026-12-05')[0], /anormale/);
  // 61,2 L pour 1 200 km = 5,1 L/100 < 14,5 × 0,5
  assert.match(L.controles(plein({ compteur: 116849 }), iveco, { compteur: 115649 }, '2026-12-05')[0], /très basse/);
});

test('dates suspectes', () => {
  assert.match(L.controles(plein({ date: '2026-11-22' }), iveco, { compteur: 115649 }, '2026-12-05')[0], /7 jours/);
  assert.match(L.controles(plein({ date: '2026-12-09' }), iveco, { compteur: 115649 }, '2026-12-05')[0], /futur/);
});

test('premier plein et autres achats : pas de calcul de conso', () => {
  assert.deepEqual(L.controles(plein(), iveco, null, '2026-12-05'), []);
  assert.deepEqual(L.controles({ type: 'Vidange', date: '2026-12-04', montant: 180, compteur: 116119 }, iveco, null, '2026-12-05'), []);
});

test('chariot en heures', () => {
  const chariot = { reservoir: 60, objectif: 3, carte: '0503', compteur: 977, unite: 'h' };
  assert.deepEqual(L.controles(plein({ litres: 30, montant: 66.15, carte: '0503', compteur: 987 }), chariot, { compteur: 977 }, '2026-12-05'), []);
  assert.match(L.controles(plein({ litres: 50, montant: 110.25, carte: '0503', compteur: 987 }), chariot, { compteur: 977 }, '2026-12-05')[0], /L\/h/);
});

test('vidange : ok, à prévoir, dépassée', () => {
  assert.equal(L.etatVidange({ vid_compteur: 106919, vid_intervalle: 10000, compteur: 116119, unite: 'km' }).etat, 'warn');
  assert.equal(L.etatVidange({ vid_compteur: 214458, vid_intervalle: 10000, compteur: 224758, unite: 'km' }).etat, 'bad');
  assert.equal(L.etatVidange({ vid_compteur: 800, vid_intervalle: 250, compteur: 977, unite: 'h' }).etat, 'ok');
});

test('document : manquant, à jour, à renouveler, à valider ; validé = non modifiable sauf à 30 jours', () => {
  assert.deepEqual(L.etatDocument('', false, '2026-12-06'), { etat: 'manquant', jours: null, modifiable: true });
  assert.deepEqual(L.etatDocument('2027-03-15', false, '2026-12-06'), { etat: 'ok', jours: 99, modifiable: false });
  assert.equal(L.etatDocument('2026-12-31', false, '2026-12-06').etat, 'bientot');
  assert.equal(L.etatDocument('2026-12-01', false, '2026-12-06').etat, 'echu');
  assert.deepEqual(L.etatDocument('2027-03-15', true, '2026-12-06'), { etat: 'avalider', jours: 99, modifiable: true });
});

test('score sur 100 avec la pondération 50/25/15/10', () => {
  assert.equal(L.score(12.4, 14.5, 0, 412, 1500, 0), 100);
  assert.equal(L.score(14.5 * 1.15, 14.5, 1, 300, 250, 1), Math.round(25 + 17 + 12.5 + 5));
  assert.equal(L.score(null, 14.5, 0, 0, 0, 0), 100);
});

test('recharge proposée et âge', () => {
  assert.equal(L.rechargeProposee(1500, 1226.016), 274);
  assert.equal(L.rechargeProposee(150, 150.762), 0);
  assert.equal(L.ageVehicule('2017', '2026-12-05'), 9);
});
