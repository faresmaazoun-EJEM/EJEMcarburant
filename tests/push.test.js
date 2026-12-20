// Messages du bureau en notification (OneSignal simulé) : abonnement du téléphone, envoi à tous, ✓/✗, « reçu par X sur Y », 2 rappels automatiques.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');

const ABO = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];

function preparer(jour, sansCles) {
  const g = google(jour);
  g.installer();
  g.ajouter_('Vehicules', { id: '2', nom: 'Fiat Ducato', immat: '8812 TU 240', type: 'camion', unite: 'km', chauffeur_email: 'mohamed@ejem.tn', compteur: '50000', objectif: '11', doc_assurance: '2027-01-05', statut: 'Actif' });
  g.ajouter_('Vehicules', { id: '7', nom: 'Citroën Jumper', immat: '3270 TU 263', type: 'camion', unite: 'km', chauffeur_email: 'moheddine@ejem.tn', compteur: '14364', statut: 'Actif' });
  g.ajouter_('Vehicules', { id: '3', nom: 'Iveco Daily', immat: '4212 TU 240', type: 'camion', unite: 'km', compteur: '115752', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'mohamed@ejem.tn', prenom: 'Mohamed', nom: 'A', vehicule_id: '2', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'moheddine@ejem.tn', prenom: 'Moheddine', nom: 'D', vehicule_id: '7', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'B', vehicule_id: '3', statut: 'Actif' });
  ['mohamed', 'moheddine', 'nidhal'].forEach((p) => g.definirPin(p + '@ejem.tn', '1234'));
  if (!sansCles) { g.props.ONESIGNAL_APP_ID = 'app-ejem'; g.props.ONESIGNAL_KEY = 'cle-secrete'; }
  g.envois = []; g.lus = [];
  g.reponse = (corps) => ({ id: 'notif-' + (g.envois.length), errors: undefined });
  g.reseau = (u, o) => {
    if (u === 'https://api.onesignal.com/notifications') {
      const corps = JSON.parse(o.payload); g.envois.push({ corps, o });
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(g.reponse(corps)) };
    }
    if (u.startsWith('https://api.onesignal.com/notifications/')) { g.lus.push({ u, o }); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ successful: 2, failed: 0 }) }; }
    throw new Error('URL inattendue ' + u);
  };
  return g;
}
const jeton = (g, p) => g.appel({ action: 'connexion', email: p + '@ejem.tn', pin: '1234' }).jeton;

test('le téléphone s\'abonne : l\'accueil donne l\'appli OneSignal, l\'admin passe en ✓', () => {
  const g = preparer('2026-12-20');
  const j = jeton(g, 'mohamed');
  assert.deepEqual(g.appel({ action: 'accueil', jeton: j }).push, { app: 'app-ejem', id: '', nonLus: 0 });
  assert.equal(g.appel({ action: 'push', jeton: j, id: 'pas-un-id' }).erreur, 'Abonnement aux notifications invalide');
  assert.equal(g.appel({ action: 'push', jeton: j, id: ABO[0] }).ok, true);
  assert.deepEqual(g.appel({ action: 'accueil', jeton: j }).push, { app: 'app-ejem', id: ABO[0], nonLus: 0 });
  g.utilisateur = 'fares@ejem.tn';
  assert.deepEqual(g.adminMessages().chauffeurs.map((c) => [c.prenom, c.actif]), [['Mohamed', true], ['Moheddine', false], ['Nidhal', false]]);
  assert.equal(g.adminDonnees().chauffeurs.find((c) => c.prenom === 'Mohamed').push, true);
  // Téléphone prêté puis repris par un autre chauffeur : l'abonnement ne reste qu'à un seul.
  assert.equal(g.appel({ action: 'push', jeton: jeton(g, 'nidhal'), id: ABO[0] }).ok, true);
  assert.deepEqual(g.adminMessages().chauffeurs.map((c) => c.actif), [false, false, true]);
  // Notifications coupées sur le téléphone : l'appli l'annonce, ✗.
  g.appel({ action: 'push', jeton: jeton(g, 'nidhal'), id: '' });
  assert.deepEqual(g.adminMessages().chauffeurs.map((c) => c.actif), [false, false, false]);
  // OneSignal pas configuré : la page chauffeur n'affiche pas le bandeau (app vide).
  const h = preparer('2026-12-20', true);
  assert.equal(h.appel({ action: 'accueil', jeton: jeton(h, 'mohamed') }).push.app, '');
});

