/**
 * EJEM Carburant – administration (écrans Véhicules, Chauffeurs, Pleins et documents à vérifier, Tableau de bord, Recharges).
 * Ouverte par le 2e déploiement « Application Web » réservé aux comptes ejem.tn (voir docs/INSTALLATION.md).
 * Chaque fonction vérifie elle-même que l'utilisateur a un compte @ejem.tn : le déploiement public des chauffeurs n'y a pas accès.
 */

var DOMAINE_ADMIN = '@ejem.tn';
var CHAMPS_VEHICULE = ['nom', 'immat', 'type', 'unite', 'chauffeur_email', 'carburant', 'annee_modele', 'date_immat', 'vin', 'reservoir', 'objectif',
  'compteur', 'carte', 'ancien_carte', 'solde_desire', 'vid_intervalle', 'vid_compteur', 'vid_date', 'huile', 'doc_visite', 'doc_assurance', 'assureur', 'doc_vignette', 'odoo_id'];
var CHAMPS_CHAUFFEUR = ['email', 'prenom', 'nom', 'tel', 'vehicule_id', 'permis_cat', 'permis_exp', 'remarque'];
var PARAMS_MODIFIABLES = ['email_notif', 'ia_modele', 'ia_secours', 'prix_connus', 'commerciale_total', 'commerciale_total_email',
  'email_problemes', 'delai_panne', 'delai_urgent', 'delai_mois', 'km_mode', 'km_email'];

/** Adresse de la personne connectée si elle a un compte ejem.tn, sinon erreur. */
function admin_() {
  var e = norm_(Session.getActiveUser().getEmail());
  if (!e || e.slice(-DOMAINE_ADMIN.length) !== DOMAINE_ADMIN) throw new Error('Accès réservé aux comptes ejem.tn');
  return e;
}

/** Un visiteur sans compte ejem.tn reçoit du texte simple, jamais une page HtmlService (tests/acces.test.js). */
function pageAdmin_() {
  try { admin_(); } catch (e) { return ContentService.createTextOutput('Accès réservé aux comptes ejem.tn (EJEM TooLs).'); }
  return HtmlService.createHtmlOutputFromFile('Admin').setTitle('EJEM Carburant – Admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1').setFaviconUrl('https://faresmaazoun-ejem.github.io/EJEMcarburant/icon-192.png');
}

/* ---------- Lecture ---------- */

/** Tout ce dont les écrans ont besoin, en un appel. */
function adminDonnees() {
  admin_();
  var auj = aujourdhui_(), p = params_();
  var vehicules = lire_onglet_('Vehicules').map(function (v) {
    ['date_immat', 'vid_date', 'doc_visite', 'doc_assurance', 'doc_vignette', 'solde_date'].forEach(function (k) { v[k] = fmt_(v[k]); });
    v.age = v.annee_modele ? ageVehicule(v.annee_modele, auj) : null;
    v.vidange = etatVidange(v);
    v.photo = v.photo_id ? photo_(v.photo_id) : null;
    return v;
  });
  var chauffeurs = lire_onglet_('Chauffeurs').map(function (c) {
    var bloque = c.bloque_jusqua && new Date(c.bloque_jusqua) > new Date();
    return { email: c.email, prenom: c.prenom, nom: c.nom, tel: c.tel, vehicule_id: String(c.vehicule_id), statut: c.statut, bloque: !!bloque,
      echecs: +c.echecs || 0, permis_cat: c.permis_cat, permis_exp: fmt_(c.permis_exp), remarque: c.remarque, pin: !!c.pin_hash, code: c.pin ? String(c.pin) : '', cin: c.code_source === 'CIN', push: !!c.push_id, photo: photoOuRien_(c.photo_id) };
  });
  var pleins = lire_onglet_('Pleins').map(function (r) {
    r.date = fmt_(r.date); r.mois = fmt_(r.mois).slice(0, 7);
    ['litres', 'prix', 'montant', 'compteur'].forEach(function (k) { r[k] = +r[k] || 0; });
    return r;
  });
  var params = {};
  PARAMS_MODIFIABLES.forEach(function (k) { params[k] = p[k] || PARAMS_DEFAUT[k] || ''; });
  var props = PropertiesService.getScriptProperties();
  return { aujourdhui: auj, moisClos: moisClos_(), vehicules: vehicules, chauffeurs: chauffeurs, pleins: pleins,
    recharges: lire_onglet_('Recharges').map(function (r) { r.date = fmt_(r.date); r.mois = fmt_(r.mois).slice(0, 7); r.montant = +r.montant; return r; }),
    documents: docsLignes_().map(function (r) { ['date_fin', 'date_ia', 'date_prec'].forEach(function (k) { r[k] = fmt_(r[k]); }); return r; }),
    problemes: lire_onglet_('Problemes').map(function (r) { return vueProbleme_(r, auj); }),
    km: kmTableau_(), params: params, cles: { gemini: !!props.getProperty('GEMINI_KEY'), mistral: !!props.getProperty('MISTRAL_KEY'), onesignal: !!(props.getProperty('ONESIGNAL_APP_ID') && props.getProperty('ONESIGNAL_KEY')) },
    registre: SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl(), moi: admin_() };
}

