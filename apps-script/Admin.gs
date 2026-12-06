/**
 * EJEM Carburant – administration (écrans Véhicules, Chauffeurs, Pleins à vérifier, Tableau de bord, Recharges).
 * Ouverte par le 2e déploiement « Application Web » réservé aux comptes ejem.tn (voir docs/INSTALLATION.md).
 * Chaque fonction vérifie elle-même que l'utilisateur a un compte @ejem.tn : le déploiement public des chauffeurs n'y a pas accès.
 */

var DOMAINE_ADMIN = '@ejem.tn';
var CHAMPS_VEHICULE = ['nom', 'immat', 'type', 'unite', 'chauffeur_email', 'carburant', 'annee_modele', 'date_immat', 'vin', 'reservoir', 'objectif',
  'compteur', 'vid_prochaine', 'carte', 'ancien_carte', 'solde_desire', 'vid_intervalle', 'vid_compteur', 'vid_date', 'huile', 'doc_visite', 'doc_assurance', 'assureur', 'doc_vignette', 'odoo_id'];
var CHAMPS_CHAUFFEUR = ['email', 'prenom', 'nom', 'tel', 'vehicule_id', 'permis_cat', 'permis_exp', 'remarque'];
var PARAMS_MODIFIABLES = ['email_notif', 'ia_modele', 'commerciale_total', 'commerciale_total_email', 'odoo_url', 'odoo_db', 'odoo_type_carburant'];

/** Adresse de la personne connectée si elle a un compte ejem.tn, sinon erreur. */
function admin_() {
  var e = norm_(Session.getActiveUser().getEmail());
  if (!e || e.slice(-DOMAINE_ADMIN.length) !== DOMAINE_ADMIN) throw new Error('Accès réservé aux comptes ejem.tn');
  return e;
}

function pageAdmin_() {
  try { admin_(); } catch (e) { return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Accès réservé aux comptes ejem.tn (EJEM TooLs).</p>'); }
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
      echecs: +c.echecs || 0, permis_cat: c.permis_cat, permis_exp: fmt_(c.permis_exp), remarque: c.remarque, pin: !!c.pin_hash, code: c.pin ? String(c.pin) : '' };
  });
  var pleins = lire_onglet_('Pleins').map(function (r) {
    r.date = fmt_(r.date); r.mois = fmt_(r.mois).slice(0, 7);
    ['litres', 'prix', 'montant', 'compteur'].forEach(function (k) { r[k] = +r[k] || 0; });
    return r;
  });
  var params = {};
  PARAMS_MODIFIABLES.forEach(function (k) { params[k] = p[k] || ''; });
  var props = PropertiesService.getScriptProperties();
  return { aujourdhui: auj, moisClos: moisClos_(), vehicules: vehicules, chauffeurs: chauffeurs, pleins: pleins,
    recharges: lire_onglet_('Recharges').map(function (r) { r.date = fmt_(r.date); r.mois = fmt_(r.mois).slice(0, 7); r.montant = +r.montant; return r; }),
    params: params, cles: { gemini: !!props.getProperty('GEMINI_KEY'), mistral: !!props.getProperty('MISTRAL_KEY'), odoo: !!props.getProperty('ODOO_KEY') },
    registre: SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl(), moi: admin_() };
}

/** Photos d'un plein (pour l'écran Pleins à vérifier). */
function adminPhotos(id) {
  admin_();
  var r = trouver_('Pleins', 'id', id);
  if (!r) throw new Error('Plein introuvable');
  return { ticket: r.photo_ticket ? photo64_(r.photo_ticket) : null, compteur: r.photo_compteur ? photo64_(r.photo_compteur) : null };
}
function photo64_(id) { return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()); }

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
  if (!(+compteur > 0)) throw new Error('Compteur de la vidange obligatoire');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date invalide');
  // La date est facultative (vidanges faites avant l'appli) ; une vidange efface la prochaine vidange forcée.
  var maj = { vid_compteur: String(+compteur), vid_date: date || '', vid_prochaine: '' };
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

function adminPin(email, pin) { var qui = admin_(); definirPin(email, pin); journal_(qui, 'PIN changé', email); }
function adminDebloquer(email) { var qui = admin_(); majLigne_('Chauffeurs', 'email', norm_(email), { echecs: 0, bloque_jusqua: '' }); journal_(qui, 'débloqué', email); }

