/**
 * EJEM Primes – actions de l'appli (journal, mois, prêts, paramètres).
 * Règle d'or : ce qui part vers le profil Saisie ne contient JAMAIS de montant, de commission ni de prêt.
 */

/* ---------- Outils ---------- */

function typesParId_() { var r = {}; table_('Types').forEach(function (t) { r[t.id] = t; }); return r; }
function salariesParId_() { var r = {}; table_('Salaries').forEach(function (s) { r[s.id] = s; }); return r; }
function moisInfo_(mois) { return table_('Mois').filter(function (m) { return m.mois === mois; })[0] || null; }
function estValide_(mois) { var m = moisInfo_(mois); return !!m && m.statut === 'Validé'; }
function exigerBrouillon_(mois) { if (estValide_(mois)) throw new Error(libelleMois(mois) + ' est validé : la Direction doit d\'abord le remettre en brouillon'); }
function exigerMois_(m) { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''))) throw new Error('Mois invalide'); return m; }
function exigerDate_(d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw new Error('Date invalide'); return d; }
function groupesMalus_() { return table_('Types').filter(function (t) { return t.categorie === 'Malus'; }).map(function (t) { return t.groupe || t.nom; }); }
/** Ordre des colonnes automatiques : l'ordre des types (Container, Mission, Heure sup., Malus…). */
function groupesAuto_() {
  var g = [];
  table_('Types').sort(function (a, b) { return num(a.ordre) - num(b.ordre); })
    .forEach(function (t) { var n = t.groupe || t.nom; if (t.categorie !== 'Évaluation' && g.indexOf(n) < 0) g.push(n); });
  return g;
}
function typesEvaluation_(tous) {
  return table_('Types').filter(function (t) { return t.categorie === 'Évaluation' && (tous || t.actif === 'oui'); })
    .sort(function (a, b) { return num(a.ordre) - num(b.ordre); });
}
function evenementsAvecLignes_() {
  var lignes = table_('Lignes'), par = {};
  lignes.forEach(function (l) { (par[l.evenement_id] = par[l.evenement_id] || []).push(l); });
  return table_('Evenements').map(function (e) { e.lignes = par[e.id] || []; return e; });
}
/** Trie par ancienneté (date d'embauche), puis par nom. */
function parAnciennete_(sal) {
  return function (a, b) {
    var x = sal[a.salarie_id] || {}, y = sal[b.salarie_id] || {};
    return String(x.date_embauche || '9999').localeCompare(String(y.date_embauche || '9999')) || String(x.nom || '').localeCompare(String(y.nom || ''));
  };
}

/* ---------- Accueil ---------- */

function accueil_(q) {
  var types = table_('Types').filter(function (t) { return t.actif === 'oui'; }).sort(function (a, b) { return num(a.ordre) - num(b.ordre); });
  var sal = table_('Salaries').filter(function (s) { return s.actif === 'oui'; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); })
    .map(function (s) { return { id: s.id, nom: s.nom, depot: s.departement_id === String(params_().departement_depot) }; });
  return { profil: q.profil, types: types, salaries: sal, aujourdhui: aujourdhui_(), mois: moisListe_().mois };
}

/* ---------- Journal des primes et des malus ---------- */

function journalLister_(q) {
  var mois = exigerMois_(q.mois), types = typesParId_(), sal = salariesParId_();
  var evts = evenementsAvecLignes_().filter(function (e) {
    return moisDe(e.date) === mois && (!q.type_id || e.type_id === q.type_id) &&
      (!q.salarie_id || e.lignes.some(function (l) { return l.salarie_id === String(q.salarie_id); }));
  }).sort(function (a, b) { return b.date.localeCompare(a.date); });
  return {
    valide: estValide_(mois),
    evenements: evts.map(function (e) {
      var t = types[e.type_id] || {};
      return {
        id: e.id, date: e.date, type: t.nom || '?', categorie: t.categorie || '', detail: e.detail,
        nb: e.lignes.length, total: r2(e.lignes.reduce(function (a, l) { return a + num(l.jours); }, 0)),
        noms: e.lignes.map(function (l) { return (sal[l.salarie_id] || {}).nom || '?'; })
      };
    })
  };
}

function evenementLire_(q) {
  var e = evenementsAvecLignes_().filter(function (x) { return x.id === q.id; })[0];
  if (!e) throw new Error('Fiche introuvable');
  var sal = salariesParId_();
  e.lignes = e.lignes.map(function (l) { return { salarie_id: l.salarie_id, nom: (sal[l.salarie_id] || {}).nom || '?', jours: num(l.jours), remarque: l.remarque }; });
  e.valide = estValide_(moisDe(e.date));
  return { evenement: e };
}