function photoOuRien_(id) { try { return photo_(id); } catch (e) { return null; } }

/** Photos d'un plein (pour l'écran Pleins à vérifier). */
function adminPhotos(id) {
  admin_();
  var r = trouver_('Pleins', 'id', id);
  if (!r) throw new Error('Plein introuvable');
  return { ticket: r.photo_ticket ? photo64_(r.photo_ticket) : null, compteur: r.photo_compteur ? photo64_(r.photo_compteur) : null };
}
function photo64_(id) { return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()); }

/** Photos et factures d'un problème signalé (images ou PDF), pour les afficher dans l'admin. */
function adminFichiersProbleme(id) {
  admin_();
  var r = trouver_('Problemes', 'id', String(id));
  if (!r) throw new Error('Signalement introuvable');
  var f = function (fid) { var b = DriveApp.getFileById(fid).getBlob(), m = b.getContentType ? b.getContentType() : 'image/jpeg';
    return { mime: m, url: 'data:' + m + ';base64,' + Utilities.base64Encode(b.getBytes()) }; };
  return { photos: listeTexte_(r.photos).map(f), factures: listeTexte_(r.factures).map(f) };
}
/** Clôture par l'admin d'un problème resté ouvert (chauffeur parti, réglé hors appli) : plus de rappels. */
function adminAnnulerProbleme(id, motif) {
  var qui = admin_(), r = trouver_('Problemes', 'id', String(id));
  if (!r || r.statut !== 'Ouvert') throw new Error('Signalement déjà clôturé');
  if (!String(motif || '').trim()) throw new Error('Motif obligatoire');
  majLigne_('Problemes', 'id', r.id, { statut: 'Annulé', clos_le: new Date().toISOString(), clos_par: qui, motif: 'Clôturé par l\'admin : ' + String(motif).trim().slice(0, 300) });
  journal_(qui, 'problème clôturé par l\'admin', r.id);
}

/* ---------- Véhicules ---------- */

function adminEnregistrerVehicule(v) {
  var qui = admin_();
  if (!String(v.nom || '').trim() || !String(v.immat || '').trim()) throw new Error('Nom et immatriculation obligatoires');
  if (['camion', 'chariot'].indexOf(v.type) < 0) throw new Error('Profil inconnu');
  var champs = {};
  CHAMPS_VEHICULE.forEach(function (k) { if (v[k] !== undefined) champs[k] = String(v[k]).trim(); });
  champs.unite = v.type === 'chariot' ? 'h' : 'km';
  if (!v.id) {
    var ids = lire_onglet_('Vehicules').map(function (x) { return +x.id || 0; });
    champs.id = String(Math.max.apply(null, ids.concat([100])) + 1);
    champs.statut = 'Actif'; champs.compteur = String(+v.compteur || 0); champs.solde = '0';
    if (!champs.vid_compteur) champs.vid_compteur = champs.compteur;
    ajouter_('Vehicules', champs);
  } else majLigne_('Vehicules', 'id', String(v.id), champs);
  journal_(qui, 'véhicule', (champs.id || v.id) + ' ' + champs.nom);
  return champs.id || String(v.id);
}

