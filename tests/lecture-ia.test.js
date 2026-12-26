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

// Panne du 24/12/2026 (Iveco) : Gemini saturé puis sans réponse, 25 min perdues avant la saisie à la main.
const mistralOk = (o) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }] }) });

test('Gemini en échec : pas de 2e essai, et pendant 15 min on passe directement à Mistral', () => {
  const g = google('2026-12-24'); preparer(g);
  g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  g.ajouterCode('heureTunis_ = function () { return 11; };');
  const appels = [];
  g.reseau = (u) => {
    appels.push(u.includes('mistral') ? 'M' : 'G');
    return u.includes('mistral') ? mistralOk({ montant: 130 }) : { getResponseCode: () => 503, getContentText: () => '{"error":{"code":503}}' };
  };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.deepEqual(appels, ['G', 'M'], 'un seul essai Gemini avant Mistral');
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.deepEqual(appels, ['G', 'M', 'M'], 'Gemini en pause : Mistral direct');
  const j = g.feuilles.Journal.d.map((l) => l.join(' | '));
  assert.ok(j.some((l) => /lu par Mistral \| Gemini en pause/.test(l)));
  // Fin de la pause (le cache a expiré) : Gemini est de nouveau essayé en premier.
  delete g.garde['ia:gemini_ko'];
  g.reseau = (u) => { appels.push(u.includes('mistral') ? 'M' : 'G'); return reponseGemini({ montant: 99 }); };
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 99);
  assert.equal(appels.at(-1), 'G');
});

test('Gemini sans réponse (délai expiré) : mis en pause comme une surcharge', () => {
  const g = google('2026-12-24'); preparer(g);
  g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  g.ajouterCode('heureTunis_ = function () { return 14; };');
  g.reseau = (u) => { if (u.includes('mistral')) return mistralOk({ montant: 130 }); throw new Error('Expiration du délai : ' + u); };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.ok(g.garde['ia:gemini_ko'], 'Gemini en pause');
});

// Panne du 26/12/2026 (Iveco, 10 h 55) : Gemini muet, l'appel a duré plus de 3 min sans jamais passer à Mistral.
test('IA muette : 12 s au plus par moteur, puis Mistral, et le tout tient dans les 30 s de la page', () => {
  const g = google('2026-12-26'); preparer(g);
  g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  g.ajouterCode('heureTunis_ = function () { return 10; };');
  let secondes = 0; const appels = [];
  g.reseau = (u, o) => {
    appels.push(u.includes('mistral') ? 'M' : 'G');
    // Sans réponse, le vrai serveur attend timeoutSeconds, ou 360 s si rien n'est demandé.
    if (u.includes('mistral')) { assert.equal(o.timeoutSeconds, 12); secondes += 3; return mistralOk({ montant: 130 }); }
    secondes += o.timeoutSeconds || 360; throw new Error('Expiration du délai : ' + u);
  };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.deepEqual(appels, ['G', 'M']);
  assert.ok(secondes <= 20, secondes + ' s');
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.deepEqual(appels, ['G', 'M', 'M'], 'lecture suivante : Mistral direct');
});

test('De 5 h à 9 h : Mistral lit en premier, Gemini seulement si Mistral échoue', () => {
  const g = google('2026-12-24'); preparer(g);
  g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  g.ajouterCode('heureTunis_ = function () { return 6; };');
  const appels = []; let mistralEnPanne = false;
  g.reseau = (u) => {
    appels.push(u.includes('mistral') ? 'M' : 'G');
    if (u.includes('mistral')) return mistralEnPanne ? { getResponseCode: () => 500, getContentText: () => 'panne' } : mistralOk({ montant: 130 });
    return reponseGemini({ montant: 131 });
  };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 130);
  assert.deepEqual(appels, ['M']);
  mistralEnPanne = true;
  assert.equal(g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }).lu.montant, 131);
  assert.deepEqual(appels, ['M', 'M', 'G']);
  g.ajouterCode('heureTunis_ = function () { return 9; };'); mistralEnPanne = false;
  g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo });
  assert.equal(appels.at(-1), 'G', 'à 9 h, Gemini repasse en premier');
});

