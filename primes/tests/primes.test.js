// Parcours du serveur Primes avec Google et Odoo simulés (données fictives) : npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const google = require('./google-simule.js');

/** Odoo fictif : 4 employés (dont 2 au dépôt, département 5), un congé, une commission. Lecture seulement. */
const EMPLOYES = [
  { id: 101, name: 'Salarié Alpha', department_id: [5, 'Dépôt'], job_title: 'Magasinier', active: true, user_id: false, date_start: '2019-03-01' },
  { id: 102, name: 'Salarié Bravo', department_id: [5, 'Dépôt'], job_title: 'Cariste', active: true, user_id: false, date_start: '2021-06-01' },
  { id: 103, name: 'Salarié Charlie', department_id: [7, 'Commercial'], job_title: 'Commercial', active: true, user_id: [9, 'Charlie'], date_start: '2018-01-15' },
  { id: 1, name: 'Gérant', department_id: [2, 'Direction'], job_title: 'Gérant', active: true, user_id: [2, 'Gérant'], date_start: '2010-01-01' }
];
const CHAMPS = (liste) => Object.fromEntries(liste.map((c) => [c, { type: 'char' }]));
const ODOO = {
  'hr.employee/fields_get': CHAMPS(['name', 'department_id', 'job_title', 'active', 'user_id', 'date_start', 'allocation_remaining_display']),
  'hr.employee/search_read': () => EMPLOYES,
  'hr.employee/search_count': 4,
  'hr.employee/read': (c) => c.ids.map((id) => ({ id, allocation_remaining_display: '12' })),
  'hr.leave/fields_get': CHAMPS(['employee_id', 'number_of_days', 'request_date_from', 'request_date_to']),
  'hr.leave/search_read': () => [{ employee_id: [102, 'Salarié Bravo'], number_of_days: 3, request_date_from: '2026-11-28' }],
  'sale.commission.report/fields_get': CHAMPS(['user_id', 'date_from', 'date_to', 'commission']),
  'sale.commission.report/search_read': () => [{ user_id: [9, 'Charlie'], commission: 412.5 }]
};

function demarrer() {
  const g = google('2026-11-20', ODOO);
  g.installer();
  g.definirCodes('111111', '222222');
  g.configurerOdoo('https://odoo.exemple/', 'base-test', 'cle-test');
  const d = g.appel({ action: 'connexion', code: '111111' }).jeton;
  const s = g.appel({ action: 'connexion', code: '222222' }).jeton;
  const D = (action, q = {}) => g.appel({ action, jeton: d, ...q });
  const S = (action, q = {}) => g.appel({ action, jeton: s, ...q });
  assert.equal(D('confirmerImport').ok, true);
  return { g, D, S };
}
const type = (g, nom) => g.table_('Types').find((t) => t.nom === nom).id;

test('codes : deux profils, code faux compté, blocage après 5 essais, session exigée', () => {
  const g = google('2026-11-20', ODOO);
  g.installer();
  assert.throws(() => g.definirCodes('123', '222222'), /6 à 12 chiffres/);
  assert.throws(() => g.definirCodes('111111', '111111'), /différents/);
  assert.throws(() => g.appliquerCodes(), /NOUVEAU_CODE_DIRECTION/);
  g.props.NOUVEAU_CODE_DIRECTION = '111111'; g.props.NOUVEAU_CODE_SAISIE = '222222';
  g.appliquerCodes();
  assert.equal('NOUVEAU_CODE_DIRECTION' in g.props, false, 'le code en clair est effacé');
  assert.equal(g.appel({ action: 'connexion', code: '111111' }).profil, 'Direction');
  assert.equal(g.appel({ action: 'connexion', code: '222222' }).profil, 'Saisie');
  assert.equal(JSON.stringify(g.props).includes('111111'), false, 'le code n\'est jamais stocké en clair');
  assert.match(g.appel({ action: 'accueil' }).erreur, /SESSION/);
  assert.match(g.appel({ action: 'accueil', jeton: 'faux' }).erreur, /SESSION/);
  for (let i = 0; i < 4; i++) assert.match(g.appel({ action: 'connexion', code: '999999' }).erreur, /incorrect/);
  assert.match(g.appel({ action: 'connexion', code: '999999' }).erreur, /bloqué/);
  assert.match(g.appel({ action: 'connexion', code: '111111' }).erreur, /bloqué/, 'même le bon code attend la fin du blocage');
});

