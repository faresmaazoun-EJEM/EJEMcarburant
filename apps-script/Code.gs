/**
 * EJEM Carburant – serveur (Google Apps Script, compte contact@ejem.tn).
 * Déploiement « Application Web » : exécuter en tant que moi, accès « Tout le monde ».
 * La page chauffeur (GitHub Pages) appelle doPost avec du JSON ; chaque appel est protégé par visage touché + code, puis jeton.
 * Les clés d'IA sont dans Paramètres du projet › Propriétés du script (CLAUDE_API_KEY, MISTRAL_KEY, GEMINI_KEY), jamais dans le code.
 */

var TZ = 'Africa/Tunis';
var ONGLETS = {
  Vehicules: ['id', 'nom', 'immat', 'type', 'unite', 'chauffeur_email', 'carburant', 'annee_modele', 'date_immat', 'vin',
    'compteur', 'reservoir', 'objectif', 'carte', 'ancien_carte', 'solde_desire', 'solde', 'solde_date',
    'vid_intervalle', 'vid_compteur', 'vid_date', 'huile', 'doc_visite', 'doc_assurance', 'assureur', 'doc_vignette',
    'photo_id', 'odoo_id', 'statut', 'retrait_motif', 'vid_prochaine', 'vid_facture'],
  Chauffeurs: ['email', 'prenom', 'nom', 'tel', 'vehicule_id', 'pin_hash', 'sel', 'statut', 'echecs', 'bloque_jusqua',
    'permis_cat', 'permis_exp', 'remarque', 'pin', 'push_id', 'push_le', 'notifs_vu', 'photo_id', 'photo_source', 'employe_id', 'code_source'],
  Pleins: ['id', 'envoye_le', 'date', 'mois', 'vehicule_id', 'chauffeur_email', 'type', 'station', 'litres', 'prix',
    'montant', 'carte', 'compteur', 'solde_lu', 'ia', 'corrige', 'statut', 'alertes', 'photo_ticket', 'photo_compteur',
    'motif', 'envoye_odoo', 'effets', 'historique', 'heure', 'source', 'empreintes'],
  Recharges: ['date', 'mois', 'vehicule_id', 'carte', 'montant', 'ordre', 'force'],
  Documents: ['id', 'envoye_le', 'type', 'vehicule_id', 'chauffeur_email', 'par', 'date_fin', 'date_ia', 'date_prec', 'categories', 'cat_prec',
    'photo', 'photo2', 'mime', 'statut', 'motif', 'decide_par', 'decide_le'],
  Problemes: ['id', 'signale_le', 'vehicule_id', 'chauffeur_email', 'urgence', 'delai_j', 'echeance', 'problemes', 'details', 'compteur', 'photos',
    'statut', 'clos_le', 'clos_par', 'montant', 'garage', 'travaux', 'compteur_rep', 'factures', 'motif', 'rappels', 'dernier_rappel'],
  Messages: ['id', 'envoye_le', 'par', 'type', 'texte', 'destinataires', 'nb', 'envoyes', 'recus', 'onesignal_id', 'erreur', 'version'],
  Sessions: ['jeton', 'email', 'expire'],
  Parametres: ['cle', 'valeur'],
  Journal: ['date', 'qui', 'action', 'detail']
};
var PARAMS_DEFAUT = {
  email_notif: 'vehicule@ejem.tn',
  ia_modele: 'gemini-flash-latest',
  ia_secours: 'mistral-medium-latest',
  prix_connus: '2.205;1.985',
  mois_clos: '',
  dossier_photos: '',
  commerciale_total: '',
  commerciale_total_email: '',
  email_problemes: 'emballages@ejem.tn',
  delai_panne: '1',
  delai_urgent: '7',
  delai_mois: '30',
  km_mode: 'Essai',
  km_email: ''
};
var TYPES = ['Carburant', 'Autre', 'Vidange'];
/** Statuts qui sortent une opération de tous les calculs (conso, dépense, score, compteur, solde). */
var EXCLUS = ['Rejeté', 'Annulé'];
function compte_(r) { return EXCLUS.indexOf(r.statut) < 0; }
var CHAMPS_OP = ['date', 'type', 'station', 'litres', 'prix', 'montant', 'compteur', 'solde_lu'];
/** Documents envoyés par le chauffeur : les 3 du véhicule (le chariot n'a que l'assurance) et son permis. */
var DOCS = [
  { k: 'visite', nom: 'Visite technique', champ: 'doc_visite', chariot: false },
  { k: 'assurance', nom: 'Assurance', champ: 'doc_assurance', chariot: true },
  { k: 'vignette', nom: 'Vignette', champ: 'doc_vignette', chariot: false },
  { k: 'permis', nom: 'Permis de conduire', champ: 'permis_exp', permis: true }
];
var CATEGORIES_PERMIS = ['B', 'C', 'C+E', 'D', 'Autre'];

/* ---------- Installation (à lancer une fois depuis l'éditeur) ---------- */

/** Crée le registre Google Sheet, le dossier Drive des photos et l'alerte quotidienne de 7 h. */
function installer() {
  var props = PropertiesService.getScriptProperties();
  var ss = props.getProperty('SHEET_ID') ? SpreadsheetApp.openById(props.getProperty('SHEET_ID'))
    : SpreadsheetApp.create('EJEM Carburant – Registre');
  props.setProperty('SHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(ONGLETS).forEach(function (nom) {
    var f = ss.getSheetByName(nom) || ss.insertSheet(nom);
    // Tout en texte brut : garde les zéros des n° de carte (18 chiffres) et empêche Sheets de transformer « 2026-12 » en date.
    f.getRange(1, 1, f.getMaxRows(), ONGLETS[nom].length).setNumberFormat('@');
    f.getRange(1, 1, 1, ONGLETS[nom].length).setValues([ONGLETS[nom]]).setFontWeight('bold');
    f.setFrozenRows(1);
  });
  var defaut = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (defaut && ss.getSheets().length > 1) ss.deleteSheet(defaut);
  var p = params_();
  if (!p.dossier_photos) p.dossier_photos = DriveApp.createFolder('EJEM Carburant – Photos').getId();
  Object.keys(PARAMS_DEFAUT).forEach(function (k) { if (p[k] === undefined) p[k] = PARAMS_DEFAUT[k]; });
  ecrireParams_(p);
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('alertesQuotidiennes').timeBased().atHour(7).everyDays(1).inTimezone(TZ).create();
  Logger.log('Registre : ' + ss.getUrl());
}

/** Fixe ou change le PIN d'un chauffeur (appelé par adminPin, qui contrôle le compte). Le hash sert à la connexion ; le PIN est aussi gardé pour l'admin (demande de Fares : le registre est privé). */
/** Code du chauffeur : son numéro de CIN (8 chiffres, jamais gardé en clair) ou un code personnalisé de 4 à 6 chiffres (visible dans l'admin). */
function estCin_(pin) { return /^\d{8}$/.test(String(pin)); }
function definirPin_(email, pin) {
  if (!/^\d{4,6}$/.test(String(pin)) && !estCin_(pin)) throw new Error('Le code doit faire 8 chiffres (CIN) ou 4 à 6 chiffres');
  var sel = Utilities.getUuid();
  majLigne_('Chauffeurs', 'email', norm_(email), { pin_hash: hash_(sel, pin), sel: sel, pin: estCin_(pin) ? '' : String(pin), code_source: estCin_(pin) ? 'CIN' : 'perso', echecs: 0, bloque_jusqua: '' });
  // Nouveau PIN : les téléphones déjà connectés (perdu, prêté) sont déconnectés.
  fermerSessions_(norm_(email));
}

/* ---------- Point d'entrée de la page chauffeur ---------- */