/** Enregistre une fiche (création ou modification) et ses lignes, avec les contrôles bloquants. */
function evenementEnregistrer_(q) {
  var e = q.evenement || {}, types = typesParId_(), t = types[e.type_id], sal = salariesParId_();
  exigerDate_(e.date);
  if (!t || t.categorie === 'Évaluation') throw new Error('Choisissez un type de prime ou de malus');
  if (!String(e.detail || '').trim()) throw new Error('Indiquez le détail (ex. « 2 containers Ozge vrac »)');
  exigerBrouillon_(moisDe(e.date));
  var lignes = (e.lignes || []).filter(function (l) { return l.salarie_id; });
  if (!lignes.length) throw new Error('Ajoutez au moins un salarié');
  var vus = {};
  lignes.forEach(function (l) {
    var s = sal[String(l.salarie_id)];
    if (!s) throw new Error('Salarié inconnu');
    if (vus[l.salarie_id]) throw new Error(s.nom + ' apparaît deux fois');
    vus[l.salarie_id] = 1;
    var err = controlerJours(t, l.jours, s.nom);
    if (err) throw new Error(err);
  });
  var tous = table_('Evenements'), ancien = e.id ? tous.filter(function (x) { return x.id === e.id; })[0] : null;
  if (e.id && !ancien) throw new Error('Fiche introuvable');
  if (ancien) exigerBrouillon_(moisDe(ancien.date));
  var id = ancien ? ancien.id : nouvelId_('E'), maintenant = new Date().toISOString();
  var justif = ancien ? ancien.justificatif : '';
  if (e.fichier && e.fichier.base64) justif = enregistrerJustificatif_(e.fichier, e.date);
  else if (e.retirerJustificatif) justif = '';
  var fiche = { id: id, date: e.date, type_id: e.type_id, detail: String(e.detail).trim(), jours_defaut: String(numStrict(e.jours_defaut) || 0),
    justificatif: justif, auteur: ancien ? ancien.auteur : q.profil, cree_le: ancien ? ancien.cree_le : maintenant, maj_le: maintenant };
  ecrire_('Evenements', tous.filter(function (x) { return x.id !== id; }).concat([fiche]));
  ecrire_('Lignes', table_('Lignes').filter(function (l) { return l.evenement_id !== id; }).concat(lignes.map(function (l) {
    return { id: nouvelId_('L'), evenement_id: id, salarie_id: String(l.salarie_id), jours: String(r2(numStrict(l.jours))), remarque: String(l.remarque || '').trim() };
  })));
  journal_(q.profil, ancien ? 'Fiche modifiée' : 'Fiche créée', dateFr(e.date) + ' · ' + t.nom + ' · ' + fiche.detail + ' · ' + lignes.length + ' salarié(s)');
  return { id: id };
}

function enregistrerJustificatif_(f, date) {
  var types = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
  if (types.indexOf(f.type) < 0) throw new Error('Justificatif : photo ou PDF seulement');
  var octets = Utilities.base64Decode(f.base64);
  if (octets.length > 8 * 1024 * 1024) throw new Error('Justificatif trop lourd (8 Mo maximum)');
  var dossier = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('DOSSIER_ID'));
  var nom = date + ' ' + String(f.nom || 'justificatif').replace(/[^\w.\- ]+/g, '_').slice(0, 60);
  return dossier.createFile(Utilities.newBlob(octets, f.type, nom)).getId();
}

function evenementSupprimer_(q) {
  var tous = table_('Evenements'), e = tous.filter(function (x) { return x.id === q.id; })[0];
  if (!e) throw new Error('Fiche introuvable');
  exigerBrouillon_(moisDe(e.date));
  ecrire_('Evenements', tous.filter(function (x) { return x.id !== q.id; }));
  ecrire_('Lignes', table_('Lignes').filter(function (l) { return l.evenement_id !== q.id; }));
  journal_(q.profil, 'Fiche supprimée', dateFr(e.date) + ' · ' + e.detail);
  return {};
}

/** Salariés actifs du dépôt, pour le bouton « Toute l'équipe dépôt » (marche aussi pour un malus). */
function equipeDepot_() {
  var dep = String(params_().departement_depot);
  return { salaries: table_('Salaries').filter(function (s) { return s.actif === 'oui' && s.departement_id === dep; })
    .map(function (s) { return { id: s.id, nom: s.nom }; }) };
}

/* ---------- Mois ---------- */

function moisListe_() {
  return { mois: table_('Mois').sort(function (a, b) { return b.mois.localeCompare(a.mois); }).map(function (m) { return { mois: m.mois, libelle: libelleMois(m.mois), statut: m.statut }; }) };
}

function moisCreer_(q) {
  var mois = exigerMois_(q.mois), tous = table_('Mois');
  if (tous.some(function (m) { return m.mois === mois; })) throw new Error(libelleMois(mois) + ' existe déjà : une seule fiche par mois');
  ecrire_('Mois', tous.concat([{ mois: mois, statut: 'Brouillon' }]));
  journal_(q.profil, 'Mois créé', libelleMois(mois));
  moisCalculer_({ mois: mois, profil: q.profil, silencieux: true });
  return moisOuvrir_(q);
}

