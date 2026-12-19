// Panne du 19/12/2026 (Jumper) : photo du compteur absente envoyée aux IA, prix au litre mal lu par Mistral.
const test = require('node:test');
const assert = require('node:assert');
const google = require('./google-simule.js');
const L = require('../apps-script/Logique.gs');

function preparer(g) {
  g.installer();
  g.ajouter_('Vehicules', { id: '7', nom: 'Citroën Jumper Fourgon', immat: '3270 TU 263', type: 'camion', unite: 'km', carburant: 'Diesel', annee_modele: '2025',
    compteur: '13472', reservoir: '90', objectif: '9', solde_desire: '1100', solde: '789', solde_date: '2026-12-11', statut: 'Actif' });
  g.ajouter_('Chauffeurs', { email: 'moheddine@ejem.tn', prenom: 'Moheddine', nom: 'Dhaouadi', vehicule_id: '7', statut: 'Actif' });
  g.definirPin('moheddine@ejem.tn', '1234');
}
const photo = Buffer.from('jpeg').toString('base64');
const reponseGemini = (o) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });

test('« Lire » avec la seule photo du ticket : aucune image vide envoyée, le ticket est lu quand même', () => {
  const g = google('2026-12-19'); preparer(g);
  g.props.GEMINI_KEY = 'cle';
  const envoyes = [];
  g.reseau = (u, o) => { envoyes.push(JSON.parse(o.payload)); return reponseGemini({ montant: 158, prix: 2.205, litres: 71.66, compteur: null }); };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  for (const absent of [undefined, null, '', 'null']) {
    const q = { action: 'lire', jeton: c.jeton, ticket: photo };
    if (absent !== undefined) q.compteur = absent;
    const r = g.appel(q);
    assert.equal(r.ok, true, r.erreur);
    assert.equal(r.lu.montant, 158);
  }
  envoyes.forEach((p) => {
    const parts = p.contents[0].parts;
    assert.equal(parts.filter((x) => x.inline_data).length, 1, 'une seule image : le ticket');
    assert.match(parts[0].text, /compteur n'est pas fournie/);
  });
});

test('Gemini saturé : Mistral en secours avec le modèle des paramètres, sans image vide', () => {
  const g = google('2026-12-19'); preparer(g);
  g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  let mistral = null;
  g.reseau = (u, o) => {
    if (u.includes('mistral')) { mistral = JSON.parse(o.payload); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ choices: [{ message: { content: JSON.stringify({ montant: 158 }) } }] }) }; }
    return { getResponseCode: () => 503, getContentText: () => '{"error":{"code":503}}' };
  };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: null }).lu.montant, 158);
  assert.equal(mistral.model, 'mistral-medium-latest');
  const images = mistral.messages[0].content.filter((x) => x.type === 'image_url');
  assert.equal(images.length, 1); assert.ok(!images[0].image_url.endsWith('null'));
  g.adminParametres = g.adminParametres; g.utilisateur = 'contact@ejem.tn';
  g.adminParametres({ ia_secours: 'pixtral-large-latest' });
  g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo });
  assert.equal(mistral.model, 'pixtral-large-latest');
});

test('prix au litre inconnu chez Total : refusé avant l\'envoi ; 2,205 et 1,985 passent', () => {
  const connus = [2.205, 1.985];
  const p = (prix, litres, montant) => ({ type: 'Carburant', litres, prix, montant, compteur: 14364, solde_lu: 631 });
  const pb = L.plages(p(2.05, 32.7, 67.035), { reservoir: 90 }, {}, connus);
  assert.equal(pb.length, 1); assert.equal(pb[0].champ, 'prix'); assert.match(pb[0].texte, /2,05 DT inconnu chez Total \(2,205 ou 1,985 DT\)/);
  assert.deepEqual(L.plages(p(2.205, 71.66, 158), { reservoir: 90 }, {}, connus), []);
  assert.deepEqual(L.plages(p(1.985, 31.23, 62), { reservoir: 90 }, {}, connus), []);
  assert.deepEqual(L.plages(p(2.05, 32.7, 67.035), { reservoir: 90 }, {}), [], 'sans liste de prix : pas de contrôle');
});

test('serveur : contrôle avant envoi avec les prix des paramètres (modifiables par l\'admin)', () => {
  const g = google('2026-12-19'); preparer(g);
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  const val = (prix, litres, montant) => ({ date: '2026-12-19', litres, prix, montant, compteur: 14364, solde: 631 });
  let r = g.appel({ action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: val('2,05', 32.7, 67.035) });
  assert.equal(r.problemes.length, 1); assert.match(r.problemes[0].texte, /inconnu chez Total/);
  assert.equal(g.appel({ action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: val('2,205', 71.66, 158) }).problemes.length, 0);
  const e = g.appel({ action: 'enregistrer', jeton: c.jeton, type: 'Carburant', valeurs: val('2,05', 32.7, 67.035), ticket: photo, compteurPhoto: photo });
  assert.equal(e.ok, false); assert.match(e.erreur, /inconnu chez Total/);
  g.utilisateur = 'contact@ejem.tn';
  g.adminParametres({ prix_connus: '2,305; 2,050' });
  assert.equal(g.appel({ action: 'controler', jeton: c.jeton, type: 'Carburant', valeurs: val('2,05', 32.7, 67.035) }).problemes.length, 0);
  assert.equal(g.adminDonnees().params.prix_connus, '2,305; 2,050');
});