function doPost(e) {
  var r, q = null;
  try {
    q = JSON.parse(e.postData.contents);
    var actions = { visages: visages_, connexion_visage: connexionVisage_, accueil: accueil_, lire: lire_, controler: controler_, enregistrer: enregistrer_, modifier: modifier_,
      annuler: annuler_, historique: historique_, documents: documents_, lireDocument: lireDocument_, envoyerDocument: envoyerDocument_,
      problemes: problemes_, signaler: signaler_, reparer: reparer_, annulerProbleme: annulerProbleme_, push: push_, notifs: notifs_ };
    if (!actions[q.action]) throw new Error('Action inconnue');
    r = unSeulEnvoi_(q, actions[q.action]);
    r.ok = true;
  } catch (err) {
    if (technique_(err)) alerte_('panne pendant « ' + String(q && q.action || 'appel').slice(0, 40) + ' »', err);
    r = { ok: false, erreur: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Le téléphone qui n'a pas eu la réponse (réseau coupé, Google trop lent) renvoie la même demande avec le même numéro :
 * il reçoit la première réponse, rien n'est fait deux fois. Gardé 6 h. « ENCOURS » : la première est encore en train de se faire.
 */
function unSeulEnvoi_(q, faire) {
  if (!/^[\w-]{16,80}$/.test(String(q.envoi_id || ''))) return faire(q);
  var c = CacheService.getScriptCache(), k = 'envoi:' + hash_(String(q.jeton || ''), q.action + q.envoi_id), deja = c.get(k);
  if (deja === 'encours') throw new Error('ENCOURS');
  if (deja) return JSON.parse(deja);
  c.put(k, 'encours', 360);   // une exécution Google dure 6 minutes au plus
  var r;
  try { r = faire(q); } catch (e) { c.remove(k); throw e; }
  try { c.put(k, JSON.stringify(r), 21600); } catch (e) { c.remove(k); }
  return r;
}

/* ---------- Pannes : prévenir le bureau sans gêner le chauffeur ---------- */

/** Panne (programme ou service Google) et non simple message pour le chauffeur (« Code incorrect », « Date invalide »…). */
function technique_(e) { return !!(e && e.name && e.name !== 'Error') || /^Exception|^Service |^Introuvable : /.test(String(e && e.message || e)); }
/** Un e-mail au bureau par panne et par heure au plus, et une ligne au Journal. Ne fait jamais échouer l'action. */
function alerte_(quoi, erreur) {
  var t = String(erreur && erreur.message || erreur).slice(0, 400);
  journal_('auto', quoi, t);
  try {
    var c = CacheService.getScriptCache(), k = 'alerte:' + hash_('alerte', quoi);
    if (c.get(k)) return;
    c.put(k, '1', 3600);
    MailApp.sendEmail({ to: params_().email_notif || PARAMS_DEFAUT.email_notif, name: 'EJEM Carburant', subject: '[Carburant] Panne : ' + quoi,
      htmlBody: '<p>L\'application a rencontré une panne : <b>' + esc_(quoi) + '</b>.</p><p>' + esc_(t) + '</p><p style="color:#5d6470">E-mail automatique, un seul par heure pour la même panne. Le détail reste dans l\'onglet Journal du registre.</p>' });
  } catch (e) { journal_('auto', 'alerte non envoyée', String(e.message || e)); }
}
/** E-mail qui ne doit pas faire croire à un échec : ce que le chauffeur a envoyé est déjà enregistré. Pièces refusées (trop lourdes) : il repart sans. */
function envoyerMail_(m) {
  try { MailApp.sendEmail(m); return true; } catch (e) {
    if (m.attachments && m.attachments.length) try {
      MailApp.sendEmail(Object.assign({}, m, { attachments: [], htmlBody: m.htmlBody + '<p><b>Pièces jointes non envoyées par e-mail :</b> elles sont dans l\'administration.</p>' }));
      return true;
    } catch (e2) { e = e2; }
    alerte_('e-mail non envoyé (' + m.subject.slice(0, 80) + ')', e);
    return false;
  }
}

/* ---------- Copie de secours du registre ---------- */

var COPIE_JOURS = 14, COPIE_MOIS = 12, COPIE_NOM = 'EJEM Carburant – copie ';
/** Chaque matin : copie du registre dans un dossier privé. Gardées 14 jours, et la première de chaque mois 12 mois. */
function copierRegistre_() {
  var p = PropertiesService.getScriptProperties(), auj = aujourdhui_();
  if (p.getProperty('COPIE_LE') === auj) return;
  var id = p.getProperty('COPIE_DOSSIER');
  if (!id) { id = DriveApp.createFolder('EJEM Carburant – Copies (privé)').getId(); p.setProperty('COPIE_DOSSIER', id); }
  var d = DriveApp.getFolderById(id), l = d.getFiles(), copies = [];
  DriveApp.getFileById(idRegistre_()).makeCopy(COPIE_NOM + auj, d);
  p.setProperty('COPIE_LE', auj);
  while (l.hasNext()) { var f = l.next(), n = String(f.getName()), j = n.slice(COPIE_NOM.length); if (n.indexOf(COPIE_NOM) === 0 && /^\d{4}-\d{2}-\d{2}$/.test(j)) copies.push({ f: f, j: j }); }
  var aJeter = copiesAJeter_(copies.map(function (x) { return x.j; }), auj);
  copies.forEach(function (x) { if (aJeter.indexOf(x.j) >= 0) x.f.setTrashed(true); });
}
function copiesAJeter_(jrs, auj) {
  var premiers = {};
  jrs.slice().sort().forEach(function (j) { if (!premiers[j.slice(0, 7)]) premiers[j.slice(0, 7)] = j; });
  return jrs.filter(function (j) { return jours(j, auj) > (premiers[j.slice(0, 7)] === j ? COPIE_MOIS * 31 : COPIE_JOURS); });
}

/** Ouvre l'administration (réservée aux comptes ejem.tn, voir Admin.gs). */
function doGet() { return pageAdmin_(); }

/* ---------- Connexion ---------- */

/** Identifiant d'un visage : il ne révèle pas l'e-mail du chauffeur (la liste est lisible sans connexion). */
function idVisage_(c) { return hash_(idRegistre_(), 'visage:' + c.email).replace(/[^A-Za-z0-9]/g, '').slice(0, 16); }

/**
 * Écran d'ouverture : prénom, véhicule et photo des chauffeurs actifs qui ont un code et un véhicule.
 * Sans connexion et sans lien d'activation (choix de Fares, 22/12/2026) : ne rien ajouter d'autre ici (ni e-mail, ni nom, ni téléphone).
 */
function visages_() {
  var vehicules = {}; lire_onglet_('Vehicules').forEach(function (v) { if (v.statut !== 'Retiré') vehicules[String(v.id)] = v; });
  var l = lire_onglet_('Chauffeurs').filter(function (c) { return c.statut === 'Actif' && c.pin_hash && vehicules[String(c.vehicule_id)]; }), nb = {};
  l.forEach(function (c) { nb[c.prenom] = (nb[c.prenom] || 0) + 1; });
  return { gens: l.map(function (c) {
    var photo = null; try { photo = photo_(c.photo_id); } catch (e) { /* photo effacée de Drive : l'appli montre l'initiale */ }
    return { id: idVisage_(c), nom: c.prenom + (nb[c.prenom] > 1 && c.nom ? ' ' + String(c.nom).charAt(0) + '.' : ''), vehicule: vehicules[String(c.vehicule_id)].nom, cin: c.code_source === 'CIN', photo: photo };
  }).sort(function (a, b) { return a.nom.localeCompare(b.nom); }) };
}

/** Visage touché + code. */
function connexionVisage_(q) {
  var c = lire_onglet_('Chauffeurs').filter(function (x) { return x.statut === 'Actif' && x.pin_hash && idVisage_(x) === String(q.id || ''); })[0];
  if (!c) throw new Error('Chauffeur introuvable : appelle le bureau');
  return verifierCode_(c, q.pin, 'Code incorrect', q.photo);
}

/** Contrôle le code (5 erreurs = 15 minutes de blocage pour ce chauffeur) puis ouvre une session de 30 jours. */
function verifierCode_(c, code, refus, photo) {
  var email = c.email;
  var maintenant = new Date();
  if (c.bloque_jusqua && new Date(c.bloque_jusqua) > maintenant) throw new Error('Trop d\'essais : réessaie dans 15 minutes ou appelle l\'administrateur');
  if (hash_(c.sel, String(code)) !== c.pin_hash) {
    var echecs = (+c.echecs || 0) + 1;
    majLigne_('Chauffeurs', 'email', email, echecs >= 5
      ? { echecs: 0, bloque_jusqua: new Date(maintenant.getTime() + 15 * 60000).toISOString() } : { echecs: echecs });
    mailAction_(c, null, echecs >= 5 ? 'Compte bloqué 15 minutes' : 'Code faux', [['Essai', echecs + ' sur 5'],
      ['Résultat', echecs >= 5 ? 'Compte bloqué jusqu\'à ' + Utilities.formatDate(new Date(maintenant.getTime() + 15 * 60000), TZ, 'HH:mm') : (5 - echecs) + ' essai(s) restant(s)']], [], false);
    throw new Error(echecs >= 5 ? 'Trop d\'essais : compte bloqué 15 minutes' : refus + ' (' + (5 - echecs) + (echecs < 4 ? ' essais restants)' : ' essai restant)'));
  }
  // Code personnalisé juste : on le garde pour l'admin. Un numéro de CIN n'est jamais écrit en clair.
  majLigne_('Chauffeurs', 'email', email, { echecs: 0, bloque_jusqua: '', pin: c.code_source === 'CIN' ? '' : String(code) });
  var jeton = Utilities.getUuid();
  ajouter_('Sessions', { jeton: jeton, email: email, expire: new Date(maintenant.getTime() + 30 * 86400000).toISOString() });
  var r = accueil_({ jeton: jeton, photo: photo });
  r.jeton = jeton; r.mail = email; // l'e-mail range sur le téléphone les pleins en attente d'envoi de ce chauffeur
  return r;
}

/** Vérifie le jeton et renvoie { c: chauffeur, v: véhicule }. */
function session_(q) {
  var s = trouver_('Sessions', 'jeton', String(q.jeton || ''));
  if (!s || new Date(s.expire) < new Date()) throw new Error('SESSION');
  var c = trouver_('Chauffeurs', 'email', s.email);
  if (!c || c.statut !== 'Actif') throw new Error('SESSION');
  var v = trouver_('Vehicules', 'id', String(c.vehicule_id));
  if (!v || v.statut === 'Retiré') throw new Error('Aucun véhicule ne t\'est attribué : appelle l\'administrateur');
  return { c: c, v: v };
}

/* ---------- Accueil ---------- */

function accueil_(q) {
  var s = session_(q), v = s.v, auj = aujourdhui_(), mois = moisDe(auj);
  var pleins = pleinsVehicule_(v.id);
  var st = statsMois_(pleins, mois), stPrec = statsMois_(pleins, moisPrecedent_(mois));
  var obj = +v.objectif, budget = +v.solde_desire;
  var docs = docsChauffeur_(s.c, v);
  // La photo du véhicule pèse plus que tout le reste de l'accueil : elle n'est renvoyée que si le téléphone n'a pas déjà cette version.
  var pv = versionPhoto_(v.photo_id), photo = null;
  if (pv && String(q.photo || '') !== pv) { photo = photoOuRien_(v.photo_id); if (!photo) pv = ''; }   // photo effacée de Drive : l'accueil s'ouvre sans elle
  var hist = [];
  for (var i = 5, m = mois; i >= 0; i--) { hist.unshift({ mois: m, conso: statsMois_(pleins, m).conso }); m = moisPrecedent_(m); }
  return {
    chauffeur: { prenom: s.c.prenom },
    vehicule: {
      nom: v.nom, immat: v.immat, type: v.type, unite: v.unite, age: ageVehicule(v.annee_modele, auj),
      compteur: +v.compteur, carte: String(v.carte).slice(-4), solde: +v.solde, solde_date: fmt_(v.solde_date),
      objectif: obj, budget: budget, photo: photo, photo_v: pv
    },
    vidange: etatVidange(v),
    docs: docs.filter(function (d) { return d.date; }).map(function (d) { return { nom: d.nom, jours: d.jours, etat: d.etat }; }),
    reste: docs.filter(function (d) { return d.etat === 'manquant' || d.etat === 'echu'; }).map(function (d) { return d.nom; }),
    mois: {
      mois: mois, depense: st.montant, litres: st.litres, km: st.km, conso: st.conso, pleins: st.pleins,
      score: v.type === 'chariot' ? null : score(st.conso, obj, st.anomalies, st.montant, budget, st.retards),
      scorePrec: v.type === 'chariot' ? null : score(stPrec.conso, obj, stPrec.anomalies, stPrec.montant, budget, stPrec.retards)
    },
    hist: hist,
    problemes: problemesVehicule_(v.id).filter(function (x) { return x.statut === 'Ouvert'; }),
    push: pushAccueil_(s.c)
  };
}

/* ---------- Lecture des photos par l'IA ---------- */

var CONSIGNE_IA = 'Tu lis deux photos : 1) un ticket de station TotalEnergies (Tunisie), 2) le compteur du véhicule. ' +
  'Réponds uniquement en JSON avec ces clés : date (AAAA-MM-JJ), heure (HH:MM, heure imprimée sur le ticket), station (texte), litres (nombre), prix (prix au litre, nombre), ' +
  'montant (TTC en dinars, nombre à 3 décimales), solde (solde restant de la carte, nombre), ' +
  'compteur (nombre entier lu sur le compteur). Mets null pour ce que tu ne lis pas avec certitude. N\'invente rien.';

/** Chiffres lus à l'envoi, comparés à ceux tapés : un texte par écart. null si aucune IA n'a pu lire. */
function relectureEnvoi_(ticket, compteur, p) {
  var lu;
  try { lu = ia_(CONSIGNE_IA, [ticket, compteur], SCHEMA_TICKET); } catch (e) { lu = null; }
  if (!lu) return null;
  var ecarts = [];
  RELECTURE.forEach(function (c) {
    var x = lu[c[0]];
    if (x == null || x === '' || isNaN(+x)) return;
    if (Math.abs(+x - p[c[0]]) > c[2]) ecarts.push('Relecture IA à l\'envoi : ' + c[1] + ' lu ' + String(+x).replace('.', ',') + ', tapé ' + String(p[c[0]]).replace('.', ','));
  });
  lu.relu_a_l_envoi = true;
  return { lu: lu, ecarts: ecarts };
}
/** Champ, libellé, écart toléré. */
var RELECTURE = [['montant', 'montant', 0.05], ['litres', 'litres', 0.05], ['prix', 'prix au litre', 0.001], ['compteur', 'compteur', 1]];

function lire_(q) {
  session_(q);
  if (!photoValide_(q.ticket)) throw new Error('Photo du ticket manquante');
  // La photo du compteur peut manquer (bouton « Lire » touché avant de la prendre) : on lit alors le ticket seul.
  var consigne = photoValide_(q.compteur) ? CONSIGNE_IA : CONSIGNE_IA + ' La photo du compteur n\'est pas fournie : mets compteur à null.';
  var r = ia_(consigne, [q.ticket, q.compteur], SCHEMA_TICKET);
  if (!r) throw new Error('Lecture automatique indisponible : saisis les chiffres à la main');
  return { lu: r };
}

/**
 * Lit les photos avec Claude, puis Mistral, puis Gemini. Renvoie null si aucun moteur n'a pu lire.
 * Essai du 26/12/2026 sur 43 tickets validés : Claude 42 justes (1 s), Mistral 39 (2,7 s), Gemini sans réponse.
 * Sans CLAUDE_API_KEY, ou si Claude échoue (panne, crédits épuisés), les règles d'avant s'appliquent entre Gemini et Mistral :
 * Panne du 24/12/2026 (Iveco, 25 min perdues) : Gemini saturé tôt le matin, puis sans réponse 45 s à chaque essai.
 * Donc : si Gemini a échoué il y a moins de 15 min, on ne le réessaie pas ; de 5 h à 9 h (Tunis), Mistral passe en premier.
 * Panne du 26/12/2026 (Iveco, 10 h 55) : Gemini muet hors de ce créneau, Google attendait jusqu'à 6 min sans passer à Mistral.
 * Donc : chaque IA a IA_DELAI secondes pour répondre (la page, elle, rend la main à 30 s) ; au-delà, c'est un échec comme un autre.
 * Le moteur qui a lu est noté dans le Journal.
 */
function ia_(consigne, images, schema) {
  var props = PropertiesService.getScriptProperties(), photos = images.filter(photoValide_);
  var k = props.getProperty('CLAUDE_API_KEY'), g = props.getProperty('GEMINI_KEY'), m = props.getProperty('MISTRAL_KEY'), r = null, debut = Date.now();
  if (k) {
    r = essai_(function () { return lireClaude_(consigne, photos, k, schema); });
    if (r) { journal_('ia', 'lu par Claude', ''); return r; }
  }
  var cache = CacheService.getScriptCache(), geminiKo = g && cache.get(IA_GEMINI_KO);
  var gemini = function () {
    r = essai_(function () { return lireGemini_(consigne, photos, g); });
    // Sans Mistral, un 2e essai 3 s après une surcharge (503, 429) ; avec Mistral, on passe tout de suite au secours.
    if (!r && !m && /^(503|429)$/.test(String(IA_CODE))) { Utilities.sleep(3000); r = essai_(function () { return lireGemini_(consigne, photos, g); }); }
    if (r) { cache.remove(IA_GEMINI_KO); journal_('ia', 'lu par Gemini', ''); return r; }
    cache.put(IA_GEMINI_KO, String(IA_CODE), IA_PAUSE_GEMINI);
    return null;
  };
  var mistral = function (pourquoi) {
    r = essai_(function () { return lireMistral_(consigne, photos, m); });
    if (r) journal_('ia', 'lu par Mistral', pourquoi);
    return r;
  };
  if (m && (k || geminiKo || matinIa_())) {
    if (mistral(geminiKo ? 'Gemini en pause (échec il y a moins de 15 min : ' + geminiKo + ')' : k ? 'secours (Claude : ' + IA_CODE + ')' : 'matin : Mistral en premier')) return r;
    // Un 3e moteur seulement s'il peut encore finir avant que la page rende la main (30 s).
    return g && !geminiKo && Date.now() - debut < 17000 ? gemini() : null;
  }
  if (g && gemini()) return r;
  return m ? mistral(g ? 'secours (Gemini : ' + IA_CODE + ')' : '') : null;
}
var IA_GEMINI_KO = 'ia:gemini_ko', IA_PAUSE_GEMINI = 900, IA_DELAI = 12;
var IA_CLAUDE = 'claude-haiku-5-5', IA_DELAI_CLAUDE = 8;
/** De 5 h à 9 h, heure de Tunis : le créneau où Gemini sature (pannes des 19 et 24/12/2026). */
function matinIa_() { var h = heureTunis_(); return h >= 5 && h < 9; }
function heureTunis_() { return +Utilities.formatDate(new Date(), 'Africa/Tunis', 'H'); }
var IA_CODE = '';
/** Une photo absente arrive comme null, undefined, '' ou même le texte « null » : elle n'est jamais envoyée aux IA. */
function photoValide_(b) { return typeof b === 'string' && b !== '' && b !== 'null' && b !== 'undefined'; }

function essai_(f) { try { return f(); } catch (e) { IA_CODE = 'réponse illisible'; journal_('ia', 'réponse illisible', String(e.message || e).slice(0, 200)); return null; } }

/** Forme exacte de la réponse demandée à Claude (il ne peut rien renvoyer d'autre). */
function schema_(champs) { return { type: 'object', additionalProperties: false, required: Object.keys(champs), properties: champs }; }
var TEXTE_OU_NULL = { type: ['string', 'null'] }, NOMBRE_OU_NULL = { type: ['number', 'null'] };
var SCHEMA_TICKET = schema_({ date: TEXTE_OU_NULL, heure: TEXTE_OU_NULL, station: TEXTE_OU_NULL, litres: NOMBRE_OU_NULL, prix: NOMBRE_OU_NULL,
  montant: NOMBRE_OU_NULL, solde: NOMBRE_OU_NULL, compteur: NOMBRE_OU_NULL });
var SCHEMA_DOC = schema_({ date: TEXTE_OU_NULL, categories: { type: ['array', 'null'], items: { type: 'string' } } });

function lireClaude_(consigne, photos, cle, schema) {
  var contenu = photos.map(function (b) { return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b } }; }).concat([{ type: 'text', text: consigne }]);
  var rep = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, timeoutSeconds: IA_DELAI_CLAUDE, headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: IA_CLAUDE, max_tokens: 8000, output_config: { effort: 'low', format: { type: 'json_schema', schema: schema } }, messages: [{ role: 'user', content: contenu }] })
  });
  IA_CODE = rep.getResponseCode();
  if (IA_CODE !== 200) { journal_('ia', 'erreur Claude', rep.getContentText().slice(0, 300)); return null; }
  var j = JSON.parse(rep.getContentText());
  if (j.stop_reason !== 'end_turn') throw new Error('Claude arrêté : ' + j.stop_reason);
  return JSON.parse(j.content.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join(''));
}

