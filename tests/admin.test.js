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

test('recharge : à recharger = budget − dernier solde lu ; consommation du mois ; demande PDF sans effet', () => {
  const { g, plein } = parc('2026-11-28');
  plein({ compteur: 115400, solde: 1000, date: '2026-11-27' });
  plein({ compteur: 115800, solde: 760, date: '2026-11-28' }); // 63,6 DT sans ticket : plus de blocage
  vmAujourdhui(g, '2026-12-05');
  const r = g.adminRecharges()[0];
  assert.equal(r.besoin, 740); assert.equal(r.conso, 176.4); assert.equal(r.bloque, undefined);
  g.mails.length = 0;
  const pdf = g.adminDemandeRecharge([{ vehicule_id: r.id, montant: 700 }]);
  assert.equal(pdf.nom, 'DR-2026-12.pdf');
  assert.equal(g.lire_onglet_('Recharges').length, 0); assert.equal(g.mails.length, 0);
  assert.equal(g.adminRecharges()[0].besoin, 740, 'la demande ne change aucun calcul');
});

test('clôture automatique le 2 : mois verrouillé, demande préremplie par e-mail, pleins à vérifier listés, une seule fois', () => {
  const { g, plein } = parc('2026-11-28');
  plein({ compteur: 115400, solde: 1000, date: '2026-11-27' });
  plein({ compteur: 115800, date: '2026-11-27', montant: 80 }); // à vérifier
  vmAujourdhui(g, '2026-12-01'); g.mails.length = 0;
  assert.equal(g.clotureAuto_(), null);
  vmAujourdhui(g, '2026-12-02');
  g.alertesQuotidiennes();
  assert.deepEqual(g.moisClos_(), ['2026-11']);
  const m = g.mails.find((x) => /Clôture de 2026-11/.test(x.subject));
  assert.ok(m); assert.equal(m.to, 'vehicule@ejem.tn'); assert.equal(m.attachments[0].type, 'application/pdf');
  assert.match(m.htmlBody, /1 ticket\(s\) encore à vérifier/); assert.match(m.htmlBody, /<b>500<\/b>/);
  assert.equal(g.lire_onglet_('Recharges').length, 0);
  vmAujourdhui(g, '2026-12-03'); g.mails.length = 0;
  assert.equal(g.clotureAuto_(), null, 'pas de deuxième clôture');
  assert.equal(typeof g.adminCloturer, 'undefined');
});

test('clôture : e-mail en échec le 2 = mois pas clos, alerte au bureau, nouvel essai le lendemain, puis plus rien', () => {
  const { g, plein } = parc('2026-11-28');
  plein({ compteur: 115400, solde: 1000, date: '2026-11-27' });
  const envoyer = g.MailApp.sendEmail;
  g.MailApp.sendEmail = (m) => { if (m.attachments) throw new Error('Service indisponible'); envoyer(m); };
  g.mails.length = 0; vmAujourdhui(g, '2026-12-02'); g.alertesQuotidiennes();
  assert.deepEqual(g.moisClos_(), []);
  const a = g.mails.find((x) => /ÉCHEC de la clôture de 2026-11/.test(x.subject));
  assert.ok(a); assert.equal(a.to, 'vehicule@ejem.tn'); assert.match(a.htmlBody, /réessaie demain/); assert.match(a.htmlBody, /Service indisponible/);
  g.MailApp.sendEmail = envoyer; g.mails.length = 0;
  vmAujourdhui(g, '2026-12-03'); g.alertesQuotidiennes();
  assert.deepEqual(g.moisClos_(), ['2026-11']);
  assert.equal(g.mails.filter((x) => /Clôture de 2026-11/.test(x.subject)).length, 1);
  g.mails.length = 0; vmAujourdhui(g, '2026-12-04'); g.alertesQuotidiennes();
  assert.equal(g.mails.filter((x) => /lôture/.test(x.subject)).length, 0, 'une seule demande');
});

