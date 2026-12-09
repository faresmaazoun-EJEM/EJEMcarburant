/**
 * EJEM Primes – serveur (Google Apps Script, compte Google personnel de Fares).
 * Déploiement « Application Web » : exécuter en tant que moi, accès « Tout le monde ».
 * La page (GitHub Pages) appelle doPost avec du JSON ; chaque appel est protégé par un code puis un jeton de session.
 * Aucune donnée dans le code : registre Google Sheet privé, clé Odoo et codes dans les Propriétés du script.
 * Odoo est lu en LECTURE SEULE (voir Odoo.gs).
 */

var TZ = 'Africa/Tunis';
var ONGLETS = {
  Salaries: ['id', 'nom', 'departement_id', 'departement', 'poste', 'date_embauche', 'actif', 'user_id', 'exclu', 'maj'],
  Types: ['id', 'nom', 'categorie', 'groupe', 'defaut', 'min', 'max', 'pas', 'aide', 'actif', 'ordre'],
  Evenements: ['id', 'date', 'type_id', 'detail', 'jours_defaut', 'justificatif', 'auteur', 'cree_le', 'maj_le'],
  Lignes: ['id', 'evenement_id', 'salarie_id', 'jours', 'remarque'],
  Mois: ['mois', 'statut', 'valide_le', 'valide_par', 'odoo_le'],
  LignesMois: ['mois', 'salarie_id', 'auto', 'evals', 'ajust_jours', 'conges', 'commission', 'montant_adj', 'remarque'],
  Prets: ['id', 'salarie_id', 'date', 'montant', 'mensualite', 'debut', 'motif', 'cree_le'],
  Remboursements: ['pret_id', 'mois', 'montant', 'applique', 'valide'],
  Parametres: ['cle', 'valeur'],
  Journal: ['date', 'profil', 'action', 'detail']
};
var PARAMS_DEFAUT = { departement_depot: '5', type_conges: '1', exclus_par_defaut: '1,15' };
var CATEGORIES = ['Événement', 'Malus', 'Évaluation'];
/** Barème de départ (cahier des charges §6.1), modifiable ensuite dans Paramètres. */
var TYPES_DEFAUT = [
  ['Container vrac', 'Événement', 'Container', '2', '0', '', ''],
  ['Container palettisé', 'Événement', 'Container', '1', '0', '', ''],
  ['Mission Sfax', 'Événement', 'Mission', '1', '0', '', ''],
  ['Mission Gabès', 'Événement', 'Mission', '2', '0', '', ''],
  ['Mission Djerba', 'Événement', 'Mission', '3', '0', '', ''],
  ['Heure supplémentaire', 'Événement', 'Heure sup.', '0.5', '0', '', ''],
  ['Malus', 'Malus', 'Malus', '-0.25', '-1', '0', '0.25'],
  ['Inventaire', 'Évaluation', 'Inventaire', '0', '0', '4', ''],
  ['HACCP', 'Évaluation', 'HACCP', '0', '0', '4', ''],
  ['Activité EJEM Print', 'Évaluation', 'EJEM Print', '0', '0.5', '4', ''],
  ['Gestion magasin / créativité / catalogue / site', 'Évaluation', 'Gestion magasin', '0', '1', '4', '']
];
var SESSION_MIN = 30, ESSAIS_MAX = 5, BLOCAGE_MIN = 15;

/* ---------- Installation (à lancer une fois depuis l'éditeur, voir docs/INSTALLATION.md) ---------- */