function lireGemini_(consigne, photos, cle) {
  var parts = [{ text: consigne }].concat(photos.map(function (b) { return { inline_data: { mime_type: 'image/jpeg', data: b } }; }));
  var rep = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + params_().ia_modele + ':generateContent', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, timeoutSeconds: IA_DELAI, headers: { 'x-goog-api-key': cle },
    payload: JSON.stringify({ contents: [{ parts: parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } })
  });
  IA_CODE = rep.getResponseCode();
  if (IA_CODE !== 200) { journal_('ia', 'erreur Gemini', rep.getContentText().slice(0, 300)); return null; }
  return JSON.parse(JSON.parse(rep.getContentText()).candidates[0].content.parts[0].text);
}

function lireMistral_(consigne, photos, cle) {
  var contenu = [{ type: 'text', text: consigne }].concat(photos.map(function (b) { return { type: 'image_url', image_url: 'data:image/jpeg;base64,' + b }; }));
  var rep = UrlFetchApp.fetch('https://api.mistral.ai/v1/chat/completions', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, timeoutSeconds: IA_DELAI, headers: { Authorization: 'Bearer ' + cle },
    payload: JSON.stringify({ model: params_().ia_secours || PARAMS_DEFAUT.ia_secours, response_format: { type: 'json_object' }, temperature: 0, messages: [{ role: 'user', content: contenu }] })
  });
  IA_CODE = rep.getResponseCode();
  if (IA_CODE !== 200) { journal_('ia', 'erreur Mistral', rep.getContentText().slice(0, 300)); return null; }
  return JSON.parse(JSON.parse(rep.getContentText()).choices[0].message.content);
}

/* ---------- Enregistrement d'un plein, d'un autre achat ou d'une vidange ---------- */

/** Chiffres envoyés par la page (frontière de confiance) → opération propre. */
function valeursOp_(x, type) {
  x = x || {};
  if (TYPES.indexOf(type) < 0) throw new Error('Type inconnu');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new Error('Date invalide');
  var solde = x.solde_lu !== undefined ? x.solde_lu : x.solde;
  return {
    type: type, date: x.date, station: String(x.station || '').slice(0, 80),
    litres: type === 'Carburant' ? num_(x.litres) : 0, prix: type === 'Carburant' ? num_(x.prix) : 0, montant: num_(x.montant),
    compteur: num_(x.compteur),
    solde_lu: solde === '' || solde == null ? '' : num_(solde),
    heure: heure_(x.heure)
  };
}
/** Heure du ticket « HH:MM » (vide si absente ou illisible). */
function heure_(h) {
  var m = /^(\d{1,2})[:hH.](\d{2})/.exec(String(h == null ? '' : h).trim());
  return m && +m[1] < 24 && +m[2] < 60 ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
/** D'où vient chaque photo : « Photo » (appareil photo de l'appli) ou « Galerie ». */
function sources_(x) {
  x = x || {}; var o = {};
  ['ticket', 'compteur'].forEach(function (k) { if (x[k] === 'Photo' || x[k] === 'Galerie') o[k] = x[k]; });
  return o;
}
/** Empreintes (SHA-256 du fichier d'origine, calculées par le téléphone) des photos envoyées. */
function empreintes_(x) {
  x = x || {}; var o = {};
  ['ticket', 'compteur'].forEach(function (k) { if (/^[0-9a-f]{64}$/.test(String(x[k] || ''))) o[k] = String(x[k]); });
  return o;
}
function lireJson_(t) { try { var o = JSON.parse(t || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }

/**
 * Ticket déjà envoyé (même fichier photo, ou même ticket lu : même date, même montant et même heure, ou même solde de carte),
 * quel que soit le véhicule. Les opérations annulées ne comptent pas. Renvoie la ligne trouvée ou null.
 */
function dejaEnvoye_(p, emp, sauf) {
  var e = Object.keys(emp || {}).map(function (k) { return emp[k]; });
  return lire_onglet_('Pleins').filter(function (r) {
    if (r.statut === 'Annulé' || r.id === sauf) return false;
    var re = lireJson_(r.empreintes);
    if (e.some(function (h) { return re.ticket === h || re.compteur === h; })) return true;
    if (fmt_(r.date) !== p.date || Math.abs((+r.montant || 0) - p.montant) > 0.0005 || !p.montant) return false;
    var h = heure_(r.heure);
    if (p.heure && h) return p.heure === h;
    return p.solde_lu !== '' && String(r.solde_lu) !== '' && Math.abs(+r.solde_lu - p.solde_lu) < 0.0005;
  })[0] || null;
}
function memeEnvoi_(r, p, emp, s) {
  return !!emp.ticket && lireJson_(r.empreintes).ticket === emp.ticket && norm_(r.chauffeur_email) === norm_(s.c.email) && String(r.vehicule_id) === String(s.v.id) &&
    r.type === p.type && fmt_(r.date) === p.date && +r.compteur === p.compteur && Math.abs((+r.montant || 0) - p.montant) < 0.0005;
}
function refusDejaEnvoye_(r) {
  throw new Error('Ce ticket a déjà été envoyé (' + fmt_(r.date) + ', ' + (+r.montant).toFixed(3) + ' DT). Pour le corriger, passe par Historique › Modifier.');
}
function infoVehicule_(v) { return { reservoir: +v.reservoir, objectif: +v.objectif, carte: v.carte, compteur: +v.compteur, unite: v.unite }; }

/**
 * Plages, doublon et pleins précédents d'une opération du véhicule v (sauf l'opération sauf, en cas de modification).
 * Bornes du compteur : pas en dessous du dernier relevé d'une date antérieure, pas plus de 2 000 km (100 h) au-dessus du dernier relevé.
 */
function verifierOp_(p, v, sauf) {
  var ops = pleinsVehicule_(v.id).filter(function (r) { return compte_(r) && r.id !== sauf; });
  var avant = ops.filter(function (r) { return r.date < p.date && +r.compteur > 0; }).map(function (r) { return +r.compteur; });
  var tous = ops.filter(function (r) { return +r.compteur > 0; }).map(function (r) { return +r.compteur; });
  var haut = tous.length ? Math.max.apply(null, tous) : +v.compteur;
  var bornes = { compteurMin: avant.length ? Math.max.apply(null, avant) : null,
    compteurMax: haut > 0 ? haut + (v.unite === 'h' ? PLAGES.h : PLAGES.km) : null };
  var doublon = ops.filter(function (r) { return r.type === p.type && r.date === p.date && +r.compteur === p.compteur; })[0] || null;
  return { problemes: plages(p, infoVehicule_(v), bornes, prixConnus_()), doublon: doublon,
    precs: ops.filter(function (r) { return r.type === 'Carburant'; }) };
}

/** Contrôle avant envoi, sans photo : chiffres impossibles (avec correction proposée) et doublon. */
function controler_(q) {
  var s = session_(q), p = valeursOp_(q.valeurs, q.type), r = verifierOp_(p, s.v, q.id || null);
  var deja = dejaEnvoye_(p, empreintes_(q.empreintes), q.id || null);
  if (deja) refusDejaEnvoye_(deja);
  return { problemes: r.problemes, doublon: r.doublon ? { id: r.doublon.id, montant: +r.doublon.montant, statut: r.doublon.statut } : null };
}

function enregistrer_(q) {
  var s = session_(q), v = s.v, auj = aujourdhui_(), p = valeursOp_(q.valeurs, q.type);
  if (!q.ticket || !q.compteurPhoto) throw new Error('Les deux photos sont obligatoires');
  var mois = moisDe(p.date);
  if (moisVerrouille(mois, auj, moisClos_())) throw new Error('Le mois ' + mois + ' est verrouillé : envoie ce ticket à l\'administrateur');
  var ver = verifierOp_(p, v, null), emp = empreintes_(q.empreintes), src = sources_(q.sources), deja = dejaEnvoye_(p, emp, null);
  // Le même plein, des mêmes photos, renvoyé parce que la réponse n'était pas arrivée : il est bien enregistré, on le dit au lieu de le refuser.
  if (deja && q.envoi_id && memeEnvoi_(deja, p, emp, s)) return { statut: deja.statut, alertes: String(deja.alertes || '').split(' | ').filter(String), deja: true };
  if (ver.problemes.length) throw new Error(ver.problemes.map(function (e) { return e.texte; }).join(' · '));
  if (deja) refusDejaEnvoye_(deja);
  if (ver.doublon) {
    if (q.remplace !== ver.doublon.id) throw new Error('DOUBLON');
    changerOp_(ver.doublon, null, { statut: 'Annulé', motif: 'Remplacé par un nouvel envoi', qui: s.c.email, action: 'remplacé' });
    v = trouver_('Vehicules', 'id', String(v.id)); ver = verifierOp_(p, v, null);
  }
  var alertes = controles(p, infoVehicule_(v), ver.precs, auj);
  var ia = q.ia || {};
  // Plein envoyé sans lecture (bouton jamais touché, pas de réseau à la station) : le serveur lit le ticket quand même
  // et signale tout chiffre tapé qui ne correspond pas (plein du chariot du 30/12/2026, saisi à la main).
  if (p.type === 'Carburant' && !Object.keys(ia).length) {
    var relu = relectureEnvoi_(q.ticket, q.compteurPhoto, p);
    if (relu) { ia = relu.lu; alertes = alertes.concat(relu.ecarts); }
  }
  var corrige = ['litres', 'prix', 'montant', 'compteur'].some(function (k) { return ia[k] != null && +ia[k] !== p[k]; });

  var dossier = sousDossier_(mois), id = Utilities.getUuid().slice(0, 8);
  var nomBase = mois + '_' + v.immat.replace(/\s/g, '') + '_' + id;
  var fTicket = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.ticket), 'image/jpeg', nomBase + (q.type === 'Vidange' ? '_facture.jpg' : '_ticket.jpg')));
  var fCompteur = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.compteurPhoto), 'image/jpeg', nomBase + '_compteur.jpg'));
  var statut = alertes.length ? 'À vérifier' : 'Validé';
  var effets = appliquerEffets_(v, p);

  ajouter_('Pleins', {
    id: id, envoye_le: new Date().toISOString(), date: p.date, mois: mois, vehicule_id: v.id, chauffeur_email: s.c.email,
    type: p.type, station: p.station, litres: p.litres, prix: p.prix, montant: p.montant, carte: '', compteur: p.compteur,
    solde_lu: p.solde_lu, ia: JSON.stringify(ia), corrige: corrige ? 'oui' : 'non', statut: statut, alertes: alertes.join(' | '),
    photo_ticket: fTicket.getId(), photo_compteur: fCompteur.getId(), motif: '', envoye_odoo: '', effets: JSON.stringify(effets), historique: '',
    heure: p.heure, source: JSON.stringify(src), empreintes: JSON.stringify(emp)
  });
  mailOperation_(s.c, v, p, statut, alertes, ia, [fTicket.getBlob(), fCompteur.getBlob()], src);
  return { statut: statut, alertes: alertes };
}

