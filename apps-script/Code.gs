/**
 * EJEM Carburant – serveur (Google Apps Script, compte contact@ejem.tn).
 * Déploiement « Application Web » : exécuter en tant que moi, accès « Tout le monde ».
 * La page chauffeur (GitHub Pages) appelle doPost avec du JSON ; chaque appel est protégé par e-mail + PIN puis jeton.
 * Les clés d'IA sont dans Paramètres du projet › Propriétés du script (GEMINI_KEY, MISTRAL_KEY), jamais dans le code.
 */

var TZ = 'Africa/Tunis';
var ONGLETS = {
  Vehicules: ['id', 'nom', 'immat', 'type', 'unite', 'chauffeur_email', 'carburant', 'annee_modele', 'date_immat', 'vin',
    'compteur', 'reservoir', 'objectif', 'carte', 'ancien_carte', 'solde_desire', 'solde', 'solde_date',
    'vid_intervalle', 'vid_compteur', 'vid_date', 'huile', 'doc_visite', 'doc_assurance', 'assureur', 'doc_vignette',
    'photo_id', 'odoo_id', 'statut', 'retrait_motif', 'vid_prochaine', 'vid_facture'],
  Chauffeurs: ['email', 'prenom', 'nom', 'tel', 'vehicule_id', 'pin_hash', 'sel', 'statut', 'echecs', 'bloque_jusqua',
    'permis_cat', 'permis_exp', 'remarque', 'pin'],
  Pleins: ['id', 'envoye_le', 'date', 'mois', 'vehicule_id', 'chauffeur_email', 'type', 'station', 'litres', 'prix',
    'montant', 'carte', 'compteur', 'solde_lu', 'ia', 'corrige', 'statut', 'alertes', 'photo_ticket', 'photo_compteur',
    'motif', 'envoye_odoo'],
  Recharges: ['date', 'mois', 'vehicule_id', 'carte', 'montant', 'ordre', 'force'],
  Sessions: ['jeton', 'email', 'expire'],
  Parametres: ['cle', 'valeur'],
  Journal: ['date', 'qui', 'action', 'detail']
};
var PARAMS_DEFAUT = {
  email_notif: 'vehicule@ejem.tn',
  ia_modele: 'gemini-flash-latest',
  mois_clos: '',
  dossier_photos: '',
  commerciale_total: '',
  commerciale_total_email: ''
};
var TYPES = ['Carburant', 'Autre', 'Vidange'];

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

/** Fixe ou change le PIN d'un chauffeur. Le hash sert à la connexion ; le PIN est aussi gardé pour l'admin (demande de Fares : le registre est privé). */
function definirPin(email, pin) {
  if (!/^\d{4,6}$/.test(String(pin))) throw new Error('Le PIN doit faire 4 à 6 chiffres');
  var sel = Utilities.getUuid();
  majLigne_('Chauffeurs', 'email', norm_(email), { pin_hash: hash_(sel, pin), sel: sel, pin: String(pin), echecs: 0, bloque_jusqua: '' });
}

/* ---------- Point d'entrée de la page chauffeur ---------- */