/** « Calculer le mois » : recalcule les colonnes du journal sans toucher aux évaluations, ajustements et montants. */
function moisCalculer_(q) {
  var mois = exigerMois_(q.mois);
  if (!moisInfo_(mois)) throw new Error('Créez d\'abord la fiche du mois');
  exigerBrouillon_(mois);
  var auto = autoDuMois(evenementsAvecLignes_(), typesParId_(), mois);
  var ids = salariesDuMois(table_('Salaries'), auto);
  var lm = table_('LignesMois'), autres = lm.filter(function (l) { return l.mois !== mois; }), ici = {};
  lm.filter(function (l) { return l.mois === mois; }).forEach(function (l) { ici[l.salarie_id] = l; });
  // Une ligne déjà saisie (évaluation, montant) reste, même si le salarié a été exclu depuis : Fares la voit et décide.
  Object.keys(ici).forEach(function (id) { if (ids.indexOf(id) < 0 && aDesSaisies_(ici[id])) ids.push(id); });
  var nouvelles = ids.map(function (id) {
    var l = ici[id] || { mois: mois, salarie_id: id, evals: '{}', ajust_jours: '0', conges: '0', commission: '0', montant_adj: '0', remarque: '' };
    l.auto = JSON.stringify(auto[id] || {});
    return l;
  });
  ecrire_('LignesMois', autres.concat(nouvelles));
  if (!q.silencieux) journal_(q.profil, 'Mois calculé', libelleMois(mois));
  return moisOuvrir_(q);
}
function aDesSaisies_(l) {
  var ev = JSON.parse(l.evals || '{}');
  return Object.keys(ev).some(function (k) { return num(ev[k]); }) || num(l.ajust_jours) || num(l.montant_adj) || String(l.remarque || '').trim();
}

/**
 * Ouvre un mois. Pour le profil Saisie, la réponse ne contient que des jours et les congés :
 * aucun montant, aucune commission, aucun prêt (filtré ici, côté serveur).
 */
function moisOuvrir_(q) {
  var mois = exigerMois_(q.mois), info = moisInfo_(mois);
  if (!info) return { mois: mois, libelle: libelleMois(mois), existe: false };
  var sal = salariesParId_(), gm = groupesMalus_(), direction = q.profil === 'Direction';
  var evals = typesEvaluation_(false).map(function (t) { return { id: t.id, nom: t.nom, groupe: t.groupe || t.nom, min: t.min, max: t.max, pas: t.pas, categorie: t.categorie }; });
  var lignes = table_('LignesMois').filter(function (l) { return l.mois === mois; }).sort(parAnciennete_(sal));
  var prets = direction ? table_('Prets') : [], rbs = direction ? table_('Remboursements') : [];
  var rep = {
    mois: mois, libelle: libelleMois(mois), existe: true, statut: info.statut, odoo_le: info.odoo_le,
    groupes: groupesAuto_(), groupesMalus: gm, evaluations: evals,
    lignes: lignes.map(function (l) {
      var x = { auto: JSON.parse(l.auto || '{}'), evals: JSON.parse(l.evals || '{}'), ajust_jours: l.ajust_jours, commission: l.commission, montant_adj: l.montant_adj };
      var t = totauxLigne(x, gm), s = sal[l.salarie_id] || {};
      var o = { salarie_id: l.salarie_id, nom: s.nom || '?', auto: x.auto, evals: x.evals, conges: num(l.conges) };
      if (!direction) return o;
      o.ajust_jours = num(l.ajust_jours); o.jours_prime = t.jours_prime; o.malus = t.malus; o.net = t.net;
      o.commission = num(l.commission); o.montant_adj = num(l.montant_adj); o.prime_brute = t.prime_brute; o.remarque = l.remarque;
      o.remboursements = prets.filter(function (p) { return p.salarie_id === l.salarie_id; })
        .map(function (p) { var r = remboursementDuMois(p, mois, rbs); r.date_pret = p.date; r.montant_pret = num(p.montant); return r; })
        .filter(function (r) { return r.reste_avant > 0 || r.valide; });
      o.remb_total = r3(o.remboursements.filter(function (r) { return r.applique; }).reduce(function (a, r) { return a + r.montant; }, 0));
      return o;
    })
  };
  if (direction) {
    rep.totaux = {
      net: r2(rep.lignes.reduce(function (a, l) { return a + l.net; }, 0)),
      prime_brute: r3(rep.lignes.reduce(function (a, l) { return a + l.prime_brute; }, 0)),
      remb: r3(rep.lignes.reduce(function (a, l) { return a + l.remb_total; }, 0))
    };
  }
  return rep;
}

/** Évaluations mensuelles (profils Saisie et Direction) : nombre libre, contrôlé selon le type. */
function moisEvaluations_(q) {
  var mois = exigerMois_(q.mois); exigerBrouillon_(mois);
  var types = {}; typesEvaluation_(true).forEach(function (t) { types[t.id] = t; });
  var sal = salariesParId_(), saisies = {};
  (q.lignes || []).forEach(function (l) {
    var ev = {};
    Object.keys(l.evals || {}).forEach(function (k) {
      if (!types[k]) throw new Error('Type d\'évaluation inconnu');
      var err = controlerJours(types[k], l.evals[k], (sal[l.salarie_id] || {}).nom);
      if (err) throw new Error(err);
      var v = r2(numStrict(l.evals[k])); if (v) ev[k] = v;
    });
    saisies[String(l.salarie_id)] = ev;
  });
  ecrire_('LignesMois', table_('LignesMois').map(function (l) {
    if (l.mois === mois && saisies[l.salarie_id]) l.evals = JSON.stringify(saisies[l.salarie_id]);
    return l;
  }));
  journal_(q.profil, 'Évaluations enregistrées', libelleMois(mois));
  return moisOuvrir_(q);
}

