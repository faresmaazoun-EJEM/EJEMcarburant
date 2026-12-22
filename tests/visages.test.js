// Connexion par visage : liste publique sans donnée privée, code CIN jamais gardé en clair, blocage, ancienne page.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');

function preparer() {
  const g = google('2026-12-22'); g.installer();
  ['3', '4', '7'].forEach((id) => g.ajouter_('Vehicules', { id, nom: 'Camion ' + id, immat: id + ' TU', type: 'camion', unite: 'km', annee_modele: '2023', compteur: '1000', vid_intervalle: '10000', vid_compteur: '900', statut: id === '7' ? 'Retiré' : 'Actif' }));
  [['nidhal', '3', 'Actif'], ['riadh', '4', 'Actif'], ['parti', '4', 'Retiré'], ['sansvehicule', '', 'Actif'], ['retire', '7', 'Actif'], ['sanscode', '3', 'Actif']]
    .forEach(([p, v, s]) => g.ajouter_('Chauffeurs', { email: p + '@ejem.tn', prenom: p, nom: 'Zouaoui', tel: '55028025', vehicule_id: v, statut: s }));
  ['nidhal', 'parti', 'sansvehicule', 'retire'].forEach((p) => g.definirPin(p + '@ejem.tn', '01234567'));
  g.definirPin('riadh@ejem.tn', '4321');
  g.utilisateur = 'contact@ejem.tn';
  return g;
}
const id = (g, nom) => g.appel({ action: 'visages' }).gens.find((x) => x.nom === nom).id;

test('visages : seulement les chauffeurs qui peuvent entrer, sans e-mail, nom, téléphone ni code', () => {
  const g = preparer(), r = g.appel({ action: 'visages' });
  assert.deepEqual(r.gens.map((x) => [x.nom, x.vehicule, x.cin]), [['nidhal', 'Camion 3', true], ['riadh', 'Camion 4', false]]);
  assert.deepEqual(Object.keys(r.gens[0]).sort(), ['cin', 'id', 'nom', 'photo', 'vehicule']);
  assert.doesNotMatch(JSON.stringify(r), /@|Zouaoui|55028025|4321|01234567/);
});

test('connexion par visage : CIN accepté, jamais écrit en clair, session valable', () => {
  const g = preparer(), c = g.appel({ action: 'connexion_visage', id: id(g, 'nidhal'), pin: '01234567' });
  assert.equal(c.ok, true, c.erreur); assert.equal(c.mail, 'nidhal@ejem.tn');
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).chauffeur.prenom, 'nidhal');
  assert.doesNotMatch(JSON.stringify(Object.values(g.feuilles).map((f) => f.d)), /01234567/);
  const a = g.adminDonnees().chauffeurs;
  assert.deepEqual([a[0].cin, a[0].code, a[1].cin, a[1].code], [true, '', false, '4321']);
  assert.equal(g.appel({ action: 'connexion_visage', id: id(g, 'riadh'), pin: '4321' }).ok, true, 'code personnalisé accepté en attendant le CIN');
});

test('5 erreurs bloquent ce chauffeur seulement ; identifiant inconnu refusé ; ancienne page toujours acceptée', () => {
  const g = preparer(), n = id(g, 'nidhal');
  for (let i = 0; i < 4; i++) assert.match(g.appel({ action: 'connexion_visage', id: n, pin: '00000000' }).erreur, /^Code incorrect .*restant/);
  assert.match(g.appel({ action: 'connexion_visage', id: n, pin: '00000000' }).erreur, /bloqué/);
  assert.match(g.appel({ action: 'connexion_visage', id: n, pin: '01234567' }).erreur, /15 minutes/);
  assert.equal(g.appel({ action: 'connexion_visage', id: id(g, 'riadh'), pin: '4321' }).ok, true);
  for (const x of ['', undefined, 'nidhal@ejem.tn']) assert.match(g.appel({ action: 'connexion_visage', id: x, pin: '01234567' }).erreur, /introuvable/);
  assert.equal(g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '4321' }).ok, true);
});

test('admin : photo du chauffeur, code de 7 chiffres refusé, passage du PIN au CIN qui efface le PIN', () => {
  const g = preparer();
  g.adminPhotoChauffeur('riadh@ejem.tn', Buffer.from('jpeg').toString('base64'));
  assert.match(g.appel({ action: 'visages' }).gens[1].photo, /^data:image\/jpeg;base64,/);
  assert.throws(() => g.adminPin('riadh@ejem.tn', '1234567'), /8 chiffres/);
  g.adminPin('riadh@ejem.tn', '07654321');
  assert.equal(g.trouver_('Chauffeurs', 'email', 'riadh@ejem.tn').pin, '');
  g.utilisateur = 'pirate@gmail.com'; assert.throws(() => g.adminPhotoChauffeur('riadh@ejem.tn', 'AA'), /réservé/);
});
