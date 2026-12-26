/**
 * EJEM Carburant – kilométrage vers l'odomètre d'Odoo (Parc automobile), chaque dimanche vers 7 h (choix de Fares, 26/12/2026).
 * Sens unique, kilométrage seulement. L'appli n'a aucune clé Odoo : elle passe par le relais Trésorerie, qui n'accepte d'écrire que des relevés d'odomètre.
 * Le chariot (heures) est exclu : Odoo ne gère que des km.
 *
 * Colonne envoye_odoo de l'onglet Pleins : « km:NUMÉRO DU RELEVÉ:KM:DATE » pour un relevé envoyé. Toute autre valeur (« import Odoo ») n'est pas un envoi.
 * Un véhicule est relié par un premier envoi confirmé à la main dans l'admin (rattrapage) ; les opérations d'avant ne partent jamais.
 *
 * Mise en service : relierKilometrage() dans le projet Trésorerie, puis lierKilometrage() ici dans les 15 minutes.
 */
var KM_RELAIS = 'https://script.google.com/macros/s/AKfycbxNDrgGjBvx0kzyiwks7sja2VT5iual4X-61hosDCNul5rBcP7Z_PsHvlQ2-67pWYof/exec';
var KM_ECART = 2000;
var KM_LOT = 50;   // le relais en accepte 60 à la fois

function kmProps_() { return PropertiesService.getScriptProperties(); }
/** « Arrêt », « Essai » (rien n'est écrit dans Odoo) ou « Envoi ». */
function kmMode_() { var m = params_().km_mode || PARAMS_DEFAUT.km_mode; return ['Arrêt', 'Essai', 'Envoi'].indexOf(m) < 0 ? 'Arrêt' : m; }
function kmEmail_() { var p = params_(); return p.km_email || p.email_notif || PARAMS_DEFAUT.email_notif; }
/** Dernier dimanche, aujourd'hui compris. */
function kmDimanche_(auj) { var d = new Date(auj + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); }
function kmDate_(d) { return String(d || '').split('-').reverse().join('/'); }
function kmJson_(cle) { try { return JSON.parse(kmProps_().getProperty(cle) || 'null'); } catch (e) { return null; } }

/* ---------- Relais ---------- */

function kmRelais_(q) {
  q.action = 'kilometrage';
  var rep = UrlFetchApp.fetch(KM_RELAIS, { method: 'post', contentType: 'text/plain', payload: JSON.stringify(q), muteHttpExceptions: true }), r;
  try { r = JSON.parse(rep.getContentText()); } catch (e) { throw new Error('Le relais de la trésorerie ne répond pas (code ' + rep.getResponseCode() + ')'); }
  if (!r.ok) throw new Error(r.error || 'Réponse illisible du relais');
  return r;
}
/** À lancer une fois dans l'éditeur, juste après relierKilometrage() dans le projet Trésorerie. */
function lierKilometrage() {
  var s = Utilities.getUuid() + Utilities.getUuid();
  kmRelais_({ lier: s }); kmProps_().setProperty('KM_SECRET', s);
  console.log('Relié au relais de la trésorerie.');
}
function kmSecret_() {
  var s = kmProps_().getProperty('KM_SECRET');
  if (!s) throw new Error('L\'appli n\'est pas encore reliée au relais de la trésorerie');
  return s;
}

/* ---------- Ce qui doit partir ---------- */

function kmVehicules_() { return lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré' && v.unite === 'km'; }); }
function kmEtat_(o) { var m = /^km:(\d+):(\d+):(\d{4}-\d{2}-\d{2})$/.exec(String(o.envoye_odoo || '')); return m ? { id: +m[1], km: +m[2], date: m[3] } : null; }
function kmValide_(o) { return o.statut === 'Validé' && +o.compteur > 0; }
/** Opérations d'un véhicule, de la plus ancienne à la plus récente par date (un ticket envoyé en retard reprend sa place). */
function kmOps_(vid) {
  return pleinsVehicule_(vid).filter(function (o) { return kmEtat_(o) || +o.compteur > 0; }).sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (+a.compteur) - (+b.compteur);
  });
}
function kmDepart_(vid) { return kmJson_('KM_DEPART_' + vid); }

/**
 * Compare les opérations d'un véhicule relié à ce qui est déjà dans Odoo.
 * envois : relevés à ajouter ou à corriger ; signal : km incohérents, non envoyés ; attente : tickets encore « À vérifier ».
 */