test('droits : le profil Saisie ne reçoit jamais de montant, de commission ni de prêt', () => {
  const { g, D, S } = demarrer();
  const charlie = '103';
  D('creerMois', { mois: '2026-11' });
  D('reprendreOdoo', { mois: '2026-11' });
  D('enregistrerPret', { pret: { salarie_id: charlie, date: '2026-11-02', montant: '600', mensualite: '100', debut: '2026-11', motif: '' } });
  D('enregistrerDirection', { mois: '2026-11', lignes: [{ salarie_id: charlie, ajust_jours: '0', montant_adj: '-12,5', remarque: '' }] });
  const vueD = D('mois', { mois: '2026-11' }).lignes.find((l) => l.salarie_id === charlie);
  assert.equal(vueD.commission, 412.5);
  assert.equal(vueD.prime_brute, 400);
  const vueS = S('mois', { mois: '2026-11' });
  const texte = JSON.stringify(vueS);
  ['commission', 'montant', 'prime_brute', 'remboursements', 'remb', '412', 'totaux'].forEach((k) => assert.equal(texte.includes(k), false, 'fuite : ' + k));
  assert.equal(vueS.lignes.find((l) => l.salarie_id === '102').conges, 3, 'les congés restent visibles pour la saisie');
  const h = JSON.stringify(S('historique', { du: '2026-01', au: '2026-12' }));
  ['prime_brute', 'remb', '412'].forEach((k) => assert.equal(h.includes(k), false, 'fuite historique : ' + k));
  ['prets', 'enregistrerDirection', 'validerMois', 'pdf', 'types', 'salaries', 'changerCode', 'reprendreOdoo', 'echeancier'].forEach((a) =>
    assert.match(S(a, { mois: '2026-11' }).erreur, /réservé à la Direction/, a));
});

test('journal : contrôles des jours, doublons, calcul du mois et totaux', () => {
  const { g, D, S } = demarrer();
  const cont = type(g, 'Container vrac'), malus = type(g, 'Malus'), inv = type(g, 'Inventaire');
  const fiche = (jours, t = cont, lignes) => S('enregistrerEvenement', { evenement: { date: '2026-11-10', type_id: t, detail: 'Test', jours_defaut: jours, lignes: lignes || [{ salarie_id: '101', jours }] } });
  assert.match(fiche('-1').erreur, /négatifs/);
  assert.match(fiche('abc').erreur, /pas un nombre/);
  assert.match(fiche('0,25', malus).erreur, /négatifs/);
  assert.match(fiche('-0,3', malus).erreur, /pas de 0,25/);
  assert.match(fiche('-2', malus).erreur, /minimum/);
  assert.match(fiche('2', cont, [{ salarie_id: '101', jours: '2' }, { salarie_id: '101', jours: '2' }]).erreur, /deux fois/);
  assert.equal(fiche('2', cont, [{ salarie_id: '101', jours: '2' }, { salarie_id: '102', jours: '1,5' }]).ok, true);
  assert.equal(fiche('−0,25', malus, [{ salarie_id: '101', jours: '−0,25' }]).ok, true, 'signe moins typographique et virgule acceptés');
  S('enregistrerEvenement', { evenement: { date: '2026-12-01', type_id: cont, detail: 'Autre mois', lignes: [{ salarie_id: '101', jours: '2' }] } });

  S('creerMois', { mois: '2026-11' });
  assert.match(S('creerMois', { mois: '2026-11' }).erreur, /existe déjà/);
  assert.match(S('enregistrerEvaluations', { mois: '2026-11', lignes: [{ salarie_id: '101', evals: { [inv]: '5' } }] }).erreur, /maximum/);
  S('enregistrerEvaluations', { mois: '2026-11', lignes: [{ salarie_id: '101', evals: { [inv]: '1,5' } }] });
  D('enregistrerDirection', { mois: '2026-11', lignes: [{ salarie_id: '101', ajust_jours: '0,5', montant_adj: '150', remarque: 'ok' }] });
  const a = D('mois', { mois: '2026-11' }).lignes.find((l) => l.salarie_id === '101');
  assert.deepEqual([a.jours_prime, a.malus, a.net, a.prime_brute], [4, -0.25, 3.75, 150]);
  const ids = D('mois', { mois: '2026-11' }).lignes.map((l) => l.salarie_id);
  assert.equal(ids.includes('1'), false, 'le gérant est exclu par défaut');
  assert.deepEqual(ids.slice(0, 3), ['103', '101', '102'], 'tri par ancienneté');

  // Recalcul : les évaluations et montants restent.
  S('enregistrerEvenement', { evenement: { date: '2026-11-15', type_id: cont, detail: 'Encore', lignes: [{ salarie_id: '101', jours: '2' }] } });
  const b = D('calculerMois', { mois: '2026-11' }).lignes.find((l) => l.salarie_id === '101');
  assert.deepEqual([b.jours_prime, b.prime_brute, b.evals[inv]], [6, 150, 1.5]);

  // Mois validé : plus rien ne bouge, même un changement de barème.
  D('validerMois', { mois: '2026-11' });
  assert.match(S('enregistrerEvenement', { evenement: { date: '2026-11-16', type_id: cont, detail: 'Tard', lignes: [{ salarie_id: '101', jours: '2' }] } }).erreur, /validé/);
  assert.match(S('calculerMois', { mois: '2026-11' }).erreur, /validé/);
  const t = g.table_('Types').find((x) => x.id === cont);
  D('enregistrerType', { type: Object.assign({}, t, { defaut: '3' }) });
  assert.equal(D('mois', { mois: '2026-11' }).lignes.find((l) => l.salarie_id === '101').jours_prime, 6);
  assert.ok(D('modifications').lignes.some((l) => l.action === 'Type modifié' && /defaut 2 → 3/.test(l.detail)));
});

