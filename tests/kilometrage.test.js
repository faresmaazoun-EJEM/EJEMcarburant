// Kilométrage vers Odoo chaque dimanche : ce qui part, ce qui est bloqué, corrections, pannes et e-mails. Le relais est simulé ; ses propres contrôles sont testés dans le dépôt de la trésorerie.
const test = require('node:test'), assert = require('node:assert');
const google = require('./google-simule.js');
const DIM = '2026-12-20', LUN = '2026-12-21', DIM2 = '2026-12-27';

function parc(mode = 'Envoi') {
  const g = google(DIM); g.installer(); g.utilisateur = 'admin@ejem.tn';
  const id = g.adminEnregistrerVehicule({ nom: 'Camion A', immat: '1 TU 1', type: 'camion', annee_modele: '2023', reservoir: '90', objectif: '14', odoo_id: '3', compteur: '1000' });
  g.adminEnregistrerVehicule({ nom: 'Chariot', immat: 'ES 1', type: 'chariot', annee_modele: '2022', objectif: '3', odoo_id: '5', compteur: '900' });
  g.adminParametres({ km_mode: mode, km_email: 'alerte@exemple.tn' }); g.props.KM_SECRET = 's'.repeat(72);
  const odoo = { 1: { v: 3, km: 98000 } }, recus = []; let n = 100, panne = '';
  g.reseau = (u, o) => {
    const q = JSON.parse(o.payload); recus.push(q);
    const rep = q.lier ? { ok: true } : panne ? { ok: false, error: panne } : { ok: true, essai: q.essai, releves: q.releves.map((r) => {
      if (q.essai) return { ok: true, id: null };
      const k = r.id || ++n; odoo[k] = { v: r.vehicule, km: r.km, date: r.date }; return { ok: true, id: k };
    }), odometres: Object.fromEntries(q.vehicules.map((v) => [v, Math.max(0, ...Object.values(odoo).filter((x) => x.v === v).map((x) => x.km))])) };
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify(rep) };
  };
  let t = 0;
  const plein = (pid, date, km, x) => g.ajouter_('Pleins', { id: pid, envoye_le: date + 'T08:00:0' + (t++ % 10) + 'Z', date, mois: date.slice(0, 7), vehicule_id: id, type: 'Carburant', litres: 40, prix: 2, montant: 80, compteur: km, statut: 'Validé', ...x });
  const jour = (d) => { g.ajouterCode(`aujourdhui_ = function () { return '${d}'; }`); g.mails.length = 0; recus.length = 0; g.alertesQuotidiennes(); return g.mails.filter((m) => /ilométrage/.test(m.subject)); };
  const op = (pid) => g.trouver_('Pleins', 'id', pid), maj = (pid, c) => g.majLigne_('Pleins', 'id', pid, c);
  return { g, id, odoo, recus, plein, jour, op, maj, panne: (p) => { panne = p; }, partis: () => recus.flatMap((q) => q.releves.map((r) => [r.date, r.km, r.id])) };
}
/** Véhicule relié : a1 (100 000 km) déjà envoyé par le rattrapage sous le numéro 101. */
function relie() {
  const p = parc(); p.plein('a0', '2026-12-01', 99500); p.plein('a1', '2026-12-10', 100000);
  p.g.adminKmRattrapage(p.id, 100000); return p;
}

