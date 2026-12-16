// Galerie, heure du ticket et tickets déjà envoyés (décembre 2026).
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');
const photo = Buffer.from('jpeg').toString('base64');
const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64), H3 = 'c'.repeat(64), H4 = 'd'.repeat(64);

function parc(auj = '2026-12-05') {
  const g = google(auj);
  g.installer();
  g.utilisateur = 'fares@ejem.tn';
  const id = g.adminEnregistrerVehicule({ nom: 'Doblo', immat: '1 TU 1', type: 'camion', annee_modele: '2020', reservoir: '60', objectif: '7',
    carte: '0107', solde_desire: '500', vid_intervalle: '10000', compteur: '115000' });
  g.adminEnregistrerChauffeur({ email: 'riadh@ejem.tn', prenom: 'Riadh', nom: 'S', vehicule_id: id }, '');
  g.adminPin('riadh@ejem.tn', '1234');
  const c = g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '1234' });
  const val = (v) => Object.assign({ date: auj, litres: 40, prix: 2.205, montant: 88.2 }, v);
  const plein = (v, x) => g.appel(Object.assign({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo, valeurs: val(v) }, x));
  const op = (i) => g.lire_onglet_('Pleins')[i];
  return { g, c, plein, val, op };
}

test('heure du ticket et source des photos gardées, visibles dans l\'e-mail', () => {
  const { g, plein, op } = parc();
  const r = plein({ compteur: 115400, heure: '8h15' }, { sources: { ticket: 'Galerie', compteur: 'Photo' }, empreintes: { ticket: H1, compteur: H2 } });
  assert.equal(r.ok, true, r.erreur);
  assert.equal(op(0).heure, '08:15');
  assert.deepEqual(JSON.parse(op(0).source), { ticket: 'Galerie', compteur: 'Photo' });
  assert.deepEqual(JSON.parse(op(0).empreintes), { ticket: H1, compteur: H2 });
  const m = g.mails[g.mails.length - 1].htmlBody;
  assert.match(m, /2026-12-05 à 08:15/); assert.match(m, /Ticket : 🖼️ Galerie · Compteur : 📷 Photo/);
  // Valeurs inventées par la page ignorées
  plein({ compteur: 115900, heure: '99:99', montant: 90 }, { sources: { ticket: 'Volée' }, empreintes: { ticket: 'pas-un-hash' } });
  assert.equal(op(1).heure, ''); assert.equal(op(1).source, '{}'); assert.equal(op(1).empreintes, '{}');
});

test('même fichier photo renvoyé : refusé, même à une autre date', () => {
  const { g, c, plein, val } = parc();
  plein({ compteur: 115400 }, { empreintes: { ticket: H1, compteur: H2 } });
  const e = plein({ date: '2026-12-04', compteur: 115300, montant: 50 }, { empreintes: { ticket: H3, compteur: H2 } });
  assert.match(e.erreur, /Ce ticket a déjà été envoyé \(2026-12-05, 88\.200 DT\)/);
  assert.equal(g.lire_onglet_('Pleins').length, 1);
  const k = g.appel({ action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: val({ compteur: 115500, montant: 70 }), empreintes: { ticket: H1 } });
  assert.match(k.erreur, /déjà été envoyé/);
});

test('même ticket lu (date, heure, montant) : refusé même rephotographié ; autre heure = autre plein', () => {
  const { g, plein } = parc();
  plein({ compteur: 115400, heure: '08:15' }, { empreintes: { ticket: H1 } });
  assert.match(plein({ compteur: 115450, heure: '08:15' }, { empreintes: { ticket: H3 } }).erreur, /déjà été envoyé/);
  const r = plein({ compteur: 115600, heure: '17:40' }, { empreintes: { ticket: H4 } });
  assert.equal(r.ok, true, r.erreur);
  assert.equal(g.lire_onglet_('Pleins').length, 2);
});

test('sans heure : même date, même montant et même solde de carte = déjà envoyé', () => {
  const { g, plein } = parc();
  plein({ compteur: 115400, solde: 400 });
  assert.match(plein({ compteur: 115410, solde: 400 }).erreur, /déjà été envoyé/);
  // Même montant le même jour mais solde différent : deux vrais pleins
  assert.equal(plein({ compteur: 115800, solde: 311.8 }).ok, true);
  // Sans heure ni solde : pas de verdict sur le contenu (ancien contrôle date + compteur seulement)
  assert.equal(plein({ compteur: 116200 }).ok, true);
  assert.equal(g.lire_onglet_('Pleins').length, 3);
});

test('ticket annulé par le chauffeur : il peut le renvoyer', () => {
  const { g, c, plein, op } = parc();
  plein({ compteur: 115400, heure: '08:15' }, { empreintes: { ticket: H1 } });
  g.appel({ action: 'annuler', jeton: c.jeton, id: op(0).id });
  assert.equal(plein({ compteur: 115400, heure: '08:15' }, { empreintes: { ticket: H1 } }).ok, true);
});

test('modification : heure conservée, photo reprise depuis la galerie notée', () => {
  const { g, c, val, plein, op } = parc();
  plein({ compteur: 115400, heure: '08:15' }, { sources: { ticket: 'Photo', compteur: 'Photo' }, empreintes: { ticket: H1, compteur: H2 } });
  const h = g.appel({ action: 'historique', jeton: c.jeton });
  assert.equal(h.operations[0].heure, '08:15');
  const m = g.appel({ action: 'modifier', jeton: c.jeton, id: op(0).id, type: 'Carburant', valeurs: val({ compteur: 115450, heure: h.operations[0].heure }),
    ticket: photo, sources: { ticket: 'Galerie' }, empreintes: { ticket: H3 } });
  assert.equal(m.ok, true, m.erreur);
  assert.equal(op(0).heure, '08:15');
  assert.deepEqual(JSON.parse(op(0).source), { ticket: 'Galerie', compteur: 'Photo' });
  assert.deepEqual(JSON.parse(op(0).empreintes), { ticket: H3, compteur: H2 });
  assert.match(g.mails[g.mails.length - 1].htmlBody, /Photos reprises.*Ticket : 🖼️ Galerie/);
  // Corriger son propre ticket ne le fait pas passer pour un doublon de lui-même
  assert.equal(g.appel({ action: 'modifier', jeton: c.jeton, id: op(0).id, type: 'Carburant', valeurs: val({ compteur: 115460, heure: '08:15' }) }).ok, true);
});