/** Retirer coupe l'accès tout de suite (ses sessions sont refusées) et libère le véhicule ; l'historique est gardé. */
function adminStatutChauffeur(email, retirer) {
  var qui = admin_();
  email = norm_(email);
  majLigne_('Chauffeurs', 'email', email, { statut: retirer ? 'Retiré' : 'Actif' });
  if (retirer) lire_onglet_('Vehicules').forEach(function (v) { if (v.chauffeur_email === email) majLigne_('Vehicules', 'id', String(v.id), { chauffeur_email: '' }); });
  journal_(qui, retirer ? 'chauffeur retiré' : 'chauffeur réactivé', email);
}

/* ---------- Pleins à vérifier ---------- */

/** decision : 'valider' | 'corriger' | 'rejeter'. Un rejet est envoyé par e-mail au chauffeur. */
function adminDecision(id, decision, valeurs, motif) {
  var qui = admin_(), r = trouver_('Pleins', 'id', id);
  if (!r) throw new Error('Plein introuvable');
  if (moisVerrouille(fmt_(r.mois).slice(0, 7), aujourdhui_(), moisClos_())) throw new Error('Mois verrouillé');
  if (decision !== 'valider' && !String(motif || '').trim()) throw new Error('Motif obligatoire');
  var maj = { statut: decision === 'rejeter' ? 'Rejeté' : 'Validé', motif: String(motif || '').slice(0, 300) };
  if (decision === 'corriger') ['litres', 'prix', 'montant', 'compteur'].forEach(function (k) { if (valeurs && valeurs[k] !== undefined) maj[k] = String(num_(valeurs[k])); });
  majLigne_('Pleins', 'id', id, maj);
  journal_(qui, 'plein ' + decision, id + ' ' + (motif || ''));
  if (decision === 'rejeter') {
    var c = trouver_('Chauffeurs', 'email', r.chauffeur_email) || { email: r.chauffeur_email, prenom: '' };
    MailApp.sendEmail({ to: c.email, cc: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] Ticket du ' + fmt_(r.date) + ' rejeté',
      htmlBody: '<p>Bonjour ' + esc_(c.prenom) + ',</p><p>Ton ticket du ' + esc_(fmt_(r.date)) + ' (' + esc_(r.montant) + ' DT) a été rejeté.</p><p><b>Motif :</b> ' + esc_(motif) + '</p>' });
  }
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

/* ---------- Odoo (API JSON-2 native d'Odoo 19, clé dans la propriété ODOO_KEY) ---------- */

function odoo_(modele, methode, corps) {
  var p = params_(), cle = PropertiesService.getScriptProperties().getProperty('ODOO_KEY');
  if (!p.odoo_url || !cle) throw new Error('Odoo non configuré (Paramètres : adresse Odoo, base, et propriété ODOO_KEY)');
  var rep = UrlFetchApp.fetch(p.odoo_url.replace(/\/$/, '') + '/json/2/' + modele + '/' + methode, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(corps),
    headers: { Authorization: 'bearer ' + cle, 'X-Odoo-Database': p.odoo_db || '' }
  });
  if (rep.getResponseCode() !== 200) throw new Error('Odoo ' + rep.getResponseCode() + ' : ' + rep.getContentText().slice(0, 200));
  return JSON.parse(rep.getContentText());
}

/** CA HT facturé (factures et avoirs clients comptabilisés) entre deux dates incluses ; null si Odoo n'est pas configuré. */
function adminCA(debut, fin) {
  admin_();
  try {
    var f = odoo_('account.move', 'search_read', {
      domain: [['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted'], ['invoice_date', '>=', debut], ['invoice_date', '<=', fin]],
      fields: ['amount_untaxed_signed']
    });
    return Math.round(f.reduce(function (t, m) { return t + m.amount_untaxed_signed; }, 0) * 1000) / 1000;
  } catch (e) { return null; }
}

