// Action « pilotage » appelée par EJEM Pilotage : secret, KPI par véhicule, historique, test des clés IA.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');

function preparer(g) {
  g.installer();
  g.ajouter_('Vehicules', { id: '3', nom: 'Iveco Daily', immat: '4212 TU 240', type: 'camion', unite: 'km', compteur: '116119', objectif: '14.5',
    solde_desire: '1500', solde: '842.25', solde_date: '2026-12-04', vid_intervalle: '10000', vid_compteur: '100000', doc_assurance: '2026-11-28', doc_visite: '2027-05-01', chauffeur_email: 'nidhal@ejem.tn', statut: 'Actif' });
  g.ajouter_('Vehicules', { id: '9', nom: 'Ancien', immat: '1 TU 1', type: 'camion', unite: 'km', statut: 'Retiré' });
  g.ajouter_('Chauffeurs', { email: 'nidhal@ejem.tn', prenom: 'Nidhal', nom: 'Z', vehicule_id: '3', statut: 'Actif', permis_exp: '2030-01-01' });
  const plein = (id, date, compteur, litres, montant, statut) => g.ajouter_('Pleins', { id, envoye_le: date, date, mois: date.slice(0, 7), vehicule_id: '3',
    type: 'Carburant', litres, montant, compteur, statut: statut || 'Validé', alertes: statut === 'À vérifier' ? 'écart' : '' });
  plein('p1', '2026-10-28', '113000', '60', '132');
  plein('p2', '2026-11-10', '114000', '150', '330');
  plein('p3', '2026-11-28', '115000', '140', '308');
  plein('p4', '2026-12-04', '116119', '61', '134.5', 'À vérifier');
}

test('pilotage : secret obligatoire, rien de lu sans lui', () => {
  const g = google('2026-12-15'); preparer(g);
  assert.match(g.appel({ action: 'pilotage', secret: 'x' }).erreur, /Pilotage refusé/);
  g.props.PILOTAGE_SECRET = 'S';
  assert.match(g.appel({ action: 'pilotage', secret: 'mauvais' }).erreur, /Pilotage refusé/);
});

test('pilotage : 6 KPI par véhicule actif, objectif et budget, alertes ouvertes', () => {
  const g = google('2026-12-15'); preparer(g); g.props.PILOTAGE_SECRET = 'S';
  const r = g.appel({ action: 'pilotage', secret: 'S' });
  assert.ok(r.ok, r.erreur);
  assert.equal(r.mois, '2026-12');
  assert.equal(r.vehicules.length, 1, 'véhicule retiré exclu');
  const v = r.vehicules[0];
  assert.deepEqual([v.id, v.unite, v.objectif, v.budget, v.depense, v.km], ['3', 'km', 14.5, 1500, 134.5, 1119]);
  assert.deepEqual([v.solde, v.soldeDate], [842.25, '2026-12-04'], 'dernier solde carte connu');
  assert.equal(typeof v.score, 'number');
  // 1 plein à vérifier + vidange dépassée (116119 > 110000) + assurance échue
  assert.equal(v.alertes, 3);
  const nov = g.appel({ action: 'pilotage', secret: 'S', mois: '2026-11' }).vehicules[0];
  assert.deepEqual([nov.depense, nov.km], [638, 2000]);
  assert.equal(g.appel({ action: 'pilotage', secret: 'S', mois: '2027-03' }).mois, '2026-12', 'mois futur refusé');
});

test('pilotage : historique des mois passés (pas le mois en cours)', () => {
  const g = google('2026-12-15'); preparer(g); g.props.PILOTAGE_SECRET = 'S';
  const h = g.appel({ action: 'pilotage', secret: 'S', historique: 12 }).historique;
  assert.equal(Object.keys(h).length, 12);
  assert.equal(h['2026-12'], undefined);
  assert.deepEqual(h['2026-11'].map((x) => [x.id, x.depense, x.km]), [['3', 638, 2000]]);
  assert.deepEqual(h['2026-06'], []);
});

test('pilotage : test des clés Gemini et Mistral, aucune clé renvoyée', () => {
  const g = google('2026-12-15'); preparer(g); g.props.PILOTAGE_SECRET = 'S';
  let t = g.appel({ action: 'pilotage', secret: 'S', test: true });
  assert.deepEqual([t.cles.gemini.ok, t.cles.mistral.ok], [false, false]);
  assert.match(t.cles.gemini.texte, /Aucune clé/);
  g.props.GEMINI_KEY = 'GEM-SECRETE'; g.props.MISTRAL_KEY = 'MIS-SECRETE';
  const vus = [];
  g.reseau = (u, o) => { vus.push([u, o.method || 'get']); return { getResponseCode: () => (u.includes('mistral') ? 401 : 200), getContentText: () => '{}' }; };
  t = g.appel({ action: 'pilotage', secret: 'S', test: true });
  assert.equal(t.cles.gemini.ok, true);
  assert.equal(t.cles.mistral.ok, false); assert.match(t.cles.mistral.texte, /401.*invalide/);
  assert.ok(vus.every(([u, m]) => m === 'get' && !u.includes('SECRETE')), 'simple lecture de la liste des modèles, clé hors URL');
  assert.ok(!JSON.stringify(t).includes('SECRETE'));
  g.reseau = () => { throw new Error('DNS'); };
  assert.match(g.appel({ action: 'pilotage', secret: 'S', test: true }).cles.gemini.texte, /injoignable/);
});
