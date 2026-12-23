// Vitesse du serveur : chaque accès au classeur, à Drive ou aux propriétés coûte du temps sur le vrai serveur Google.
// Ces tests comptent les accès d'une action (services simulés) et vérifient qu'une lecture faite après une écriture voit l'écriture.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const google = require('./google-simule.js');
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
  assert.equal(c.ok, true, c.erreur);
  const val = (v) => Object.assign({ date: auj, litres: 40, prix: 2.205, montant: 88.2, carte: '0107' }, v);
  const plein = (v, x) => g.appel(Object.assign({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo, valeurs: val(v) }, x));
  return { g, c, id, plein, val };
}
/** Accès faits par un appel : { ouv, lect, lectPlage, ecr, prop, drive, cache }. */
function mesurer(g, f) {
  const av = Object.assign({}, g.compte), r = f(), d = {};
  Object.keys(g.compte).forEach((k) => { d[k] = g.compte[k] - av[k]; });
  return { r, d };
}
/** Une grande photo (comme celle d'un véhicule, 1 200 px) rangée dans le Drive simulé. */
function grandePhoto(g, id, ko) {
  const octets = Buffer.alloc(ko * 1000, 7); octets[0] = 0xff; octets[1] = 0xd8;
  g.fichiers[id] = { getBytes: () => octets };
  return 'data:image/jpeg;base64,' + octets.toString('base64');
}

test('chaque action ouvre le classeur une seule fois et lit chaque onglet au plus une fois avant d\'écrire', () => {
  const { g, c, plein } = parc();
  assert.equal(plein({ compteur: 115500 }).ok, true);
  const op = g.lire_onglet_('Pleins')[0].id;
  const appels = {
    visages: { action: 'visages' },
    accueil: { action: 'accueil', jeton: c.jeton },
    historique: { action: 'historique', jeton: c.jeton },
    documents: { action: 'documents', jeton: c.jeton },
    problemes: { action: 'problemes', jeton: c.jeton },
    notifs: { action: 'notifs', jeton: c.jeton },
    controler: { action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: { date: '2026-12-05', litres: 30, prix: 2.205, montant: 66.15, compteur: 115900 } },
    enregistrer: { action: 'enregistrer', jeton: c.jeton, type: 'Carburant', ticket: photo, compteurPhoto: photo, valeurs: { date: '2026-12-05', litres: 30, prix: 2.205, montant: 66.15, compteur: 115900 } },
    modifier: { action: 'modifier', jeton: c.jeton, id: op, type: 'Carburant', valeurs: { date: '2026-12-05', litres: 41, prix: 2.205, montant: 90.405, compteur: 115500 } },
    annuler: { action: 'annuler', jeton: c.jeton, id: op }
  };
  const lectureSeule = ['visages', 'accueil', 'historique', 'documents', 'problemes', 'controler'];
  Object.keys(appels).forEach((nom) => {
    const { r, d } = mesurer(g, () => g.appel(appels[nom]));
    assert.equal(r.ok, true, nom + ' : ' + r.erreur);
    assert.equal(d.ouv, 1, nom + ' : classeur ouvert ' + d.ouv + ' fois');
    // Une action qui ne fait que lire lit chaque onglet une fois : l'accueil en lit 7 (sessions, chauffeurs, véhicules, pleins, documents, problèmes, messages).
    if (lectureSeule.indexOf(nom) >= 0) { assert.ok(d.lect <= 7, nom + ' : ' + d.lect + ' lectures d\'onglet'); assert.equal(d.ecr, 0, nom + ' écrit'); }
  });
  const { d } = mesurer(g, () => g.appel(Object.assign({}, appels.accueil)));
  assert.ok(d.prop <= 3, 'accueil : ' + d.prop + ' lectures de propriétés');
});

