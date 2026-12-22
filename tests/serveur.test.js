// Parcours complet du serveur avec des services Google simulés en mémoire : node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');

function preparer(g) {
  g.installer();
  g.ajouter_('Vehicules', { id: '3', nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', unite: 'km', carburant: 'Diesel', annee_modele: '2023',
    compteur: '115649', reservoir: '90', objectif: '14.5', carte: '791351009788000602', solde_desire: '1500', solde: '1226.016', solde_date: '2026-12-05',
    vid_intervalle: '10000', vid_compteur: '106200', vid_date: '2026-06-14', doc_assurance: '2026-12-28', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'Zouaoui', vehicule_id: '3', statut: 'Actif' });
  g.definirPin('Nidhal@ejem.tn', '1234');
}
const photo = Buffer.from('jpeg').toString('base64');

test('connexion, lecture IA, plein validé automatiquement, e-mail, historique', () => {
  const g = google('2026-12-05'); preparer(g);
  g.props.GEMINI_KEY = 'cle-test';
  const c = g.appel({ action: 'connexion', email: ' NIDHAL@ejem.tn', pin: '1234' });
  assert.equal(c.ok, true, c.erreur);
  assert.equal(c.vehicule.age, 3); assert.equal(c.vehicule.carte, '0602'); assert.equal(c.vidange.etat, 'warn');
  g.majLigne_('Chauffeurs', 'email', 'nidhal@ejem.tn', { pin: '' });
  g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  assert.equal(g.trouver_('Chauffeurs', 'email', 'nidhal@ejem.tn').pin, '1234', 'PIN gardé pour l\'admin');
  assert.equal(JSON.stringify(c).includes('1234'), false, 'le PIN ne repart jamais vers la page chauffeur');

  const lu = g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo });
  assert.equal(lu.lu.montant, 134.946);

  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: lu.lu, ia: lu.lu, ticket: photo, compteurPhoto: photo });
  assert.equal(e.ok, true, e.erreur);
  assert.equal(e.statut, 'Validé');
  assert.equal(g.mails.length, 1);
  assert.equal(g.mails[0].to, 'vehicule@ejem.tn'); assert.equal(g.mails[0].cc, 'nidhal@ejem.tn');

  const v = g.trouver_('Vehicules', 'id', '3');
  assert.equal(v.compteur, '116119'); assert.equal(v.solde, '1091.07');

  const h = g.appel({ action: 'historique', jeton: c.jeton });
  assert.equal(h.resume.length, 12); assert.equal(h.resume[0].pleins, 1); assert.equal(h.operations.length, 1);
});

test('correction manuelle incohérente : à vérifier, et e-mail marqué', () => {
  const g = google('2026-12-05'); preparer(g);
  const c = g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  const ia = { date: '2026-12-04', litres: 61.2, prix: 2.205, montant: 134.946, carte: '0602', compteur: 116119 };
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: Object.assign({}, ia, { montant: 124.946 }), ia, ticket: photo, compteurPhoto: photo });
  assert.equal(e.statut, 'À vérifier');
  assert.match(g.mails[0].subject, /À vérifier/);
  const p = g.lire_onglet_('Pleins')[0];
  assert.equal(p.corrige, 'oui');
});

test('mauvais PIN : 5 essais puis blocage 15 minutes', () => {
  const g = google('2026-12-05'); preparer(g);
  for (let i = 0; i < 4; i++) assert.match(g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '0000' }).erreur, /essais? restants?/);
  assert.match(g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '0000' }).erreur, /bloqué/);
  assert.match(g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' }).erreur, /15 minutes/);
});

test('chauffeur retiré, jeton inventé, mois verrouillé, photo manquante', () => {
  const g = google('2026-12-05'); preparer(g);
  const c = g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'accueil', jeton: 'faux' }).erreur, 'SESSION');
  const base = { action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo };
  assert.match(g.appel(Object.assign({}, base, { valeurs: { date: '2026-11-28', litres: 30, prix: 2.205, montant: 66.15, compteur: 116000 } })).erreur, /verrouillé/);
  assert.match(g.appel(Object.assign({}, base, { compteurPhoto: '', valeurs: { date: '2026-12-04', litres: 30, prix: 2.205, montant: 66.15, compteur: 116000 } })).erreur, /photos/);
  assert.match(g.appel(Object.assign({}, base, { type: 'Piège', valeurs: {} })).erreur, /Type/);
  g.majLigne_('Chauffeurs', 'email', 'nidhal@ejem.tn', { statut: 'Retiré' });
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).erreur, 'SESSION');
});

test('vidange : met à jour la dernière vidange du véhicule', () => {
  const g = google('2026-12-05'); preparer(g);
  const c = g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Vidange', valeurs: { date: '2026-12-05', montant: 180, compteur: 116200 }, ticket: photo, compteurPhoto: photo });
  assert.equal(e.statut, 'Validé', e.erreur);
  const v = g.trouver_('Vehicules', 'id', '3');
  assert.equal(v.vid_compteur, '116200'); assert.match(g.mails[0].subject, /Vidange/);
});

test('alertes quotidiennes : un seul e-mail par seuil', () => {
  const g = google('2026-12-05'); preparer(g);
  g.ecrireParams_({ ...g.params_(), mois_clos: '2026-11' }); // le 5, novembre est déjà clos : pas d'e-mail de clôture ici
  g.alertesQuotidiennes();
  assert.equal(g.mails.length, 1);
  assert.match(g.mails[0].htmlBody, /vidange dans 551 km/); assert.match(g.mails[0].htmlBody, /Assurance expire dans 23 j/);
  g.alertesQuotidiennes();
  assert.equal(g.mails.length, 1, 'pas de doublon le lendemain');
});
