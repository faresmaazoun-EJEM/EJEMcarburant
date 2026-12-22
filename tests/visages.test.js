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

test('reprise d\'Odoo par EJEM Stock : CIN, photo, code personnalisé gardé, départ coupé, rien si déjà à jour', () => {
  const g = preparer(), h = (sel, c) => g.hash_(sel, c), T = ['id', 'employe_id', 'nom', 'sel', 'pin_hash', 'pin_source', 'actif', 'parti'];
  g.feuilles.Chauffeurs.d.length = 1;
  [['nidhal', 'Nidhal', 'Zouaoui', '3'], ['reception', 'Mohamed', 'Ben Hadj Mbarek', '4'], ['x', 'Inconnu', 'Du Bureau', '3']].forEach(([e, prenom, nom, v]) => g.ajouter_('Chauffeurs', { email: e + '@ejem.tn', prenom, nom, vehicule_id: v, statut: 'Actif' }));
  assert.throws(() => g.adminReprendreOdoo(), /pas encore réglée/);
  g.alertesQuotidiennes(); assert.equal(g.lire_onglet_('Journal').some((j) => /reprise/.test(j.action)), false, 'non réglé : silencieux le matin');
  g.props.STOCK_SHEET_ID = 'STOCK'; g.props.STOCK_TEL = 'https://exemple.tn/stock/#tel=cle ';
  g.stock = [T, ['M22', '22', 'Nidhal ZOUAOUI', 's1', h('s1', '01112223'), 'CIN', 'oui', ''], ['M5', '5', 'Mohamed Bel Hadj Mbarek', 's2', h('s2', '04445556'), 'CIN', 'oui', '']];
  const png = 'iVBORw0KGgoAAAANSUhEUg==', vus = [];
  g.reseau = (u, o) => { vus.push([u, JSON.parse(o.payload)]); return { getContentText: () => JSON.stringify({ ok: true, gens: [{ id: 'M22', nom: 'Nidhal', photo: png }, { id: 'M5', nom: 'Mohamed', photo: '' }] }) }; };
  const pre = g.appel({ action: 'visages' }).gens; assert.equal(pre.length, 0);
  let r = g.adminReprendreOdoo();
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { codes: ['Nidhal', 'Mohamed'], photos: ['Nidhal'], partis: [], absents: ['Inconnu'], erreur: '' });
  assert.match(vus[0][0], /script\.google\.com/); assert.deepEqual(vus[0][1], { action: 'visages', tel: 'cle' });
  const gens = g.appel({ action: 'visages' }).gens;
  assert.deepEqual(gens.map((x) => [x.nom, x.cin, x.photo && x.photo.slice(0, 15)]), [['Mohamed', true, null], ['Nidhal', true, 'data:image/png;']]);
  const c = g.appel({ action: 'connexion_visage', id: gens[1].id, pin: '01112223' }); assert.equal(c.ok, true, c.erreur);
  r = g.adminReprendreOdoo(); assert.equal(r.codes.length + r.photos.length, 0);

  g.adminPin('reception@ejem.tn', '4321'); g.adminReprendreOdoo();
  assert.equal(g.appel({ action: 'connexion_visage', id: gens[0].id, pin: '4321' }).ok, true, 'code personnalisé gardé');
  g.reseau = () => { throw new Error('panne'); };
  g.stock[1][6] = 'non'; r = g.adminReprendreOdoo();
  assert.match(r.erreur, /panne/); assert.equal(r.partis.length, 0, 'coupé à la main dans Stock, sans départ : pas concerné');
  g.stock[1][7] = '2026-12-22'; g.mails.length = 0; g.repriseQuotidienne_();
  assert.match(g.mails[0].subject, /Accès coupé : Nidhal/);
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).erreur, 'SESSION');
  g.utilisateur = 'pirate@gmail.com'; assert.throws(() => g.adminReprendreOdoo(), /réservé/);
});

test('reprise d\'Odoo : un code CIN déjà connecté ne ferme pas la session, deux homonymes ne sont pas devinés', () => {
  const g = preparer(); g.props.STOCK_SHEET_ID = 'STOCK';
  g.majLigne_('Chauffeurs', 'email', 'riadh@ejem.tn', { code_source: '' }); // PIN d'avant la v4.11
  const c = g.appel({ action: 'connexion', email: 'riadh@ejem.tn', pin: '4321' });
  const T = ['id', 'employe_id', 'nom', 'sel', 'pin_hash', 'pin_source', 'actif', 'parti'];
  g.stock = [T, ['M3', '3', 'Riadh Zouaoui', 's', g.hash_('s', '07778889'), 'CIN', 'oui', ''], ['M1', '1', 'nidhal zouaoui', 's', 'x', 'CIN', 'oui', ''], ['M2', '2', 'nidhal b zouaoui', 's', 'y', 'CIN', 'oui', '']];
  const r = g.adminReprendreOdoo();
  assert.ok(r.codes.includes('riadh') && r.absents.includes('nidhal')); assert.match(r.erreur, /Photos non reprises/);
  assert.equal(g.appel({ action: 'accueil', jeton: c.jeton }).ok, true);
  assert.equal(g.trouver_('Chauffeurs', 'email', 'riadh@ejem.tn').pin, '');
});