/** Retire un véhicule du parc (vendu, hors service, restitué) ou l'y remet. L'historique est gardé. */
function adminStatutVehicule(id, retirer, motif) {
  var qui = admin_();
  majLigne_('Vehicules', 'id', String(id), retirer ? { statut: 'Retiré', retrait_motif: motif + ' le ' + aujourdhui_() } : { statut: 'Actif', retrait_motif: '' });
  journal_(qui, retirer ? 'retrait véhicule' : 'retour véhicule', id + ' ' + (motif || ''));
}

function adminPhotoVehicule(id, base64) {
  admin_();
  var f = DriveApp.getFolderById(params_().dossier_photos).createFile(Utilities.newBlob(Utilities.base64Decode(base64), 'image/jpeg', 'vehicule_' + id + '.jpg'));
  majLigne_('Vehicules', 'id', String(id), { photo_id: f.getId() });
}

/** Vidange faite : nouveau compteur de référence, et le compteur du véhicule s'il est plus haut. */
function adminVidange(id, compteur, date) {
  var qui = admin_(), v = trouver_('Vehicules', 'id', String(id));
  if (!(+compteur > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Compteur et date obligatoires');
  var maj = { vid_compteur: String(+compteur), vid_date: date };
  if (+compteur > +v.compteur) maj.compteur = String(+compteur);
  majLigne_('Vehicules', 'id', String(id), maj);
  journal_(qui, 'vidange', id + ' à ' + compteur);
}

/** Facture de la dernière vidange (photo JPEG ou PDF), rangée dans le dossier des photos. */
function adminFactureVidange(id, base64, mime) {
  var qui = admin_();
  if (['image/jpeg', 'application/pdf'].indexOf(mime) < 0) throw new Error('Facture en photo ou en PDF');
  var f = DriveApp.getFolderById(params_().dossier_photos).createFile(Utilities.newBlob(Utilities.base64Decode(base64), mime,
    'vidange_' + id + '_' + aujourdhui_() + (mime === 'application/pdf' ? '.pdf' : '.jpg')));
  majLigne_('Vehicules', 'id', String(id), { vid_facture: f.getId() });
  journal_(qui, 'facture vidange', id);
}

/* ---------- Documents (visite, assurance, vignette, permis) ---------- */

/** Valide ou refuse un document envoyé par un chauffeur. Un refus remet la date précédente et prévient le chauffeur. */
function adminDocument(id, decision, motif) {
  var qui = admin_(), r = trouver_('Documents', 'id', id);
  if (!r || r.statut !== 'À valider') throw new Error('Document introuvable ou déjà traité');
  if (['valider', 'refuser'].indexOf(decision) < 0) throw new Error('Décision inconnue');
  if (decision === 'refuser' && !String(motif || '').trim()) throw new Error('Motif obligatoire');
  var d = DOCS.filter(function (x) { return x.k === r.type; })[0];
  majLigne_('Documents', 'id', id, { statut: decision === 'valider' ? 'Validé' : 'Refusé', motif: String(motif || '').slice(0, 300), decide_par: qui, decide_le: new Date().toISOString() });
  if (decision === 'refuser') {
    var maj = {}; maj[d.champ] = fmt_(r.date_prec); if (d.permis) maj.permis_cat = r.cat_prec;
    if (d.permis) majLigne_('Chauffeurs', 'email', r.chauffeur_email, maj); else majLigne_('Vehicules', 'id', String(r.vehicule_id), maj);
    var c = trouver_('Chauffeurs', 'email', r.chauffeur_email) || { email: r.chauffeur_email, prenom: '' };
    MailApp.sendEmail({ to: c.email, cc: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] ' + d.nom + ' refusé',
      htmlBody: '<p>Bonjour ' + esc_(c.prenom) + ',</p><p>Le document « ' + esc_(d.nom) + ' » envoyé le ' + esc_(fmt_(r.envoye_le)) + ' a été refusé.</p><p><b>Motif :</b> ' + esc_(motif) +
        '</p><p>Envoie-le à nouveau dans l\'onglet Documents de l\'application.</p>' });
  }
  journal_(qui, 'document ' + decision, r.type + ' ' + (r.vehicule_id || '') + ' ' + r.chauffeur_email + ' ' + (motif || ''));
}

/**
 * L'admin envoie lui-même un document (photo ou PDF) : validé d'office.
 * cle = id du véhicule, ou e-mail du chauffeur pour le permis.
 */
function adminEnvoyerDocument(k, cle, date, base64, mime, categories) {
  var qui = admin_(), d = DOCS.filter(function (x) { return x.k === k; })[0];
  if (!d) throw new Error('Document inconnu');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('Date de fin obligatoire');
  if (['image/jpeg', 'application/pdf'].indexOf(mime) < 0) throw new Error('Document en photo ou en PDF');
  var c = d.permis ? trouver_('Chauffeurs', 'email', norm_(cle)) : null, v = d.permis ? null : trouver_('Vehicules', 'id', String(cle));
  if (!c && !v) throw new Error(d.permis ? 'Chauffeur introuvable' : 'Véhicule introuvable');
  var f = sousDossier_('documents').createFile(Utilities.newBlob(Utilities.base64Decode(base64), mime, d.k + '_' + cle + '_' + aujourdhui_() + (mime === 'application/pdf' ? '.pdf' : '.jpg')));
  var cats = d.permis ? String(categories || c.permis_cat || '') : '';
  // Un envoi du chauffeur encore en attente est remplacé par celui de l'admin.
  docsLignes_().forEach(function (r) {
    if (r.type === d.k && r.statut === 'À valider' && (d.permis ? r.chauffeur_email === c.email : String(r.vehicule_id) === String(v.id)))
      majLigne_('Documents', 'id', r.id, { statut: 'Remplacé', decide_par: qui, decide_le: new Date().toISOString() });
  });
  ajouter_('Documents', { id: Utilities.getUuid().slice(0, 8), envoye_le: new Date().toISOString(), type: d.k, vehicule_id: v ? v.id : c.vehicule_id, chauffeur_email: c ? c.email : v.chauffeur_email,
    par: qui, date_fin: date, date_prec: fmt_(d.permis ? c.permis_exp : v[d.champ]), categories: cats, cat_prec: c ? c.permis_cat : '', photo: f.getId(), mime: mime,
    statut: 'Validé', decide_par: qui, decide_le: new Date().toISOString() });
  var maj = {}; maj[d.champ] = date; if (d.permis) maj.permis_cat = cats;
  if (d.permis) majLigne_('Chauffeurs', 'email', c.email, maj); else majLigne_('Vehicules', 'id', String(v.id), maj);
  journal_(qui, 'document envoyé par l\'admin', d.k + ' ' + cle);
}

/** Photo(s) ou PDF d'un document, pour l'afficher dans l'admin. */
function adminPhotoDocument(id) {
  admin_();
  var r = trouver_('Documents', 'id', id);
  if (!r) throw new Error('Document introuvable');
  var m = r.mime || 'image/jpeg', u = function (fid) { return fid ? 'data:' + m + ';base64,' + Utilities.base64Encode(DriveApp.getFileById(fid).getBlob().getBytes()) : null; };
  return { mime: m, photo: u(r.photo), photo2: r.photo2 ? u(r.photo2) : null };
}

/* ---------- Chauffeurs ---------- */

function adminEnregistrerChauffeur(c, ancienEmail) {
  var qui = admin_(), email = norm_(c.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('E-mail obligatoire et valide');
  var existant = trouver_('Chauffeurs', 'email', email);
  if (existant && email !== norm_(ancienEmail)) throw new Error('Cet e-mail est déjà utilisé');
  var champs = {};
  CHAMPS_CHAUFFEUR.forEach(function (k) { if (c[k] !== undefined) champs[k] = String(c[k]).trim(); });
  champs.email = email;
  if (!ancienEmail) { champs.statut = 'Actif'; champs.echecs = 0; ajouter_('Chauffeurs', champs); }
  else majLigne_('Chauffeurs', 'email', norm_(ancienEmail), champs);
  // Un chauffeur = un véhicule : on met à jour le lien côté véhicule.
  lire_onglet_('Vehicules').forEach(function (v) {
    var lie = String(v.id) === String(champs.vehicule_id);
    if (lie && v.chauffeur_email !== email) majLigne_('Vehicules', 'id', String(v.id), { chauffeur_email: email });
    if (!lie && (v.chauffeur_email === email || v.chauffeur_email === norm_(ancienEmail))) majLigne_('Vehicules', 'id', String(v.id), { chauffeur_email: '' });
  });
  journal_(qui, 'chauffeur', email);
}

function adminPin(email, pin) { var qui = admin_(); definirPin_(email, pin); journal_(qui, 'code changé', email); }
/** Photo du chauffeur (carré JPEG), montrée sur l'écran de connexion de l'appli. */
function adminPhotoChauffeur(email, base64) {
  var qui = admin_(); email = norm_(email);
  if (!trouver_('Chauffeurs', 'email', email)) throw new Error('Chauffeur introuvable');
  var f = DriveApp.getFolderById(params_().dossier_photos).createFile(Utilities.newBlob(Utilities.base64Decode(base64), 'image/jpeg', 'chauffeur_' + aujourdhui_() + '.jpg'));
  majLigne_('Chauffeurs', 'email', email, { photo_id: f.getId(), photo_source: 'admin' });
  journal_(qui, 'photo chauffeur', email);
}
function adminDebloquer(email) { var qui = admin_(); majLigne_('Chauffeurs', 'email', norm_(email), { echecs: 0, bloque_jusqua: '' }); journal_(qui, 'débloqué', email); }

/** Retirer coupe l'accès tout de suite (ses sessions sont refusées) et libère le véhicule ; l'historique est gardé. */
function adminStatutChauffeur(email, retirer) {
  var qui = admin_();
  email = norm_(email);
  if (retirer) retirerChauffeur_(email); else majLigne_('Chauffeurs', 'email', email, { statut: 'Actif' });
  journal_(qui, retirer ? 'chauffeur retiré' : 'chauffeur réactivé', email);
}

function retirerChauffeur_(email) {
  majLigne_('Chauffeurs', 'email', email, { statut: 'Retiré' });
  lire_onglet_('Vehicules').forEach(function (v) { if (v.chauffeur_email === email) majLigne_('Vehicules', 'id', String(v.id), { chauffeur_email: '' }); });
}

/* ---------- Pleins à vérifier ---------- */

/**
 * decision : 'valider' | 'corriger' | 'rejeter'.
 * Rejet : l'opération sort des calculs et ses effets sur la fiche véhicule sont défaits ; le chauffeur est prévenu.
 */
function adminDecision(id, decision, valeurs, motif) {
  var qui = admin_(), r = opAdmin_(id);
  if (decision !== 'valider' && !String(motif || '').trim()) throw new Error('Motif obligatoire');
  motif = String(motif || '').slice(0, 300);
  if (decision === 'rejeter') changerOp_(r, null, { statut: 'Rejeté', motif: motif, qui: qui, action: 'rejeté' });
  else if (decision === 'corriger') corrigerAdmin_(r, valeurs, motif, qui);
  else majLigne_('Pleins', 'id', id, { statut: 'Validé', motif: motif });
  journal_(qui, 'plein ' + decision, id + ' ' + motif);
  if (decision === 'rejeter') {
    var c = trouver_('Chauffeurs', 'email', r.chauffeur_email) || { email: r.chauffeur_email, prenom: '' };
    MailApp.sendEmail({ to: c.email, cc: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] Ticket du ' + fmt_(r.date) + ' rejeté',
      htmlBody: '<p>Bonjour ' + esc_(c.prenom) + ',</p><p>Ton ticket du ' + esc_(fmt_(r.date)) + ' (' + esc_(r.montant) + ' DT) a été rejeté et retiré des calculs.</p><p><b>Motif :</b> ' + esc_(motif) + '</p>' });
  }
}

/** Modifier n'importe quelle opération d'un mois ouvert (tous les champs, motif obligatoire) : elle passe « Validé ». */
function adminModifierOperation(id, valeurs, motif) {
  var qui = admin_(), r = opAdmin_(id);
  if (!String(motif || '').trim()) throw new Error('Motif obligatoire');
  corrigerAdmin_(r, valeurs, String(motif).slice(0, 300), qui);
  journal_(qui, 'opération modifiée', id + ' ' + motif);
}

/** Annuler une opération : la ligne reste (barrée) mais sort de tous les calculs. */
function adminAnnulerOperation(id, motif) {
  var qui = admin_(), r = opAdmin_(id);
  if (!String(motif || '').trim()) throw new Error('Motif obligatoire');
  changerOp_(r, null, { statut: 'Annulé', motif: String(motif).slice(0, 300), qui: qui, action: 'annulé par l\'admin' });
  journal_(qui, 'opération annulée', id + ' ' + motif);
}

function opAdmin_(id) {
  var r = trouver_('Pleins', 'id', id);
  if (!r) throw new Error('Opération introuvable');
  if (r.statut === 'Annulé') throw new Error('Opération déjà annulée');
  if (moisVerrouille(fmt_(r.mois).slice(0, 7), aujourdhui_(), moisClos_())) throw new Error('Mois verrouillé');
  return r;
}

/** Valeurs de l'admin fusionnées avec l'opération, mêmes plages que pour le chauffeur, puis « Validé ». */
function corrigerAdmin_(r, valeurs, motif, qui) {
  var x = opDe_(r); Object.keys(valeurs || {}).forEach(function (k) { if (CHAMPS_OP.indexOf(k) >= 0) x[k] = valeurs[k]; });
  var p = valeursOp_(x, x.type), mois = moisDe(p.date);
  if (moisVerrouille(mois, aujourdhui_(), moisClos_())) throw new Error('Le mois ' + mois + ' est verrouillé');
  var v = trouver_('Vehicules', 'id', String(r.vehicule_id)), ver = verifierOp_(p, v, r.id);
  if (ver.problemes.length) throw new Error(ver.problemes.map(function (e) { return e.texte; }).join(' · '));
  return changerOp_(r, p, { statut: 'Validé', motif: motif, qui: qui, action: 'corrigé par l\'admin' });
}

/** Score de chaque véhicule pour un mois (classement du tableau de bord ; pas de score pour le chariot). */
function adminScores(mois) {
  admin_();
  return lire_onglet_('Vehicules').filter(function (v) { return v.type !== 'chariot'; }).map(function (v) {
    var st = statsMois_(pleinsVehicule_(v.id), mois);
    return { id: v.id, score: score(st.conso, +v.objectif, st.anomalies, st.montant, +v.solde_desire, st.retards), pleins: st.pleins };
  });
}

/* ---------- Paramètres ---------- */

function adminParametres(p) {
  var qui = admin_(), cur = params_();
  PARAMS_MODIFIABLES.forEach(function (k) { if (p[k] !== undefined) cur[k] = String(p[k]).trim(); });
  ecrireParams_(cur);
  journal_(qui, 'paramètres', '');
}

/* ---------- Récap du tableau de bord en PDF ---------- */

/** Transforme le récap affiché (tableau de bord du parc ou d'un camion) en PDF, rangé dans Drive et renvoyé pour téléchargement. */
function adminPdf(html, titre) {
  var qui = admin_(), nom = String(titre || 'Recap').replace(/[^\w\- àâçéèêëîïôûùüÿ·]/g, '').slice(0, 80) + '.pdf';
  var page = '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:11px;color:#1f2328}h1{font-size:18px;color:#714B67}h2{font-size:14px;margin:14px 0 6px}' +
    'table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}.r{text-align:right}.mut{color:#5d6470}.kp div{display:inline-block;width:23%;margin:0 1% 8px 0;' +
    'border:1px solid #ddd;padding:6px;vertical-align:top}.kp b{display:block;font-size:15px}.msg{padding:4px 8px;margin:3px 0}.bars,.trk,.noprint,select,button{display:none}</style></head><body>' +
    '<h1>EJEM Carburant · ' + esc_(titre) + '</h1><p class="mut">Généré le ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy à HH:mm') + ' par ' + esc_(qui) + '</p>' + html + '</body></html>';
  var pdf = Utilities.newBlob(page, 'text/html', 'recap.html').getAs('application/pdf').setName(nom);
  DriveApp.getFolderById(params_().dossier_photos).createFile(pdf);
  journal_(qui, 'récap PDF', nom);
  return { nom: nom, b64: Utilities.base64Encode(pdf.getBytes()) };
}

