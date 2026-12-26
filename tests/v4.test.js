// Version 4 : chiffres impossibles, modification / annulation par le chauffeur, rejet qui défait les calculs, IA de secours.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const google = require('./google-simule.js');
const L = require('../apps-script/Logique.gs');
const photo = Buffer.from('jpeg').toString('base64');

function parc(auj = '2026-12-05') {
  const g = google(auj);
  g.installer();
  g.utilisateur = 'fares@ejem.tn';
  const id = g.adminEnregistrerVehicule({ nom: 'Doblo', immat: '1 TU 1', type: 'camion', annee_modele: '2020', reservoir: '60', objectif: '7',
    carte: '0107', solde_desire: '500', vid_intervalle: '10000', compteur: '115000' });
  g.adminEnregistrerChauffeur({ email: 'riadh@ejem.tn', prenom: 'Riadh', nom: 'S', vehicule_id: id }, '');
  g.adminPin('riadh@ejem.tn', '1234');
  const c = g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '1234' });
  const val = (v) => Object.assign({ date: auj, litres: 40, prix: 2.205, montant: 88.2, carte: '0107' }, v);
  const plein = (v, x) => g.appel(Object.assign({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo, valeurs: val(v) }, x));
  const veh = () => g.trouver_('Vehicules', 'id', String(id));
  const op = (i) => g.lire_onglet_('Pleins')[i];
  return { g, c, id, plein, val, veh, op };
}

test('plages : virgule oubliée refusée avec la correction proposée', () => {
  const pb = L.plages({ type: 'Carburant', litres: 55.33, prix: 2205, montant: 122003, compteur: 1, solde_lu: 28759 }, { reservoir: 60 }, {});
  const de = (c) => pb.find((e) => e.champ === c);
  assert.equal(de('prix').propose, 2.205); assert.equal(de('montant').propose, 122.003); assert.equal(de('solde').propose, 28.759);
  assert.match(de('prix').texte, /Voulais-tu dire 2,205/);
  assert.equal(L.plages({ type: 'Vidange', montant: 117099, compteur: 1, solde_lu: '' }, {}, {})[0].propose, 117.099);
  assert.deepEqual(L.plages({ type: 'Carburant', litres: 40, prix: 2.205, montant: 88.2, compteur: 1, solde_lu: '' }, { reservoir: 60 }, {}), []);
  // Compteur hors bornes
  assert.match(L.plages({ type: 'Autre', montant: 10, compteur: 99, solde_lu: '' }, {}, { compteurMin: 100 })[0].texte, /inférieur/);
  assert.match(L.plages({ type: 'Autre', montant: 10, compteur: 5000, solde_lu: '' }, { unite: 'km' }, { compteurMax: 3000 })[0].texte, /trop haut/);
});

test('conso glissante sur au moins 500 km : un petit plein ne crée plus de fausse alerte', () => {
  const precs = [{ compteur: 1000, litres: 40 }, { compteur: 400, litres: 40 }];
  assert.equal(L.consoGlissante({ compteur: 1100, litres: 15.87 }, precs, 'km').toFixed(2), '7.98');
  assert.equal(L.consoGlissante({ compteur: 1600, litres: 36 }, precs, 'km').toFixed(1), '6.0');
  assert.equal(L.consoGlissante({ compteur: 1100, litres: 10 }, [], 'km'), null);
  assert.deepEqual(L.controles({ type: 'Carburant', date: '2026-12-05', litres: 15.87, prix: 2.205, montant: 34.993, compteur: 1100 }, { objectif: 7, compteur: 400 }, precs, '2026-12-05'), []);
});

test('serveur : saisie impossible refusée, contrôle avant envoi', () => {
  const { g, c, plein, val } = parc();
  const e = plein({ prix: 2205, montant: 88200, compteur: 115400 });
  assert.match(e.erreur, /Prix au litre 2205 DT impossible/);
  assert.equal(g.lire_onglet_('Pleins').length, 0);
  const k = g.appel({ action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: val({ prix: '2205', compteur: 115400 }) });
  assert.equal(k.problemes[0].propose, 2.205); assert.equal(k.doublon, null);
});