test('dans un même appel, une lecture faite après une écriture voit l\'écriture', () => {
  const { g, id } = parc();
  g.ajouterCode(`function essaiMemoire_(id) {
    var r = {};
    r.avant = trouver_('Vehicules', 'id', id).compteur;
    majLigne_('Vehicules', 'id', id, { compteur: '120000', solde: '77.5' });
    r.apres = trouver_('Vehicules', 'id', id).compteur; r.solde = trouver_('Vehicules', 'id', id).solde;
    r.journalAvant = lire_onglet_('Journal').length;
    ajouter_('Journal', { date: 'x', qui: 'test', action: 'essai', detail: '' });
    r.journalApres = lire_onglet_('Journal').length;
    var p = params_(); r.prixAvant = p.prix_connus; p.prix_connus = '9.999'; ecrireParams_(p);
    r.prixApres = params_().prix_connus;
    ajouter_('Sessions', { jeton: 'j1', email: 'riadh@ejem.tn', expire: '2999-01-01T00:00:00.000Z' });
    r.sessionAvant = trouver_('Sessions', 'jeton', 'j1').expire;
    fermerSessions_('riadh@ejem.tn');
    r.sessionApres = trouver_('Sessions', 'jeton', 'j1').expire;
    nettoyerSessions_();
    r.sessionsRestantes = lire_onglet_('Sessions').filter(function (x) { return x.jeton; }).length;
    return r;
  }`);
  const r = g.essaiMemoire_(String(id));
  assert.equal(r.avant, '115000'); assert.equal(r.apres, '120000'); assert.equal(r.solde, '77.5');
  assert.equal(r.journalApres, r.journalAvant + 1);
  assert.notEqual(r.prixAvant, '9.999'); assert.equal(r.prixApres, '9.999');
  assert.equal(r.sessionAvant, '2999-01-01T00:00:00.000Z'); assert.match(r.sessionApres, /^1970/);
  assert.equal(r.sessionsRestantes, 0, 'sessions fermées puis effacées');
});

test('les lignes lues deux fois dans un même appel ne partagent rien : en changer une ne change pas l\'autre', () => {
  const { g, id } = parc();
  g.ajouterCode(`function essaiCopies_(id) {
    var a = trouver_('Vehicules', 'id', id); a.compteur = 'abîmé'; a.nom = 'autre';
    var b = trouver_('Vehicules', 'id', id);
    return b.compteur + ' ' + b.nom;
  }`);
  assert.equal(g.essaiCopies_(String(id)), '115000 Doblo');
});

test('un appel voit ce qu\'un autre appel a écrit juste avant', () => {
  const { g, c, id } = parc();
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).vehicule.compteur, 115000);
  g.adminEnregistrerVehicule(Object.assign({}, g.trouver_('Vehicules', 'id', String(id)), { compteur: '116000' }));
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).vehicule.compteur, 116000);
});

test('majLigne_ : une écriture par suite de colonnes voisines, valeurs au bon endroit, colonne inconnue créée', () => {
  const { g, id } = parc();
  const t = g.feuilles.Vehicules.d[0], ligne = () => g.feuilles.Vehicules.d[1];
  const voisines = ['solde', 'solde_date'].every((k) => t.indexOf(k) >= 0) && Math.abs(t.indexOf('solde') - t.indexOf('solde_date')) === 1;
  assert.ok(voisines, 'solde et solde_date sont deux colonnes voisines du registre');
  let m = mesurer(g, () => g.majLigne_('Vehicules', 'id', String(id), { solde: '12.5', solde_date: '2026-12-04' }));
  assert.equal(m.d.ecr, 1, 'deux colonnes voisines : une seule écriture');
  assert.equal(ligne()[t.indexOf('solde')], '12.5'); assert.equal(ligne()[t.indexOf('solde_date')], '2026-12-04');
  m = mesurer(g, () => g.majLigne_('Vehicules', 'id', String(id), { nom: 'Doblo 2', compteur: '115100', solde: '', statut: undefined }));
  assert.equal(ligne()[t.indexOf('nom')], 'Doblo 2'); assert.equal(ligne()[t.indexOf('compteur')], '115100');
  assert.equal(ligne()[t.indexOf('solde')], ''); assert.equal(ligne()[t.indexOf('statut')], '', 'valeur absente : cellule vidée, comme avant');
  assert.equal(ligne()[t.indexOf('immat')], '1 TU 1', 'les autres cellules ne bougent pas');
  g.majLigne_('Vehicules', 'id', String(id), { couleur: 'blanc' });
  assert.equal(g.feuilles.Vehicules.d[0].indexOf('couleur'), g.feuilles.Vehicules.d[0].length - 1);
  assert.equal(g.trouver_('Vehicules', 'id', String(id)).couleur, 'blanc');
  assert.throws(() => g.majLigne_('Vehicules', 'id', 'inconnu', { nom: 'x' }), /Introuvable/);
});

