/**
 * EJEM Carburant – messages du bureau sur les téléphones des chauffeurs (notifications OneSignal, gratuit).
 * Propriétés du script : ONESIGNAL_APP_ID (identifiant de l'appli OneSignal) et ONESIGNAL_KEY (clé API de l'appli), jamais dans le code.
 * Choix de Fares (20/12/2026) : un message va toujours à tous les chauffeurs ; rien n'est gardé dans l'appli chauffeur ;
 * l'admin voit qui a activé les notifications et la liste des messages envoyés (onglet « Messages » du registre) ;
 * 2 rappels automatiques partent aussi en notification : document à renouveler, réparation en retard.
 */

var PUSH_MAX = 200;
var PUSH_API = 'https://api.onesignal.com/notifications';
var PUSH_APPLI = 'https://faresmaazoun-ejem.github.io/EJEMcarburant/';

function pushCles_() {
  var p = PropertiesService.getScriptProperties();
  return { app: p.getProperty('ONESIGNAL_APP_ID') || '', cle: p.getProperty('ONESIGNAL_KEY') || '' };
}
function pushIdValide_(id) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || '')); }

/** Ce que la page chauffeur reçoit à l'accueil : l'appli OneSignal à utiliser et l'abonnement connu de ce téléphone. */
function pushAccueil_(c) { return { app: pushCles_().app, id: String(c.push_id || '') }; }

/** La page chauffeur signale l'abonnement de son téléphone (id OneSignal) ou sa fin (id vide). */
function push_(q) {
  var s = session_(q), id = String(q.id || '').trim();
  if (id && !pushIdValide_(id)) throw new Error('Abonnement aux notifications invalide');
  if (String(s.c.push_id || '') !== id) {
    // Un téléphone ne sert qu'un chauffeur : le même abonnement est retiré d'un autre compte (téléphone prêté puis rendu).
    if (id) lire_onglet_('Chauffeurs').forEach(function (c) { if (c.email !== s.c.email && String(c.push_id) === id) majLigne_('Chauffeurs', 'email', c.email, { push_id: '', push_le: '' }); });
    majLigne_('Chauffeurs', 'email', s.c.email, { push_id: id, push_le: id ? new Date().toISOString() : '' });
    journal_(s.c.email, id ? 'notifications activées' : 'notifications désactivées', id);
  }
  return { id: id };
}

/**
 * Envoie une notification aux abonnements donnés. Renvoie { id, envoyes, erreur }.
 * Les abonnements refusés par OneSignal (téléphone changé, notifications coupées) sont retirés des chauffeurs : ils passent en ✗ dans l'admin.
 */
function envoyerPush_(abos, titre, texte) {
  var k = pushCles_();
  if (!k.app || !k.cle) return { id: '', envoyes: 0, erreur: 'OneSignal non configuré' };
  var ids = abos.filter(pushIdValide_);
  if (!ids.length) return { id: '', envoyes: 0, erreur: 'Aucun téléphone abonné' };
  var rep = UrlFetchApp.fetch(PUSH_API, {
    method: 'post', contentType: 'application/json; charset=utf-8', muteHttpExceptions: true, headers: { Authorization: 'Key ' + k.cle },
    payload: JSON.stringify({ app_id: k.app, target_channel: 'push', include_subscription_ids: ids,
      headings: { en: titre, fr: titre }, contents: { en: texte, fr: texte }, web_url: PUSH_APPLI, chrome_web_icon: PUSH_APPLI + 'icon-192.png' })
  });
  var code = rep.getResponseCode(), r = lireJson_(rep.getContentText());
  var err = r.errors, invalides = err && !Array.isArray(err) ? (err.invalid_player_ids || err.invalid_subscription_ids || []) : [];
  if (invalides.length) retirerAbos_(invalides);
  else if (Array.isArray(err) && !r.id && /not subscribed/i.test(err.join(' '))) retirerAbos_(ids);
  if (code >= 300 || !r.id) {
    var t = Array.isArray(err) ? err.join(' ; ') : err ? JSON.stringify(err) : 'réponse ' + code;
    journal_('push', 'envoi refusé', t.slice(0, 300));
    return { id: '', envoyes: 0, erreur: t.slice(0, 200) };
  }
  return { id: r.id, envoyes: ids.length - invalides.length, erreur: '' };
}
function retirerAbos_(ids) {
  lire_onglet_('Chauffeurs').forEach(function (c) { if (c.push_id && ids.indexOf(String(c.push_id)) >= 0) majLigne_('Chauffeurs', 'email', c.email, { push_id: '', push_le: '' }); });
}