test('clôture : PDF en échec, tous les e-mails en panne, dernier essai le 10, déclencheur raté le 2', () => {
  const { g, plein } = parc('2026-11-28');
  plein({ compteur: 115400, solde: 1000, date: '2026-11-27' });
  const ordre = g.ordreRecharge_, envoyer = g.MailApp.sendEmail;
  g.ordreRecharge_ = () => { throw new Error('PDF'); };
  g.mails.length = 0; vmAujourdhui(g, '2026-12-10'); g.clotureQuotidienne_();
  assert.match(g.mails[0].htmlBody, /dernier essai/); assert.deepEqual(g.moisClos_(), []);
  g.MailApp.sendEmail = () => { throw new Error('quota'); };
  g.clotureQuotidienne_(); // l'alerte échoue aussi : rien ne casse, le journal garde la trace
  assert.ok(g.lire_onglet_('Journal').some((l) => l.action === 'alerte de clôture non envoyée'));
  g.ordreRecharge_ = ordre; g.MailApp.sendEmail = envoyer;
  vmAujourdhui(g, '2026-12-11'); assert.equal(g.clotureAuto_(), null, 'plus d\'essai après le 10');
  vmAujourdhui(g, '2026-12-05'); assert.equal(g.clotureAuto_(), '2026-11', 'rattrapage si le déclencheur a manqué le 2');
});

test('clôture de décembre le 2 janvier', () => {
  const { g } = parc('2026-12-28');
  vmAujourdhui(g, '2027-01-02'); assert.equal(g.clotureQuotidienne_(), '2026-12');
  assert.deepEqual(g.moisClos_(), ['2026-12']);
});

function vmAujourdhui(g, d) { require('vm').runInContext(`aujourdhui_ = function () { return '${d}'; }`, g); }

test('vidange : compteur et date obligatoires, facture', () => {
  const { g, id } = parc();
  assert.throws(() => g.adminVidange(id, 112000, ''), /obligatoires/);
  g.adminVidange(id, 112000, '2026-11-20');
  const v = g.trouver_('Vehicules', 'id', id);
  assert.equal(v.vid_compteur, '112000'); assert.equal(v.vid_date, '2026-11-20');
  assert.throws(() => g.adminFactureVidange(id, photo, 'text/html'), /photo ou en PDF/);
  g.adminFactureVidange(id, photo, 'application/pdf');
  assert.ok(g.trouver_('Vehicules', 'id', id).vid_facture);
});

test('documents : envoi chauffeur, rappel immédiat, validation, verrou, refus et e-mails', () => {
  const { g, id, c } = parc();
  const docs = () => g.appel({ action: 'documents', jeton: c.jeton }).docs;
  assert.deepEqual(docs().map((d) => d.k), ['visite', 'assurance', 'vignette', 'permis']);
  assert.deepEqual(g.appel({ action: 'accueil', jeton: c.jeton }).reste, ['Visite technique', 'Assurance', 'Vignette', 'Permis de conduire']);
  assert.match(g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'permis', date: '2029-06-30', photo }).erreur, /catégorie/);
  assert.match(g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'assurance', date: '2026-12-20' }).erreur, /photo/);

  g.mails.length = 0;
  const r = g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'assurance', date: '2026-12-20', photo, ia: { date: '2026-12-21' } });
  assert.equal(r.ok, true, r.erreur);
  assert.equal(g.trouver_('Vehicules', 'id', id).doc_assurance, '2026-12-20', 'la date sert tout de suite aux rappels');
  assert.equal(r.docs.find((d) => d.k === 'assurance').etat, 'avalider');
  const m = g.mails[0];
  assert.equal(m.to, 'vehicule@ejem.tn'); assert.equal(m.cc, 'nidhal@ejem.tn'); assert.equal(m.attachments.length, 1);
  assert.match(m.subject, /Iveco Daily 35C15 4212 TU 240 · Envoi · Assurance · Nidhal/);
  assert.match(m.htmlBody, /Date lue par l'IA/); assert.match(m.htmlBody, /Envoyé le/);

  // modification avant validation : même ligne, e-mail « Modification »
  g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'assurance', date: '2026-12-31', photo });
  assert.equal(g.lire_onglet_('Documents').length, 1);
  assert.match(g.mails[1].subject, /Modification · Assurance/);

  g.utilisateur = 'fares@ejem.tn';
  const doc = g.adminDonnees().documents[0];
  assert.equal(doc.statut, 'À valider'); assert.equal(doc.date_fin, '2026-12-31');
  g.adminDocument(doc.id, 'valider', '');
  assert.equal(docs().find((d) => d.k === 'assurance').etat, 'bientot', 'à 25 jours : renouvelable');

  // Un document validé loin de l'échéance n'est plus modifiable par le chauffeur
  g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'visite', date: '2027-06-01', photo });
  g.adminDocument(g.adminDonnees().documents.find((d) => d.type === 'visite').id, 'valider', '');
  assert.match(g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'visite', date: '2027-07-01', photo }).erreur, /plus modifiable/);

  // Permis : catégories, puis refus = date précédente remise et chauffeur prévenu
  g.appel({ action: 'envoyerDocument', jeton: c.jeton, k: 'permis', date: '2029-06-30', categories: ['B', 'Pirate'], photo, photo2: photo });
  assert.equal(g.trouver_('Chauffeurs', 'email', 'nidhal@ejem.tn').permis_cat, 'B');
  assert.equal(g.mails[g.mails.length - 1].attachments.length, 2);
  const pe = g.adminDonnees().documents.find((d) => d.type === 'permis');
  assert.throws(() => g.adminDocument(pe.id, 'refuser', ''), /Motif/);
  g.mails.length = 0;
  g.adminDocument(pe.id, 'refuser', 'Photo floue');
  assert.equal(g.trouver_('Chauffeurs', 'email', 'nidhal@ejem.tn').permis_exp, '');
  assert.equal(g.mails[0].to, 'nidhal@ejem.tn'); assert.match(g.mails[0].htmlBody, /Photo floue/);
  assert.equal(docs().find((d) => d.k === 'permis').refus, 'Photo floue');

  // L'admin envoie lui-même : validé d'office
  g.adminEnvoyerDocument('vignette', id, '2027-12-31', photo, 'application/pdf', '');
  assert.equal(docs().find((d) => d.k === 'vignette').etat, 'ok');
  assert.throws(() => g.adminEnvoyerDocument('vignette', id, '', photo, 'image/jpeg'), /Date/);
});

