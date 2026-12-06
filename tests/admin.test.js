// Administration : accès, véhicules, chauffeurs, décisions, contrôle des cartes, clôture + Odoo + ordre de recharge.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');
const photo = Buffer.from('jpeg').toString('base64');

function parc(auj = '2026-12-05') {
  const g = google(auj);
  g.installer();
  g.utilisateur = 'fares@ejem.tn';
  const id = g.adminEnregistrerVehicule({ nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', annee_modele: '2023', reservoir: '90', objectif: '14.5',
    carte: '791351009788000602', solde_desire: '1500', vid_intervalle: '10000', odoo_id: '3', compteur: '115000' });
  g.adminEnregistrerChauffeur({ email: 'Nidhal@ejem.tn', prenom: 'Nidhal', nom: 'Zouaoui', vehicule_id: id }, '');
  g.adminPin('nidhal@ejem.tn', '1234');
  const c = g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  assert.equal(c.ok, true, c.erreur);
  const plein = (v) => g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo,
    valeurs: Object.assign({ date: auj, litres: 40, prix: 2.205, montant: 88.2, carte: '0602' }, v) });
  return { g, id, c, plein };
}

test('accès réservé aux comptes ejem.tn, page admin servie seulement à eux', () => {
  const { g } = parc();
  g.utilisateur = '';
  assert.throws(() => g.adminDonnees(), /réservé/);
  assert.match(g.doGet().html, /réservé/);
  g.utilisateur = 'pirate@gmail.com';
  assert.throws(() => g.adminPin('nidhal@ejem.tn', '0000'), /réservé/);
  g.utilisateur = 'houda@ejem.tn';
  assert.equal(g.doGet().fichier, 'Admin');
  const d = g.adminDonnees();
  assert.equal(d.vehicules.length, 1); assert.equal(d.chauffeurs[0].pin, true);
  assert.equal(JSON.stringify(d).includes('pin_hash'), false, 'aucun hash de PIN envoyé au navigateur');
});

test('véhicule : création, lien chauffeur, retrait du parc', () => {
  const { g, id, c } = parc();
  assert.equal(g.trouver_('Vehicules', 'id', id).chauffeur_email, 'nidhal@ejem.tn');
  assert.throws(() => g.adminEnregistrerVehicule({ nom: '', immat: 'x', type: 'camion' }), /obligatoires/);
  g.adminStatutVehicule(id, true, 'Vendu');
  assert.match(g.appel({ action: 'accueil', jeton: c.jeton }).erreur, /Aucun véhicule/);
  g.adminStatutVehicule(id, false, '');
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).ok, true);
});

test('chauffeur : e-mail unique, retrait coupe l\'accès et libère le véhicule', () => {
  const { g, id, c } = parc();
  assert.throws(() => g.adminEnregistrerChauffeur({ email: 'pas-un-mail', prenom: 'X' }, ''), /E-mail/);
  assert.throws(() => g.adminEnregistrerChauffeur({ email: 'nidhal@ejem.tn', prenom: 'Y' }, ''), /déjà utilisé/);
  g.adminStatutChauffeur('nidhal@ejem.tn', true);
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).erreur, 'SESSION');
  assert.equal(g.trouver_('Vehicules', 'id', id).chauffeur_email, '');
});

test('pleins à vérifier : motif obligatoire, rejet envoyé au chauffeur, correction', () => {
  const { g, plein } = parc();
  plein({ compteur: 115400 });
  plein({ compteur: 115800, montant: 80 }); // montant incohérent
  const p = g.lire_onglet_('Pleins').find((x) => x.statut === 'À vérifier');
  assert.ok(p);
  assert.throws(() => g.adminDecision(p.id, 'rejeter', {}, ''), /Motif/);
  g.mails.length = 0;
  g.adminDecision(p.id, 'rejeter', {}, 'Ticket illisible');
  assert.equal(g.mails[0].to, 'nidhal@ejem.tn'); assert.match(g.mails[0].htmlBody, /Ticket illisible/);
  assert.equal(g.trouver_('Pleins', 'id', p.id).statut, 'Rejeté');
});

test('recharge : un ticket manquant bloque la carte', () => {
  const { g, plein } = parc();
  plein({ compteur: 115400, solde: 1000 });
  plein({ compteur: 115800, solde: 911.8 }); // 1000 − 88,2 = 911,8 : cohérent
  let r = g.adminRecharges()[0];
  assert.equal(r.bloque, false); assert.equal(r.besoin, 1500 - 911.8 > 0 ? Math.ceil(1500 - 911.8) : 0);
  plein({ compteur: 116200, solde: 760 }); // attendu 823,6 : 63,6 DT dépensés sans ticket
  r = g.adminRecharges()[0];
  assert.equal(r.bloque, true); assert.equal(r.ecart, 63.6);
});