/** Crée le registre Google Sheet privé, le dossier Drive des justificatifs et le barème de départ. */
function installer() {
  var props = PropertiesService.getScriptProperties();
  var ss = props.getProperty('SHEET_ID') ? SpreadsheetApp.openById(props.getProperty('SHEET_ID'))
    : SpreadsheetApp.create('EJEM Primes – Registre (privé)');
  props.setProperty('SHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(ONGLETS).forEach(function (nom) { preparerOnglet_(ss, nom); });
  var defaut = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (defaut && ss.getSheets().length > 1) ss.deleteSheet(defaut);
  if (!props.getProperty('DOSSIER_ID')) props.setProperty('DOSSIER_ID', DriveApp.createFolder('EJEM Primes – Justificatifs').getId());
  var p = params_();
  Object.keys(PARAMS_DEFAUT).forEach(function (k) { if (p[k] === undefined) p[k] = PARAMS_DEFAUT[k]; });
  ecrireParams_(p);
  if (!table_('Types').length) {
    ecrire_('Types', TYPES_DEFAUT.map(function (t, i) {
      return { id: 'T' + (i + 1), nom: t[0], categorie: t[1], groupe: t[2], defaut: t[3], min: t[4], max: t[5], pas: t[6], aide: '', actif: 'oui', ordre: String(i + 1) };
    }));
  }
  Logger.log('Registre : ' + ss.getUrl());
}

/** Fixe les deux codes (6 chiffres minimum, différents). À lancer une fois depuis l'éditeur ; ensuite, Paramètres de l'appli. */
function definirCodes(codeDirection, codeSaisie) {
  verifierNouveauCode_(codeDirection, codeSaisie);
  ecrireCode_('Direction', codeDirection);
  ecrireCode_('Saisie', codeSaisie);
}

/**
 * Depuis l'éditeur (qui ne permet pas de passer des valeurs) : lit NOUVEAU_CODE_DIRECTION et NOUVEAU_CODE_SAISIE
 * dans les Propriétés du script, les enregistre chiffrés, puis efface ces deux propriétés en clair.
 */
function appliquerCodes() {
  var p = PropertiesService.getScriptProperties();
  var d = String(p.getProperty('NOUVEAU_CODE_DIRECTION') || '').trim(), s = String(p.getProperty('NOUVEAU_CODE_SAISIE') || '').trim();
  if (!d || !s) throw new Error('Ajoutez d\'abord les propriétés NOUVEAU_CODE_DIRECTION et NOUVEAU_CODE_SAISIE');
  definirCodes(d, s);
  p.deleteProperty('NOUVEAU_CODE_DIRECTION');
  p.deleteProperty('NOUVEAU_CODE_SAISIE');
  Logger.log('Codes enregistrés (chiffrés). Les propriétés en clair ont été effacées.');
}

/** Enregistre l'accès Odoo (clé API dédiée « Appli primes »). Lecture seule : voir Odoo.gs. */
function configurerOdoo(url, base, cleApi) {
  var p = PropertiesService.getScriptProperties();
  p.setProperty('ODOO_URL', String(url).replace(/\/+$/, ''));
  p.setProperty('ODOO_DB', String(base));
  p.setProperty('ODOO_CLE', String(cleApi));
}

/* ---------- Point d'entrée ---------- */

function doPost(e) {
  var r;
  try {
    var q = JSON.parse(e.postData.contents);
    r = executer_(q);
    r.ok = true;
  } catch (err) {
    r = { ok: false, erreur: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('EJEM Primes : serveur en service.'); }

/**
 * Droits par action : D = Direction seulement, S = Saisie et Direction.
 * Fonction (et non variable) : Apps Script charge les fichiers l'un après l'autre, les actions de Metier.gs n'existent pas encore ici.
 */
function actions_() { return {
  accueil: ['S', accueil_],
  journal: ['S', journalLister_], evenement: ['S', evenementLire_], enregistrerEvenement: ['S', evenementEnregistrer_],
  supprimerEvenement: ['S', evenementSupprimer_], equipeDepot: ['S', equipeDepot_],
  moisListe: ['S', moisListe_], mois: ['S', moisOuvrir_], creerMois: ['S', moisCreer_], calculerMois: ['S', moisCalculer_],
  enregistrerEvaluations: ['S', moisEvaluations_], croisee: ['S', croisee_], historique: ['S', historique_],
  enregistrerDirection: ['D', moisDirection_], reprendreOdoo: ['D', moisReprendreOdoo_], validerMois: ['D', moisValider_],
  rouvrirMois: ['D', moisRouvrir_],
  prets: ['D', pretsLister_], enregistrerPret: ['D', pretEnregistrer_], supprimerPret: ['D', pretSupprimer_], echeancier: ['D', echeancier_],
  types: ['D', typesLister_], enregistrerType: ['D', typeEnregistrer_],
  salaries: ['D', salariesLister_], apercuImport: ['D', importApercu_], confirmerImport: ['D', importConfirmer_], exclure: ['D', exclure_],
  changerCode: ['D', changerCode_], testerOdoo: ['D', odooTester_], modifications: ['D', modifications_],
  apercuRepriseOdoo: ['D', repriseApercu_], confirmerRepriseOdoo: ['D', repriseConfirmer_],
  pdf: ['D', pdf_]
}; }

function executer_(q) {
  if (q.action === 'connexion') return connexion_(q);
  if (q.action === 'deconnexion') { CacheService.getScriptCache().remove('S_' + q.jeton); return {}; }
  var a = actions_()[q.action];
  if (!a) throw new Error('Action inconnue');
  var profil = session_(q.jeton);
  if (a[0] === 'D' && profil !== 'Direction') throw new Error('Accès réservé à la Direction');
  q.profil = profil;
  return a[1](q) || {};
}

/* ---------- Codes et sessions ---------- */

function connexion_(q) {
  var p = PropertiesService.getScriptProperties(), maintenant = Date.now();
  var bloque = +p.getProperty('BLOQUE_JUSQUA') || 0;
  if (bloque > maintenant) throw new Error('Trop d\'essais : accès bloqué jusqu\'à ' + Utilities.formatDate(new Date(bloque), TZ, 'HH:mm'));
  var code = String(q.code || '').trim(), profil = null;
  ['Direction', 'Saisie'].forEach(function (pr) {
    var s = (p.getProperty('CODE_' + pr) || '').split(':');
    if (s.length === 2 && hash_(s[0], code) === s[1]) profil = pr;
  });
  if (!profil) {
    var echecs = (+p.getProperty('ECHECS') || 0) + 1;
    if (echecs >= ESSAIS_MAX) {
      p.setProperty('ECHECS', '0');
      p.setProperty('BLOQUE_JUSQUA', String(maintenant + BLOCAGE_MIN * 60000));
      journal_('—', 'Accès bloqué', ESSAIS_MAX + ' codes faux');
      throw new Error('Trop d\'essais : accès bloqué ' + BLOCAGE_MIN + ' minutes');
    }
    p.setProperty('ECHECS', String(echecs));
    throw new Error('Code incorrect (' + (ESSAIS_MAX - echecs) + ' essai(s) restant(s))');
  }
  p.setProperty('ECHECS', '0');
  var jeton = Utilities.getUuid();
  CacheService.getScriptCache().put('S_' + jeton, profil, SESSION_MIN * 60);
  journal_(profil, 'Connexion', '');
  return { jeton: jeton, profil: profil };
}

/** Vérifie le jeton à CHAQUE appel ; la session est prolongée de 30 min à chaque action. */
function session_(jeton) {
  if (!jeton) throw new Error('SESSION');
  var c = CacheService.getScriptCache(), profil = c.get('S_' + jeton);
  if (profil !== 'Direction' && profil !== 'Saisie') throw new Error('SESSION');
  c.put('S_' + jeton, profil, SESSION_MIN * 60);
  return profil;
}

function changerCode_(q) {
  var pr = q.cible === 'Direction' ? 'Direction' : q.cible === 'Saisie' ? 'Saisie' : null;
  if (!pr) throw new Error('Profil inconnu');
  var autre = PropertiesService.getScriptProperties().getProperty('CODE_' + (pr === 'Direction' ? 'Saisie' : 'Direction')) || '';
  var s = autre.split(':');
  if (s.length === 2 && hash_(s[0], String(q.code)) === s[1]) throw new Error('Les deux codes doivent être différents');
  verifierNouveauCode_(q.code);
  ecrireCode_(pr, q.code);
  journal_(q.profil, 'Code changé', 'Profil ' + pr);
  return {};
}
function verifierNouveauCode_(a, b) {
  [a, b].forEach(function (c) { if (c !== undefined && !/^\d{6,12}$/.test(String(c))) throw new Error('Le code doit faire 6 à 12 chiffres'); });
  if (b !== undefined && String(a) === String(b)) throw new Error('Les deux codes doivent être différents');
}
function ecrireCode_(profil, code) {
  var sel = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('CODE_' + profil, sel + ':' + hash_(sel, String(code)));
}
function hash_(sel, code) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sel + ':' + code)); }