test('ajouter_ : lit seulement l\'en-tête de l\'onglet, pas tout l\'onglet', () => {
  const { g } = parc();
  for (let i = 0; i < 5; i++) g.ajouter_('Journal', { date: 'd' + i, qui: 'q', action: 'a', detail: '' });
  const n = g.feuilles.Journal.d.length;
  const m = mesurer(g, () => g.ajouter_('Journal', { date: 'fin', qui: 'q', action: 'dernier', detail: 'x', inconnu: 'ignoré' }));
  assert.equal(m.d.lect, 0, 'aucune lecture de tout l\'onglet'); assert.equal(m.d.lectPlage, 1); assert.equal(m.d.ecr, 1);
  assert.equal(g.feuilles.Journal.d.length, n + 1);
  const der = g.lire_onglet_('Journal').pop();
  assert.equal(der.date, 'fin'); assert.equal(der.action, 'dernier'); assert.equal(der.detail, 'x');
});

test('grande photo de véhicule : gardée en morceaux, Drive n\'est relu ni à l\'accueil suivant ni dans l\'admin', () => {
  const { g, c, id } = parc();
  const attendu = grandePhoto(g, 'GRANDE', 230);
  g.majLigne_('Vehicules', 'id', String(id), { photo_id: 'GRANDE' });
  assert.ok(attendu.length > 250000, 'la photo dépasse largement les 100 Ko permis par valeur gardée');
  let m = mesurer(g, () => g.appel({ action: 'accueil', jeton: c.jeton }));
  assert.equal(m.r.vehicule.photo, attendu); assert.equal(m.d.drive, 1, 'première fois : lue dans Drive');
  m = mesurer(g, () => g.appel({ action: 'accueil', jeton: c.jeton }));
  assert.equal(m.r.vehicule.photo, attendu, 'photo recollée à l\'identique'); assert.equal(m.d.drive, 0, 'ensuite : plus de lecture Drive');
  m = mesurer(g, () => g.adminDonnees());
  assert.equal(m.d.drive, 0, 'admin : photo prise dans la mémoire');
  // Un morceau a disparu de la mémoire (Google peut en retirer) : la photo est relue entière dans Drive, jamais servie tronquée.
  const cle = Object.keys(g.garde).filter((k) => /^photo:GRANDE:\d+$/.test(k))[1];
  assert.ok(cle, 'la photo est gardée en plusieurs morceaux');
  delete g.garde[cle];
  m = mesurer(g, () => g.appel({ action: 'accueil', jeton: c.jeton }));
  assert.equal(m.r.vehicule.photo, attendu); assert.equal(m.d.drive, 1);
  m = mesurer(g, () => g.appel({ action: 'accueil', jeton: c.jeton }));
  assert.equal(m.d.drive, 0, 'et elle est de nouveau gardée');
});

test('petite photo (visage) : gardée d\'un seul bloc, comme avant', () => {
  const { g } = parc();
  const attendu = grandePhoto(g, 'PETITE', 20);
  g.ajouterCode('function essaiPhoto_(id) { return photo_(id); }');
  assert.equal(g.essaiPhoto_('PETITE'), attendu);
  assert.equal(g.garde['photo:PETITE'], attendu);
  const m = mesurer(g, () => g.essaiPhoto_('PETITE'));
  assert.equal(m.r, attendu); assert.equal(m.d.drive, 0);
  assert.equal(g.essaiPhoto_(''), null);
});

test('photo du véhicule déjà sur le téléphone : le serveur ne la renvoie pas, sauf si elle a changé', () => {
  const { g, c, id } = parc();
  const p1 = grandePhoto(g, 'P1', 150), p2 = grandePhoto(g, 'P2', 151);
  g.majLigne_('Vehicules', 'id', String(id), { photo_id: 'P1' });
  // Ancienne page (elle ne dit pas quelle photo elle a) : tout est renvoyé, comme avant.
  const a = g.appel({ action: 'accueil', jeton: c.jeton });
  assert.equal(a.vehicule.photo, p1); assert.match(a.vehicule.photo_v, /^[A-Za-z0-9]{8,}$/);
  assert.equal(a.vehicule.photo_v.indexOf('P1'), -1, 'l\'identifiant Drive de la photo ne part pas vers le téléphone');
  // Le téléphone a déjà cette photo : rien à renvoyer, ni Drive ni mémoire partagée à lire.
  let m = mesurer(g, () => g.appel({ action: 'accueil', jeton: c.jeton, photo: a.vehicule.photo_v }));
  assert.equal(m.r.ok, true, m.r.erreur); assert.equal(m.r.vehicule.photo, null); assert.equal(m.r.vehicule.photo_v, a.vehicule.photo_v);
  assert.equal(m.d.drive, 0); assert.equal(m.d.cache, 0);
  assert.ok(JSON.stringify(m.r).length < 5000, 'la réponse de l\'accueil redevient légère');
  // L'admin change la photo : le téléphone reçoit la nouvelle.
  g.majLigne_('Vehicules', 'id', String(id), { photo_id: 'P2' });
  const b = g.appel({ action: 'accueil', jeton: c.jeton, photo: a.vehicule.photo_v });
  assert.equal(b.vehicule.photo, p2); assert.notEqual(b.vehicule.photo_v, a.vehicule.photo_v);
  // Connexion : même règle.
  const cx = g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '1234', photo: b.vehicule.photo_v });
  assert.equal(cx.ok, true, cx.erreur); assert.equal(cx.vehicule.photo, null); assert.equal(cx.vehicule.photo_v, b.vehicule.photo_v);
  // Véhicule sans photo : pas de version, pas de photo.
  g.majLigne_('Vehicules', 'id', String(id), { photo_id: '' });
  const s = g.appel({ action: 'accueil', jeton: c.jeton, photo: b.vehicule.photo_v });
  assert.equal(s.vehicule.photo, null); assert.equal(s.vehicule.photo_v, '');
});