test('clôture : refusée s\'il reste des pleins à vérifier, sinon Odoo + ordre de recharge en un clic', () => {
  const { g, id, plein } = parc('2026-11-28');
  plein({ compteur: 115400, date: '2026-11-27' });
  plein({ compteur: 115800, date: '2026-11-27', montant: 80 });
  vmAujourdhui(g, '2026-12-05');
  assert.throws(() => g.adminCloturer('2026-11', []), /à vérifier/);
  const p = g.lire_onglet_('Pleins').find((x) => x.statut === 'À vérifier');
  vmAujourdhui(g, '2026-12-01'); g.adminDecision(p.id, 'corriger', { montant: 88.2 }, 'Montant relu sur la photo'); vmAujourdhui(g, '2026-12-05');

  const appels = [];
  g.reseau = (u, o) => { appels.push({ u, corps: JSON.parse(o.payload), h: o.headers }); return { getResponseCode: () => 200, getContentText: () => '[' + appels.length + ']' }; };
  assert.throws(() => g.adminCloturer('2026-13', []), /Mois invalide/);
  g.adminParametres({ odoo_url: 'https://ejem-staging.odoo.com/', odoo_db: 'ejem-staging', odoo_type_carburant: '5' });
  g.props.ODOO_KEY = 'cle';
  g.mails.length = 0;
  const r = g.adminCloturer('2026-11', [{ vehicule_id: id, montant: 500 }]);
  assert.equal(r.odoo.erreur, ''); assert.equal(r.odoo.envoyes, 2);
  const services = appels.filter((a) => a.u.endsWith('/json/2/fleet.vehicle.log.services/create'));
  assert.equal(services.length, 2);
  assert.equal(services[0].corps.vals_list[0].vehicle_id, 3); assert.equal(services[0].corps.vals_list[0].service_type_id, 5);
  assert.equal(services[0].h['X-Odoo-Database'], 'ejem-staging'); assert.equal(services[0].h.Authorization, 'bearer cle');
  assert.equal(appels.filter((a) => a.u.includes('fleet.vehicle.odometer')).length, 2);
  assert.equal(appels.filter((a) => a.u.includes('ir.attachment')).length, 2);
  assert.deepEqual(g.moisClos_(), ['2026-11']);
  assert.equal(g.lire_onglet_('Recharges').length, 1);
  assert.match(g.mails[0].subject, /Ordre de recharge OR-2026-12/); assert.equal(g.mails[0].attachments[0].type, 'application/pdf');
  // Rien n'est envoyé deux fois
  appels.length = 0; g.adminCloturer('2026-11', []);
  assert.equal(appels.filter((a) => a.u.includes('log.services')).length, 0);
  // Le mois clôturé est verrouillé pour les chauffeurs
  assert.equal(g.moisVerrouille('2026-11', '2026-12-01', g.moisClos_()), true);
});

test('clôture sans Odoo configuré : le reste se fait quand même', () => {
  const { g, id } = parc();
  const r = g.adminCloturer('2026-11', [{ vehicule_id: id, montant: 100 }]);
  assert.match(r.odoo.erreur, /non renseigné|non configuré/);
  assert.equal(g.lire_onglet_('Recharges').length, 1);
});

function vmAujourdhui(g, d) { require('vm').runInContext(`aujourdhui_ = function () { return '${d}'; }`, g); }

test('vidange de départ sans date, prochaine forcée, facture', () => {
  const { g, id } = parc();
  g.adminEnregistrerVehicule({ id, nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', vid_prochaine: '118000' });
  assert.equal(g.adminDonnees().vehicules[0].vidange.prochaine, 118000);
  g.adminVidange(id, 112000, '');
  const v = g.trouver_('Vehicules', 'id', id);
  assert.equal(v.vid_compteur, '112000'); assert.equal(v.vid_date, ''); assert.equal(v.vid_prochaine, '', 'une vidange efface la prochaine forcée');
  assert.throws(() => g.adminFactureVidange(id, photo, 'text/html'), /photo ou en PDF/);
  g.adminFactureVidange(id, photo, 'application/pdf');
  assert.ok(g.trouver_('Vehicules', 'id', id).vid_facture);
});