/* ---------- Registre (Google Sheet) ---------- */

var CACHE_TABLES_ = {};
function classeur_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
function preparerOnglet_(ss, nom) {
  var f = ss.getSheetByName(nom) || ss.insertSheet(nom);
  // Tout en texte brut : empêche Sheets de transformer « 2026-12 » en date ou « 0.5 » en 5 mai.
  f.getRange(1, 1, f.getMaxRows(), ONGLETS[nom].length).setNumberFormat('@');
  f.getRange(1, 1, 1, ONGLETS[nom].length).setValues([ONGLETS[nom]]).setFontWeight('bold');
  f.setFrozenRows(1);
  return f;
}
function feuille_(nom) { var ss = classeur_(); return ss.getSheetByName(nom) || preparerOnglet_(ss, nom); }

/** Lit un onglet entier en objets (valeurs texte). */
function table_(nom) {
  if (CACHE_TABLES_[nom]) return CACHE_TABLES_[nom].map(function (o) { return Object.assign({}, o); });
  var d = feuille_(nom).getDataRange().getValues(), t = (d[0] || []).map(String), r = [];
  for (var i = 1; i < d.length; i++) {
    if (!d[i].some(function (v) { return String(v) !== ''; })) continue;
    var o = {};
    ONGLETS[nom].forEach(function (k) { var j = t.indexOf(k); o[k] = j < 0 || d[i][j] === undefined ? '' : String(d[i][j]); });
    r.push(o);
  }
  CACHE_TABLES_[nom] = r;
  return r.map(function (o) { return Object.assign({}, o); });
}