function doPost(e) {
  var r;
  try {
    var q = JSON.parse(e.postData.contents);
    var actions = { connexion: connexion_, accueil: accueil_, lire: lire_, enregistrer: enregistrer_, historique: historique_ };
    if (!actions[q.action]) throw new Error('Action inconnue');
    r = actions[q.action](q);
    r.ok = true;
  } catch (err) {
    r = { ok: false, erreur: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/** Ouvre l'administration (réservée aux comptes ejem.tn, voir Admin.gs). */
function doGet() { return pageAdmin_(); }

/* ---------- Connexion ---------- */

function connexion_(q) {
  var email = norm_(q.email), c = trouver_('Chauffeurs', 'email', email);
  if (!c || c.statut !== 'Actif') throw new Error('E-mail ou code incorrect');
  var maintenant = new Date();
  if (c.bloque_jusqua && new Date(c.bloque_jusqua) > maintenant) throw new Error('Trop d\'essais : réessaie dans 15 minutes ou appelle l\'administrateur');
  if (hash_(c.sel, String(q.pin)) !== c.pin_hash) {
    var echecs = (+c.echecs || 0) + 1;
    majLigne_('Chauffeurs', 'email', email, echecs >= 5
      ? { echecs: 0, bloque_jusqua: new Date(maintenant.getTime() + 15 * 60000).toISOString() } : { echecs: echecs });
    throw new Error(echecs >= 5 ? 'Trop d\'essais : compte bloqué 15 minutes' : 'E-mail ou code incorrect (' + (5 - echecs) + ' essais restants)');
  }
  // PIN juste : on le garde pour l'admin (rattrape les PIN donnés avant que l'admin les affiche).
  majLigne_('Chauffeurs', 'email', email, { echecs: 0, bloque_jusqua: '', pin: String(q.pin) });
  var jeton = Utilities.getUuid();
  ajouter_('Sessions', { jeton: jeton, email: email, expire: new Date(maintenant.getTime() + 30 * 86400000).toISOString() });
  var r = accueil_({ jeton: jeton });
  r.jeton = jeton;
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
  var docs = [['Visite technique', v.doc_visite], ['Assurance', v.doc_assurance], ['Vignette', v.doc_vignette]]
    .filter(function (d) { return d[1]; })
    .map(function (d) { return { nom: d[0], jours: jours(fmt_(d[1]), auj) * -1 }; });
  var hist = [];
  for (var i = 5, m = mois; i >= 0; i--) { hist.unshift({ mois: m, conso: statsMois_(pleins, m).conso }); m = moisPrecedent_(m); }
  return {
    chauffeur: { prenom: s.c.prenom },
    vehicule: {
      nom: v.nom, immat: v.immat, type: v.type, unite: v.unite, age: ageVehicule(v.annee_modele, auj),
      compteur: +v.compteur, carte: String(v.carte).slice(-4), solde: +v.solde, solde_date: fmt_(v.solde_date),
      objectif: obj, budget: budget, photo: photo_(v.photo_id)
    },
    vidange: etatVidange(v),
    docs: docs,
    mois: {
      mois: mois, depense: st.montant, litres: st.litres, km: st.km, conso: st.conso, pleins: st.pleins,
      score: v.type === 'chariot' ? null : score(st.conso, obj, st.anomalies, st.montant, budget, st.retards),
      scorePrec: v.type === 'chariot' ? null : score(stPrec.conso, obj, stPrec.anomalies, stPrec.montant, budget, stPrec.retards)
    },
    hist: hist
  };
}

/* ---------- Lecture des photos par l'IA ---------- */

var CONSIGNE_IA = 'Tu lis deux photos : 1) un ticket de station TotalEnergies (Tunisie), 2) le compteur du véhicule. ' +
  'Réponds uniquement en JSON avec ces clés : date (AAAA-MM-JJ), station (texte), litres (nombre), prix (prix au litre, nombre), ' +
  'montant (TTC en dinars, nombre à 3 décimales), carte (4 derniers chiffres de la carte), solde (solde restant de la carte, nombre), ' +
  'compteur (nombre entier lu sur le compteur). Mets null pour ce que tu ne lis pas avec certitude. N\'invente rien.';

function lire_(q) {
  session_(q);
  if (!q.ticket) throw new Error('Photo du ticket manquante');
  var props = PropertiesService.getScriptProperties();
  var r = props.getProperty('GEMINI_KEY') ? lireGemini_(q, props.getProperty('GEMINI_KEY'))
    : props.getProperty('MISTRAL_KEY') ? lireMistral_(q, props.getProperty('MISTRAL_KEY')) : null;
  if (!r) throw new Error('Lecture automatique indisponible : saisis les chiffres à la main');
  return { lu: r };
}

function lireGemini_(q, cle) {
  var parts = [{ text: CONSIGNE_IA }, { inline_data: { mime_type: 'image/jpeg', data: q.ticket } }];
  if (q.compteur) parts.push({ inline_data: { mime_type: 'image/jpeg', data: q.compteur } });
  var rep = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + params_().ia_modele + ':generateContent', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': cle },
    payload: JSON.stringify({ contents: [{ parts: parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } })
  });
  if (rep.getResponseCode() !== 200) { journal_('ia', 'erreur Gemini', rep.getContentText().slice(0, 300)); return null; }
  return JSON.parse(JSON.parse(rep.getContentText()).candidates[0].content.parts[0].text);
}

function lireMistral_(q, cle) {
  var contenu = [{ type: 'text', text: CONSIGNE_IA }, { type: 'image_url', image_url: 'data:image/jpeg;base64,' + q.ticket }];
  if (q.compteur) contenu.push({ type: 'image_url', image_url: 'data:image/jpeg;base64,' + q.compteur });
  var rep = UrlFetchApp.fetch('https://api.mistral.ai/v1/chat/completions', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + cle },
    payload: JSON.stringify({ model: 'mistral-small-latest', response_format: { type: 'json_object' }, temperature: 0, messages: [{ role: 'user', content: contenu }] })
  });
  if (rep.getResponseCode() !== 200) { journal_('ia', 'erreur Mistral', rep.getContentText().slice(0, 300)); return null; }
  return JSON.parse(JSON.parse(rep.getContentText()).choices[0].message.content);
}