test('chariot : assurance seulement ; rappels d\'échéance aussi au chauffeur', () => {
  const { g, id } = parc();
  g.ecrireParams_({ ...g.params_(), mois_clos: '2026-11' }); // le 5, novembre est déjà clos : pas d'e-mail de clôture ici
  g.adminEnregistrerVehicule({ id, nom: 'Iveco Daily 35C15', immat: '4212 TU 240', type: 'camion', doc_assurance: '2026-12-20' });
  g.adminEnregistrerChauffeur({ email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'Zouaoui', vehicule_id: id, permis_exp: '2026-12-10' }, 'nidhal@ejem.tn');
  g.mails.length = 0;
  g.alertesQuotidiennes();
  assert.equal(g.mails.length, 2);
  assert.match(g.mails[0].htmlBody, /Assurance expire dans 15 j/); assert.match(g.mails[0].htmlBody, /Permis de Nidhal Zouaoui expire dans 5 j/);
  assert.equal(g.mails[1].to, 'nidhal@ejem.tn'); assert.match(g.mails[1].subject, /Rappel/);
  g.mails.length = 0; g.alertesQuotidiennes(); assert.equal(g.mails.length, 0, 'une seule fois par seuil');
  const ch = g.adminEnregistrerVehicule({ nom: 'Chariot Hangcha 30', immat: 'ES 36252', type: 'chariot' });
  assert.deepEqual(g.docsApplicables_(g.trouver_('Vehicules', 'id', ch)).map((d) => d.k), ['assurance', 'permis']);
});

test('e-mail pour chaque action : plein avec 2 photos et chiffres IA, PIN faux et blocage, pas de connexion', () => {
  const { g, plein } = parc();
  g.mails.length = 0;
  g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' });
  assert.equal(g.mails.length, 0, 'pas d\'e-mail pour une connexion réussie');
  plein({ compteur: 115400, station: 'Total Radès' });
  let m = g.mails[0];
  assert.equal(m.attachments.length, 2); assert.equal(m.cc, 'nidhal@ejem.tn');
  assert.match(m.subject, /Plein 88\.200 DT · Nidhal/); assert.match(m.htmlBody, /Total Radès/); assert.match(m.htmlBody, /Envoyé le/);
  g.appel({ action: 'enregistrer', jeton: g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '1234' }).jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo,
    ia: { montant: 90 }, valeurs: { date: '2026-12-05', litres: 40, prix: 2.205, montant: 88.2, carte: '0602', compteur: 115800 } });
  assert.match(g.mails[g.mails.length - 1].htmlBody, /lu par l'IA : 90/);
  g.mails.length = 0;
  for (let i = 0; i < 5; i++) g.appel({ action: 'connexion', email: 'nidhal@ejem.tn', pin: '9999' });
  assert.equal(g.mails.length, 5);
  assert.match(g.mails[0].subject, /Code faux/); assert.equal(g.mails[0].cc, '');
  assert.match(g.mails[4].subject, /Compte bloqué/);
});