test('premier envoi : le dernier km seulement, confirmé par l\'admin ; l\'historique ne part jamais', () => {
  const p = parc(); p.plein('a0', '2026-12-01', 99500); p.plein('a1', '2026-12-10', 100000);
  let m = p.jour(DIM); assert.deepEqual(p.partis(), []); assert.match(m[0].htmlBody, /pas encore relié/); assert.equal(m[0].to, 'alerte@exemple.tn');
  assert.throws(() => p.g.adminKmRattrapage(p.id, 99999), /a changé/);
  p.recus.length = 0; const t = p.g.adminKmRattrapage(p.id, 100000);
  assert.deepEqual(p.partis(), [['2026-12-10', 100000, 0]]); assert.equal(p.recus[0].releves[0].rattrapage, true);
  assert.equal(p.op('a1').envoye_odoo, 'km:101:100000:2026-12-10'); assert.equal(t.vehicules[0].odoo, 100000);
  assert.throws(() => p.g.adminKmRattrapage(p.id, 100000), /déjà dans Odoo/);
  assert.equal(p.jour(DIM2).length, 0); assert.deepEqual(p.partis(), []);
  p.g.utilisateur = 'x@gmail.com'; assert.throws(() => p.g.adminKmRattrapage(p.id, 100000), /réservé/); assert.throws(() => p.g.adminKmSynchro(), /réservé/);
});
test('dimanche : tous les pleins validés de la semaine partent une seule fois, dans l\'ordre ; jamais le chariot, jamais un autre jour', () => {
  const p = relie(); p.plein('a3', '2026-12-18', 101800); p.plein('a2', '2026-12-14', 100900); p.plein('a4', '2026-12-19', 102000, { statut: 'À vérifier' });
  const m = p.jour(DIM); assert.deepEqual(p.partis(), [['2026-12-14', 100900, 0], ['2026-12-18', 101800, 0]]); assert.deepEqual(JSON.parse(JSON.stringify(p.recus[0].vehicules)), [3]);
  assert.equal(m.length, 0, 'aucun e-mail quand tout va bien');
  p.maj('a4', { statut: 'Validé' });
  for (const d of [LUN, '2026-12-26']) { p.jour(d); assert.equal(p.recus.length, 0); }
  p.jour(DIM2); assert.deepEqual(p.partis(), [['2026-12-19', 102000, 0]]);
});
test('km plus bas ou plus de 2 000 km : bloqué et signalé, les bons partent', () => {
  const p = relie(); p.plein('b1', '2026-12-14', 95000); p.plein('b2', '2026-12-15', 109000); p.plein('b3', '2026-12-16', 100700);
  const m = p.jour(DIM); assert.deepEqual(p.partis(), [['2026-12-16', 100700, 0]]);
  assert.equal(m.length, 1); assert.match(m[0].htmlBody, /95000 km, plus bas/); assert.match(m[0].htmlBody, /109000 km, 9000 km de plus/);
});
test('véhicule bloqué à raison : « Envoyer ce km » le débloque et la suite repart', () => {
  const p = relie(); p.plein('b1', '2026-12-14', 103000); p.jour(DIM); assert.deepEqual(p.partis(), []);
  p.g.adminKmRattrapage(p.id, 103000); p.plein('b2', '2026-12-22', 103500);
  assert.equal(p.jour(DIM2).length, 0); assert.deepEqual(p.partis(), [['2026-12-22', 103500, 0]]);
});
test('ticket modifié : même relevé corrigé ; annulé : le relevé reprend le km précédent, une seule fois', () => {
  const p = relie(); p.plein('c1', '2026-12-14', 100900); p.plein('c2', '2026-12-16', 101500); p.jour(DIM);
  p.maj('c1', { compteur: 100600 }); p.maj('c2', { statut: 'Annulé' });
  assert.equal(p.jour(DIM2).length, 0); assert.deepEqual(p.partis(), [['2026-12-14', 100600, 102], ['2026-12-16', 100600, 103]]);
  p.jour('2027-01-03'); assert.deepEqual(p.partis(), []);
  p.maj('c1', { compteur: 100700 }); p.jour('2027-01-10'); assert.equal(p.odoo[103].km, 100700, 'le relevé annulé suit');
});
test('ticket envoyé puis repassé « À vérifier » : Odoo ne bouge pas avant la décision', () => {
  const p = relie(); p.maj('a1', { statut: 'À vérifier', compteur: 99000 }); p.jour(DIM); assert.deepEqual(p.partis(), []);
});
test('premier envoi annulé : son relevé reprend le dernier km valide d\'avant', () => {
  const p = relie(); p.maj('a1', { statut: 'Annulé' }); p.jour(DIM); assert.deepEqual(p.partis(), [['2026-12-10', 99500, 101]]);
});
test('ticket en retard plus haut que le suivant déjà envoyé : signalé ; même km le même jour : pas de doublon', () => {
  const p = relie(); p.plein('d1', '2026-12-16', 100900); p.plein('d2', '2026-12-16', 100900, { type: 'Vidange' }); p.jour(DIM); assert.equal(p.partis().length, 1);
  p.plein('d3', '2026-12-14', 101200, { envoye_le: '2026-12-22T08:00:00Z' });
  const m = p.jour(DIM2); assert.deepEqual(p.partis(), []); assert.match(m[0].htmlBody, /plus haut que le relevé suivant/);
});
test('panne : un e-mail à l\'adresse choisie, nouvel essai chaque matin, e-mail au rétablissement, rien de perdu', () => {
  const p = relie(); p.plein('e1', '2026-12-18', 100900); p.panne('Connexion Odoo refusée');
  let m = p.jour(DIM); assert.equal(m.length, 1); assert.equal(m[0].to, 'alerte@exemple.tn'); assert.match(m[0].subject, /ÉCHEC/); assert.match(m[0].htmlBody, /Connexion Odoo refusée/);
  assert.equal(p.jour(LUN).length, 0, 'pas de 2e e-mail la même semaine'); assert.equal(p.recus.length, 1, 'mais un nouvel essai');
  assert.match(p.jour(DIM2)[0].subject, /ÉCHEC/, 'nouvel e-mail le dimanche suivant'); assert.match(p.g.adminDonnees().km.erreur, /refusée/);
  p.panne(''); m = p.jour('2026-12-28'); assert.match(m[0].subject, /rétablie/); assert.deepEqual(p.partis(), [['2026-12-18', 100900, 0]]); assert.equal(p.g.adminDonnees().km.erreur, '');
  p.jour('2026-12-29'); assert.equal(p.recus.length, 0);
});
test('réseau coupé ou secret absent : même alerte, et le reste des tâches du matin continue', () => {
  const p = relie(); p.g.reseau = () => { throw new Error('Address unavailable'); }; assert.match(p.jour(DIM)[0].htmlBody, /Address unavailable/);
  const q = relie(); q.g.props.KM_SECRET = ''; assert.match(q.jour(DIM)[0].htmlBody, /pas encore reliée/);
});
test('dimanche manqué par Google : rattrapé le lendemain', () => { const p = relie(); p.plein('f1', '2026-12-18', 100900); p.jour(LUN); assert.equal(p.partis().length, 1); });
test('relais pas encore autorisé à écrire : échec clair, rien n\'est noté comme envoyé', () => {
  const p = relie(); p.plein('g1', '2026-12-18', 100900); const vrai = p.g.reseau;
  p.g.reseau = (u, o) => { const q = JSON.parse(o.payload); q.essai = true; return vrai(u, { payload: JSON.stringify(q) }); };
  assert.match(p.jour(DIM)[0].htmlBody, /pas encore autorisé/); assert.equal(p.op('g1').envoye_odoo, '');
});
test('mode essai : demande un essai, ne note rien, refuse le premier envoi ; arrêt et non relié : silence', () => {
  const p = parc('Essai'); p.plein('a1', '2026-12-10', 100000);
  assert.throws(() => p.g.adminKmRattrapage(p.id, 100000), /Mode Essai/); assert.equal(p.jour(DIM).length, 0); assert.equal(p.recus[0].essai, true); assert.equal(p.op('a1').envoye_odoo, '');
  assert.equal(p.g.adminDonnees().km.vehicules[0].odoo, 98000);
  const a = relie(); a.g.adminParametres({ km_mode: 'Arrêt' }); a.jour(DIM); assert.equal(a.recus.length, 0); assert.throws(() => a.g.adminKmSynchro(), /arrêt/);
  const n = parc('Essai'); n.g.props.KM_SECRET = ''; assert.equal(n.jour(DIM).length, 0);
});
test('bouton « Synchroniser avec Odoo » : envoie tout de suite, et dimanche ne renvoie rien ; en panne, l\'admin voit la cause', () => {
  const p = relie(); p.plein('h1', '2026-12-18', 100900); p.recus.length = 0;
  const t = p.g.adminKmSynchro(); assert.equal(t.nb, 1); assert.equal(t.vehicules[0].odoo, 100900); assert.deepEqual(p.partis(), [['2026-12-18', 100900, 0]]);
  p.jour(DIM); assert.deepEqual(p.partis(), []);
  p.panne('Connexion Odoo refusée'); assert.throws(() => p.g.adminKmSynchro(), /Connexion Odoo refusée/);
});
test('Odoo resté plus haut que l\'appli : signalé', () => { const p = relie(); p.odoo[9] = { v: 3, km: 150000 }; assert.match(p.jour(DIM)[0].htmlBody, /Odoo affiche 150000/); });
test('liaison : le secret est créé et remis au relais, jamais montré à l\'admin ; clôture : comparaison appli et Odoo', () => {
  const p = parc(); p.g.props.KM_SECRET = ''; p.g.lierKilometrage(); assert.equal(p.recus[0].lier, p.g.props.KM_SECRET); assert.match(p.g.props.KM_SECRET, /^[a-f0-9-]{72}$/);
  assert.equal(JSON.stringify(p.g.adminDonnees()).includes(p.g.props.KM_SECRET), false); assert.match(p.g.kmCloture_(''), /Camion A<\/td>/); assert.doesNotMatch(p.g.kmCloture_(''), /Chariot/);
});