test('chauffeur : modifier son ticket refait les calculs et repasse « À vérifier »', () => {
  const { g, c, plein, val, veh, op } = parc();
  assert.equal(plein({ compteur: 115400, solde: 400 }).statut, 'Validé');
  assert.equal(veh().compteur, '115400'); assert.equal(veh().solde, '400');
  g.mails.length = 0;
  const m = g.appel({ action: 'modifier', jeton: c.jeton, id: op(0).id, type: 'Carburant', valeurs: val({ compteur: 115450, solde: 410 }) });
  assert.equal(m.ok, true, m.erreur); assert.equal(m.statut, 'À vérifier');
  assert.equal(veh().compteur, '115450'); assert.equal(veh().solde, '410');
  const h = JSON.parse(op(0).historique);
  assert.equal(h[0].avant.compteur, '115400'); assert.equal(h[0].apres.compteur, '115450');
  assert.match(g.mails[0].subject, /Modification/); assert.match(g.mails[0].htmlBody, /115400 → 115450/);
  // L'opération modifiée n'est plus validée seule
  g.appel({ action: 'historique', jeton: c.jeton });
  assert.equal(op(0).statut, 'À vérifier');
});

test('chauffeur : annuler son ticket le sort des calculs ; le compteur et le solde reviennent', () => {
  const { g, c, plein, veh, op } = parc();
  plein({ compteur: 115400, solde: 400 });
  plein({ compteur: 115900, solde: 312 });
  assert.equal(veh().compteur, '115900');
  const a = g.appel({ action: 'annuler', jeton: c.jeton, id: op(1).id });
  assert.equal(a.ok, true, a.erreur);
  assert.equal(op(1).statut, 'Annulé'); assert.equal(veh().compteur, '115400'); assert.equal(veh().solde, '400');
  const h = g.appel({ action: 'historique', jeton: c.jeton });
  assert.equal(h.resume[0].pleins, 1); assert.equal(h.operations.find((o) => o.id === op(1).id).modifiable, false);
  assert.match(g.appel({ action: 'annuler', jeton: c.jeton, id: op(1).id }).erreur, /déjà annulée/);
  assert.match(g.appel({ action: 'annuler', jeton: c.jeton, id: 'inconnu' }).erreur, /introuvable/);
});

test('mois verrouillé : plus de modification par le chauffeur', () => {
  const { g, c, plein, op } = parc('2026-11-30');
  plein({ compteur: 115400 });
  g.aujourdhui_ = () => '2026-12-02';
  assert.match(g.appel({ action: 'annuler', jeton: c.jeton, id: op(0).id }).erreur, /verrouillé/);
});

test('doublon : refusé, puis remplacé sur demande (sans fausse alerte de compteur)', () => {
  const { g, plein, op } = parc();
  plein({ compteur: 115400 });
  assert.equal(plein({ compteur: 115400 }).erreur, 'DOUBLON');
  const r = plein({ compteur: 115400, montant: 88.2 }, { remplace: op(0).id });
  assert.equal(r.statut, 'Validé', JSON.stringify(r));
  assert.equal(op(0).statut, 'Annulé'); assert.equal(g.lire_onglet_('Pleins').length, 2);
});

test('admin : rejet qui défait les effets et recalcule les alertes suivantes ; correction de tous les champs ; annulation', () => {
  const { g, plein, veh, op } = parc();
  plein({ compteur: 115400 });
  plein({ compteur: 115450, litres: 40, montant: 88.2 });   // 40 L pour 50 km : conso anormale (plein mal saisi)
  plein({ compteur: 116000, litres: 38, prix: 2.205, montant: 83.79 });
  assert.equal(op(1).statut, 'À vérifier');
  g.adminDecision(op(1).id, 'rejeter', {}, 'Compteur faux');
  assert.equal(op(1).statut, 'Rejeté'); assert.equal(op(1).effets, '');
  assert.equal(veh().compteur, '116000');
  // Correction admin : tous les champs, plages refaites
  assert.throws(() => g.adminModifierOperation(op(2).id, { prix: '2205' }, 'test'), /impossible/);
  assert.throws(() => g.adminModifierOperation(op(2).id, { compteur: '116100' }, ''), /Motif/);
  g.adminModifierOperation(op(2).id, { compteur: '116100', station: 'Total Lac' }, 'relu sur la photo');
  assert.equal(op(2).statut, 'Validé'); assert.equal(op(2).station, 'Total Lac'); assert.equal(veh().compteur, '116100');
  g.adminAnnulerOperation(op(2).id, 'doublon papier');
  assert.equal(op(2).statut, 'Annulé'); assert.equal(veh().compteur, '115400');
  assert.throws(() => g.adminAnnulerOperation(op(2).id, 'x'), /déjà annulée/);
});