test('clôture du mois : un réglage changé par l\'admin pendant l\'envoi de l\'e-mail n\'est pas écrasé', () => {
  const { g, plein } = parc('2026-11-28');
  assert.equal(plein({ compteur: 115400, solde: 1000, date: '2026-11-27' }).ok, true);
  const envoyer = g.MailApp.sendEmail;
  // Pendant que la clôture envoie son e-mail (plusieurs secondes sur le vrai serveur), l'admin change le prix du litre.
  g.MailApp.sendEmail = (m) => {
    const l = g.feuilles.Parametres.d.find((x) => x[0] === 'prix_connus'); l[1] = '2.999';
    envoyer(m);
  };
  vm.runInContext("aujourdhui_ = function () { return '2026-12-02'; }", g);
  g.alertesQuotidiennes();
  assert.deepEqual(g.moisClos_(), ['2026-11'], 'le mois est bien clos');
  assert.equal(g.params_().prix_connus, '2.999', 'le prix changé entre-temps est gardé');
});

test('un onglet gardé ne sert que 2 secondes : ensuite il est relu dans le classeur', () => {
  const { g, id } = parc();
  const col = g.feuilles.Vehicules.d[0].indexOf('compteur'), vrai = Date.now;
  let decalage = 0;
  // « autre » imite un autre appel (admin, autre téléphone) qui écrit dans le classeur pendant celui-ci.
  g.autre = () => { g.feuilles.Vehicules.d[1][col] = '119999'; };
  g.avancer = (ms) => { decalage += ms; };
  g.ajouterCode(`function essaiDuree_(id) {
    var r = [trouver_('Vehicules', 'id', id).compteur];
    autre();
    r.push(trouver_('Vehicules', 'id', id).compteur);   // dans la même seconde : valeur gardée
    avancer(2100);
    r.push(trouver_('Vehicules', 'id', id).compteur);   // plus de 2 secondes après : relu
    return r;
  }`);
  Date.now = () => vrai() + decalage;
  try { assert.deepEqual(Array.from(g.essaiDuree_(String(id))), ['115000', '115000', '119999']); } finally { Date.now = vrai; }
});

test('modifier un ticket : la fiche du véhicule est relue juste avant, un changement fait entre-temps est respecté', () => {
  const { g, c, id, plein } = parc();
  assert.equal(plein({ compteur: 115500, solde: 400 }).ok, true);
  const op = g.lire_onglet_('Pleins')[0], t = g.feuilles.Vehicules.d[0];
  // Pendant l'envoi des photos de la correction, l'admin recharge la carte : le solde de la fiche change.
  const dossier = g.DriveApp.getFolderById;
  g.DriveApp.getFolderById = (x) => { g.feuilles.Vehicules.d[1][t.indexOf('solde')] = '900'; return dossier(x); };
  const r = g.appel({ action: 'modifier', jeton: c.jeton, id: op.id, type: 'Carburant', ticket: photo, valeurs: { date: '2026-12-05', litres: 40, prix: 2.205, montant: 88.2, compteur: 115600 } });
  g.DriveApp.getFolderById = dossier;
  assert.equal(r.ok, true, r.erreur);
  const v = g.trouver_('Vehicules', 'id', String(id));
  assert.equal(v.solde, '900', 'le solde mis par l\'admin n\'est pas remplacé par l\'ancien');
  assert.equal(v.compteur, '115600');
});