/** Envoie à Odoo les pleins validés d'un mois pas encore envoyés : service Carburant + photo du ticket + relevé kilométrique. */
function envoyerOdoo_(mois) {
  var type = +params_().odoo_type_carburant, vehicules = {}, n = 0;
  if (!type) throw new Error('Type de service Carburant Odoo non renseigné (Paramètres)');
  lire_onglet_('Vehicules').forEach(function (v) { vehicules[v.id] = v; });
  lire_onglet_('Pleins').forEach(function (r) {
    var v = vehicules[r.vehicule_id];
    if (fmt_(r.mois).slice(0, 7) !== mois || r.statut !== 'Validé' || r.type !== 'Carburant' || r.envoye_odoo || !v || !+v.odoo_id) return;
    var ids = odoo_('fleet.vehicle.log.services', 'create', { vals_list: [{ vehicle_id: +v.odoo_id, service_type_id: type, date: fmt_(r.date), amount: +r.montant,
      description: 'EJEM Carburant ' + r.id + ' · ' + r.litres + ' L · ' + r.station }] });
    if (r.photo_ticket) odoo_('ir.attachment', 'create', { vals_list: [{ name: 'ticket_' + r.id + '.jpg', res_model: 'fleet.vehicle.log.services', res_id: ids[0],
      datas: Utilities.base64Encode(DriveApp.getFileById(r.photo_ticket).getBlob().getBytes()) }] });
    // Les heures du chariot restent dans l'appli : Odoo n'a pas de compteur horaire.
    if (v.unite === 'km') odoo_('fleet.vehicle.odometer', 'create', { vals_list: [{ vehicle_id: +v.odoo_id, date: fmt_(r.date), value: +r.compteur }] });
    majLigne_('Pleins', 'id', r.id, { envoye_odoo: new Date().toISOString() });
    n++;
  });
  return n;
}

/* ---------- Recharges et clôture ---------- */

/**
 * Contrôle « pas de photo, pas de recharge » par carte : entre les deux derniers soldes lus sur les tickets,
 * ancien solde + recharges − tickets doit donner le nouveau solde. Un écart de plus de 5 DT = dépense sans ticket.
 */
function controleCarte_(v, pleins, recharges) {
  // Les lignes du registre sont dans l'ordre d'envoi : on travaille sur leur position.
  var duV = pleins.filter(function (r) { return String(r.vehicule_id) === String(v.id) && r.statut !== 'Rejeté'; });
  var lus = duV.map(function (r, i) { return r.solde_lu !== '' ? i : -1; }).filter(function (i) { return i >= 0; });
  if (lus.length < 2) return { attendu: null, ecart: 0, tickets: 0 };
  var ia = lus[lus.length - 2], ib = lus[lus.length - 1], a = duV[ia], b = duV[ib];
  var tickets = duV.slice(ia + 1, ib + 1).filter(function (r) { return r.type === 'Carburant'; });
  // shortcut: recharges rattachées au jour près ; une recharge le jour même du ticket A compte après lui.
  var da = fmt_(a.envoye_le), db = fmt_(b.envoye_le);
  var rech = recharges.filter(function (r) { return String(r.vehicule_id) === String(v.id) && r.date >= da && r.date <= db; })
    .reduce(function (t, r) { return t + (+r.montant); }, 0);
  var attendu = +a.solde_lu + rech - tickets.reduce(function (t, r) { return t + (+r.montant); }, 0);
  return { attendu: Math.round(attendu * 1000) / 1000, ecart: Math.round((attendu - (+b.solde_lu)) * 1000) / 1000, tickets: tickets.length };
}

function adminRecharges() {
  admin_();
  var pleins = lire_onglet_('Pleins'), rech = lire_onglet_('Recharges').map(function (r) { r.date = fmt_(r.date); return r; });
  return lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré'; }).map(function (v) {
    var c = controleCarte_(v, pleins, rech);
    return { id: v.id, nom: v.nom, immat: v.immat, chauffeur_email: v.chauffeur_email, carte: String(v.carte).slice(-4), solde_desire: +v.solde_desire,
      solde: +v.solde, solde_date: fmt_(v.solde_date), attendu: c.attendu, ecart: c.ecart, tickets: c.tickets, bloque: Math.abs(c.ecart) > 5,
      besoin: rechargeProposee(+v.solde_desire, +v.solde) };
  });
}

/**
 * Un seul bouton : clôture le mois, envoie ses pleins à Odoo, crée l'ordre de recharge PDF et enregistre les recharges.
 * lignes : [{ vehicule_id, montant, force }]. Refusé tant qu'il reste des pleins à vérifier dans le mois.
 */