test('« Envoyer à tous » : un seul envoi vers les téléphones abonnés, trace dans Messages, reçu par X sur Y', () => {
  const g = preparer('2026-12-20');
  g.appel({ action: 'push', jeton: jeton(g, 'mohamed'), id: ABO[0] });
  g.appel({ action: 'push', jeton: jeton(g, 'moheddine'), id: ABO[1] });
  g.utilisateur = 'fares@ejem.tn';
  assert.throws(() => g.adminMessage('   '), /Écris d'abord/);
  assert.throws(() => g.adminMessage('x'.repeat(201)), /200 caractères/);
  const r = g.adminMessage('Demain, chargement à 6 h 30 au lieu de 7 h.  ');
  assert.equal(g.envois.length, 1);
  const { corps, o } = g.envois[0];
  assert.equal(o.headers.Authorization, 'Key cle-secrete');
  assert.equal(corps.app_id, 'app-ejem'); assert.equal(corps.target_channel, 'push');
  assert.deepEqual(corps.include_subscription_ids, [ABO[0], ABO[1]]);
  assert.equal(corps.contents.en, 'Demain, chargement à 6 h 30 au lieu de 7 h.'); assert.equal(corps.contents.fr, corps.contents.en);
  assert.equal(corps.headings.en, 'Message du bureau'); assert.match(corps.web_url, /EJEMcarburant\/#notifs$/);
  // Liste de l'admin : reçu relu chez OneSignal (2 sur 3 chauffeurs actifs, Nidhal n'a pas activé).
  assert.equal(r.messages.length, 1);
  assert.deepEqual([r.messages[0].nb, r.messages[0].envoyes, r.messages[0].recus], [3, 2, 2]);
  assert.match(g.lus[0].u, /notifications\/notif-1\?app_id=app-ejem$/); assert.equal(g.lus[0].o.headers.Authorization, 'Key cle-secrete');
  const ligne = g.lire_onglet_('Messages')[0];
  assert.equal(ligne.type, 'manuel'); assert.equal(ligne.par, 'fares@ejem.tn'); assert.equal(ligne.recus, '2');
  // Tout le monde a reçu : on ne redemande plus à OneSignal.
  g.adminMessages(); assert.equal(g.lus.length, 1);
  // Réservé aux comptes ejem.tn.
  g.utilisateur = 'pirate@gmail.com';
  assert.throws(() => g.adminMessage('Coucou'), /réservé/);
});

test('abonnement refusé par OneSignal : le chauffeur repasse en ✗ ; échec signalé à l\'admin, message gardé dans la page', () => {
  const g = preparer('2026-12-20');
  g.appel({ action: 'push', jeton: jeton(g, 'mohamed'), id: ABO[0] });
  g.appel({ action: 'push', jeton: jeton(g, 'moheddine'), id: ABO[1] });
  g.utilisateur = 'fares@ejem.tn';
  g.reponse = () => ({ id: 'n1', errors: { invalid_player_ids: [ABO[1]] } });
  const r = g.adminMessage('Route fermée');
  assert.equal(r.messages[0].envoyes, 1);
  assert.deepEqual(r.chauffeurs.map((c) => c.actif), [true, false, false]);
  g.reponse = () => ({ id: '', errors: ['All included players are not subscribed'] });
  assert.match(g.adminMessage('Deuxième').avertissement, /Gardé dans la page Notifications.*not subscribed/);
  const m = g.adminMessages();
  assert.match(m.messages[0].erreur, /not subscribed/); assert.equal(m.chauffeurs[0].actif, false);
  // Plus personne d'abonné : rien ne part vers OneSignal, mais le message reste dans la page de chaque chauffeur.
  const n = g.envois.length;
  assert.match(g.adminMessage('Troisième').avertissement, /Aucun téléphone abonné/); assert.equal(g.envois.length, n);
  // Pas de clés : même chose, message clair.
  g.appel({ action: 'push', jeton: jeton(g, 'nidhal'), id: ABO[2] });
  delete g.props.ONESIGNAL_KEY;
  assert.match(g.adminMessage('Quatrième').avertissement, /OneSignal non configuré/);
  assert.equal(g.adminMessages().configure, false);
  assert.deepEqual(g.appel({ action: 'notifs', jeton: jeton(g, 'nidhal') }).notifs.map((x) => x.texte), ['Quatrième', 'Troisième', 'Deuxième', 'Route fermée']);
});

test('rappels automatiques en notification : document à renouveler et réparation en retard, sans bloquer les e-mails', () => {
  const g = preparer('2026-12-20');
  g.appel({ action: 'push', jeton: jeton(g, 'mohamed'), id: ABO[0] });
  const jm = jeton(g, 'moheddine');
  g.appel({ action: 'push', jeton: jm, id: ABO[1] });
  // Assurance du Ducato le 05/01 : 16 jours, seuil « 30 j ».
  g.alertesQuotidiennes();
  assert.equal(g.envois.length, 1);
  assert.deepEqual(g.envois[0].corps.include_subscription_ids, [ABO[0]]);
  assert.equal(g.envois[0].corps.headings.en, 'Rappel');
  assert.match(g.envois[0].corps.contents.en, /^Document à renouveler : Fiat Ducato 8812 TU 240 : Assurance expire dans 16 j/);
  assert.ok(g.mails.some((m) => m.to === 'mohamed@ejem.tn' && /document à renouveler/.test(m.subject)), 'e-mail toujours envoyé');
  g.alertesQuotidiennes(); assert.equal(g.envois.length, 1, 'un seul rappel par seuil, comme l\'e-mail');
  // Réparation : rappel hebdomadaire après le délai, au chauffeur concerné seulement.
  g.appel({ action: 'signaler', jeton: jm, urgence: 'urgent', problemes: ['Crevaison'] });
  g.aujourdhui_ = () => '2026-12-28'; g.alertesQuotidiennes();
  const rep = g.envois[g.envois.length - 1].corps;
  assert.deepEqual(rep.include_subscription_ids, [ABO[1]]);
  assert.match(rep.contents.en, /^Réparation en retard de 1 j sur Citroën Jumper \(Crevaison\)/);
  assert.equal(g.lire_onglet_('Messages').filter((m) => m.type === 'rappel').length, 2);
  // Les rappels n'apparaissent pas dans la liste « Messages envoyés » de l'admin.
  g.utilisateur = 'fares@ejem.tn'; assert.equal(g.adminMessages().messages.length, 0);
  // OneSignal en panne : l'e-mail part quand même.
  g.reseau = () => { throw new Error('OneSignal injoignable'); };
  const avant = g.mails.length;
  g.aujourdhui_ = () => '2027-01-04'; g.alertesQuotidiennes();
  assert.ok(g.mails.length > avant);
  assert.ok(g.lire_onglet_('Journal').some((l) => l.action === 'rappel en échec'));
});

test('page Notifications : messages et versions pour tous, rappels pour le seul concerné, pastille de non lus, 3 mois', () => {
  const g = preparer('2026-12-20');
  g.appel({ action: 'push', jeton: jeton(g, 'mohamed'), id: ABO[0] });
  g.utilisateur = 'fares@ejem.tn';
  // Ancien message de plus de 3 mois : plus montré.
  g.ajouter_('Messages', { id: 'vieux', envoye_le: '2026-09-01T08:00:00.000Z', par: 'fares@ejem.tn', type: 'manuel', texte: 'Vieux message' });
  g.adminMessage('Inventaire samedi 8 h');
  g.alertesQuotidiennes(); // rappel assurance du Ducato pour Mohamed seulement
  const jn = jeton(g, 'nidhal'), jm = jeton(g, 'mohamed');
  // Nidhal n'a pas activé les notifications : il voit quand même le message, pas le rappel de Mohamed.
  assert.equal(g.appel({ action: 'accueil', jeton: jn }).push.nonLus, 1);
  assert.equal(g.appel({ action: 'accueil', jeton: jm }).push.nonLus, 2);
  const r = g.appel({ action: 'notifs', jeton: jm });
  assert.deepEqual(r.notifs.map((n) => n.type).sort(), ['bureau', 'rappel']);
  assert.equal(r.vu, '');
  assert.equal(g.appel({ action: 'notifs', jeton: jn }).notifs.length, 1);
  // Page ouverte : la pastille disparaît.
  assert.equal(g.appel({ action: 'accueil', jeton: jm }).push.nonLus, 0);
  assert.notEqual(g.appel({ action: 'notifs', jeton: jm }).vu, '');
  // Nouvelle version : texte préparé, relu par l'admin, annoncé une seule fois.
  const v = g.adminMessages().version;
  assert.equal(v.annoncee, false); assert.ok(v.notes.length <= v.max); assert.equal(v.max, 300);
  assert.throws(() => g.adminVersion('x'.repeat(301)), /300 caractères/);
  const n = g.envois.length;
  for (const t = Date.now(); Date.now() <= t + 1;) { } // la version part après la lecture de la page
  const a = g.adminVersion('Version ' + v.num + ' : nouvelle page Notifications.');
  assert.equal(g.envois.length, n + 1); assert.equal(g.envois[n].corps.headings.en, 'Nouvelle version');
  assert.equal(a.version.annoncee, true);
  assert.equal(a.messages[0].type, 'version'); assert.equal(a.messages[1].type, 'bureau');
  assert.throws(() => g.adminVersion('encore'), /déjà annoncée/);
  assert.equal(g.lire_onglet_('Messages').find((m) => m.type === 'version').version, v.num);
  assert.equal(g.appel({ action: 'notifs', jeton: jn }).notifs[0].type, 'version');
  assert.equal(g.appel({ action: 'accueil', jeton: jm }).push.nonLus, 1);
});