/* ---------- Enregistrement d'un plein, d'un autre achat ou d'une vidange ---------- */

function enregistrer_(q) {
  var s = session_(q), v = s.v, auj = aujourdhui_(), x = q.valeurs || {};
  // Contrôle des données reçues de la page (frontière de confiance)
  if (TYPES.indexOf(q.type) < 0) throw new Error('Type inconnu');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new Error('Date invalide');
  var p = {
    type: q.type, date: x.date, station: String(x.station || '').slice(0, 80),
    litres: num_(x.litres), prix: num_(x.prix), montant: num_(x.montant), carte: String(x.carte || '').replace(/\D/g, '').slice(-4),
    compteur: num_(x.compteur), solde_lu: x.solde === '' || x.solde == null ? '' : num_(x.solde)
  };
  if (!(p.montant > 0)) throw new Error('Montant manquant');
  if (!(p.compteur > 0)) throw new Error('Compteur manquant');
  if (q.type === 'Carburant' && !(p.litres > 0)) throw new Error('Litres manquants');
  if (!q.ticket || !q.compteurPhoto) throw new Error('Les deux photos sont obligatoires');
  var mois = moisDe(p.date);
  if (moisVerrouille(mois, auj, moisClos_())) throw new Error('Le mois ' + mois + ' est verrouillé : envoie ce ticket à l\'administrateur');

  var pleins = pleinsVehicule_(v.id).filter(function (r) { return r.type === 'Carburant' && r.statut !== 'Rejeté'; });
  var prec = pleins.length ? pleins.reduce(function (a, b) { return +b.compteur > +a.compteur ? b : a; }) : null;
  var alertes = controles(p, { reservoir: +v.reservoir, objectif: +v.objectif, carte: v.carte, compteur: +v.compteur, unite: v.unite },
    prec ? { compteur: +prec.compteur } : null, auj);
  var ia = q.ia || {};
  var corrige = ['litres', 'prix', 'montant', 'compteur'].some(function (k) { return ia[k] != null && +ia[k] !== p[k]; });

  var dossier = sousDossier_(mois), id = Utilities.getUuid().slice(0, 8);
  var nomBase = mois + '_' + v.immat.replace(/\s/g, '') + '_' + id;
  var fTicket = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.ticket), 'image/jpeg', nomBase + (q.type === 'Vidange' ? '_facture.jpg' : '_ticket.jpg')));
  var fCompteur = dossier.createFile(Utilities.newBlob(Utilities.base64Decode(q.compteurPhoto), 'image/jpeg', nomBase + '_compteur.jpg'));
  var statut = alertes.length ? 'À vérifier' : 'Validé';

  ajouter_('Pleins', {
    id: id, envoye_le: new Date().toISOString(), date: p.date, mois: mois, vehicule_id: v.id, chauffeur_email: s.c.email,
    type: p.type, station: p.station, litres: p.litres, prix: p.prix, montant: p.montant, carte: p.carte, compteur: p.compteur,
    solde_lu: p.solde_lu, ia: JSON.stringify(ia), corrige: corrige ? 'oui' : 'non', statut: statut, alertes: alertes.join(' | '),
    photo_ticket: fTicket.getId(), photo_compteur: fCompteur.getId(), motif: '', envoye_odoo: ''
  });
  var maj = {};
  if (p.compteur > +v.compteur) maj.compteur = p.compteur;
  if (p.solde_lu !== '') { maj.solde = p.solde_lu; maj.solde_date = p.date; }
  if (p.type === 'Vidange') { maj.vid_compteur = p.compteur; maj.vid_date = p.date; }
  if (Object.keys(maj).length) majLigne_('Vehicules', 'id', String(v.id), maj);

  mailOperation_(s.c, v, p, statut, alertes, corrige, [fTicket.getBlob()]);
  return { statut: statut, alertes: alertes };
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
    .map(function (r) { return { date: fmt_(r.date), type: r.type, station: r.station, litres: +r.litres, montant: +r.montant, compteur: +r.compteur, statut: r.statut, motif: r.motif }; });
  return { resume: resume, mois: mois, verrouille: moisVerrouille(mois, auj, clos), operations: ops, unite: s.v.unite };
}