test('Heure de Tunis lue avec le fuseau Africa/Tunis', () => {
  const g = google('2026-12-24');
  let vu = null; g.Utilities.formatDate = (d, tz, f) => { vu = [tz, f]; return '7'; };
  assert.equal(g.heureTunis_(), 7); assert.deepEqual(vu, ['Africa/Tunis', 'H']);
  assert.equal(g.matinIa_(), true);
});

// Claude en premier (essai du 26/12/2026 sur 43 tickets validés).
const claudeOk = (o, arret) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ stop_reason: arret || 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(o) }] }) });
function troisMoteurs(claude, mistral) {
  const g = google('2026-12-26'); preparer(g);
  g.props.CLAUDE_API_KEY = 'cle-c'; g.props.GEMINI_KEY = 'cle'; g.props.MISTRAL_KEY = 'cle-m';
  g.ajouterCode('heureTunis_ = function () { return 10; };');
  const appels = [], envois = [];
  g.reseau = (u, o) => {
    const qui = u.includes('anthropic') ? 'C' : u.includes('mistral') ? 'M' : 'G';
    appels.push(qui); envois.push(o);
    return qui === 'C' ? claude(o) : qui === 'M' ? mistral(o) : reponseGemini({ montant: 132 });
  };
  const c = g.appel({ action: 'connexion', email: 'moheddine@ejem.tn', pin: '1234' });
  return { g, c, appels, envois, lire: () => g.appel({ action: 'lire', jeton: c.jeton, ticket: photo, compteur: photo }) };
}
const panne = (code) => () => ({ getResponseCode: () => code, getContentText: () => '{"error":{}}' });

test('Claude lit en premier, avec les 2 photos et la forme imposée ; Mistral et Gemini ne sont pas appelés', () => {
  const t = troisMoteurs(() => claudeOk({ montant: 129 }), panne(500));
  assert.equal(t.lire().lu.montant, 129);
  assert.deepEqual(t.appels, ['C']);
  const p = JSON.parse(t.envois[0].payload);
  assert.equal(p.model, 'claude-haiku-5-5');
  assert.equal(p.messages[0].content.filter((x) => x.type === 'image').length, 2);
  assert.ok(p.output_config.format.schema.required.includes('compteur'));
  assert.equal(p.temperature, undefined, 'temperature est refusée par ce modèle');
  assert.ok(t.g.lire_onglet_('Journal').some((j) => j.action === 'lu par Claude'));
});

test('Claude en échec (crédits épuisés, muet ou réponse coupée) : Mistral prend le relais, puis Gemini', () => {
  const cas = [panne(400), () => { throw new Error('Expiration du délai'); }, () => claudeOk({ montant: 1 }, 'max_tokens')];
  for (const claude of cas) {
    const t = troisMoteurs(claude, () => mistralOk({ montant: 130 }));
    assert.equal(t.lire().lu.montant, 130); assert.deepEqual(t.appels, ['C', 'M']);
  }
  const t = troisMoteurs(panne(529), panne(500));
  assert.equal(t.lire().lu.montant, 132); assert.deepEqual(t.appels, ['C', 'M', 'G']);
});

test('Claude et Mistral muets : pas de 3e moteur, la page doit garder la main avant 30 s', () => {
  let t; const attendre = (o) => { t.g.ajouterCode('var _n = Date.now; Date.now = (function (f, s) { return function () { return f() + s; }; })(Date.now, ' + o.timeoutSeconds * 1000 + ');'); throw new Error('Expiration du délai'); };
  t = troisMoteurs(attendre, attendre);
  assert.equal(t.lire().ok, false);
  assert.deepEqual(t.appels, ['C', 'M']);
  assert.ok(t.envois.reduce((s, o) => s + o.timeoutSeconds, 0) <= 20);
});