/** Saisies de la Direction : ajustement jours, montant ±, remarque, remboursements de prêt du mois. */
function moisDirection_(q) {
  var mois = exigerMois_(q.mois); exigerBrouillon_(mois);
  var par = {};
  (q.lignes || []).forEach(function (l) {
    ['ajust_jours', 'montant_adj'].forEach(function (k) { if (isNaN(numStrict(l[k]))) throw new Error('« ' + l[k] + ' » n\'est pas un nombre'); });
    par[String(l.salarie_id)] = l;
  });
  var avant = table_('LignesMois');
  ecrire_('LignesMois', avant.map(function (l) {
    var s = l.mois === mois && par[l.salarie_id];
    if (s) {
      if (num(l.montant_adj) !== numStrict(s.montant_adj)) journal_(q.profil, 'Montant modifié', libelleMois(mois) + ' · salarié ' + l.salarie_id + ' : ' + ft(l.montant_adj) + ' → ' + ft(numStrict(s.montant_adj)));
      l.ajust_jours = String(r2(numStrict(s.ajust_jours))); l.montant_adj = String(r3(numStrict(s.montant_adj))); l.remarque = String(s.remarque || '').trim();
    }
    return l;
  }));
  if (q.remboursements) enregistrerRemboursements_(mois, q.remboursements);
  journal_(q.profil, 'Fiche du mois enregistrée', libelleMois(mois));
  return moisOuvrir_(q);
}

function enregistrerRemboursements_(mois, liste) {
  var prets = {}, rbs = table_('Remboursements');
  table_('Prets').forEach(function (p) { prets[p.id] = p; });
  liste.forEach(function (r) {
    var p = prets[r.pret_id];
    if (!p) throw new Error('Prêt introuvable');
    var cal = remboursementDuMois(p, mois, rbs), err = controlerRemboursement(r.montant, cal.reste_avant);
    if (err) throw new Error(err);
    rbs = rbs.filter(function (x) { return !(x.pret_id === p.id && x.mois === mois); });
    rbs.push({ pret_id: p.id, mois: mois, montant: String(r3(numStrict(r.montant))), applique: r.applique ? 'oui' : 'non', valide: 'non' });
  });
  ecrire_('Remboursements', rbs);
}

/** Reprend dans Odoo les congés du mois et les commissions (photo figée au moment du clic). */
function moisReprendreOdoo_(q) {
  var mois = exigerMois_(q.mois); exigerBrouillon_(mois);
  var sal = salariesParId_(), lignes = table_('LignesMois'), ici = lignes.filter(function (l) { return l.mois === mois; });
  var ids = ici.map(function (l) { return l.salarie_id; });
  var conges = odooConges_(ids, mois);
  var users = ids.map(function (id) { return (sal[id] || {}).user_id; }).filter(String);
  var com = odooCommissions_(users, mois);
  ecrire_('LignesMois', lignes.map(function (l) {
    if (l.mois === mois) { l.conges = String(conges[l.salarie_id] || 0); var u = (sal[l.salarie_id] || {}).user_id; l.commission = String(u ? com[u] || 0 : 0); }
    return l;
  }));
  ecrire_('Mois', table_('Mois').map(function (m) { if (m.mois === mois) m.odoo_le = new Date().toISOString(); return m; }));
  journal_(q.profil, 'Congés et commissions repris d\'Odoo', libelleMois(mois));
  return moisOuvrir_(q);
}

/** Valide le mois : verrouille tout et enregistre les remboursements cochés (le reste dû baisse). */
function moisValider_(q) {
  var mois = exigerMois_(q.mois); exigerBrouillon_(mois);
  var prets = table_('Prets'), rbs = table_('Remboursements');
  rbs.filter(function (r) { return r.mois === mois && r.applique === 'oui'; }).forEach(function (r) {
    var p = prets.filter(function (x) { return x.id === r.pret_id; })[0];
    var err = controlerRemboursement(r.montant, remboursementDuMois(p, mois, rbs).reste_avant);
    if (err) throw new Error(err);
  });
  ecrire_('Remboursements', rbs.map(function (r) { if (r.mois === mois) r.valide = r.applique === 'oui' ? 'oui' : 'non'; return r; }));
  ecrire_('Mois', table_('Mois').map(function (m) {
    if (m.mois === mois) { m.statut = 'Validé'; m.valide_le = new Date().toISOString(); m.valide_par = q.profil; }
    return m;
  }));
  journal_(q.profil, 'Mois validé', libelleMois(mois));
  return moisOuvrir_(q);
}

/** Remet le mois en brouillon : les remboursements du mois sont annulés (le reste dû remonte), avec trace. */
function moisRouvrir_(q) {
  var mois = exigerMois_(q.mois);
  if (!estValide_(mois)) throw new Error('Ce mois n\'est pas validé');
  ecrire_('Remboursements', table_('Remboursements').map(function (r) { if (r.mois === mois) r.valide = 'non'; return r; }));
  ecrire_('Mois', table_('Mois').map(function (m) { if (m.mois === mois) { m.statut = 'Brouillon'; m.valide_le = ''; m.valide_par = ''; } return m; }));
  journal_(q.profil, 'Mois remis en brouillon', libelleMois(mois));
  return moisOuvrir_(q);
}