test('corriger un ancien plein ne ramène pas le solde de la carte en arrière (Jumper, 26/12/2026)', () => {
  const { g, plein, veh, op } = parc();
  plein({ compteur: 115400, solde: 631 });
  plein({ compteur: 115800, solde: 449, montant: 120 });
  assert.equal(veh().solde, '449');
  g.adminModifierOperation(op(0).id, { compteur: '115429' }, 'relu sur la photo');
  assert.equal(op(0).compteur, '115429'); assert.equal(veh().solde, '449'); assert.equal(veh().compteur, '115800');
  // Le dernier ticket, lui, met toujours le solde à jour.
  g.adminModifierOperation(op(1).id, { solde_lu: '450' }, 'relu sur la photo');
  assert.equal(veh().solde, '450');
  // Une fois le dernier ticket annulé, le solde de l'ancien revient.
  g.adminAnnulerOperation(op(1).id, 'doublon');
  assert.equal(veh().solde, '631');
});

test('lecture IA : Gemini saturé (503) → Mistral tout de suite (plus de 2e essai depuis le 24/12/2026)', () => {
  const { g, c } = parc();
  g.props.GEMINI_KEY = 'g'; g.props.MISTRAL_KEY = 'm';
  const urls = [];
  g.reseau = (u) => {
    urls.push(u);
    if (u.includes('googleapis')) return { getResponseCode: () => 503, getContentText: () => 'overloaded' };
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ choices: [{ message: { content: JSON.stringify({ montant: 88.2, litres: 40 }) } }] }) };
  };
  const r = g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo });
  assert.equal(r.lu.montant, 88.2);
  assert.equal(urls.filter((u) => u.includes('googleapis')).length, 1); assert.ok(urls.some((u) => u.includes('mistral')));
  assert.ok(g.lire_onglet_('Journal').some((j) => j.action === 'lu par Mistral'));
});

test('sessions : un nouveau PIN ferme les sessions ; les sessions expirées sont effacées', () => {
  const { g, c } = parc();
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).ok, true);
  g.adminPin('riadh@ejem.tn', '5678');
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).erreur, 'SESSION');
  const c2 = g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '5678' });
  g.nettoyerSessions_();
  const s = g.lire_onglet_('Sessions').filter((x) => x.jeton); // Sheets n'inclut pas les lignes vidées en fin d'onglet
  assert.equal(s.length, 1); assert.equal(s[0].jeton, c2.jeton);
});

test('Admin.html : pas de « /* » ni « // » dans un gabarit (HtmlService coupe la page)', () => {
  const h = fs.readFileSync(__dirname + '/../apps-script/Admin.html', 'utf8');
  const js = h.slice(h.indexOf('<script>') + 8, h.lastIndexOf('</script>')).split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
  const gabarits = js.split('`').filter((_, i) => i % 2);
  gabarits.forEach((t) => { assert.ok(!t.includes('/*') && !t.includes('//'), t.slice(0, 80)); });
});

test('conso du mois : petit plein juste avant le mois et trou de saisie (cas du Doblo, déc. 2026)', () => {
  const D = [['2026-04', '2026-04-01', 216308, 55.11], ['2026-10', '2026-10-28', 224859, 13.61], ['2026-11', '2026-11-06', 225132, 56.69],
    ['2026-11', '2026-11-28', 226102, 15.87], ['2026-12', '2026-12-07', 226500, 55.33]].map(([mois, date, compteur, litres]) => ({ mois, date, compteur, litres }));
  assert.equal(L.consoPeriode(D, ['2026-12'], 'km'), 7.8);   // sur 1 641 km (et non 13,9 = 55,33 L / 398 km)
  assert.equal(L.consoPeriode(D, ['2026-10'], 'km'), null);  // 7 mois sans saisie avant : pas de conso (et non 0,2)
  assert.equal(L.consoPeriode(D, ['2026-11'], 'km'), 5.8);
  assert.equal(L.consoPeriode(D, ['2026-09'], 'km'), null);
  const s = L.score(L.consoPeriode(D, ['2026-11'], 'km'), 6, 0, 122, 150, 0);
  assert.equal(s, 100);
});

test('conso du mois sur 1 500 km : plein partiel carte vide (cas du Ducato, déc. 2026)', () => {
  const D = [['2026-11', '2026-11-14', 224158, 45.35], ['2026-11', '2026-11-26', 224942, 10.88], ['2026-11', '2026-11-30', 225209, 45.35],
    ['2026-12', '2026-12-07', 225688, 68.05]].map(([mois, date, compteur, litres]) => ({ mois, date, compteur, litres }));
  assert.equal(L.consoPeriode(D, ['2026-12'], 'km'), 8.1);   // et non 15,2 (113,4 L / 746 km)
});