/* ---------- Recharges et clôture ---------- */

/**
 * Recharges du mois : à recharger = budget (solde désiré) − dernier solde lu sur un ticket, jamais négatif.
 * Consommation = carburant TTC du mois (tickets valides). Aucun contrôle de solde attendu (décision de Fares, 07/12).
 */
function lignesRecharge_(mois) {
  var pleins = lire_onglet_('Pleins');
  return lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré'; }).map(function (v) {
    var conso = pleins.filter(function (r) { return String(r.vehicule_id) === String(v.id) && fmt_(r.mois).slice(0, 7) === mois && r.type === 'Carburant' && compte_(r); })
      .reduce(function (t, r) { return t + (+r.montant || 0); }, 0);
    return { id: v.id, nom: v.nom, immat: v.immat, carte: String(v.carte).slice(-4), carte_complete: v.carte, solde_desire: +v.solde_desire || 0,
      solde: +v.solde || 0, solde_date: fmt_(v.solde_date), conso: Math.round(conso * 1000) / 1000, besoin: rechargeProposee(+v.solde_desire || 0, +v.solde || 0) };
  });
}
function moisPrecedentDe_(auj) { var a = +auj.slice(0, 4), m = +auj.slice(5, 7) - 1; if (!m) { a--; m = 12; } return a + '-' + ('0' + m).slice(-2); }

