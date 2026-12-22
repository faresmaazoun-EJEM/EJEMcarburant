/**
 * EJEM Carburant – numéros de CIN et photos des chauffeurs repris d'Odoo, sans clé Odoo dans cette appli (v4.11).
 * EJEM Stock lit déjà les fiches employé d'Odoo : on reprend chez lui (même compte contact@ejem.tn) l'empreinte du CIN, la photo
 * et les départs. Le numéro lui-même n'est jamais lu ni écrit ici. Rien n'est écrit dans EJEM Stock ni dans Odoo.
 * Propriétés du script : STOCK_SHEET_ID (feuille « EJEM Inventaire – données ») et STOCK_TEL (clé du lien d'activation d'EJEM Stock, pour les photos).
 */

var STOCK_RELAIS = 'https://script.google.com/macros/s/AKfycbwjCir9fs0OOoc_gq0-B8BW5zBlx1be2-rhtB_LJ58KFiam5aJ9mafzXJwxSnMLcrcw/exec';

/** Prénom + dernier mot du nom, sans accent ni majuscule : « Mohamed Bel Hadj Mbarek » et « Mohamed Ben Hadj Mbarek » se retrouvent. */
function cleNom_(nom) {
  var m = String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z]+/).filter(String);
  return m.length > 1 ? m[0] + ' ' + m[m.length - 1] : '';
}

/** Équipe d'EJEM Stock : { id, employe_id, nom, sel, pin_hash, pin_source, actif, parti }. */
function stockEquipe_() {
  var id = PropertiesService.getScriptProperties().getProperty('STOCK_SHEET_ID');
  if (!id) throw new Error('Reprise d\'Odoo pas encore réglée (STOCK_SHEET_ID)');
  var val = SpreadsheetApp.openById(id).getSheetByName('Magasiniers').getDataRange().getValues(), t = val.shift().map(String);
  return val.map(function (l) { var o = {}; t.forEach(function (k, i) { o[k] = l[i] === undefined ? '' : String(l[i]); }); return o; });
}

/** Photos des fiches Odoo servies par EJEM Stock : { id de la fiche Stock: base64 }. */
function stockPhotos_() {
  var cle = PropertiesService.getScriptProperties().getProperty('STOCK_TEL');
  if (!cle) throw new Error('clé STOCK_TEL absente');
  cle = cle.split('tel=').pop().trim(); // le lien d'activation entier est accepté
  var r = JSON.parse(UrlFetchApp.fetch(STOCK_RELAIS, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ action: 'visages', tel: cle }), muteHttpExceptions: true }).getContentText());
  if (!r.gens) throw new Error(r.erreur || 'réponse illisible');
  var o = {}; r.gens.forEach(function (g) { if (g.photo) o[g.id] = String(g.photo); });
  return o;
}

/**
 * Met à jour les chauffeurs. Un code personnalisé ou une photo ajoutés dans l'admin ne sont jamais remplacés.
 * Un chauffeur déjà connecté le reste. Départ (fiche employé archivée dans Odoo) : accès coupé.
 * Renvoie { codes, photos, partis, absents, erreur } (prénoms).
 */
function reprendreOdoo_() {
  var equipe = stockEquipe_(), r = { codes: [], photos: [], partis: [], absents: [], erreur: '' }, photos = {};
  try { photos = stockPhotos_(); } catch (e) { r.erreur = 'Photos non reprises : ' + String(e.message || e); }
  lire_onglet_('Chauffeurs').filter(function (c) { return c.statut === 'Actif'; }).forEach(function (c) {
    var cle = cleNom_(c.prenom + ' ' + c.nom), fiches = equipe.filter(function (m) { return c.employe_id ? m.employe_id === String(c.employe_id) : m.employe_id && cle && cleNom_(m.nom) === cle; });
    // Deux employés différents pour le même nom : on ne devine pas.
    if (!fiches.length || fiches.some(function (m) { return m.employe_id !== fiches[0].employe_id; })) { r.absents.push(c.prenom); return; }
    if (fiches.every(function (m) { return m.actif === 'non' && m.parti; })) { retirerChauffeur_(c.email); journal_('auto', 'chauffeur retiré', c.email + ' : fiche archivée dans Odoo'); r.partis.push(c.prenom); return; }
    var maj = {};
    if (String(c.employe_id || '') !== fiches[0].employe_id) maj.employe_id = fiches[0].employe_id;
    var f = fiches.filter(function (m) { return m.actif !== 'non' && m.pin_source === 'CIN' && m.pin_hash; })[0];
    if (f && c.code_source !== 'perso' && c.pin_hash !== f.pin_hash) { maj.sel = f.sel; maj.pin_hash = f.pin_hash; maj.pin = ''; maj.code_source = 'CIN'; maj.echecs = 0; maj.bloque_jusqua = ''; r.codes.push(c.prenom); }
    var b = fiches.map(function (m) { return photos[m.id]; }).filter(Boolean)[0];
    if (b && c.photo_source !== 'admin') {
      var trace = 'odoo:' + hash_('photo', b).slice(0, 16);
      if (c.photo_source !== trace) {
        var png = b.indexOf('iVBOR') === 0;
        maj.photo_id = DriveApp.getFolderById(params_().dossier_photos).createFile(Utilities.newBlob(Utilities.base64Decode(b), png ? 'image/png' : 'image/jpeg', 'chauffeur_' + c.vehicule_id + (png ? '.png' : '.jpg'))).getId();
        maj.photo_source = trace; r.photos.push(c.prenom);
      }
    }
    if (Object.keys(maj).length) majLigne_('Chauffeurs', 'email', c.email, maj);
  });
  if (r.codes.length || r.photos.length) journal_('auto', 'reprise Odoo', 'codes : ' + r.codes.join(', ') + ' · photos : ' + r.photos.join(', '));
  return r;
}

/** Bouton « Reprendre d'Odoo » de l'admin. */
function adminReprendreOdoo() { admin_(); return reprendreOdoo_(); }

/** Chaque matin : mêmes reprises, et un e-mail au bureau seulement quand un accès est coupé. */
function repriseQuotidienne_() {
  if (!PropertiesService.getScriptProperties().getProperty('STOCK_SHEET_ID')) return;
  var r = reprendreOdoo_();
  if (r.erreur) journal_('auto', 'reprise Odoo incomplète', r.erreur);
  if (r.partis.length) MailApp.sendEmail({ to: params_().email_notif, name: 'EJEM Carburant', subject: '[Carburant] Accès coupé : ' + r.partis.join(', '),
    htmlBody: '<p>Fiche employé archivée dans Odoo : l\'accès de ' + esc_(r.partis.join(', ')) + ' à EJEM Carburant est coupé et son véhicule est libéré. L\'historique est gardé.</p>' });
}