function kmPlan_(ops, depart) {
  var envois = [], signal = [], attente = 0, prec = 0;
  function pousser(o, etat, km, date) { envois.push({ op: o.id, id: etat ? etat.id : 0, km: km, date: date }); }
  ops.forEach(function (o, i) {
    var etat = kmEtat_(o), km = Math.round(+o.compteur || 0), estDepart = o.id === depart.id;
    // Avant le premier envoi : l'opération ne part pas, elle sert seulement de km précédent.
    if (!etat && String(o.envoye_le) <= String(depart.envoye_le)) { if (kmValide_(o) && km > prec) prec = km; return; }
    if (o.statut === 'À vérifier') { attente++; return; }
    if (!kmValide_(o)) {
      if (!etat) return;
      // Annulé, rejeté ou corrigé sans km : le relevé reprend le km précédent, rien n'est supprimé dans Odoo.
      if (!prec) signal.push(kmDate_(etat.date) + ' : ticket annulé, mais aucun km précédent pour corriger le relevé ' + etat.km + ' d\'Odoo');
      else if (etat.km !== prec) pousser(o, etat, prec, etat.date);
      return;
    }
    if (etat && etat.km === km && etat.date === o.date) { prec = estDepart ? km : Math.max(prec, km); return; }
    if (!etat && km === prec) return; // même km que le relevé précédent : rien de nouveau pour l'odomètre
    var suivant = ops.slice(i + 1).filter(function (x) { return kmEtat_(x) && kmValide_(x) && x.date > o.date; }).map(kmEtat_)[0], pb = '';
    if (!estDepart && prec && km < prec) pb = 'plus bas que le relevé précédent (' + prec + ')';
    else if (!estDepart && prec && km - prec > KM_ECART) pb = (km - prec) + ' km de plus que le relevé précédent (' + prec + ')';
    else if (suivant && km > suivant.km) pb = 'plus haut que le relevé suivant déjà envoyé (' + suivant.km + ')';
    if (pb) { signal.push(kmDate_(o.date) + ' : ' + km + ' km, ' + pb); return; }
    pousser(o, etat, km, o.date); prec = km;
  });
  return { envois: envois, signal: signal, attente: attente, dernier: prec };
}

/* ---------- Envoi ---------- */

/** Envoie des relevés [{ v, op, id, km, date, rattrapage }] et note leur numéro Odoo en face du plein. Renvoie { odometres, erreurs, faits }. */
function kmEnvoyer_(liste, vehicules, essai) {
  var out = { odometres: {}, erreurs: [], faits: [] }, secret = kmSecret_(), ids = vehicules.map(function (v) { return +v.odoo_id; });
  for (var i = 0; i === 0 || i < liste.length; i += KM_LOT) {
    var lot = liste.slice(i, i + KM_LOT);
    var r = kmRelais_({ secret: secret, essai: essai, vehicules: ids, releves: lot.map(function (x) {
      return { vehicule: +x.v.odoo_id, date: x.date, km: x.km, id: x.id || 0, rattrapage: !!x.rattrapage };
    }) });
    if (!Array.isArray(r.releves) || r.releves.length !== lot.length) throw new Error('Réponse incomplète du relais');
    if (!essai && r.essai) throw new Error('Le relais de la trésorerie n\'est pas encore autorisé à écrire dans Odoo');
    lot.forEach(function (x, j) {
      var y = r.releves[j];
      if (!y.ok) { out.erreurs.push(x.v.nom + ', ' + kmDate_(x.date) + ', ' + x.km + ' km : ' + y.erreur); return; }
      if (!essai) majLigne_('Pleins', 'id', x.op, { envoye_odoo: 'km:' + y.id + ':' + x.km + ':' + x.date });
      out.faits.push(x);
    });
    out.odometres = r.odometres || {};
  }
  return out;
}