/* ---------- Vue croisée et historique ---------- */

/** Vue croisée : types en lignes, salariés en colonnes, jours seulement. */
function croisee_(q) {
  var m = moisOuvrir_({ mois: q.mois, profil: 'Saisie' });
  if (!m.existe) return m;
  var lignes = m.groupes.map(function (g) { return { nom: g, valeurs: m.lignes.map(function (l) { return num(l.auto[g]); }) }; })
    .concat(m.evaluations.map(function (t) { return { nom: t.nom, valeurs: m.lignes.map(function (l) { return num(l.evals[t.id]); }) }; }));
  var gm = m.groupesMalus;
  return { mois: m.mois, libelle: m.libelle, existe: true, salaries: m.lignes.map(function (l) { return l.nom; }), lignes: lignes,
    net: m.lignes.map(function (l) { return totauxLigne({ auto: l.auto, evals: l.evals }, gm).net; }) };
}

/**
 * Historique : toute l'équipe ou un salarié, sur une période. Profil Saisie : jours et congés seulement.
 * Totaux par salarié (équipe) ou détail mois par mois (salarié).
 */
function historique_(q) {
  var du = exigerMois_(q.du), au = exigerMois_(q.au), direction = q.profil === 'Direction';
  if (du > au) throw new Error('La période est à l\'envers');
  var mois = table_('Mois').map(function (m) { return m.mois; }).filter(function (m) { return m >= du && m <= au; }).sort();
  var cumul = {}, detail = [];
  mois.forEach(function (m) {
    moisOuvrir_({ mois: m, profil: q.profil }).lignes.forEach(function (l) {
      if (q.salarie_id && l.salarie_id !== String(q.salarie_id)) return;
      var t = direction ? l : totauxLigne({ auto: l.auto, evals: l.evals }, groupesMalus_());
      var c = cumul[l.salarie_id] = cumul[l.salarie_id] || { salarie_id: l.salarie_id, nom: l.nom, jours_prime: 0, malus: 0, net: 0, conges: 0, prime_brute: 0, remb: 0 };
      c.jours_prime = r2(c.jours_prime + t.jours_prime); c.malus = r2(c.malus + t.malus); c.net = r2(c.net + t.net); c.conges = r2(c.conges + l.conges);
      if (direction) { c.prime_brute = r3(c.prime_brute + l.prime_brute); c.remb = r3(c.remb + l.remb_total); }
      if (q.salarie_id) {
        var d = { mois: m, libelle: libelleMois(m), jours_prime: t.jours_prime, malus: t.malus, net: t.net, conges: l.conges };
        if (direction) { d.prime_brute = l.prime_brute; d.remb = l.remb_total; }
        detail.push(d);
      }
    });
  });
  var lignes = Object.keys(cumul).map(function (k) { var c = cumul[k]; if (!direction) { delete c.prime_brute; delete c.remb; } return c; })
    .sort(function (a, b) { return a.nom.localeCompare(b.nom); });
  var evts = [];
  if (q.salarie_id) {
    var types = typesParId_();
    evenementsAvecLignes_().forEach(function (e) {
      if (moisDe(e.date) < du || moisDe(e.date) > au) return;
      e.lignes.forEach(function (l) {
        if (l.salarie_id === String(q.salarie_id)) evts.push({ date: e.date, type: (types[e.type_id] || {}).nom || '?', detail: e.detail, jours: num(l.jours), remarque: l.remarque });
      });
    });
    evts.sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  return { du: du, au: au, mois: mois, lignes: lignes, detail: detail, evenements: evts };
}

/* ---------- Prêts (Direction) ---------- */

function pretsLister_() {
  var sal = salariesParId_(), rbs = table_('Remboursements');
  var prets = table_('Prets').map(function (p) {
    var rem = rembourse(p, rbs), reste = r3(num(p.montant) - rem);
    return { id: p.id, salarie_id: p.salarie_id, nom: (sal[p.salarie_id] || {}).nom || '?', date: p.date, montant: num(p.montant),
      mensualite: num(p.mensualite), debut: p.debut, motif: p.motif, rembourse: rem, reste: reste, statut: reste <= 0 ? 'Soldé' : 'En cours',
      modifiable: !rbs.some(function (r) { return r.pret_id === p.id && r.valide === 'oui'; }) };
  }).sort(function (a, b) { return (a.statut === b.statut ? 0 : a.statut === 'En cours' ? -1 : 1) || b.date.localeCompare(a.date); });
  return {
    prets: prets,
    totaux: { montant: r3(prets.reduce(function (a, p) { return a + p.montant; }, 0)), rembourse: r3(prets.reduce(function (a, p) { return a + p.rembourse; }, 0)),
      reste: r3(prets.reduce(function (a, p) { return a + p.reste; }, 0)) }
  };
}

function pretEnregistrer_(q) {
  var p = q.pret || {}, sal = salariesParId_();
  if (!sal[String(p.salarie_id)]) throw new Error('Choisissez un salarié');
  exigerDate_(p.date); exigerMois_(p.debut);
  var montant = numStrict(p.montant), mens = numStrict(p.mensualite);
  if (isNaN(montant) || montant <= 0) throw new Error('Montant du prêt invalide');
  if (isNaN(mens) || mens <= 0) throw new Error('Mensualité invalide');
  if (mens > montant) throw new Error('La mensualité dépasse le montant du prêt');
  var tous = table_('Prets'), ancien = p.id ? tous.filter(function (x) { return x.id === p.id; })[0] : null;
  if (ancien) {
    var dejaRemb = rembourse(ancien, table_('Remboursements'));
    if (montant < dejaRemb) throw new Error('Le montant ne peut pas être inférieur à ce qui est déjà remboursé (' + ft(dejaRemb) + ' TND)');
  }
  var o = { id: ancien ? ancien.id : nouvelId_('P'), salarie_id: String(p.salarie_id), date: p.date, montant: String(r3(montant)), mensualite: String(r3(mens)),
    debut: p.debut, motif: String(p.motif || '').trim(), cree_le: ancien ? ancien.cree_le : new Date().toISOString() };
  ecrire_('Prets', tous.filter(function (x) { return x.id !== o.id; }).concat([o]));
  journal_(q.profil, ancien ? 'Prêt modifié' : 'Prêt créé', sal[o.salarie_id].nom + ' · ' + ft(montant) + ' TND · ' + ft(mens) + ' TND/mois dès ' + libelleMois(o.debut));
  return pretsLister_();
}

function pretSupprimer_(q) {
  var rbs = table_('Remboursements');
  if (rbs.some(function (r) { return r.pret_id === q.id && r.valide === 'oui'; })) throw new Error('Ce prêt a déjà des remboursements validés : il ne peut plus être supprimé');
  var p = table_('Prets').filter(function (x) { return x.id === q.id; })[0];
  if (!p) throw new Error('Prêt introuvable');
  ecrire_('Prets', table_('Prets').filter(function (x) { return x.id !== q.id; }));
  ecrire_('Remboursements', rbs.filter(function (r) { return r.pret_id !== q.id; }));
  journal_(q.profil, 'Prêt supprimé', (salariesParId_()[p.salarie_id] || {}).nom + ' · ' + ft(p.montant) + ' TND');
  return pretsLister_();
}

/** Échéancier d'un prêt : mois passés (retenu ou non) puis prévisions jusqu'au solde. */
function echeancier_(q) {
  var p = table_('Prets').filter(function (x) { return x.id === q.id; })[0];
  if (!p) throw new Error('Prêt introuvable');
  var rbs = table_('Remboursements'), lignes = [], m = p.debut, reste = num(p.montant), garde = 0;
  var dernierSaisi = rbs.filter(function (r) { return r.pret_id === p.id; }).map(function (r) { return r.mois; }).sort().pop() || p.debut;
  while (garde++ < 120 && (reste > 0.0005 || m <= dernierSaisi)) {
    var r = remboursementDuMois(p, m, rbs), etat, retenu;
    if (r.valide) { etat = 'Retenu'; retenu = r.montant; }
    else if (estValide_(m)) { etat = 'Non retenu'; retenu = 0; }
    else if (r.applique) { etat = 'Coché (mois en brouillon)'; retenu = r.montant; }
    else { etat = 'Prévu'; retenu = r3(Math.min(num(p.mensualite), Math.max(reste, 0))); }
    if (m > dernierSaisi && reste <= 0.0005) break;
    reste = r3(reste - retenu);
    lignes.push({ mois: m, libelle: libelleMois(m), propose: etat === 'Prévu' ? retenu : r.propose, retenu: retenu, etat: etat, reste: Math.max(reste, 0) });
    m = moisSuivant(m);
  }
  return { pret: { id: p.id, nom: (salariesParId_()[p.salarie_id] || {}).nom, montant: num(p.montant), mensualite: num(p.mensualite), date: p.date }, lignes: lignes };
}

/* ---------- Paramètres (Direction) ---------- */

function typesLister_() { return { types: table_('Types').sort(function (a, b) { return num(a.ordre) - num(b.ordre); }) }; }

/** Ajout ou modification d'un type. Les fiches passées gardent leurs jours ; un mois validé ne bouge jamais. */
function typeEnregistrer_(q) {
  var t = q.type || {};
  if (!String(t.nom || '').trim()) throw new Error('Nom obligatoire');
  if (CATEGORIES.indexOf(t.categorie) < 0) throw new Error('Catégorie invalide');
  ['defaut', 'min', 'max', 'pas'].forEach(function (k) { if (isNaN(numStrict(t[k]))) throw new Error(k + ' : « ' + t[k] + ' » n\'est pas un nombre'); });
  if (String(t.min).trim() !== '' && String(t.max).trim() !== '' && num(t.min) > num(t.max)) throw new Error('Le minimum dépasse le maximum');
  if (t.categorie === 'Malus' && num(t.defaut) > 0) throw new Error('Un malus a une valeur par défaut négative');
  var tous = table_('Types'), ancien = t.id ? tous.filter(function (x) { return x.id === t.id; })[0] : null;
  if (ancien && ancien.categorie !== t.categorie && table_('Evenements').some(function (e) { return e.type_id === ancien.id; }))
    throw new Error('Ce type est déjà utilisé : sa catégorie ne peut plus changer (créez un nouveau type)');
  var o = { id: ancien ? ancien.id : 'T' + nouvelId_(''), nom: String(t.nom).trim(), categorie: t.categorie, groupe: String(t.groupe || t.nom).trim(),
    defaut: String(t.defaut === '' ? 0 : numStrict(t.defaut)), min: String(t.min).trim() === '' ? '' : String(numStrict(t.min)),
    max: String(t.max).trim() === '' ? '' : String(numStrict(t.max)), pas: String(t.pas).trim() === '' ? '' : String(numStrict(t.pas)),
    aide: String(t.aide || ''), actif: t.actif === false || t.actif === 'non' ? 'non' : 'oui', ordre: ancien ? ancien.ordre : String(tous.length + 1) };
  ecrire_('Types', tous.filter(function (x) { return x.id !== o.id; }).concat([o]));
  var avant = ancien ? ['nom', 'categorie', 'groupe', 'defaut', 'min', 'max', 'pas', 'actif'].filter(function (k) { return ancien[k] !== o[k]; })
    .map(function (k) { return k + ' ' + ancien[k] + ' → ' + o[k]; }).join(', ') : '';
  journal_(q.profil, ancien ? 'Type modifié' : 'Type créé', o.nom + (avant ? ' : ' + avant : ''));
  return typesLister_();
}

function salariesLister_() {
  return { salaries: table_('Salaries').sort(function (a, b) { return (a.actif === b.actif ? 0 : a.actif === 'oui' ? -1 : 1) || a.nom.localeCompare(b.nom); }),
    depot: params_().departement_depot };
}

/** Aperçu de l'import Odoo : nouveaux salariés et changements, sans rien enregistrer. */
function importApercu_() {
  var locaux = salariesParId_(), exclus = String(params_().exclus_par_defaut || '').split(',');
  var nouveaux = [], changes = [];
  odooEmployes_().forEach(function (e) {
    var l = locaux[e.id];
    if (!l) { if (e.actif === 'oui') nouveaux.push(Object.assign(e, { exclu: exclus.indexOf(e.id) >= 0 ? 'oui' : 'non' })); return; }
    var diff = ['nom', 'departement_id', 'departement', 'poste', 'date_embauche', 'actif', 'user_id'].filter(function (k) { return String(l[k]) !== String(e[k]); });
    if (diff.length) changes.push({ id: e.id, nom: e.nom, champs: diff.map(function (k) { return { champ: k, avant: l[k], apres: e[k] }; }) });
  });
  return { nouveaux: nouveaux, changes: changes };
}

/** Confirme l'import : ajoute les nouveaux (clé = id Odoo, sans doublon) et met à jour les autres. */
function importConfirmer_(q) {
  var a = importApercu_(), locaux = table_('Salaries'), maj = new Date().toISOString(), parId = {};
  locaux.forEach(function (s) { parId[s.id] = s; });
  a.changes.forEach(function (c) { c.champs.forEach(function (x) { parId[c.id][x.champ] = x.apres; }); parId[c.id].maj = maj; });
  a.nouveaux.forEach(function (n) { n.maj = maj; locaux.push(n); });
  ecrire_('Salaries', locaux);
  journal_(q.profil, 'Import Odoo', a.nouveaux.length + ' nouveau(x), ' + a.changes.length + ' mis à jour');
  return { ajoutes: a.nouveaux.length, maj: a.changes.length };
}

function exclure_(q) {
  var nom = '';
  ecrire_('Salaries', table_('Salaries').map(function (s) { if (s.id === String(q.id)) { s.exclu = q.exclu ? 'oui' : 'non'; nom = s.nom; } return s; }));
  journal_(q.profil, q.exclu ? 'Salarié exclu du récap' : 'Salarié réintégré au récap', nom);
  return salariesLister_();
}

function modifications_() { return { lignes: table_('Journal').reverse().slice(0, 300) }; }

/* ---------- Reprise des primes déjà saisies dans Odoo Studio (§11) ---------- */

var REPRISE_TYPES = { 'Déchargement container': 'Container', 'Mission': 'Mission', 'Heure supplémentaire': 'Heure sup.', 'Malus': 'Malus' };
var REPRISE_EVALS = { x_studio_inventaire: 'Inventaire', x_studio_haccp: 'HACCP', x_studio_activite_ejem_print: 'EJEM Print', x_studio_gestion_magasin: 'Gestion magasin' };

function repriseLire_() {
  var saisies = chercher_(ODOO.saisies, []), lignes = chercher_(ODOO.saisiesLignes, []);
  var mois = chercher_(ODOO.moisOdoo, []), moisLignes = chercher_(ODOO.moisOdooLignes, []);
  return { saisies: saisies, lignes: lignes, mois: mois, moisLignes: moisLignes };
}
function repriseApercu_() {
  var d = repriseLire_(), locaux = salariesParId_();
  var inconnus = {};
  d.lignes.concat(d.moisLignes).forEach(function (l) { var id = String(m2oId_(l.x_studio_salarie)); if (id && !locaux[id]) inconnus[id] = m2oNom_(l.x_studio_salarie); });
  return { fiches: d.saisies.length, lignes: d.lignes.length, mois: d.mois.map(function (m) { return m.x_name; }),
    deja: table_('Evenements').filter(function (e) { return /^ODOO/.test(e.id); }).length,
    inconnus: Object.keys(inconnus).map(function (k) { return inconnus[k]; }) };
}
/** Reprise idempotente : les fiches reprises portent l'id « ODOO<id> », relancer ne crée pas de doublon. */
function repriseConfirmer_(q) {
  var d = repriseLire_(), locaux = salariesParId_(), types = table_('Types');
  if (Object.keys(locaux).length === 0) throw new Error('Importez d\'abord les salariés depuis Odoo');
  function typePour(groupe) {
    var t = types.filter(function (x) { return (x.groupe || x.nom) === groupe; })[0];
    if (!t) throw new Error('Aucun type pour le groupe « ' + groupe + ' » : créez-le dans Paramètres');
    return t;
  }
  var evts = table_('Evenements').filter(function (e) { return !/^ODOO/.test(e.id); });
  var lignes = table_('Lignes').filter(function (l) { return !/^ODOO/.test(l.evenement_id); });
  var parFiche = {};
  d.lignes.forEach(function (l) { (parFiche[m2oId_(l.x_saisie_des_primes_id)] = parFiche[m2oId_(l.x_saisie_des_primes_id)] || []).push(l); });
  d.saisies.forEach(function (s) {
    var g = REPRISE_TYPES[s.x_studio_type]; if (!g || !s.x_studio_date) return;
    var t = typePour(g), id = 'ODOO' + s.id, ls = (parFiche[s.id] || []).filter(function (l) { return locaux[String(m2oId_(l.x_studio_salarie))]; });
    if (!ls.length) return;
    evts.push({ id: id, date: String(s.x_studio_date).slice(0, 10), type_id: t.id, detail: s.x_name || g, jours_defaut: '0', justificatif: '', auteur: 'Reprise Odoo', cree_le: new Date().toISOString(), maj_le: '' });
    ls.forEach(function (l) { lignes.push({ id: 'ODOOL' + l.id, evenement_id: id, salarie_id: String(m2oId_(l.x_studio_salarie)), jours: String(r2(num(l.x_studio_jours))), remarque: l.x_studio_remarque || '' }); });
  });
  ecrire_('Evenements', evts); ecrire_('Lignes', lignes);
  var evalTypes = {}; Object.keys(REPRISE_EVALS).forEach(function (k) { evalTypes[k] = typePour(REPRISE_EVALS[k]); });
  var moisTab = table_('Mois'), lm = table_('LignesMois'), parMois = {};
  d.moisLignes.forEach(function (l) { (parMois[m2oId_(l.x_primes_du_mois_id)] = parMois[m2oId_(l.x_primes_du_mois_id)] || []).push(l); });
  var repris = [];
  d.mois.forEach(function (m) {
    if (!m.x_studio_premier_jour_du_mois) return;
    var mois = String(m.x_studio_premier_jour_du_mois).slice(0, 7);
    if (moisTab.some(function (x) { return x.mois === mois; })) return; // un mois déjà créé dans l'appli n'est pas écrasé
    moisTab.push({ mois: mois, statut: 'Brouillon' });
    (parMois[m.id] || []).forEach(function (l) {
      var sid = String(m2oId_(l.x_studio_salarie)); if (!locaux[sid]) return;
      var ev = {}; Object.keys(REPRISE_EVALS).forEach(function (k) { if (num(l[k])) ev[evalTypes[k].id] = r2(num(l[k])); });
      var com = r3(num(l.x_studio_commission_odoo));
      lm.push({ mois: mois, salarie_id: sid, auto: '{}', evals: JSON.stringify(ev), ajust_jours: String(r2(num(l.x_studio_ajustement_jours))),
        conges: String(r2(num(l.x_studio_conges_consommes))), commission: String(com),
        montant_adj: String(r3(num(l.x_studio_prime_brute_retenue) - com)), remarque: l.x_studio_remarque || '' });
    });
    repris.push({ mois: mois, valide: m.x_studio_selection_field_1qs_1k8c80735 === 'status2' });
  });
  ecrire_('Mois', moisTab); ecrire_('LignesMois', lm);
  repris.forEach(function (r) {
    moisCalculer_({ mois: r.mois, profil: q.profil, silencieux: true });
    if (r.valide) ecrire_('Mois', table_('Mois').map(function (m) { if (m.mois === r.mois) { m.statut = 'Validé'; m.valide_le = new Date().toISOString(); m.valide_par = 'Reprise Odoo'; } return m; }));
  });
  journal_(q.profil, 'Reprise Odoo', evts.filter(function (e) { return /^ODOO/.test(e.id); }).length + ' fiche(s), ' + repris.length + ' mois');
  return { fiches: evts.filter(function (e) { return /^ODOO/.test(e.id); }).length, mois: repris.map(function (r) { return libelleMois(r.mois); }) };
}