/** Opération du véhicule du chauffeur connecté, modifiable tant que son mois n'est pas verrouillé. */
function opChauffeur_(s, id) {
  var r = pleinsVehicule_(s.v.id).filter(function (x) { return x.id === String(id || ''); })[0];
  if (!r) throw new Error('Opération introuvable');
  if (r.statut === 'Annulé') throw new Error('Opération déjà annulée');
  if (String(r.id).indexOf('odoo-') === 0) throw new Error('Opération reprise d\'Odoo : demande la correction à l\'administrateur');
  if (moisVerrouille(r.mois, aujourdhui_(), moisClos_())) throw new Error('Le mois ' + r.mois + ' est verrouillé : demande la correction à l\'administrateur');
  return r;
}

/** Le chauffeur corrige son ticket : nouveaux chiffres (et photos s'il les reprend), contrôles refaits, retour « À vérifier ». */
function modifier_(q) {
  var s = session_(q), r = opChauffeur_(s, q.id), p = valeursOp_(q.valeurs, q.type), auj = aujourdhui_();
  if (moisVerrouille(moisDe(p.date), auj, moisClos_())) throw new Error('Le mois ' + moisDe(p.date) + ' est verrouillé');
  var ver = verifierOp_(p, s.v, r.id), emp = empreintes_(q.empreintes), src = sources_(q.sources);
  if (ver.problemes.length) throw new Error(ver.problemes.map(function (e) { return e.texte; }).join(' · '));
  var deja = dejaEnvoye_(p, emp, r.id);
  if (deja) refusDejaEnvoye_(deja);
  if (ver.doublon) {
    if (q.remplace !== ver.doublon.id) throw new Error('DOUBLON');
    changerOp_(ver.doublon, null, { statut: 'Annulé', motif: 'Remplacé par une correction', qui: s.c.email, action: 'remplacé' });
  }
  var photos = {}, dossier = (q.ticket || q.compteurPhoto) ? sousDossier_(moisDe(p.date)) : null, base = moisDe(p.date) + '_' + s.v.immat.replace(/\s/g, '') + '_' + r.id + '_corrige';
  if (q.ticket) photos.photo_ticket = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.ticket), 'image/jpeg', base + '_ticket.jpg')).getId();
  if (q.compteurPhoto) photos.photo_compteur = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.compteurPhoto), 'image/jpeg', base + '_compteur.jpg')).getId();
  // Photo reprise : sa source et son empreinte remplacent les anciennes ; l'heure suit la correction du chauffeur.
  var src0 = lireJson_(r.source), emp0 = lireJson_(r.empreintes);
  [['ticket', q.ticket], ['compteur', q.compteurPhoto]].forEach(function (x) {
    if (!x[1]) return;
    if (src[x[0]]) src0[x[0]] = src[x[0]]; else delete src0[x[0]];
    if (emp[x[0]]) emp0[x[0]] = emp[x[0]]; else delete emp0[x[0]];
  });
  photos.source = JSON.stringify(src0); photos.empreintes = JSON.stringify(emp0); photos.heure = p.heure;
  var avant = opDe_(r), apres = changerOp_(r, p, { statut: 'À vérifier', motif: '', qui: s.c.email, action: 'modifié par le chauffeur', photos: photos });
  var lignes = [['Date du ticket', apres.date + (p.heure ? ' à ' + p.heure : '')]].concat(diffOp_(avant, p));
  if (q.ticket || q.compteurPhoto) lignes.push(['Photos reprises', texteSources_(src) || 'oui']);
  lignes = lignes.concat([['Alertes', apres.alertes || 'aucune'], ['Statut', 'À vérifier dans l\'admin']]);
  mailAction_(s.c, s.v, 'Modification · ' + p.type + ' ' + p.montant.toFixed(3) + ' DT', lignes, photosOp_(apres), true);
  return { statut: 'À vérifier', alertes: apres.alertes ? apres.alertes.split(' | ') : [] };
}

/** Le chauffeur annule son ticket : la ligne reste (barrée, « Annulé ») mais sort de tous les calculs. */
function annuler_(q) {
  var s = session_(q), r = opChauffeur_(s, q.id);
  changerOp_(r, null, { statut: 'Annulé', motif: 'Annulé par le chauffeur', qui: s.c.email, action: 'annulé par le chauffeur' });
  mailAction_(s.c, s.v, 'Annulation · ' + r.type + ' ' + (+r.montant).toFixed(3) + ' DT', [['Date du ticket', fmt_(r.date)], ['Montant', (+r.montant).toFixed(3) + ' DT'],
    ['Compteur', r.compteur], ['Statut avant', r.statut], ['Effet', 'Retirée des calculs (conso, dépense, compteur, solde)']], photosOp_(r), true, '');
  return { statut: 'Annulé' };
}

/* ---------- Changer une opération et défaire ses effets ---------- */

function opDe_(r) {
  var o = {}; CHAMPS_OP.forEach(function (k) { o[k] = k === 'date' ? fmt_(r[k]) : r[k]; });
  ['litres', 'prix', 'montant', 'compteur'].forEach(function (k) { o[k] = +o[k] || 0; });
  o.solde_lu = r.solde_lu === '' || r.solde_lu == null ? '' : +r.solde_lu;
  return o;
}
function diffOp_(a, b) {
  return CHAMPS_OP.filter(function (k) { return String(a[k]) !== String(b[k]); }).map(function (k) { return [k, String(a[k]) + ' → ' + String(b[k])]; });
}
function photosOp_(r) {
  return [r.photo_ticket, r.photo_compteur].filter(String).map(function (id) { try { return DriveApp.getFileById(id).getBlob(); } catch (e) { return null; } }).filter(Boolean);
}
function pareil_(a, b) { a = a instanceof Date ? fmt_(a) : String(a == null ? '' : a); b = String(b == null ? '' : b); return a === b || (a !== '' && b !== '' && +a === +b); }

/**
 * Ce qu'une opération écrit sur la fiche véhicule ; renvoie { champ: [avant, après] } pour pouvoir le défaire.
 * apres : opérations valides envoyées après elle (correction d'un ancien ticket). Elles gardent la main sur le solde et la vidange :
 * le 26/12/2026, corriger le compteur d'un plein du 19/12 (Jumper) avait remis le solde du 19/12 à la place de celui du 24/12.
 */
function appliquerEffets_(v, p, apres) {
  apres = apres || [];
  var maj = {}, eff = {};
  if (p.compteur > +v.compteur) maj.compteur = p.compteur;
  if (p.solde_lu !== '' && !apres.some(function (o) { return String(o.solde_lu) !== ''; })) { maj.solde = p.solde_lu; maj.solde_date = p.date; }
  if (p.type === 'Vidange' && !apres.some(function (o) { return o.type === 'Vidange'; })) { maj.vid_compteur = p.compteur; maj.vid_date = p.date; }
  Object.keys(maj).forEach(function (k) { eff[k] = [v[k] instanceof Date ? fmt_(v[k]) : String(v[k] == null ? '' : v[k]), String(maj[k])]; maj[k] = String(maj[k]); });
  if (Object.keys(maj).length) majLigne_('Vehicules', 'id', String(v.id), maj);
  return eff;
}

/** Opérations valides du même véhicule envoyées après r. */
function suivantes_(r) {
  var ops = pleinsVehicule_(r.vehicule_id);
  return ops.slice(ops.map(function (o) { return o.id; }).indexOf(r.id) + 1).filter(compte_);
}

/**
 * Défait ce qu'une opération avait écrit sur la fiche véhicule, si personne ne l'a changé depuis :
 * on reprend la valeur d'une opération valide envoyée après elle, sinon la valeur d'avant l'envoi.
 */