/** Réécrit un onglet entier (les volumes sont petits : ~15 salariés, ~50 événements par mois). */
function ecrire_(nom, lignes) {
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var f = feuille_(nom), cols = ONGLETS[nom], n = Math.max(f.getLastRow() - 1, 0);
    f.getRange(1, 1, 1, cols.length).setValues([cols]);
    if (n) f.getRange(2, 1, n, cols.length).clearContent();
    if (lignes.length) {
      f.getRange(2, 1, lignes.length, cols.length).setNumberFormat('@')
        .setValues(lignes.map(function (o) { return cols.map(function (k) { return o[k] === undefined || o[k] === null ? '' : String(o[k]); }); }));
    }
    CACHE_TABLES_[nom] = lignes.map(function (o) { var c = {}; cols.forEach(function (k) { c[k] = o[k] === undefined || o[k] === null ? '' : String(o[k]); }); return c; });
  } finally { verrou.releaseLock(); }
}

function params_() { var o = {}; table_('Parametres').forEach(function (r) { o[r.cle] = r.valeur; }); return o; }
function ecrireParams_(p) { ecrire_('Parametres', Object.keys(p).map(function (k) { return { cle: k, valeur: p[k] }; })); }
function journal_(profil, action, detail) {
  try {
    var j = table_('Journal');
    j.push({ date: Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss"), profil: profil, action: action, detail: detail });
    ecrire_('Journal', j);
  } catch (e) { }
}
function nouvelId_(prefixe) { return prefixe + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function aujourdhui_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function esc_(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