function adminRecharges() {
  admin_();
  return lignesRecharge_(moisPrecedentDe_(aujourdhui_())).map(function (l) { delete l.carte_complete; return l; });
}

/** Demande de recharge PDF (document pour Total) : n'enregistre rien et ne change aucun calcul. lignes : [{ vehicule_id, montant }]. */
function adminDemandeRecharge(lignes) {
  admin_();
  var pdf = demandeRecharge_(lignes);
  return { nom: pdf.getName(), b64: Utilities.base64Encode(pdf.getBytes()) };
}
function demandeRecharge_(lignes) {
  var vehicules = {}; lire_onglet_('Vehicules').forEach(function (v) { vehicules[v.id] = v; });
  var auj = aujourdhui_();
  var L = (lignes || []).filter(function (l) { return num_(l.montant) > 0 && vehicules[l.vehicule_id]; })
    .map(function (l) { return { v: vehicules[l.vehicule_id], montant: num_(l.montant) }; });
  return ordreRecharge_('DR-' + auj.slice(0, 7), auj, L, params_());
}

/**
 * Clôture automatique, appelée chaque jour par alertesQuotidiennes : le 2 du mois, la demande de recharge préremplie part par e-mail,
 * avec la liste des pleins encore à vérifier, puis le mois précédent est noté clos (le verrouillage par la date vaut déjà depuis le 2).
 * Le mois n'est noté clos qu'une fois l'e-mail parti : en cas d'échec, nouvel essai chaque matin jusqu'au 10 et alerte au bureau.
 */