/** Rappel automatique à un chauffeur (en plus de l'e-mail). Ne bloque jamais l'e-mail : toute erreur est notée au journal. */
function pushRappel_(email, texte) {
  try {
    var c = trouver_('Chauffeurs', 'email', norm_(email));
    if (!c || c.statut !== 'Actif' || !c.push_id || !pushCles_().cle) return;
    texte = coupe_(texte, PUSH_MAX);
    var r = envoyerPush_([String(c.push_id)], 'Rappel', texte);
    ajouter_('Messages', { id: Utilities.getUuid(), envoye_le: new Date().toISOString(), par: 'auto', type: 'rappel', texte: texte,
      destinataires: c.email, nb: 1, envoyes: r.envoyes, recus: '', onesignal_id: r.id, erreur: r.erreur });
  } catch (e) { journal_('push', 'rappel en échec', String(e.message || e).slice(0, 200)); }
}
function coupe_(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }

/* ---------- Administration ---------- */

/** « Envoyer à tous » : le message part sur le téléphone de chaque chauffeur actif qui a activé les notifications. */
function adminMessage(texte) {
  var qui = admin_();
  texte = String(texte || '').replace(/\s+$/, '').replace(/^\s+/, '');
  if (!texte) throw new Error('Écris d\'abord le message');
  if (texte.length > PUSH_MAX) throw new Error('Message trop long : ' + PUSH_MAX + ' caractères au maximum');
  if (!pushCles_().cle) throw new Error('OneSignal n\'est pas encore configuré (Propriétés du script ONESIGNAL_APP_ID et ONESIGNAL_KEY)');
  var actifs = lire_onglet_('Chauffeurs').filter(function (c) { return c.statut === 'Actif'; });
  var abos = actifs.filter(function (c) { return c.push_id; });
  if (!abos.length) throw new Error('Aucun chauffeur n\'a encore activé les notifications');
  var r = envoyerPush_(abos.map(function (c) { return String(c.push_id); }), 'Message du bureau', texte);
  ajouter_('Messages', { id: Utilities.getUuid(), envoye_le: new Date().toISOString(), par: qui, type: 'manuel', texte: texte,
    destinataires: actifs.map(function (c) { return c.email; }).join(' '), nb: actifs.length, envoyes: r.envoyes, recus: '', onesignal_id: r.id, erreur: r.erreur });
  journal_(qui, 'message aux chauffeurs', texte.slice(0, 100));
  if (r.erreur) throw new Error('Message non envoyé : ' + r.erreur);
  return adminMessages();
}

/**
 * Écran Messages : chauffeurs ✓/✗ et 20 derniers messages envoyés à la main, avec « reçu par X sur Y ».
 * Le nombre reçu vient de OneSignal (remis au téléphone, pas « lu ») ; il est relu tant que le message a moins de 3 jours.
 */
function adminMessages() {
  admin_();
  var k = pushCles_(), lignes = lire_onglet_('Messages').filter(function (m) { return m.type === 'manuel'; })
    .sort(function (a, b) { return String(a.envoye_le) < String(b.envoye_le) ? 1 : -1; }).slice(0, 20);
  var limite = new Date(Date.now() - 3 * 86400000).toISOString();
  var arelire = lignes.filter(function (m) { return m.onesignal_id && String(m.envoye_le) > limite && String(m.recus) !== String(m.envoyes); });
  if (k.cle && arelire.length) {
    try {
      var reps = UrlFetchApp.fetchAll(arelire.map(function (m) {
        return { url: PUSH_API + '/' + encodeURIComponent(m.onesignal_id) + '?app_id=' + encodeURIComponent(k.app), headers: { Authorization: 'Key ' + k.cle }, muteHttpExceptions: true };
      }));
      reps.forEach(function (rep, i) {
        if (rep.getResponseCode() !== 200) return;
        var s = lireJson_(rep.getContentText()), n = s.successful == null ? '' : String(+s.successful || 0);
        if (n !== '' && n !== String(arelire[i].recus)) { arelire[i].recus = n; majLigne_('Messages', 'id', arelire[i].id, { recus: n }); }
      });
    } catch (e) { journal_('push', 'lecture des envois en échec', String(e.message || e).slice(0, 200)); }
  }
  return {
    configure: !!(k.app && k.cle),
    chauffeurs: lire_onglet_('Chauffeurs').filter(function (c) { return c.statut === 'Actif'; }).map(function (c) {
      var v = trouver_('Vehicules', 'id', String(c.vehicule_id));
      return { prenom: c.prenom, nom: c.nom, vehicule: v ? v.nom : '', actif: !!c.push_id, depuis: c.push_le ? String(c.push_le).slice(0, 10) : '' };
    }),
    messages: lignes.map(function (m) {
      return { le: String(m.envoye_le), par: String(m.par), texte: String(m.texte), nb: +m.nb || 0, envoyes: +m.envoyes || 0,
        recus: m.recus === '' ? null : +m.recus, erreur: String(m.erreur || '') };
    })
  };
}