function retirerEffets_(r) {
  var eff; try { eff = JSON.parse(r.effets || '{}'); } catch (e) { eff = {}; }
  if (!Object.keys(eff).length) return;
  var v = trouver_('Vehicules', 'id', String(r.vehicule_id)), ops = pleinsVehicule_(r.vehicule_id), i = ops.map(function (o) { return o.id; }).indexOf(r.id);
  var apres = ops.slice(i + 1).filter(compte_), autres = ops.filter(function (o, j) { return j !== i && compte_(o) && +o.compteur > 0; }), maj = {};
  Object.keys(eff).forEach(function (k) {
    if (!pareil_(v[k], eff[k][1])) return; // changé depuis (recharge, admin, autre ticket) : on n'y touche pas
    var avant = eff[k][0];
    // Compteur : le plus haut relevé des autres opérations valides (la valeur « avant » peut venir d'un ticket rejeté depuis).
    if (k === 'compteur') maj[k] = autres.length ? String(Math.max.apply(null, autres.map(function (o) { return +o.compteur; }))) : avant;
    else if (k === 'solde' || k === 'solde_date') {
      var l = apres.filter(function (o) { return String(o.solde_lu) !== ''; }).pop();
      maj[k] = l ? (k === 'solde' ? String(l.solde_lu) : fmt_(l.date)) : avant;
    } else if (k === 'vid_compteur' || k === 'vid_date') {
      var vd = apres.filter(function (o) { return o.type === 'Vidange'; }).pop();
      maj[k] = vd ? (k === 'vid_compteur' ? String(vd.compteur) : fmt_(vd.date)) : avant;
    } else maj[k] = avant;
  });
  if (Object.keys(maj).length) majLigne_('Vehicules', 'id', String(v.id), maj);
}

/**
 * Change une opération (p = nouvelles valeurs) ou la sort des calculs (p = null : rejet, annulation) :
 * effets sur la fiche véhicule défaits puis refaits, historique « avant → après » gardé, alertes des opérations suivantes recalculées.
 * o : { statut, motif, qui, action, photos }. Renvoie la ligne mise à jour.
 */
function changerOp_(r, p, o) {
  // Une opération se change sur des données relues à l'instant (pas sur la mémoire de l'appel) : photos et contrôles ont pu prendre du temps.
  oublier_('Vehicules'); oublier_('Pleins');
  retirerEffets_(r);
  var maj = { statut: o.statut, motif: o.motif || '' }, hist;
  try { hist = JSON.parse(r.historique || '[]'); } catch (e) { hist = []; }
  var trace = { le: new Date().toISOString(), par: o.qui, action: o.action };
  if (o.motif) trace.motif = o.motif;
  if (p) {
    var v = trouver_('Vehicules', 'id', String(r.vehicule_id)), ver = verifierOp_(p, v, r.id);
    var precs = ver.precs.filter(function (x) { return String(x.envoye_le) < String(r.envoye_le); });
    maj.alertes = controles(p, infoVehicule_(v), precs, fmt_(r.envoye_le)).join(' | ');
    trace.avant = {}; trace.apres = {};
    diffOp_(opDe_(r), p).forEach(function (d) { trace.avant[d[0]] = String(opDe_(r)[d[0]]); trace.apres[d[0]] = String(p[d[0]]); });
    CHAMPS_OP.forEach(function (k) { maj[k] = String(p[k]); });
    maj.mois = moisDe(p.date);
    maj.effets = JSON.stringify(appliquerEffets_(v, p, suivantes_(r)));
    Object.keys(o.photos || {}).forEach(function (k) { maj[k] = o.photos[k]; });
  } else maj.effets = '';
  hist.push(trace);
  maj.historique = JSON.stringify(hist);
  majLigne_('Pleins', 'id', r.id, maj);
  recalculerAlertes_(r.vehicule_id, String(r.envoye_le), r.id);
  return trouver_('Pleins', 'id', r.id);
}

/**
 * Après une correction, un rejet ou une annulation : alertes des opérations envoyées ensuite refaites avec les bons pleins précédents.
 * Une opération « À vérifier » qui n'a plus d'alerte (et que personne n'a modifiée) passe « Validé ».
 */
function recalculerAlertes_(vid, depuis, sauf) {
  var v = trouver_('Vehicules', 'id', String(vid)), ops = pleinsVehicule_(vid), clos = moisClos_(), auj = aujourdhui_();
  ops.forEach(function (r, i) {
    if (r.id === sauf || !compte_(r) || String(r.envoye_le) < depuis || String(r.id).indexOf('odoo-') === 0 || moisVerrouille(r.mois, auj, clos)) return;
    var precs = ops.slice(0, i).filter(function (x) { return compte_(x) && x.type === 'Carburant'; });
    var al = controles(opDe_(r), infoVehicule_(v), precs, fmt_(r.envoye_le)).join(' | '), maj = {};
    if (al !== String(r.alertes || '')) maj.alertes = al;
    if (r.statut === 'À vérifier' && !al && !r.historique && !r.motif) maj.statut = 'Validé';
    if (Object.keys(maj).length) majLigne_('Pleins', 'id', r.id, maj);
  });
}

/* ---------- Documents du véhicule et permis ---------- */

function docsLignes_() { try { return lire_onglet_('Documents'); } catch (e) { return []; } }
function docsApplicables_(v) { return DOCS.filter(function (d) { return d.permis || v.type !== 'chariot' || d.chariot; }); }
/** Le dernier envoi d'un document (du véhicule, ou du chauffeur pour le permis). */
function dernierEnvoi_(lignes, d, c, v) {
  var l = lignes.filter(function (r) { return r.type === d.k && (d.permis ? r.chauffeur_email === c.email : String(r.vehicule_id) === String(v.id)); });
  return l.length ? l[l.length - 1] : null;
}

/** État des documents du chauffeur connecté (date en vigueur, attente de validation, dernier refus). */
function docsChauffeur_(c, v) {
  var auj = aujourdhui_(), lignes = docsLignes_();
  return docsApplicables_(v).map(function (d) {
    var date = fmt_(d.permis ? c.permis_exp : v[d.champ]), der = dernierEnvoi_(lignes, d, c, v), e = etatDocument(date, der && der.statut === 'À valider', auj);
    return { k: d.k, nom: d.nom, date: date, jours: e.jours, etat: e.etat, modifiable: e.modifiable, categories: d.permis ? String(c.permis_cat || '') : '',
      refus: der && der.statut === 'Refusé' ? der.motif : '' };
  });
}

function documents_(q) { var s = session_(q); return { docs: docsChauffeur_(s.c, s.v) }; }

var CONSIGNE_DOC = 'Tu lis la photo d\'un document tunisien : %s. Réponds uniquement en JSON avec les clés date (date de fin de validité, ' +
  'ou d\'expiration, ou de la prochaine visite, au format AAAA-MM-JJ) et categories (liste des catégories du permis, seulement pour un permis). ' +
  'Mets null pour ce que tu ne lis pas avec certitude. N\'invente rien.';

function lireDocument_(q) {
  var s = session_(q), d = docsApplicables_(s.v).filter(function (x) { return x.k === q.k; })[0];
  if (!d || !q.photo) throw new Error('Photo manquante');
  var r = ia_(CONSIGNE_DOC.replace('%s', d.nom), [q.photo, q.photo2], SCHEMA_DOC);
  if (!r) throw new Error('Lecture automatique indisponible : saisis la date à la main');
  return { lu: { date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : null, categories: Array.isArray(r.categories) ? r.categories : null } };
}

/**
 * Envoi (ou modification d'un envoi pas encore validé) d'un document par le chauffeur.
 * La nouvelle date sert tout de suite aux rappels ; l'admin la valide ou la refuse (la date précédente revient alors).
 */
function envoyerDocument_(q) {
  var s = session_(q), c = s.c, v = s.v, auj = aujourdhui_();
  var d = docsApplicables_(v).filter(function (x) { return x.k === q.k; })[0];
  if (!d) throw new Error('Document inconnu');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date || '')) throw new Error('Date invalide');
  if (!q.photo) throw new Error('La photo est obligatoire');
  var cats = (q.categories || []).filter(function (x) { return CATEGORIES_PERMIS.indexOf(x) >= 0; }).join(', ');
  if (d.permis && !cats) throw new Error('Coche au moins une catégorie');
  var etat = docsChauffeur_(c, v).filter(function (x) { return x.k === d.k; })[0];
  if (!etat.modifiable) throw new Error('Document validé : il n\'est plus modifiable. Il pourra être renouvelé 30 jours avant la fin.');

  var dossier = sousDossier_('documents'), base = d.k + '_' + (d.permis ? c.prenom : v.immat.replace(/\s/g, '')) + '_' + auj;
  var f1 = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.photo), 'image/jpeg', base + '.jpg'));
  var f2 = q.photo2 ? dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.photo2), 'image/jpeg', base + '_verso.jpg')) : null;
  var ia = q.ia || {}, der = dernierEnvoi_(docsLignes_(), d, c, v), modif = der && der.statut === 'À valider';
  var cible = d.permis ? ['Chauffeurs', 'email', c.email] : ['Vehicules', 'id', String(v.id)];
  var ancien = { date: etat.date, categories: etat.categories };
  if (modif) majLigne_('Documents', 'id', der.id, { envoye_le: new Date().toISOString(), date_fin: q.date, date_ia: ia.date || '', categories: cats, photo: f1.getId(), photo2: f2 ? f2.getId() : '' });
  else ajouter_('Documents', { id: Utilities.getUuid().slice(0, 8), envoye_le: new Date().toISOString(), type: d.k, vehicule_id: v.id, chauffeur_email: c.email, par: c.email,
    date_fin: q.date, date_ia: ia.date || '', date_prec: etat.date, categories: cats, cat_prec: etat.categories, photo: f1.getId(), photo2: f2 ? f2.getId() : '', mime: 'image/jpeg', statut: 'À valider' });
  var maj = {}; maj[d.champ] = q.date; if (d.permis) maj.permis_cat = cats;
  majLigne_(cible[0], cible[1], cible[2], maj);

  var lignes = [['Document', d.nom], [d.permis ? 'Date d\'expiration' : 'Valable jusqu\'au', q.date], ['Date précédente', ancien.date || 'aucune']];
  if (ia.date && ia.date !== q.date) lignes.push(['Date lue par l\'IA', ia.date + ' (corrigée par le chauffeur)']);
  if (d.permis) lignes.push(['Catégorie(s)', cats + (ancien.categories && ancien.categories !== cats ? ' (avant : ' + ancien.categories + ')' : '')]);
  lignes.push(['Statut', 'À valider dans l\'admin (onglet Pleins à vérifier)']);
  mailAction_(c, v, (modif ? 'Modification · ' : 'Envoi · ') + d.nom, lignes, [f1.getBlob()].concat(f2 ? [f2.getBlob()] : []), true);
  return { docs: docsChauffeur_(c, trouver_('Vehicules', 'id', String(v.id))) };
}

/* ---------- Historique du chauffeur ---------- */

function historique_(q) {
  var s = session_(q), auj = aujourdhui_(), pleins = pleinsVehicule_(s.v.id), clos = moisClos_();
  var mois = /^\d{4}-\d{2}$/.test(q.mois || '') ? q.mois : moisDe(auj);
  var resume = [];
  for (var i = 0, m = moisDe(auj); i < 12; i++) {
    var st = statsMois_(pleins, m);
    resume.push({ mois: m, pleins: st.pleins, litres: st.litres, km: st.km, conso: st.conso, montant: st.montant, verrouille: moisVerrouille(m, auj, clos) });
    m = moisPrecedent_(m);
  }
  var ops = pleins.filter(function (r) { return r.mois === mois; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; })
    .map(function (r) {
      return { id: r.id, date: fmt_(r.date), heure: heure_(r.heure), type: r.type, station: r.station, litres: +r.litres, prix: +r.prix, montant: +r.montant, carte: r.carte,
        compteur: +r.compteur, solde_lu: r.solde_lu === '' ? '' : +r.solde_lu, statut: r.statut, motif: r.motif, modifie: !!r.historique,
        modifiable: r.statut !== 'Annulé' && String(r.id).indexOf('odoo-') !== 0 && !moisVerrouille(r.mois, auj, clos) };
    });
  return { resume: resume, mois: mois, verrouille: moisVerrouille(mois, auj, clos), operations: ops, unite: s.v.unite };
}

/* ---------- Statistiques ---------- */