var CLOTURE_DU = '02', CLOTURE_AU = '10';
function clotureQuotidienne_() {
  try { return clotureAuto_(); } catch (e) {
    var err = String(e.message || e), auj = aujourdhui_(), mois = moisPrecedentDe_(auj), dernier = auj.slice(8, 10) >= CLOTURE_AU;
    journal_('auto', 'clôture en échec', err);
    try {
      MailApp.sendEmail({ to: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] ÉCHEC de la clôture de ' + mois + ' : demande de recharge non envoyée',
        htmlBody: '<p>La demande de recharge de ' + mois + ' n\'a pas pu être envoyée ce matin.</p>' +
          '<p>' + (dernier ? '<b>C\'était le dernier essai automatique.</b>' : 'L\'appli réessaie demain matin.') +
          ' Pour ne pas attendre : ouvre « Recharges du mois » dans l\'admin et génère la demande.</p><p>Erreur : ' + esc_(err) + '</p>' });
    } catch (e2) { journal_('auto', 'alerte de clôture non envoyée', String(e2.message || e2)); }
    return null;
  }
}
function clotureAuto_() {
  var auj = aujourdhui_(), jour = auj.slice(8, 10), mois = moisPrecedentDe_(auj), p = params_();
  if (jour < CLOTURE_DU || jour > CLOTURE_AU || moisClos_().indexOf(mois) >= 0) return null;
  var L = lignesRecharge_(mois), pdf = demandeRecharge_(L.map(function (l) { return { vehicule_id: l.id, montant: l.besoin }; }));
  var av = lire_onglet_('Pleins').filter(function (r) { return fmt_(r.mois).slice(0, 7) === mois && r.statut === 'À vérifier'; });
  var td = 'style="border:1px solid #ccc;padding:4px 8px"';
  MailApp.sendEmail({ to: p.email_notif, name: 'EJEM Carburant', subject: '[Carburant] Clôture de ' + mois + ' · demande de recharge ' + pdf.getName().replace('.pdf', ''), attachments: [pdf],
    htmlBody: '<p>Le mois ' + mois + ' est clôturé : les chauffeurs ne peuvent plus modifier ses tickets.</p>' +
      '<table style="border-collapse:collapse"><tr><th ' + td + '>Véhicule</th><th ' + td + '>Budget</th><th ' + td + '>Dernier solde lu</th><th ' + td + '>Consommation</th><th ' + td + '>À recharger</th></tr>' +
      L.map(function (l) { return '<tr><td ' + td + '>' + esc_(l.nom) + '</td><td ' + td + '>' + l.solde_desire + '</td><td ' + td + '>' + l.solde.toFixed(3) + ' (' + l.solde_date + ')</td><td ' + td + '>' + l.conso.toFixed(3) + '</td><td ' + td + '><b>' + l.besoin + '</b></td></tr>'; }).join('') + '</table>' +
      (av.length ? '<p><b>' + av.length + ' ticket(s) encore à vérifier</b> (corrigeables dans l\'admin) : ' + av.map(function (r) { return esc_(fmt_(r.date) + ' ' + r.montant + ' DT'); }).join(', ') + '</p>' : '') +
      kmCloture_(td) +
      '<p>Pour changer un montant, ouvre « Recharges du mois » dans l\'admin et génère à nouveau la demande.</p>' });
  // Réglages relus dans le classeur juste avant d'écrire (et non repris de la mémoire de l'appel) : un réglage changé entre-temps n'est pas écrasé.
  oublier_('Parametres'); p = params_(); p.mois_clos = moisClos_().concat(mois).join(','); ecrireParams_(p);
  journal_('auto', 'clôture', mois);
  return mois;
}