test('prêts : proposition non appliquée par défaut, montant modifiable, retenue à la validation', () => {
  const { g, D } = demarrer();
  const p = D('enregistrerPret', { pret: { salarie_id: '102', date: '2026-10-15', montant: '250', mensualite: '100', debut: '2026-11', motif: 'Avance' } });
  assert.equal(p.prets[0].reste, 250);
  assert.match(D('enregistrerPret', { pret: { salarie_id: '102', date: '2026-10-15', montant: '50', mensualite: '100', debut: '2026-11' } }).erreur, /dépasse/);
  const id = p.prets[0].id;
  D('creerMois', { mois: '2026-11' });
  let l = D('mois', { mois: '2026-11' }).lignes.find((x) => x.salarie_id === '102');
  assert.deepEqual([l.remboursements[0].propose, l.remboursements[0].applique, l.remb_total], [100, false, 0]);
  assert.match(D('enregistrerDirection', { mois: '2026-11', lignes: [], remboursements: [{ pret_id: id, montant: '300', applique: true }] }).erreur, /dépasse le reste dû/);
  l = D('enregistrerDirection', { mois: '2026-11', lignes: [], remboursements: [{ pret_id: id, montant: '80', applique: true }] }).lignes.find((x) => x.salarie_id === '102');
  assert.equal(l.remb_total, 80);
  assert.equal(D('prets').prets[0].reste, 250, 'rien n\'est retenu avant la validation');
  D('validerMois', { mois: '2026-11' });
  assert.equal(D('prets').prets[0].reste, 170);
  assert.match(D('supprimerPret', { id }).erreur, /validés/);
  const e = D('echeancier', { id }).lignes;
  assert.deepEqual(e.map((x) => [x.mois, x.retenu, x.etat, x.reste]),
    [['2026-11', 80, 'Retenu', 170], ['2026-12', 100, 'Prévu', 70], ['2027-01', 70, 'Prévu', 0]]);
  D('creerMois', { mois: '2026-12' });
  assert.equal(D('mois', { mois: '2026-12' }).lignes.find((x) => x.salarie_id === '102').remboursements[0].propose, 100);
  D('rouvrirMois', { mois: '2026-11' });
  assert.equal(D('prets').prets[0].reste, 250, 'remettre en brouillon annule la retenue');
});

