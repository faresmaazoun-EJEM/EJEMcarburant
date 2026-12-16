/**
 * EJEM Carburant – action « pilotage » pour l'outil EJEM Pilotage (tableau de bord de direction).
 * Renvoie, par véhicule, les KPI déjà calculés par l'appli (conso, dépense, km, score, alertes ouvertes)
 * et, sur demande, l'historique des 12 derniers mois et le test des clés Gemini / Mistral.
 * Lecture seule. Ne renvoie JAMAIS une clé. Protégé par le secret partagé PILOTAGE_SECRET (propriété du script).
 */
function pilotage_(q) {
  var s = PropertiesService.getScriptProperties().getProperty('PILOTAGE_SECRET');
  if (!s || String(q.secret || '') !== s) throw new Error('Accès Pilotage refusé (secret absent ou différent).');
  if (q.test) return { cles: { gemini: testerGemini_(), mistral: testerMistral_() } };
  var auj = aujourdhui_(), mois = /^\d{4}-\d{2}$/.test(q.mois || '') && q.mois <= moisDe(auj) ? q.mois : moisDe(auj);
  var vehicules = lire_onglet_('Vehicules').filter(function (v) { return v.statut !== 'Retiré'; });
  var pleins = {}, tous = lire_onglet_('Pleins');
  vehicules.forEach(function (v) {
    pleins[v.id] = tous.filter(function (r) { return String(r.vehicule_id) === String(v.id); })
      .map(function (r) { r = Object.assign({}, r); r.mois = fmt_(r.mois).slice(0, 7); r.date = fmt_(r.date); r.unite = v.unite; return r; });
  });
  var chauffeurs = lire_onglet_('Chauffeurs');
  var r = { mois: mois, vehicules: vehicules.map(function (v) { return kpiVehicule_(v, pleins[v.id], mois, auj, chauffeurs); }) };
  var n = Math.min(+q.historique || 0, 24);
  if (n) {
    r.historique = {};
    for (var i = 0, m = moisPrecedent_(moisDe(auj)); i < n; i++, m = moisPrecedent_(m)) {
      r.historique[m] = vehicules.map(function (v) {
        var st = statsMois_(pleins[v.id], m);
        if (!st.pleins && !st.km) return null;
        return { id: String(v.id), conso: st.conso || null, depense: st.montant, km: st.km,
          score: v.type === 'chariot' ? null : score(st.conso, +v.objectif, st.anomalies, st.montant, +v.solde_desire, st.retards) };
      }).filter(Boolean);
    }
  }
  return r;
}

/** Les 6 KPI d'un véhicule pour le mois, plus son objectif conso et son budget (solde désiré). */
function kpiVehicule_(v, pleins, mois, auj, chauffeurs) {
  var st = statsMois_(pleins, mois);
  var aVerifier = pleins.filter(function (r) { return r.statut === 'À vérifier'; }).length;
  var vidange = v.vid_intervalle && v.vid_compteur ? (etatVidange(v).etat === 'bad' ? 1 : 0) : 0;
  var echus = docsApplicables_(v).filter(function (d) { return !d.permis && v[d.champ] && jours(auj, fmt_(v[d.champ])) < 0; }).length;
  var c = chauffeurs.filter(function (x) { return x.statut === 'Actif' && x.email === v.chauffeur_email; })[0];
  if (c && c.permis_exp && jours(auj, fmt_(c.permis_exp)) < 0) echus++;
  return {
    id: String(v.id), nom: v.nom, immat: v.immat, unite: v.unite || 'km',
    conso: st.conso || null, objectif: +v.objectif || null,
    depense: st.montant, budget: +v.solde_desire || null,
    km: st.km,
    solde: v.solde !== '' && v.solde != null ? +v.solde : null, soldeDate: v.solde_date ? fmt_(v.solde_date) : '',
    score: v.type === 'chariot' ? null : score(st.conso, +v.objectif, st.anomalies, st.montant, +v.solde_desire, st.retards),
    alertes: aVerifier + vidange + echus
  };
}

/** Test réel des clés IA : liste des modèles (aucune lecture de photo, aucun coût). Ne renvoie que OK ou l'erreur. */
function testerGemini_() {
  var cle = PropertiesService.getScriptProperties().getProperty('GEMINI_KEY');
  if (!cle) return { ok: false, texte: 'Aucune clé Gemini dans l\'appli' };
  return reponseTest_(function () {
    return UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { muteHttpExceptions: true, headers: { 'x-goog-api-key': cle } });
  }, 'Gemini');
}
function testerMistral_() {
  var cle = PropertiesService.getScriptProperties().getProperty('MISTRAL_KEY');
  if (!cle) return { ok: false, texte: 'Aucune clé Mistral dans l\'appli' };
  return reponseTest_(function () {
    return UrlFetchApp.fetch('https://api.mistral.ai/v1/models', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + cle } });
  }, 'Mistral');
}
function reponseTest_(f, nom) {
  try {
    var rep = f(), code = rep.getResponseCode();
    if (code === 200) return { ok: true, texte: nom + ' répond, clé valide' };
    return { ok: false, texte: nom + ' refuse la clé (code ' + code + ')' + (code === 401 || code === 403 || code === 400 ? ' : clé invalide ou révoquée' : code === 429 ? ' : quota dépassé' : '') };
  } catch (e) { return { ok: false, texte: nom + ' injoignable : ' + String(e.message || e).slice(0, 120) }; }
}