function ordreRecharge_(numero, date, lignes, p) {
  var total = lignes.reduce(function (t, l) { return t + l.montant; }, 0);
  var td = 'style="border:1px solid #ccc;padding:6px"';
  var html = '<div style="font-family:Arial;font-size:12px;color:#1f2328">' +
    '<table style="width:100%"><tr><td><img src="https://faresmaazoun-ejem.github.io/EJEMcarburant/logo.png" width="64"><br>STE ETS JAMELDDINE MAAZOUN E-J-E-M<br>Les Berges du Lac, Tunis</td>' +
    '<td style="text-align:right"><b style="font-size:16px">DEMANDE DE RECHARGE</b><br>N° ' + numero + '<br>Tunis, le ' + date.split('-').reverse().join('/') + '</td></tr></table>' +
    '<p><b>À :</b> ' + esc_(p.commerciale_total || 'Service commercial TotalEnergies') + '<br><b>Objet :</b> recharge des cartes carburant de la flotte EJEM</p>' +
    '<p>Merci de recharger les cartes ci-dessous des montants indiqués :</p>' +
    '<table style="border-collapse:collapse;width:100%"><tr><th ' + td + '>N° de carte</th><th ' + td + '>Véhicule</th><th ' + td + '>Montant (DT)</th></tr>' +
    lignes.map(function (l) { return '<tr><td ' + td + '>' + esc_(l.v.carte) + '</td><td ' + td + '>' + esc_(l.v.nom + ' · ' + l.v.immat) + '</td><td ' + td + ' align="right">' + l.montant.toFixed(3) + '</td></tr>'; }).join('') +
    '<tr><td ' + td + ' colspan="2"><b>Total à recharger</b></td><td ' + td + ' align="right"><b>' + total.toFixed(3) + '</b></td></tr></table>' +
    '<p style="margin-top:40px;text-align:right">Le gérant<br><b>Fares Maazoun</b><br><br><br>Signature et cachet</p></div>';
  return Utilities.newBlob(html, 'text/html', numero + '.html').getAs('application/pdf').setName(numero + '.pdf');
}