/** Chiffres d'un mois pour un véhicule (pleins rejetés exclus). */
function statsMois_(pleins, mois) {
  var duMois = pleins.filter(function (r) { return r.mois === mois && compte_(r); });
  var carb = duMois.filter(function (r) { return r.type === 'Carburant'; });
  var litres = carb.reduce(function (t, r) { return t + (+r.litres); }, 0);
  var montant = carb.reduce(function (t, r) { return t + (+r.montant); }, 0);
  // shortcut: km = dernier compteur du mois − dernier compteur avant le mois ; suffit tant que les pleins sont saisis dans l'ordre.
  var avant = pleins.filter(function (r) { return r.mois < mois && compte_(r); }).map(function (r) { return +r.compteur; });
  var dans = duMois.map(function (r) { return +r.compteur; });
  var km = dans.length && avant.length ? Math.max.apply(null, dans) - Math.max.apply(null, avant) : 0;
  return {
    pleins: carb.length, litres: Math.round(litres * 100) / 100, montant: Math.round(montant * 1000) / 1000, km: km,
    conso: consoPeriode(pleins.filter(function (r) { return compte_(r) && r.type === 'Carburant'; }), [mois], pleins.length ? pleins[0].unite : 'km'),
    anomalies: duMois.filter(function (r) { return r.alertes; }).length,
    retards: duMois.filter(function (r) { return jours(fmt_(r.date), fmt_(r.envoye_le)) > 2; }).length
  };
}

/* ---------- E-mails ---------- */

/**
 * Un e-mail par action du chauffeur, à l'adresse des notifications (chauffeur en copie si copie = true) :
 * objet « [Carburant] véhicule · action · chauffeur », date et heure d'envoi, détails, photos ou PDF joints.
 */