test('Odoo : lecture seule absolue, import sans doublon, congés et commissions', () => {
  const { g, D } = demarrer();
  assert.throws(() => g.odooLire_('hr.employee', 'write', {}), /interdite/);
  assert.throws(() => g.odooLire_('hr.employee', 'unlink', {}), /interdite/);
  assert.throws(() => g.odooLire_('hr.employee', 'create', {}), /interdite/);
  assert.equal(g.table_('Salaries').length, 4);
  assert.equal(g.table_('Salaries').find((s) => s.id === '1').exclu, 'oui');
  const a = D('apercuImport');
  assert.deepEqual([a.nouveaux.length, a.changes.length], [0, 0], 'relancer l\'import ne crée pas de doublon');
  EMPLOYES.push({ id: 104, name: 'Salarié Delta', department_id: [5, 'Dépôt'], job_title: 'Chauffeur', active: true, user_id: false, date_start: '2026-11-01' });
  assert.equal(D('apercuImport').nouveaux.length, 1);
  assert.equal(g.table_('Salaries').length, 4, 'l\'aperçu n\'enregistre rien');
  D('confirmerImport');
  assert.equal(g.table_('Salaries').length, 5);
  EMPLOYES.pop();
  D('creerMois', { mois: '2026-11' });
  const m = D('reprendreOdoo', { mois: '2026-11' });
  assert.equal(m.lignes.find((l) => l.salarie_id === '103').commission, 412.5);
  assert.ok(m.odoo_le);
  assert.ok(g.appelsOdoo.every((c) => ['search_read', 'read', 'search_count', 'fields_get'].includes(c.methode)));
  const conges = g.appelsOdoo.find((c) => c.modele === 'hr.leave' && c.methode === 'search_read').corps.domain;
  assert.deepEqual(conges.filter((x) => x[0] === 'request_date_from'), [['request_date_from', '>=', '2026-11-01'], ['request_date_from', '<', '2026-12-01']]);
  assert.match(D('testerOdoo').message, /4 salariés/);
});

test('PDF : logo sur chaque rapport, jamais de commission sur le récap ni la fiche salarié', () => {
  const { g, D } = demarrer();
  const cont = type(g, 'Container vrac');
  D('enregistrerEvenement', { evenement: { date: '2026-11-10', type_id: cont, detail: 'Container fictif', lignes: [{ salarie_id: '103', jours: '2' }] } });
  D('creerMois', { mois: '2026-11' });
  D('reprendreOdoo', { mois: '2026-11' });
  D('enregistrerDirection', { mois: '2026-11', lignes: [{ salarie_id: '103', ajust_jours: '0', montant_adj: '87,5', remarque: '' }] });
  const pret = D('enregistrerPret', { pret: { salarie_id: '103', date: '2026-11-02', montant: '300', mensualite: '100', debut: '2026-11' } }).prets[0];
  const html = (q) => { const r = D('pdf', q); assert.equal(r.ok, true, r.erreur); assert.match(r.nom, /\.pdf$/); return Buffer.from(r.base64, 'base64').toString(); };
  const rapports = [
    { rapport: 'journal', mois: '2026-11' }, { rapport: 'journal', mois: '2026-11', salarie_id: '103' },
    { rapport: 'recap', mois: '2026-11' }, { rapport: 'fiches', mois: '2026-11', salarie_ids: ['103'] }, { rapport: 'fiches', mois: '2026-11' },
    { rapport: 'croisee', mois: '2026-11' }, { rapport: 'historique', du: '2026-01', au: '2026-12' },
    { rapport: 'historique', du: '2026-01', au: '2026-12', salarie_id: '103' }, { rapport: 'prets' },
    { rapport: 'echeancier', pret_id: pret.id }, { rapport: 'echeancier', salarie_id: '103' }
  ];
  rapports.forEach((q) => assert.match(html(q), new RegExp('data:image/png;base64,' + g.LOGO_PNG_B64.slice(0, 40).replace(/[+/]/g, '\\$&')), JSON.stringify(q)));
  const recap = html({ rapport: 'recap', mois: '2026-11' }), fiche = html({ rapport: 'fiches', mois: '2026-11', salarie_ids: ['103'] });
  [recap, fiche].forEach((h) => { assert.equal(/ommission/.test(h), false); assert.equal(h.includes('412,5'), false); });
  assert.ok(recap.includes('500,000'), 'prime brute = commission + montant');
  assert.ok(fiche.includes('Container fictif'));
  assert.match(D('pdf', { rapport: 'inconnu' }).erreur, /inconnu/);
});

test('page : le code de la page est valide et n\'appelle que des actions du serveur', () => {
  const src = fs.readFileSync(__dirname + '/../app.js', 'utf8');
  new vm.Script(src);
  const g = google('2026-11-20', ODOO);
  const appelees = [...src.matchAll(/api\('([a-zA-Z]+)'/g)].map((m) => m[1]);
  appelees.forEach((a) => assert.ok(a === 'connexion' || a === 'deconnexion' || a in g.actions_(), 'action inconnue côté serveur : ' + a));
  assert.equal(/localStorage/.test(src), false, 'rien n\'est gardé durablement dans le navigateur');
});