/** Une synchronisation complète. L'état est gardé pour l'admin et l'e-mail de clôture ; une panne lève une erreur après l'avoir noté. */
function kmSynchro_(mode) {
  var essai = mode !== 'Envoi', props = kmProps_(), etat = kmJson_('KM_ETAT') || {}, signal = [], envois = [], attente = 0, derniers = {};
  etat.le = new Date().toISOString(); etat.mode = mode;
  try {
    var V = kmVehicules_().filter(function (v) {
      if (+v.odoo_id > 0) return true;
      signal.push(v.nom + ' : « Id Odoo » manquant dans la fiche du véhicule'); return false;
    });
    V.forEach(function (v) {
      var d = kmDepart_(v.id);
      if (!d) { if (!essai) signal.push(v.nom + ' : pas encore relié (admin › Tableau de bord › « Envoyer ce km »)'); return; }
      var p = kmPlan_(kmOps_(v.id), d);
      attente += p.attente; derniers[v.id] = p.dernier;
      p.signal.forEach(function (s) { signal.push(v.nom + ', ' + s); });
      p.envois.forEach(function (x) { x.v = v; envois.push(x); });
    });
    var r = kmEnvoyer_(envois, V, essai);
    etat.odoo = {}; V.forEach(function (v) { etat.odoo[v.id] = r.odometres[v.odoo_id] || 0; });
    etat.releves = r.faits.slice(-20).map(function (x) { return { nom: x.v.nom, date: x.date, km: x.km, correction: !!x.id }; });
    etat.nb = r.faits.length; etat.attente = attente;
    // Un relevé trop haut resté dans Odoo cache tous les suivants : seul ce contrôle le montre.
    if (!essai) V.forEach(function (v) {
      if (derniers[v.id] && etat.odoo[v.id] > derniers[v.id]) signal.push(v.nom + ' : Odoo affiche ' + etat.odoo[v.id] + ' km, plus que l\'appli (' + derniers[v.id] + ')');
    });
    etat.signal = signal.slice(0, 20);
    if (r.erreurs.length) throw new Error(r.erreurs.slice(0, 10).join(' ; '));
    etat.erreur = ''; if (!essai) etat.reussi = etat.le;
  } catch (e) {
    etat.erreur = String(e.message || e).slice(0, 1500); throw e;
  } finally { props.setProperty('KM_ETAT', JSON.stringify(etat)); }
  journal_('auto', 'kilométrage vers Odoo (' + mode + ')', etat.nb + ' relevé(s), ' + signal.length + ' à vérifier');
  return etat;
}

function kmMail_(sujet, html) {
  MailApp.sendEmail({ to: kmEmail_(), name: 'EJEM Carburant', subject: '[Carburant] ' + sujet, htmlBody: html });
}

/**
 * Appelée chaque matin par alertesQuotidiennes : travaille le dimanche, ou les jours suivants si le dimanche n'a pas réussi (panne, ou déclencheur manqué).
 * Panne : un e-mail, puis un nouvel essai chaque matin, un e-mail quand c'est rétabli, et un nouvel e-mail le dimanche suivant si elle dure.
 */
function kilometrageDuDimanche_() {
  var mode = kmMode_(), props = kmProps_(), auj = aujourdhui_(), dim = kmDimanche_(auj);
  if (mode === 'Arrêt' || (mode === 'Essai' && !props.getProperty('KM_SECRET'))) return;
  if (String(props.getProperty('KM_FAIT') || '') >= dim) return;
  var etat, lien = '<p>Détail : admin EJEM Carburant › Tableau de bord › Kilométrage vers Odoo.</p>';
  try { etat = kmSynchro_(mode); } catch (e) {
    var err = String(e.message || e);
    journal_('auto', 'kilométrage vers Odoo en échec', err);
    if (props.getProperty('KM_PANNE') !== dim) {
      kmMail_('ÉCHEC de la synchronisation du kilométrage avec Odoo', '<p>Le kilométrage n\'a pas pu être envoyé dans Odoo ce matin.</p><p><b>Cause :</b> ' + esc_(err) +
        '</p><p>L\'appli réessaie chaque matin et t\'écrit quand c\'est rétabli. Rien n\'est perdu dans l\'appli.</p>' + lien);
      props.setProperty('KM_PANNE', dim);
    }
    return;
  }
  // Noté avant les e-mails : un e-mail refusé ne relance pas toute la synchronisation le lendemain.
  var panne = props.getProperty('KM_PANNE');
  props.setProperty('KM_FAIT', auj); props.setProperty('KM_PANNE', '');
  if (panne) kmMail_('Synchronisation du kilométrage rétablie', '<p>Le kilométrage est de nouveau à jour dans Odoo : ' + etat.nb + ' relevé(s) envoyé(s).</p>' + lien);
  if (etat.signal.length) kmMail_('Kilométrage à vérifier : ' + etat.signal.length, '<p>Ces points n\'ont pas été réglés automatiquement dans Odoo :</p><p>' + etat.signal.map(esc_).join('<br>') + '</p>' + lien);
}

/* ---------- Admin ---------- */