function mailAction_(c, v, action, lignes, pieces, copie, rouge) {
  var tete = [['Action', action], ['Envoyé le', Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy à HH:mm')], ['Chauffeur', c.prenom + ' ' + c.nom + ' (' + c.email + ')']];
  if (v) tete.push(['Véhicule', v.nom + ' · ' + v.immat]);
  var html = '<table cellpadding="4" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">' +
    tete.concat(lignes).map(function (l) { return '<tr><td style="color:#5d6470">' + esc_(l[0]) + '</td><td><b>' + esc_(l[1]) + '</b></td></tr>'; }).join('') + '</table>' + (rouge || '');
  return envoyerMail_({ to: params_().email_notif, cc: copie ? c.email : '', name: 'EJEM Carburant', attachments: pieces, htmlBody: html,
    subject: '[Carburant] ' + (v ? v.nom + ' ' + v.immat : 'Connexion') + ' · ' + action + ' · ' + c.prenom });
}

function mailOperation_(c, v, p, statut, alertes, ia, pieces, src) {
  var u = v.unite === 'h' ? ' h' : ' km', champs = [['date', 'Date du ticket', p.date + (p.heure ? ' à ' + p.heure : '')], ['station', p.type === 'Carburant' ? 'Station' : 'Fournisseur', p.station],
    ['montant', 'Montant TTC', p.montant.toFixed(3) + ' DT'], ['compteur', 'Compteur', p.compteur + u]];
  if (p.type === 'Carburant') champs.push(['litres', 'Litres', p.litres], ['prix', 'Prix au litre', p.prix]);
  if (p.solde_lu !== '') champs.push(['solde', 'Solde carte', (+p.solde_lu).toFixed(3) + ' DT']);
  // Chiffres lus par l'IA à côté de ceux envoyés quand le chauffeur les a corrigés.
  var lignes = champs.map(function (x) {
    var lu = ia && ia[x[0]] != null && ia[x[0]] !== '' ? ia[x[0]] : null, diff = lu != null && String(lu) !== String(p[x[0] === 'solde' ? 'solde_lu' : x[0]]) && +lu !== +p[x[0] === 'solde' ? 'solde_lu' : x[0]];
    return [x[1], x[2] + (diff ? '   (lu par l\'IA : ' + lu + ')' : '')];
  });
  if (p.type === 'Vidange') lignes.push(['Prochaine vidange', (p.compteur + (+v.vid_intervalle || 0)) + u]);
  var ph = texteSources_(src);
  if (ph) lignes.push(['Photos', ph]);
  lignes.push(['Lecture IA', !ia || !Object.keys(ia).length ? 'non, saisie à la main' : ia.relu_a_l_envoi ? 'saisie à la main, relue par l\'IA à l\'envoi' : 'oui'], ['Statut', statut]);
  mailAction_(c, v, (p.type === 'Carburant' ? 'Plein ' : p.type === 'Vidange' ? 'Vidange ' : 'Autre achat ') + p.montant.toFixed(3) + ' DT' + (alertes.length ? ' · À vérifier' : ''),
    lignes, pieces, true, alertes.length ? '<p style="color:#c63c3c;font-family:Arial,sans-serif"><b>À vérifier :</b><br>' + alertes.map(esc_).join('<br>') + '</p>' : '');
}

/** « Ticket : 🖼️ Galerie · Compteur : 📷 Photo » (vide pour les anciennes opérations). */
function texteSources_(src) {
  src = src || {};
  return [['ticket', 'Ticket'], ['compteur', 'Compteur']].filter(function (k) { return src[k[0]]; })
    .map(function (k) { return k[1] + ' : ' + (src[k[0]] === 'Galerie' ? '🖼️ Galerie' : '📷 Photo'); }).join(' · ');
}

/** Déclencheur quotidien (7 h) : vidanges et documents qui arrivent à échéance, un seul e-mail par seuil. */
function alertesQuotidiennes() {
  // Chaque étape est indépendante : une panne n'empêche pas les suivantes, et le bureau est prévenu par e-mail.
  [['copie du registre', copierRegistre_], ['nettoyage des sessions', nettoyerSessions_], ['reprise Odoo', repriseQuotidienne_], ['rappels des problèmes', rappelsProblemes_],
    ['clôture du mois', clotureQuotidienne_], ['kilométrage vers Odoo', kilometrageDuDimanche_], ['échéances des documents et des vidanges', echeances_]].forEach(function (x) {
    try { x[1](); } catch (e) { alerte_(x[0] + ' en échec', e); }
  });
}
/** Vidanges et documents qui arrivent à échéance. Une alerte n'est notée « envoyée » qu'une fois l'e-mail parti : sinon elle repart demain. */
function echeances_() {
  var auj = aujourdhui_(), props = PropertiesService.getScriptProperties(), msgs = [], cles = [], perso = {};
  var actifs = lire_onglet_('Chauffeurs').filter(function (c) { return c.statut === 'Actif'; });
  // Échéance d'un document : une ligne pour l'admin et une pour le chauffeur concerné (décision de Fares).
  function echeance(cle, texte, email) {
    if (props.getProperty(cle)) return;
    cles.push(cle); msgs.push(texte);
    if (email) (perso[email] = perso[email] || []).push(texte);
  }
  actifs.forEach(function (c) {
    if (!c.permis_exp) return;
    var j = jours(auj, fmt_(c.permis_exp)), seuil = j < 0 ? 'echu' : j <= 7 ? '7' : j <= 30 ? '30' : '';
    if (seuil) echeance('doc:' + c.email + ':permis:' + fmt_(c.permis_exp) + ':' + seuil, 'Permis de ' + c.prenom + ' ' + c.nom + (j < 0 ? ' expiré depuis ' + (-j) + ' j' : ' expire dans ' + j + ' j') + ' (' + fmt_(c.permis_exp) + ')', c.email);
  });
  lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré'; }).forEach(function (v) {
    var conducteur = actifs.filter(function (c) { return c.email === v.chauffeur_email; })[0];
    var vd = etatVidange(v);
    if (vd.etat !== 'ok') {
      var cle = 'vid:' + v.id + ':' + v.vid_compteur + ':' + vd.etat;
      if (!props.getProperty(cle)) { cles.push(cle); msgs.push(v.nom + ' ' + v.immat + ' : vidange ' + (vd.reste < 0 ? 'dépassée de ' + (-vd.reste) : 'dans ' + vd.reste) + (v.unite === 'h' ? ' h' : ' km')); }
    }
    docsApplicables_(v).filter(function (d) { return !d.permis; }).forEach(function (d) {
      if (!v[d.champ]) return;
      var j = jours(auj, fmt_(v[d.champ])), seuil = j < 0 ? 'echu' : j <= 7 ? '7' : j <= 30 ? '30' : '';
      if (seuil) echeance('doc:' + v.id + ':' + d.nom + ':' + fmt_(v[d.champ]) + ':' + seuil,
        v.nom + ' ' + v.immat + ' : ' + d.nom + (j < 0 ? ' échue depuis ' + (-j) + ' j' : ' expire dans ' + j + ' j') + ' (' + fmt_(v[d.champ]) + ')', conducteur && conducteur.email);
    });
  });
  // Chauffeurs à qui l'e-mail d'hier n'a pas pu partir.
  var retard = lireJson_(props.getProperty('ECHEANCES_A_RENVOYER'));
  if (msgs.length) {
    if (!envoyerMail_({ to: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] Échéances : ' + msgs.length + ' alerte(s)', htmlBody: '<p>' + msgs.map(esc_).join('<br>') + '</p>' })) return;
    cles.forEach(function (k) { props.setProperty(k, auj); });
  }
  Object.keys(retard).forEach(function (email) {
    if (actifs.some(function (c) { return c.email === email; })) perso[email] = retard[email].concat(perso[email] || []);
  });
  var rate = {};
  Object.keys(perso).forEach(function (email) {
    if (!envoyerMail_({ to: email, name: 'EJEM Carburant', subject: '[Carburant] Rappel : document à renouveler',
      htmlBody: '<p>Bonjour,</p><p>' + perso[email].map(esc_).join('<br>') + '</p><p>Envoie le nouveau document dans l\'onglet Documents de l\'application EJEM Carburant.</p>' })) rate[email] = perso[email];
    // Même rappel en notification sur son téléphone (choix de Fares, 20/12/2026).
    if (!retard[email]) pushRappel_(email, 'Document à renouveler : ' + perso[email].join(' ; ') + '. Envoie le nouveau document dans l\'onglet Documents.');
  });
  if (Object.keys(rate).length || Object.keys(retard).length) props.setProperty('ECHEANCES_A_RENVOYER', JSON.stringify(rate));
}

/* ---------- Accès au registre ---------- */

/*
 * Mémoire d'un seul appel (elle repart de zéro à chaque appel du téléphone, de l'admin ou d'un déclencheur) :
 * le classeur est ouvert une fois et un onglet n'est pas relu dix fois de suite. Avant, une modification de ticket rouvrait le classeur 27 fois.
 * Deux garde-fous pour ne jamais décider sur de vieilles données :
 * - toute écriture oublie l'onglet écrit : la lecture suivante voit ce qui vient d'être écrit ;
 * - un onglet gardé ne sert que 2 secondes : après un envoi d'e-mail, de photo ou une lecture par l'IA, il est relu dans le classeur.
 */
var MEMO_ = { id: null, ss: null, f: {}, d: {} }, MEMO_MS = 2000;
function oublier_(nom) { delete MEMO_.d[nom]; }
function idRegistre_() { return MEMO_.id || (MEMO_.id = PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
function feuille_(nom) {
  if (MEMO_.f[nom]) return MEMO_.f[nom];
  var ss = MEMO_.ss || (MEMO_.ss = SpreadsheetApp.openById(idRegistre_())), f = ss.getSheetByName(nom);
  // Onglet ajouté par une nouvelle version (ex. Documents) : créé au premier usage, sans relancer installer().
  if (!f && ONGLETS[nom]) {
    f = ss.insertSheet(nom);
    f.getRange(1, 1, f.getMaxRows(), ONGLETS[nom].length).setNumberFormat('@');
    f.getRange(1, 1, 1, ONGLETS[nom].length).setValues([ONGLETS[nom]]).setFontWeight('bold');
    f.setFrozenRows(1);
  }
  if (f) MEMO_.f[nom] = f;
  return f;
}
/** Valeurs d'un onglet, gardées 2 secondes au plus. Ne jamais les modifier : lire_onglet_ en fait des objets neufs à chaque fois. */
function valeurs_(nom) {
  var m = MEMO_.d[nom], t = Date.now();
  if (m && t - m.le >= 0 && t - m.le < MEMO_MS) return m.v;
  var v = feuille_(nom).getDataRange().getValues();
  MEMO_.d[nom] = { v: v, le: Date.now() };
  return v;
}

/** Lignes d'un onglet sous forme d'objets { colonne: valeur }. */
function lire_onglet_(nom) {
  var val = valeurs_(nom), t = val[0];
  return val.slice(1).map(function (l) { var o = {}; t.forEach(function (k, i) { o[k] = l[i]; }); return o; });
}
function trouver_(nom, col, val) { return lire_onglet_(nom).filter(function (o) { return String(o[col]) === String(val); })[0]; }
// appendRow ignore le format texte : « 14.5 » deviendrait le 14 mai. On écrit en texte, sous verrou pour ne pas écraser une ligne.
function ajouter_(nom, o) {
  var f = feuille_(nom), verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    // On écrit selon l'en-tête réel de l'onglet ; une colonne ajoutée par une nouvelle version y est créée.
    // Seule la première ligne est lue (avant : tout l'onglet, à chaque ligne ajoutée au Journal ou aux Pleins).
    var t = f.getRange(1, 1, 1, Math.max(1, f.getLastColumn())).getValues()[0].map(String);
    if (!t.filter(String).length) t = [];
    ONGLETS[nom].forEach(function (k) { if (t.indexOf(k) < 0) { t.push(k); f.getRange(1, t.length).setNumberFormat('@').setValue(k); } });
    var l = t.map(function (k) { return o[k] === undefined ? '' : String(o[k]); });
    f.getRange(f.getLastRow() + 1, 1, 1, l.length).setNumberFormat('@').setValues([l]);
    SpreadsheetApp.flush();   // écrit pour de bon avant de laisser la place : sinon deux ajouts au même moment visent la même ligne
  } finally { oublier_(nom); verrou.releaseLock(); }
}
/** Lecture puis écriture d'un onglet sans qu'un autre appel y ajoute une ligne entre les deux. */
function seul_(faire) { var v = LockService.getScriptLock(); v.waitLock(20000); try { return faire(); } finally { SpreadsheetApp.flush(); v.releaseLock(); } }
/** Ferme toutes les sessions d'un chauffeur (nouveau PIN). */
function fermerSessions_(email) {
  seul_(function () {
    var f = feuille_('Sessions'), d = f.getDataRange().getValues(), t = d[0] || [], ie = t.indexOf('email'), ix = t.indexOf('expire');
    for (var i = 1; i < d.length; i++) if (String(d[i][ie]) === email) f.getRange(i + 1, ix + 1).setNumberFormat('@').setValue(new Date(0).toISOString());
  });
  oublier_('Sessions');
}
/** Chaque nuit : les sessions expirées sont effacées (l'onglet ne grossit plus). Une seule écriture : une coupure ne déconnecte personne. */
function nettoyerSessions_() {
  seul_(function () {
    var f = feuille_('Sessions'), d = f.getDataRange().getValues(), t = d.shift() || [], ix = t.indexOf('expire'), n = new Date();
    var garder = d.filter(function (l) { return l[ix] && new Date(l[ix]) > n; }).map(function (l) { return l.map(String); });
    if (garder.length === d.length) return;
    while (garder.length < d.length) garder.push(t.map(function () { return ''; }));
    f.getRange(2, 1, d.length, t.length).setNumberFormat('@').setValues(garder);
  });
  oublier_('Sessions');
}
function majLigne_(nom, col, val, champs) {
  oublier_(nom);   // l'onglet est relu juste avant d'écrire, puis oublié : la lecture suivante voit l'écriture
  var f = feuille_(nom), d = f.getDataRange().getValues(), t = d[0], ic = t.indexOf(col);
  for (var i = 1; i < d.length; i++) if (String(d[i][ic]) === String(val)) {
    var parCol = {};
    Object.keys(champs).forEach(function (k) {
      // Colonne ajoutée par une nouvelle version : on crée son en-tête au lieu d'échouer.
      if (t.indexOf(k) < 0) { t.push(k); f.getRange(1, t.length).setNumberFormat('@').setValue(k); }
      parCol[t.indexOf(k)] = champs[k] === undefined ? '' : String(champs[k]);
    });
    // Une écriture par suite de colonnes voisines (avant : une par cellule, 20 pour une modification de ticket).
    // Seules les cellules demandées sont écrites : une autre écriture faite au même moment sur la même ligne n'est pas effacée.
    var cols = Object.keys(parCol).map(Number).sort(function (a, b) { return a - b; });
    for (var a = 0, b; a < cols.length; a = b + 1) {
      b = a;
      while (b + 1 < cols.length && cols[b + 1] === cols[b] + 1) b++;
      f.getRange(i + 1, cols[a] + 1, 1, b - a + 1).setNumberFormat('@').setValues([cols.slice(a, b + 1).map(function (c) { return parCol[c]; })]);
    }
    return;
  }
  throw new Error('Introuvable : ' + nom + ' ' + val);
}
function pleinsVehicule_(id) {
  var v = trouver_('Vehicules', 'id', String(id));
  return lire_onglet_('Pleins').filter(function (r) { return String(r.vehicule_id) === String(id); })
    .map(function (r) { r.mois = fmt_(r.mois).slice(0, 7); r.date = fmt_(r.date); r.unite = v.unite; return r; });
}
function params_() { var o = {}; try { lire_onglet_('Parametres').forEach(function (r) { o[r.cle] = String(r.valeur); }); } catch (e) { } return o; }
/** Une seule écriture, sans rien effacer avant : une coupure ne peut pas laisser les réglages vides. */
function ecrireParams_(p) {
  seul_(function () {
    var f = feuille_('Parametres'), l = Object.keys(p).map(function (k) { return [k, String(p[k])]; }), n = Math.max(l.length, f.getLastRow() - 1);
    while (l.length < n) l.push(['', '']);
    f.getRange(2, 1, n, 2).setNumberFormat('@').setValues(l);
  });
  oublier_('Parametres');
}
/** Prix au litre Total en vigueur (paramètre prix_connus, séparés par ; ), à changer dans l'admin quand l'État change les prix. */
function prixConnus_() { return String(params_().prix_connus || PARAMS_DEFAUT.prix_connus).split(/[;\s]+/).map(num_).filter(function (x) { return x > 0; }); }
function moisClos_() { return (params_().mois_clos || '').split(',').map(function (s) { return s.trim(); }).filter(String); }
function journal_(qui, action, detail) { try { ajouter_('Journal', { date: new Date().toISOString(), qui: qui, action: action, detail: detail }); } catch (e) { } }
function sousDossier_(mois) {
  var racine = DriveApp.getFolderById(params_().dossier_photos), it = racine.getFoldersByName(mois);
  return it.hasNext() ? it.next() : racine.createFolder(mois);
}
/*
 * Photo prête à afficher (« data:image… »), gardée 6 heures dans la mémoire partagée de Google.
 * Cette mémoire prend 100 Ko au plus par valeur : une grande photo (celle d'un véhicule) y est gardée en morceaux.
 * Avant, elle n'était pas gardée du tout et Drive était relu à chaque accueil du chauffeur et à chaque ouverture de l'admin.
 */
var PHOTO_MORCEAU = 90000, PHOTO_MORCEAUX_MAX = 8, PHOTO_DUREE = 21600;
function photo_(id) {
  if (!id) return null;
  var cache = CacheService.getScriptCache(), k = 'photo:' + id, c = cache.get(k), i;
  if (c && c.indexOf('morceaux:') !== 0) return c;
  if (c) {
    // « morceaux:N:longueur » : on recolle ; s'il en manque un (Google peut en retirer), la photo est relue dans Drive, jamais servie tronquée.
    var m = c.split(':'), cles = [];
    for (i = 0; i < +m[1]; i++) cles.push(k + ':' + i);
    var tous = cache.getAll(cles), entier = cles.map(function (x) { return tous[x] || ''; }).join('');
    if (entier.length === +m[2]) return entier;
  }
  var b = Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  b = 'data:image/' + (b.indexOf('iVBOR') === 0 ? 'png' : 'jpeg') + ';base64,' + b;
  try {
    var n = Math.ceil(b.length / PHOTO_MORCEAU);
    if (n <= 1) cache.put(k, b, PHOTO_DUREE);
    else if (n <= PHOTO_MORCEAUX_MAX) {
      for (i = 0; i < n; i++) cache.put(k + ':' + i, b.substr(i * PHOTO_MORCEAU, PHOTO_MORCEAU), PHOTO_DUREE);
      cache.put(k, 'morceaux:' + n + ':' + b.length, PHOTO_DUREE - 60);   // l'index part avant ses morceaux
    }
  } catch (e) { /* mémoire indisponible : la photo sera relue dans Drive la prochaine fois */ }
  return b;
}
/** Version d'une photo, à garder sur le téléphone : elle change quand la photo change et ne révèle pas son identifiant Drive. */
function versionPhoto_(id) { return id ? hash_('photo', String(id)).replace(/[^A-Za-z0-9]/g, '').slice(0, 12) : ''; }

/* ---------- Petits outils ---------- */

function aujourdhui_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function fmt_(d) { return d instanceof Date ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : String(d || '').slice(0, 10); }
function moisPrecedent_(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7) - 1; return n === 0 ? (a - 1) + '-12' : a + '-' + ('0' + n).slice(-2); }
function norm_(e) { return String(e || '').trim().toLowerCase(); }
function num_(x) { var n = parseFloat(String(x == null ? '' : x).replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function hash_(sel, pin) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sel + ':' + pin)); }
function esc_(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* ---------- Problèmes signalés par le chauffeur (panne, freins, pneu…) ---------- */
/*
 * Le chauffeur signale un problème avec son urgence : un délai part (compte à rebours). Il clôture lui-même
 * avec « Réparation effectuée » et la facture, ou il annule. Délai dépassé : un rappel par semaine au bureau jusqu'à la clôture.
 */
var PROBLEMES = [
  ['Moteur et démarrage', ['Ne démarre pas', 'Voyant moteur allumé', 'Perte de puissance', 'Fumée', 'Surchauffe']],
  ['Freins et direction', ['Freins faibles ou bruyants', 'Direction dure ou qui tire', 'Frein à main']],
  ['Pneus', ['Crevaison', 'Pneu usé', 'Roue de secours manquante']],
  ['Électricité', ['Batterie faible', 'Phare ou feu cassé', 'Clignotant', 'Tableau de bord']],
  ['Carrosserie', ['Choc ou rayure', 'Rétroviseur cassé', 'Porte ou hayon bloqué', 'Pare-brise fissuré']],
  ['Autres', ['Fuite (huile, gasoil, eau)', 'Bruit anormal', 'Climatisation ou chauffage', 'Accident', 'Autre']]
];
var MOTIFS_ANNULATION = ['Problème disparu tout seul', 'Signalé par erreur', 'Déjà signalé (doublon)', 'Autre'];

/** Les 3 urgences et leur délai en jours (modifiables dans l'admin, onglet Paramètres). */
function urgences_() {
  var p = params_(), d = function (k) { var n = Math.round(num_(p[k] || PARAMS_DEFAUT[k])); return n > 0 ? n : +PARAMS_DEFAUT[k]; };
  var dp = d('delai_panne'), du = d('delai_urgent'), dm = d('delai_mois');
  return [
    { k: 'panne', nom: 'En panne, ne roule pas', texte: 'À réparer immédiatement' + (dp === 1 ? ' (24 h)' : ' (' + dp + ' jours)'), delai: dp, sujet: 'EN PANNE' },
    { k: 'urgent', nom: 'À réparer en urgence', texte: 'Il roule, à réparer sous ' + du + ' jours', delai: du, sujet: 'URGENT ' + du + ' j' },
    { k: 'mois', nom: 'À réparer dans le mois', texte: 'Pas urgent, à réparer sous ' + dm + ' jours', delai: dm, sujet: 'DANS LE MOIS' }
  ];
}
function urgence_(k) { return urgences_().filter(function (u) { return u.k === k; })[0]; }
function plusJours_(date, n) { return new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function listeTexte_(x) { return String(x || '').split('\n').filter(String); }

/** Vue d'un signalement pour la page chauffeur et l'admin. */
function vueProbleme_(r, auj) {
  var u = urgence_(r.urgence) || { nom: r.urgence, texte: '' }, ech = fmt_(r.echeance);
  return { id: String(r.id), signale_le: String(r.signale_le), urgence: r.urgence, urgence_nom: u.nom, urgence_texte: u.texte, delai: +r.delai_j || 0,
    echeance: ech, reste: r.statut === 'Ouvert' ? jours(auj, ech) : null, problemes: listeTexte_(r.problemes), details: String(r.details || ''),
    compteur: r.compteur === '' ? '' : +r.compteur, nb_photos: listeTexte_(r.photos).length, statut: r.statut, clos_le: String(r.clos_le || ''),
    montant: r.montant === '' ? '' : +r.montant, garage: String(r.garage || ''), travaux: String(r.travaux || ''), motif: String(r.motif || ''),
    rappels: +r.rappels || 0, nb_factures: listeTexte_(r.factures).length, vehicule_id: String(r.vehicule_id), chauffeur_email: String(r.chauffeur_email) };
}
function problemesVehicule_(vid) {
  var auj = aujourdhui_();
  return lire_onglet_('Problemes').filter(function (r) { return String(r.vehicule_id) === String(vid); })
    .sort(function (a, b) { return String(a.signale_le) < String(b.signale_le) ? 1 : -1; })
    .map(function (r) { return vueProbleme_(r, auj); });
}

function problemes_(q) {
  var s = session_(q);
  return { liste: PROBLEMES, urgences: urgences_(), motifs: MOTIFS_ANNULATION, problemes: problemesVehicule_(s.v.id).slice(0, 20) };
}

function signaler_(q) {
  var s = session_(q), c = s.c, v = s.v, auj = aujourdhui_(), u = urgence_(q.urgence);
  if (!u) throw new Error('Choisis l\'urgence');
  var connus = [].concat.apply([], PROBLEMES.map(function (g) { return g[1]; }));
  var pbs = (Array.isArray(q.problemes) ? q.problemes : []).filter(function (x, i, t) { return connus.indexOf(x) >= 0 && t.indexOf(x) === i; });
  if (!pbs.length) throw new Error('Coche au moins un problème');
  var details = String(q.details || '').trim().slice(0, 1000);
  if (pbs.indexOf('Autre') >= 0 && !details) throw new Error('Explique le problème « Autre » dans le champ libre');
  var photos = (Array.isArray(q.photos) ? q.photos : []).filter(photoValide_);
  if (photos.length > 4) throw new Error('4 photos au maximum');
  var id = Utilities.getUuid().slice(0, 8), dossier = photos.length ? sousDossier_('problemes') : null, base = 'probleme_' + v.immat.replace(/\s/g, '') + '_' + auj + '_' + id;
  var fichiers = photos.map(function (b, i) { return dossier.createFile(Utilities.newBlob(Utilities.base64Decode(b), 'image/jpeg', base + '_' + (i + 1) + '.jpg')); });
  var r = { id: id, signale_le: new Date().toISOString(), vehicule_id: v.id, chauffeur_email: c.email, urgence: u.k, delai_j: u.delai,
    echeance: plusJours_(auj, u.delai), problemes: pbs.join('\n'), details: details, compteur: q.compteur === '' || q.compteur == null ? '' : num_(q.compteur),
    photos: fichiers.map(function (f) { return f.getId(); }).join('\n'), statut: 'Ouvert', rappels: 0 };
  ajouter_('Problemes', r);
  mailProbleme_(r, v, c, u.sujet, '', [['Urgence', u.nom + ' · ' + u.texte], ['À réparer avant le', fmtJour_(r.echeance)], ['Problèmes', pbs.join(', ')],
    ['Détails', details || '–'], ['Compteur', r.compteur === '' ? '–' : r.compteur + (v.unite === 'h' ? ' h' : ' km')], ['Photos', fichiers.length ? fichiers.length + ' jointe(s)' : 'aucune']],
    fichiers.map(function (f) { return f.getBlob(); }));
  journal_(c.email, 'problème signalé', id + ' ' + u.k + ' ' + pbs.join(', '));
  return { probleme: vueProbleme_(r, auj) };
}

/** Problème ouvert du véhicule du chauffeur connecté. */
function problemeOuvert_(s, id) {
  var r = trouver_('Problemes', 'id', String(id || ''));
  if (!r || String(r.vehicule_id) !== String(s.v.id)) throw new Error('Signalement introuvable');
  if (r.statut !== 'Ouvert') throw new Error('Ce signalement est déjà clôturé');
  return r;
}

function reparer_(q) {
  var s = session_(q), c = s.c, v = s.v, r = problemeOuvert_(s, q.id);
  var factures = (Array.isArray(q.factures) ? q.factures : []).filter(function (f) { return f && photoValide_(f.b64); });
  if (!factures.length) throw new Error('La facture est obligatoire (photo ou PDF)');
  if (factures.length > 3) throw new Error('3 fichiers au maximum');
  factures.forEach(function (f) {
    if (['image/jpeg', 'application/pdf'].indexOf(f.mime) < 0) throw new Error('Facture en photo ou en PDF');
    if (f.b64.length > 11000000) throw new Error('Fichier trop lourd (8 Mo au maximum)');
  });
  var montant = num_(q.montant);
  if (!(montant > 0)) throw new Error('Indique le montant de la facture');
  var dossier = sousDossier_('problemes'), base = 'facture_' + v.immat.replace(/\s/g, '') + '_' + aujourdhui_() + '_' + r.id;
  var fichiers = factures.map(function (f, i) { return dossier.createFile(Utilities.newBlob(Utilities.base64Decode(f.b64), f.mime, base + '_' + (i + 1) + (f.mime === 'application/pdf' ? '.pdf' : '.jpg'))); });
  var maj = { statut: 'Réparé', clos_le: new Date().toISOString(), clos_par: c.email, montant: montant, garage: String(q.garage || '').trim().slice(0, 80),
    travaux: String(q.travaux || '').trim().slice(0, 500), compteur_rep: q.compteur === '' || q.compteur == null ? '' : num_(q.compteur),
    factures: fichiers.map(function (f) { return f.getId(); }).join('\n') };
  majLigne_('Problemes', 'id', r.id, maj);
  var duree = jours(fmt_(r.signale_le), aujourdhui_()), retard = jours(fmt_(r.echeance), aujourdhui_());
  mailProbleme_(r, v, c, 'RÉPARÉ', '<p style="color:#1f8a4c;font-weight:bold">Réparation effectuée : le signalement est clôturé.</p>',
    [['Problèmes', listeTexte_(r.problemes).join(', ')], ['Signalé le', fmtJour_(fmt_(r.signale_le))], ['Réparé en', duree + ' jour(s)' + (retard > 0 ? ' (délai dépassé de ' + retard + ' j)' : ' (dans le délai)')],
      ['Montant TTC', montant.toFixed(3) + ' DT'], ['Garage', maj.garage || '–'], ['Travaux', maj.travaux || '–'], ['Compteur', maj.compteur_rep === '' ? '–' : maj.compteur_rep],
      ['Facture', fichiers.length + ' fichier(s) joint(s)']], fichiers.map(function (f) { return f.getBlob(); }));
  journal_(c.email, 'problème réparé', r.id + ' ' + montant);
  return { problemes: problemesVehicule_(v.id).slice(0, 20) };
}

function annulerProbleme_(q) {
  var s = session_(q), c = s.c, r = problemeOuvert_(s, q.id);
  if (MOTIFS_ANNULATION.indexOf(q.motif) < 0) throw new Error('Choisis le motif');
  var texte = String(q.texte || '').trim().slice(0, 300);
  if (q.motif === 'Autre' && !texte) throw new Error('Explique pourquoi tu annules');
  var motif = q.motif + (texte ? ' : ' + texte : '');
  majLigne_('Problemes', 'id', r.id, { statut: 'Annulé', clos_le: new Date().toISOString(), clos_par: c.email, motif: motif });
  mailProbleme_(r, s.v, c, 'ANNULÉ', '<p style="color:#5d6470;font-weight:bold">Le chauffeur a annulé ce signalement.</p>',
    [['Problèmes', listeTexte_(r.problemes).join(', ')], ['Signalé le', fmtJour_(fmt_(r.signale_le))], ['Motif', motif]], []);
  journal_(c.email, 'problème annulé', r.id + ' ' + motif);
  return { problemes: problemesVehicule_(s.v.id).slice(0, 20) };
}

/** Chaque matin (7 h) : un rappel par semaine pour chaque problème non réparé après son délai. */
function rappelsProblemes_() {
  var auj = aujourdhui_();
  lire_onglet_('Problemes').filter(function (r) { return r.statut === 'Ouvert'; }).forEach(function (r) {
    var retard = jours(fmt_(r.echeance), auj);
    if (retard < 1 || (r.dernier_rappel && jours(fmt_(r.dernier_rappel), auj) < 7)) return;
    var v = trouver_('Vehicules', 'id', String(r.vehicule_id)), c = trouver_('Chauffeurs', 'email', String(r.chauffeur_email));
    if (!v) return;
    var n = (+r.rappels || 0) + 1;
    var parti = mailProbleme_(r, v, c, 'RAPPEL ' + n + ' · retard ' + retard + ' j',
      '<p style="color:#c63c3c;font-weight:bold">Ce problème n\'est toujours pas réparé. Ce rappel repart chaque semaine jusqu\'à la clôture (« Réparation effectuée » ou annulation par le chauffeur).</p>',
      [['Problèmes', listeTexte_(r.problemes).join(', ')], ['Signalé le', fmtJour_(fmt_(r.signale_le))], ['À réparer avant le', fmtJour_(fmt_(r.echeance))], ['Rappel n°', n]], []);
    if (!parti) return;   // pas noté comme fait : le rappel repart demain
    majLigne_('Problemes', 'id', r.id, { rappels: n, dernier_rappel: auj });
    if (c) pushRappel_(c.email, 'Réparation en retard de ' + retard + ' j sur ' + v.nom + ' (' + listeTexte_(r.problemes).join(', ') + '). Appuie sur « Réparation effectuée » quand c\'est fait.');
    journal_('auto', 'rappel problème', r.id + ' n°' + n);
  });
}

/** E-mail au bureau (adresse email_problemes), copie au chauffeur. Objet : [ÉTIQUETTE] Problème sur <véhicule>, signalé par <chauffeur>. */
function mailProbleme_(r, v, c, etiquette, avant, lignes, pieces) {
  var nom = c ? c.prenom + ' ' + c.nom : String(r.chauffeur_email);
  var tete = [['Véhicule', v.nom + ' · ' + v.immat], ['Chauffeur', nom + (c ? ' (' + c.email + ')' : '')], ['Signalé le', Utilities.formatDate(new Date(r.signale_le), TZ, 'dd/MM/yyyy à HH:mm')]];
  var html = (avant || '') + '<table cellpadding="4" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">' +
    tete.concat(lignes).map(function (l) { return '<tr><td style="color:#5d6470">' + esc_(l[0]) + '</td><td><b>' + esc_(l[1]) + '</b></td></tr>'; }).join('') + '</table>';
  return envoyerMail_({ to: params_().email_problemes || PARAMS_DEFAUT.email_problemes, cc: c ? c.email : '', name: 'EJEM Carburant', attachments: pieces, htmlBody: html,
    subject: '[' + etiquette + '] Problème sur ' + v.nom + ' ' + v.immat + ', signalé par ' + nom });
}
function fmtJour_(d) { return String(d).slice(0, 10).split('-').reverse().join('/'); }