/* ---------- Statistiques ---------- */

/** Chiffres d'un mois pour un véhicule (pleins rejetés exclus). */
function statsMois_(pleins, mois) {
  var duMois = pleins.filter(function (r) { return r.mois === mois && r.statut !== 'Rejeté'; });
  var carb = duMois.filter(function (r) { return r.type === 'Carburant'; });
  var litres = carb.reduce(function (t, r) { return t + (+r.litres); }, 0);
  var montant = carb.reduce(function (t, r) { return t + (+r.montant); }, 0);
  // shortcut: km = dernier compteur du mois − dernier compteur avant le mois ; suffit tant que les pleins sont saisis dans l'ordre.
  var avant = pleins.filter(function (r) { return r.mois < mois && r.statut !== 'Rejeté'; }).map(function (r) { return +r.compteur; });
  var dans = duMois.map(function (r) { return +r.compteur; });
  var km = dans.length && avant.length ? Math.max.apply(null, dans) - Math.max.apply(null, avant) : 0;
  return {
    pleins: carb.length, litres: Math.round(litres * 100) / 100, montant: Math.round(montant * 1000) / 1000, km: km,
    conso: km > 0 ? Math.round(litres / km * (pleins.length && pleins[0].unite === 'h' ? 10 : 1000)) / 10 : null,
    anomalies: duMois.filter(function (r) { return r.alertes; }).length,
    retards: duMois.filter(function (r) { return jours(fmt_(r.date), fmt_(r.envoye_le)) > 2; }).length
  };
}

/* ---------- E-mails ---------- */

function mailOperation_(c, v, p, statut, alertes, corrige, pieces) {
  var lignes = [['Véhicule', v.nom + ' · ' + v.immat], ['Chauffeur', c.prenom + ' ' + c.nom], ['Date du ticket', p.date], ['Type', p.type],
    ['Montant TTC', p.montant.toFixed(3) + ' DT'], ['Compteur', p.compteur + (v.unite === 'h' ? ' h' : ' km')]];
  if (p.type === 'Carburant') lignes.push(['Litres', p.litres], ['Prix au litre', p.prix], ['Carte', '…' + p.carte]);
  if (p.solde_lu !== '') lignes.push(['Solde carte', (+p.solde_lu).toFixed(3) + ' DT']);
  lignes.push(['Statut', statut + (corrige ? ' (chiffres corrigés à la main)' : '')]);
  var html = '<p>' + (p.type === 'Vidange' ? 'Vidange enregistrée' : 'Nouvelle opération') + ' dans EJEM Carburant.</p><table cellpadding="4" style="border-collapse:collapse">' +
    lignes.map(function (l) { return '<tr><td style="color:#5d6470">' + l[0] + '</td><td><b>' + esc_(l[1]) + '</b></td></tr>'; }).join('') + '</table>' +
    (alertes.length ? '<p style="color:#c63c3c"><b>À vérifier :</b><br>' + alertes.map(esc_).join('<br>') + '</p>' : '');
  MailApp.sendEmail({
    to: params_().email_notif, cc: c.email, name: 'EJEM Carburant', attachments: pieces, htmlBody: html,
    subject: '[Carburant] ' + v.nom + ' ' + v.immat + ' · ' + p.type + ' ' + p.montant.toFixed(3) + ' DT · ' + c.prenom + (alertes.length ? ' · À vérifier' : '')
  });
}