/** Dernière opération validée d'un véhicule : le km proposé pour le premier envoi, ou pour débloquer un véhicule. */
function kmDernier_(vid) { return kmOps_(vid).filter(kmValide_).pop() || null; }

/** Appli et Odoo côte à côte, avec les chiffres d'Odoo de la dernière synchronisation (aucun appel réseau). */
function kmTableau_() {
  var e = kmJson_('KM_ETAT') || {}, odoo = e.odoo || {};
  return { mode: kmMode_(), relie: !!kmProps_().getProperty('KM_SECRET'), le: e.le || '', reussi: e.reussi || '', essai: e.mode === 'Essai', erreur: e.erreur || '', nb: e.nb || 0, attente: e.attente || 0,
    signal: e.signal || [], releves: e.releves || [],
    vehicules: kmVehicules_().map(function (v) {
      var o = kmDernier_(v.id), d = kmDepart_(v.id);
      return { id: String(v.id), nom: v.nom, immat: v.immat, appli: o ? Math.round(+o.compteur) : 0, date: o ? o.date : '', odoo: v.id in odoo ? odoo[v.id] : null, relie: !!d, envoye: !!(o && kmEtat_(o)) };
    }) };
}

/** Bouton « Synchroniser avec Odoo » (demande de Fares, 26/12/2026) : même contrôle et même envoi que le dimanche, à tout moment. */
function adminKmSynchro() {
  var qui = admin_(), mode = kmMode_();
  if (mode === 'Arrêt') throw new Error('La synchronisation est à l\'arrêt (Paramètres)');
  journal_(qui, 'kilométrage lancé à la main', mode);
  kmSynchro_(mode);
  return kmTableau_();
}

/**
 * Bouton « Envoyer ce km » : premier envoi d'un véhicule, ou déblocage quand il a vraiment roulé plus de 2 000 km entre deux pleins.
 * km : le chiffre affiché et confirmé par l'admin ; s'il a changé entre-temps, rien ne part.
 */
function adminKmRattrapage(vid, km) {
  var qui = admin_(), v = kmVehicules_().filter(function (x) { return String(x.id) === String(vid); })[0], o = v && kmDernier_(vid);
  if (kmMode_() !== 'Envoi') throw new Error('Mode ' + kmMode_() + ' : rien n\'est envoyé dans Odoo');
  if (!o) throw new Error('Aucun kilométrage validé pour ce véhicule');
  if (!(+v.odoo_id > 0)) throw new Error('« Id Odoo » manquant dans la fiche du véhicule');
  if (Math.round(+o.compteur) !== +km) throw new Error('Le kilométrage a changé (' + o.compteur + ') : recharge la page et vérifie');
  if (kmEtat_(o)) throw new Error('Ce kilométrage est déjà dans Odoo');
  var r = kmEnvoyer_([{ v: v, op: o.id, id: 0, km: +km, date: o.date, rattrapage: true }], [v], false);
  if (r.erreurs.length) throw new Error(r.erreurs[0]);
  kmProps_().setProperty('KM_DEPART_' + v.id, JSON.stringify({ id: o.id, envoye_le: String(o.envoye_le) }));
  var e = kmJson_('KM_ETAT') || {}; e.odoo = e.odoo || {}; e.odoo[v.id] = r.odometres[v.odoo_id] || 0; kmProps_().setProperty('KM_ETAT', JSON.stringify(e));
  journal_(qui, 'premier kilométrage envoyé à Odoo', v.nom + ' ' + km);
  return kmTableau_();
}

/** Comparaison ajoutée à l'e-mail de clôture du 2 (rien tant que la synchronisation n'est pas en service). */
function kmCloture_(td) {
  try {
    var t = kmTableau_();
    if (t.mode !== 'Envoi') return '';
    return '<p><b>Kilométrage appli et Odoo</b> (dernière synchronisation réussie : ' + (t.reussi ? kmDate_(t.reussi.slice(0, 10)) : 'jamais') + ')</p><table style="border-collapse:collapse"><tr><th ' + td + '>Véhicule</th><th ' + td + '>Appli</th><th ' + td + '>Odoo</th></tr>' +
      t.vehicules.map(function (v) { return '<tr><td ' + td + '>' + esc_(v.nom) + '</td><td ' + td + '>' + v.appli + '</td><td ' + td + '>' + (v.odoo == null ? '–' : v.odoo) + '</td></tr>'; }).join('') + '</table>';
  } catch (e) { return ''; }
}