function adminCloturer(mois, lignes) {
  var qui = admin_(), p = params_();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) throw new Error('Mois invalide');
  var aVerifier = lire_onglet_('Pleins').filter(function (r) { return fmt_(r.mois).slice(0, 7) === mois && r.statut === 'À vérifier'; }).length;
  if (aVerifier) throw new Error(aVerifier + ' plein(s) à vérifier dans ce mois : traite-les d\'abord');
  var clos = moisClos_();
  if (clos.indexOf(mois) < 0) { clos.push(mois); p.mois_clos = clos.join(','); ecrireParams_(p); }

  var odoo = { envoyes: 0, erreur: '' };
  try { odoo.envoyes = envoyerOdoo_(mois); } catch (e) { odoo.erreur = String(e.message || e); }

  var vehicules = {}; lire_onglet_('Vehicules').forEach(function (v) { vehicules[v.id] = v; });
  var auj = aujourdhui_(), numero = 'OR-' + auj.slice(0, 7);
  var L = (lignes || []).filter(function (l) { return num_(l.montant) > 0 && vehicules[l.vehicule_id]; });
  L.forEach(function (l) {
    var v = vehicules[l.vehicule_id], m = num_(l.montant);
    ajouter_('Recharges', { date: auj, mois: mois, vehicule_id: v.id, carte: v.carte, montant: m, ordre: numero, force: l.force ? 'oui' : '' });
    majLigne_('Vehicules', 'id', String(v.id), { solde: String(+v.solde + m), solde_date: auj });
  });
  var pdf = ordreRecharge_(numero, auj, L.map(function (l) { return { v: vehicules[l.vehicule_id], montant: num_(l.montant) }; }), p);
  var fichier = DriveApp.getFolderById(p.dossier_photos).createFile(pdf);
  MailApp.sendEmail({ to: p.email_notif, name: 'EJEM Carburant', subject: '[Carburant] Ordre de recharge ' + numero, attachments: [pdf],
    htmlBody: '<p>Mois ' + mois + ' clôturé. Ordre de recharge ' + numero + ' en pièce jointe, à transmettre à la commerciale Total.</p>' +
      '<p>Odoo : ' + (odoo.erreur ? 'non envoyé (' + esc_(odoo.erreur) + ')' : odoo.envoyes + ' plein(s) envoyé(s)') + '.</p>' });
  journal_(qui, 'clôture', mois + ' · ' + numero + ' · Odoo ' + (odoo.erreur || odoo.envoyes));
  return { numero: numero, pdf: fichier.getUrl(), odoo: odoo, lignes: L.length };
}

function ordreRecharge_(numero, date, lignes, p) {
  var total = lignes.reduce(function (t, l) { return t + l.montant; }, 0);
  var td = 'style="border:1px solid #ccc;padding:6px"';
  var html = '<div style="font-family:Arial;font-size:12px;color:#1f2328">' +
    '<table style="width:100%"><tr><td><img src="https://faresmaazoun-ejem.github.io/EJEMcarburant/logo.png" width="64"><br>STE ETS JAMELDDINE MAAZOUN E-J-E-M<br>Les Berges du Lac, Tunis</td>' +
    '<td style="text-align:right"><b style="font-size:16px">ORDRE DE RECHARGE</b><br>N° ' + numero + '<br>Tunis, le ' + date.split('-').reverse().join('/') + '</td></tr></table>' +
    '<p><b>À :</b> ' + esc_(p.commerciale_total || 'Service commercial TotalEnergies') + '<br><b>Objet :</b> recharge des cartes carburant de la flotte EJEM</p>' +
    '<p>Merci de recharger les cartes ci-dessous des montants indiqués :</p>' +
    '<table style="border-collapse:collapse;width:100%"><tr><th ' + td + '>N° de carte</th><th ' + td + '>Véhicule</th><th ' + td + '>Montant (DT)</th></tr>' +
    lignes.map(function (l) { return '<tr><td ' + td + '>' + esc_(l.v.carte) + '</td><td ' + td + '>' + esc_(l.v.nom + ' · ' + l.v.immat) + '</td><td ' + td + ' align="right">' + l.montant.toFixed(3) + '</td></tr>'; }).join('') +
    '<tr><td ' + td + ' colspan="2"><b>Total à recharger</b></td><td ' + td + ' align="right"><b>' + total.toFixed(3) + '</b></td></tr></table>' +
    '<p style="margin-top:40px;text-align:right">Le gérant<br><b>Fares Maazoun</b><br><br><br>Signature et cachet</p></div>';
  return Utilities.newBlob(html, 'text/html', numero + '.html').getAs('application/pdf').setName(numero + '.pdf');
}