/** Déclencheur quotidien (7 h) : vidanges et documents qui arrivent à échéance, un seul e-mail par seuil. */
function alertesQuotidiennes() {
  var auj = aujourdhui_(), props = PropertiesService.getScriptProperties(), msgs = [];
  lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré'; }).forEach(function (v) {
    var vd = etatVidange(v);
    if (vd.etat !== 'ok') {
      var cle = 'vid:' + v.id + ':' + v.vid_compteur + ':' + vd.etat;
      if (!props.getProperty(cle)) { props.setProperty(cle, auj); msgs.push(v.nom + ' ' + v.immat + ' : vidange ' + (vd.reste < 0 ? 'dépassée de ' + (-vd.reste) : 'dans ' + vd.reste) + (v.unite === 'h' ? ' h' : ' km')); }
    }
    [['Visite technique', v.doc_visite], ['Assurance', v.doc_assurance], ['Vignette', v.doc_vignette]].forEach(function (d) {
      if (!d[1]) return;
      var j = jours(auj, fmt_(d[1])), seuil = j < 0 ? 'echu' : j <= 7 ? '7' : j <= 30 ? '30' : '';
      var cle = 'doc:' + v.id + ':' + d[0] + ':' + fmt_(d[1]) + ':' + seuil;
      if (seuil && !props.getProperty(cle)) { props.setProperty(cle, auj); msgs.push(v.nom + ' ' + v.immat + ' : ' + d[0] + (j < 0 ? ' échue depuis ' + (-j) + ' j' : ' expire dans ' + j + ' j') + ' (' + fmt_(d[1]) + ')'); }
    });
  });
  if (msgs.length) MailApp.sendEmail({ to: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] Échéances : ' + msgs.length + ' alerte(s)', htmlBody: '<p>' + msgs.map(esc_).join('<br>') + '</p>' });
}

/* ---------- Accès au registre ---------- */

function feuille_(nom) { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getSheetByName(nom); }

/** Lignes d'un onglet sous forme d'objets { colonne: valeur }. */
function lire_onglet_(nom) {
  var val = feuille_(nom).getDataRange().getValues(), t = val.shift();
  return val.map(function (l) { var o = {}; t.forEach(function (k, i) { o[k] = l[i]; }); return o; });
}
function trouver_(nom, col, val) { return lire_onglet_(nom).filter(function (o) { return String(o[col]) === String(val); })[0]; }
// appendRow ignore le format texte : « 14.5 » deviendrait le 14 mai. On écrit en texte, sous verrou pour ne pas écraser une ligne.
function ajouter_(nom, o) {
  var f = feuille_(nom), l = ONGLETS[nom].map(function (k) { return o[k] === undefined ? '' : String(o[k]); }), verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try { f.getRange(f.getLastRow() + 1, 1, 1, l.length).setNumberFormat('@').setValues([l]); } finally { verrou.releaseLock(); }
}
function majLigne_(nom, col, val, champs) {
  var f = feuille_(nom), d = f.getDataRange().getValues(), t = d[0], ic = t.indexOf(col);
  for (var i = 1; i < d.length; i++) if (String(d[i][ic]) === String(val)) {
    Object.keys(champs).forEach(function (k) { f.getRange(i + 1, t.indexOf(k) + 1).setNumberFormat('@').setValue(champs[k] === undefined ? '' : String(champs[k])); });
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
function ecrireParams_(p) {
  var f = feuille_('Parametres'); f.getRange(2, 1, Math.max(1, f.getLastRow()), 2).clearContent();
  var l = Object.keys(p).map(function (k) { return [k, p[k]]; });
  f.getRange(2, 1, l.length, 2).setNumberFormat('@').setValues(l.map(function (x) { return [x[0], String(x[1])]; }));
}
function moisClos_() { return (params_().mois_clos || '').split(',').map(function (s) { return s.trim(); }).filter(String); }
function journal_(qui, action, detail) { try { ajouter_('Journal', { date: new Date().toISOString(), qui: qui, action: action, detail: detail }); } catch (e) { } }
function sousDossier_(mois) {
  var racine = DriveApp.getFolderById(params_().dossier_photos), it = racine.getFoldersByName(mois);
  return it.hasNext() ? it.next() : racine.createFolder(mois);
}
function photo_(id) {
  if (!id) return null;
  var cache = CacheService.getScriptCache(), k = 'photo:' + id, c = cache.get(k);
  if (c) return c;
  var b = 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  if (b.length < 90000) cache.put(k, b, 21600);
  return b;
}

/* ---------- Petits outils ---------- */

function aujourdhui_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function fmt_(d) { return d instanceof Date ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : String(d || '').slice(0, 10); }
function moisPrecedent_(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7) - 1; return n === 0 ? (a - 1) + '-12' : a + '-' + ('0' + n).slice(-2); }
function norm_(e) { return String(e || '').trim().toLowerCase(); }
function num_(x) { var n = parseFloat(String(x == null ? '' : x).replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function hash_(sel, pin) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sel + ':' + pin)); }
function esc_(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
