// Fiabilité du serveur : e-mail en panne, échéances, envoi renvoyé, copie du registre, alertes de panne.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');
const photo = Buffer.from('jpeg').toString('base64');
const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64), ID = 'mgw3k1-00112233445566778899aabb';

function parc(auj = '2026-12-05', plus = {}) {
  const g = google(auj);
  g.installer(); g.utilisateur = 'fares@ejem.tn';
  const id = g.adminEnregistrerVehicule({ nom: 'Doblo', immat: '1 TU 1', type: 'camion', annee_modele: '2020', reservoir: '60', objectif: '7', carte: '0107', solde_desire: '500', vid_intervalle: '10000', compteur: '115000', ...plus });
  g.adminEnregistrerChauffeur({ email: 'riadh@ejem.tn', prenom: 'Riadh', nom: 'S', vehicule_id: id }, '');
  g.adminPin('riadh@ejem.tn', '1234');
  const c = g.entrer('riadh@ejem.tn', '1234'); g.mails.length = 0;
  const appel = (action, q) => g.appel({ action, jeton: c.jeton, ...q });
  const plein = (x) => appel('enregistrer', { type: 'Carburant', ticket: photo, compteurPhoto: photo, valeurs: { date: auj, litres: 40, prix: 2.205, montant: 88.2, compteur: 115400 }, empreintes: { ticket: H1, compteur: H2 }, ...x });
  const jour = (d) => { g.ajouterCode(`aujourdhui_ = function () { return '${d}'; }`); g.mails.length = 0; g.alertesQuotidiennes(); return g.mails; };
  return { g, id, c, appel, plein, jour };
}

test('e-mail en panne : le plein est enregistré et le chauffeur le voit ; le bureau est prévenu quand le mail remarche', () => {
  const { g, plein } = parc();
  g.mailEnPanne = (m) => /Plein/.test(m.subject) && !/Panne/.test(m.subject);
  const r = plein(); assert.equal(r.ok, true, r.erreur); assert.equal(g.lire_onglet_('Pleins').length, 1);
  assert.equal(g.mails.length, 1); assert.match(g.mails[0].subject, /Panne : e-mail non envoyé/);
  g.mailEnPanne = (m) => (m.attachments || []).length > 0;   // pièces trop lourdes
  g.mails.length = 0; plein({ empreintes: { ticket: 'c'.repeat(64) }, valeurs: { date: '2026-12-05', litres: 20, prix: 2.205, montant: 44.1, compteur: 115600 } });
  assert.match(g.mails[0].htmlBody, /Pièces jointes non envoyées/);
});

test('le même plein renvoyé (réponse perdue) : une seule ligne, et le chauffeur voit « enregistré », même le lendemain', () => {
  const { g, plein } = parc(), a = plein({ envoi_id: ID });
  assert.deepEqual(plein({ envoi_id: ID }), a);
  Object.keys(g.garde).forEach((k) => delete g.garde[k]);   // mémoire de Google vidée
  g.ajouterCode(`aujourdhui_ = function () { return '2026-12-06'; }`);
  const b = plein({ envoi_id: ID, valeurs: { date: '2026-12-05', litres: 40, prix: 2.205, montant: 88.2, compteur: 115400 } });
  assert.equal(b.ok, true, b.erreur); assert.equal(b.statut, a.statut); assert.equal(g.lire_onglet_('Pleins').length, 1);
  // D'autres chiffres avec la même photo : toujours refusé.
  assert.match(plein({ envoi_id: ID + 'x', valeurs: { date: '2026-12-05', litres: 30, prix: 2.205, montant: 66.15, compteur: 115500 } }).erreur, /déjà été envoyé/);
});

test('demande encore en cours chez Google : ENCOURS ; refus du serveur : le numéro peut resservir', () => {
  const { g, appel } = parc(); let dedans;
  g.signaler2 = g.unSeulEnvoi_;
  const q = { action: 'x', jeton: 'j', envoi_id: ID };
  g.unSeulEnvoi_(q, () => { dedans = assert.throws(() => g.unSeulEnvoi_(q, () => ({})), /ENCOURS/); return { a: 1 }; });
  const s = { urgence: 'urgent', problemes: ['Autre'], details: '', envoi_id: ID + 's' };
  assert.equal(appel('signaler', s).ok, false);
  const r = appel('signaler', { ...s, details: 'bruit' }); assert.equal(r.ok, true, r.erreur);
  assert.deepEqual(appel('signaler', { ...s, details: 'bruit' }), r); assert.equal(g.lire_onglet_('Problemes').length, 1);
});

test('échéance : si l\'e-mail échoue, l\'alerte repart le lendemain ; une fois partie, elle ne revient pas', () => {
  const { g, jour } = parc('2026-12-05');
  g.majLigne_('Chauffeurs', 'email', 'riadh@ejem.tn', { permis_exp: '2026-12-20' });
  const ech = (l) => l.filter((m) => /Échéances/.test(m.subject)).length, perso = (l) => l.filter((m) => /^\[Carburant\] Rappel/.test(m.subject)).length;
  g.mailEnPanne = () => true; assert.equal(jour('2026-12-06').length, 0);
  g.mailEnPanne = (m) => m.to === 'riadh@ejem.tn'; let l = jour('2026-12-07'); assert.equal(ech(l), 1); assert.equal(perso(l), 0);
  g.mailEnPanne = null; l = jour('2026-12-08'); assert.equal(ech(l), 0, 'le bureau ne le reçoit pas deux fois'); assert.equal(perso(l), 1, 'le chauffeur le reçoit enfin');
  l = jour('2026-12-09'); assert.equal(ech(l) + perso(l), 0);
});

test('une étape du matin en panne n\'arrête pas les autres et le bureau est prévenu', () => {
  const { g, jour } = parc();
  g.majLigne_('Chauffeurs', 'email', 'riadh@ejem.tn', { permis_exp: '2026-12-20' });
  g.ajouterCode('rappelsProblemes_ = function () { throw new TypeError("x is not a function"); }');
  const l = jour('2026-12-06'); assert.ok(l.some((m) => /Panne : rappels des problèmes en échec/.test(m.subject))); assert.ok(l.some((m) => /Échéances/.test(m.subject)));
});

test('copie du registre chaque matin : 14 jours, et la première de chaque mois 12 mois', () => {
  const { g, jour } = parc();
  jour('2026-12-06'); jour('2026-12-06'); assert.deepEqual(g.copies.map((c) => c.nom), ['EJEM Carburant – copie 2026-12-06']);
  jour('2026-12-07'); jour('2026-12-25');
  assert.deepEqual(g.copies.filter((c) => !c.corbeille).map((c) => c.nom.slice(-10)), ['2026-12-06', '2026-12-25']);
  assert.deepEqual([...g.copiesAJeter_(['2025-11-01', '2026-01-01'], '2026-12-25')], ['2025-11-01']);
});

test('photo du véhicule effacée de Drive : l\'accueil s\'ouvre sans elle', () => {
  const { g, appel, id } = parc(); g.majLigne_('Vehicules', 'id', id, { photo_id: 'EFFACEE' }); g.driveEnPanne = true;
  const r = appel('accueil'); assert.equal(r.ok, true, r.erreur); assert.equal(r.vehicule.photo, null); assert.equal(r.vehicule.photo_v, '');
});

test('panne technique : un e-mail au bureau par heure ; un code faux ou une session fermée n\'en envoie pas', () => {
  const { g, appel } = parc();
  g.appel({ action: 'accueil', jeton: 'faux' }); g.appel({ action: 'rien' }); assert.equal(g.mails.length, 0);
  g.ajouterCode('problemes_ = function () { return null.x; }');
  appel('problemes'); appel('problemes'); assert.equal(g.mails.length, 1); assert.match(g.mails[0].subject, /Panne/);
});

test('réglages et sessions : une seule écriture, rien n\'est vidé', () => {
  const { g } = parc();
  for (const nom of ['Parametres', 'Sessions']) { const f = g.feuilles[nom]; f.getRange = ((o) => (...a) => { const r = o(...a); r.clearContent = () => { throw new Error('onglet vidé'); }; return r; })(f.getRange); }
  const p = g.params_(); g.ecrireParams_({ ...p, mois_clos: '2026-11' }); assert.deepEqual({ ...g.params_(), '': undefined }, { ...p, mois_clos: '2026-11', '': undefined });
  g.ajouter_('Sessions', { jeton: 'vieux', email: 'a', expire: '2020-01-01T00:00:00Z' }); const n = g.lire_onglet_('Sessions').length;
  g.nettoyerSessions_(); assert.equal(g.lire_onglet_('Sessions').filter((s) => s.jeton).length, n - 1);
});
