/**
 * EJEM Carburant – règles de calcul (sans accès Google : testées par tests/logique.test.js).
 * Toutes les dates sont des chaînes 'AAAA-MM-JJ' à l'heure de Tunis.
 */

/** Mois 'AAAA-MM' d'une date 'AAAA-MM-JJ'. */
function moisDe(date) { return String(date).slice(0, 7); }

/** Un mois est verrouillé à partir du 2 du mois suivant, ou plus tôt s'il a été clôturé. */
function moisVerrouille(mois, aujourdhui, moisClos) {
  if ((moisClos || []).indexOf(mois) >= 0) return true;
  var a = +mois.slice(0, 4), m = +mois.slice(5, 7);
  var suivant = m === 12 ? (a + 1) + '-01' : a + '-' + ('0' + (m + 1)).slice(-2);
  return aujourdhui >= suivant + '-02';
}

/** Écart en jours entre deux dates 'AAAA-MM-JJ' (b − a). */
function jours(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

/** Âge du véhicule en années, depuis l'année du modèle. */
function ageVehicule(anneeModele, aujourdhui) { return +aujourdhui.slice(0, 4) - (+anneeModele); }

/** État de la vidange : reste avant la prochaine, et couleur (ok / warn / bad). */
function etatVidange(v) {
  var prochaine = (+v.vid_compteur) + (+v.vid_intervalle);
  var reste = prochaine - (+v.compteur);
  var seuil = v.unite === 'h' ? 25 : 1000;
  return { prochaine: prochaine, reste: reste, etat: reste < 0 ? 'bad' : reste <= seuil ? 'warn' : 'ok' };
}

/**
 * Contrôles d'un plein. Renvoie la liste des alertes ; vide = validé sans approbation.
 * p : plein envoyé ; v : véhicule ; prec : dernier plein carburant validé du véhicule (ou null) ; aujourdhui.
 * Une correction manuelle du chauffeur n'est pas une alerte (elle est seulement tracée).
 */
function controles(p, v, precs, aujourdhui) {
  var a = [];
  // precs : pleins carburant valides envoyés avant celui-ci (un seul objet accepté pour les anciens appels).
  precs = !precs ? [] : Array.isArray(precs) ? precs.slice() : [precs];
  precs.sort(function (x, y) { return (+y.compteur) - (+x.compteur); });
  if (p.date > aujourdhui) a.push('Date du ticket dans le futur');
  else if (jours(p.date, aujourdhui) > 7) a.push('Ticket de plus de 7 jours');
  if (p.type !== 'Carburant') {
    if (p.montant > PLAGES.achatAlerte) a.push('Montant élevé : ' + p.montant + ' DT');
    return a;
  }

  var montantCalc = p.litres * p.prix;
  if (p.prix > 0 && Math.abs(montantCalc - p.montant) > Math.max(0.5, p.montant * 0.01))
    a.push('Montant incohérent : ' + p.litres + ' L × ' + p.prix + ' = ' + montantCalc.toFixed(3) + ' DT');
  if (v.reservoir && p.litres > v.reservoir * 1.05)
    a.push('Litres supérieurs au réservoir (' + v.reservoir + ' L)');
  // Le ticket n'imprime pas le n° de carte : la carte se contrôle par l'enchaînement des soldes.
  // Solde attendu = dernier solde lu − montants des pleins depuis. Plus haut = recharge (normal) ; plus bas = argent sorti sans ticket.
  if (p.solde_lu !== '' && p.solde_lu != null) {
    var depuis = 0;
    for (var k = 0; k < precs.length; k++) {
      if (+precs[k].compteur >= +p.compteur) continue;
      if (precs[k].solde_lu !== '' && precs[k].solde_lu != null) {
        var manque = (+precs[k].solde_lu - depuis - p.montant) - (+p.solde_lu);
        if (manque > 1) a.push('Solde carte plus bas que prévu de ' + manque.toFixed(3) + ' DT : plein non déclaré ou carte utilisée ailleurs');
        break;
      }
      depuis += +precs[k].montant || 0;
    }
  }

  var dernier = precs.length ? +precs[0].compteur : +v.compteur;
  var d = p.compteur - dernier;
  if (!(d > 0)) { a.push('Compteur (' + p.compteur + ') pas supérieur au précédent (' + dernier + ')'); return a; }
  var conso = consoGlissante(p, precs, v.unite);
  if (conso == null) return a; // premier plein : pas de conso calculable
  var unite = v.unite === 'h' ? ' L/h' : ' L/100 km';
  if (v.objectif && conso > v.objectif * 1.3) a.push('Consommation anormale : ' + conso.toFixed(1) + unite + ' (objectif ' + v.objectif + ')');
  if (v.objectif && conso < v.objectif * 0.5) a.push('Consommation très basse : ' + conso.toFixed(1) + unite + ' (plein précédent incomplet ?)');
  return a;
}

/**
 * Conso sur au moins 500 km (20 h pour le chariot) : on remonte les pleins précédents jusqu'à couvrir cette distance,
 * en additionnant les litres mis entre-temps. Un petit plein suivi d'un plein complet ne crée plus de fausse alerte.
 * Sans assez d'historique, on prend le plus long écart disponible. precs triés du compteur le plus haut au plus bas.
 */
function consoGlissante(p, precs, unite) {
  var min = unite === 'h' ? 20 : 500, L = +p.litres, res = null;
  for (var i = 0; i < precs.length; i++) {
    var dist = p.compteur - (+precs[i].compteur);
    if (dist > 0) res = unite === 'h' ? L / dist : L / dist * 100;
    if (dist >= min) break;
    L += +precs[i].litres || 0;
  }
  return res;
}

/**
 * Conso d'une période (un ou plusieurs mois) : du plein de référence R au dernier plein E de la période,
 * litres = tout ce qui a été mis après R jusqu'à E. R = dernier plein avant la période, reculé tant que E − R < 1 500 km (20 h),
 * sans franchir un trou de plus de 45 jours : les pleins partiels (carte vide) ne faussent plus le mois. Null si pas de plein dans la période,
 * pas de référence, ou trou de saisie de plus de 45 jours entre R et le premier plein de la période.
 * carb : pleins carburant valides { mois, date, compteur, litres } (n'importe quel ordre).
 */
function consoPeriode(carb, mois, unite) {
  var c = carb.filter(function (r) { return +r.compteur > 0; }).sort(function (a, b) { return (+a.compteur) - (+b.compteur); });
  var dans = c.filter(function (r) { return mois.indexOf(r.mois) >= 0; });
  if (!dans.length) return null;
  var E = dans[dans.length - 1], P = dans[0], min = unite === 'h' ? 20 : 1500;
  var avant = c.filter(function (r) { return +r.compteur < +P.compteur; }), i = avant.length - 1;
  if (i < 0 || jours(String(avant[i].date).slice(0, 10), String(P.date).slice(0, 10)) > 45) return null;
  while (i > 0 && (+E.compteur) - (+avant[i].compteur) < min && jours(String(avant[i - 1].date).slice(0, 10), String(avant[i].date).slice(0, 10)) <= 45) i--;
  var R = avant[i], dist = (+E.compteur) - (+R.compteur);
  var litres = c.filter(function (r) { return +r.compteur > +R.compteur && +r.compteur <= +E.compteur; })
    .reduce(function (t, r) { return t + (+r.litres || 0); }, 0);
  return dist > 0 ? Math.round(litres / dist * (unite === 'h' ? 10 : 1000)) / 10 : null;
}

/** Plages de vraisemblance (bloquantes) : une saisie hors plage est refusée avant l'envoi. */
var PLAGES = { prix: [1.5, 3.5], solde: [0, 5000], achat: [1, 5000], vidangeMin: 20, achatAlerte: 1500, km: 2000, h: 100 };

/**
 * Chiffres impossibles d'une opération. Renvoie [{ champ, texte, propose }] ; propose = la valeur corrigée probable
 * (virgule oubliée : divisé par 10, 100 ou 1000) quand elle tombe dans la plage.
 * v : { reservoir, unite } ; bornes : { compteurMin, compteurMax } (null si inconnues).
 * prixConnus : prix au litre Total en vigueur (ex. [2.205, 1.985]) ; un prix dans la plage mais différent de tous est refusé.
 */
function plages(p, v, bornes, prixConnus) {
  var e = [], b = bornes || {};
  function nb(x) { return String(Math.round(x * 1000) / 1000).replace('.', ','); }
  function hors(champ, nom, val, min, max, unite) {
    if (val >= min && val <= max) return;
    var propose = null;
    // Le dinar a 3 décimales (millimes) ; les litres en ont 2 sur les tickets.
    (champ === 'litres' ? [100, 10, 1000] : [1000, 100, 10]).forEach(function (k) { if (propose == null && val / k >= min && val / k <= max) propose = Math.round(val / k * 1000) / 1000; });
    e.push({ champ: champ, propose: propose, texte: nom + ' ' + nb(val) + unite + ' impossible (de ' + nb(min) + ' à ' + nb(max) + unite + ')' +
      (propose != null ? '. Voulais-tu dire ' + nb(propose) + ' ?' : '') });
  }
  if (p.type === 'Carburant') {
    hors('prix', 'Prix au litre', p.prix, PLAGES.prix[0], PLAGES.prix[1], ' DT');
    var connus = (prixConnus || []).filter(function (x) { return x > 0; });
    if (connus.length && p.prix >= PLAGES.prix[0] && p.prix <= PLAGES.prix[1] && !connus.some(function (x) { return Math.abs(x - p.prix) < 0.0005; }))
      e.push({ champ: 'prix', propose: null, texte: 'Prix au litre ' + nb(p.prix) + ' DT inconnu chez Total (' + connus.map(nb).join(' ou ') + ' DT). Regarde bien le ticket : prix, litres et montant.' });
    hors('litres', 'Litres', p.litres, 1, v.reservoir ? v.reservoir * 1.05 : 500, ' L');
    var prix = p.prix >= PLAGES.prix[0] && p.prix <= PLAGES.prix[1] ? p.prix : PLAGES.prix[1];
    hors('montant', 'Montant', p.montant, 1, (v.reservoir ? v.reservoir : 500) * prix * 1.1, ' DT');
  } else hors('montant', 'Montant', p.montant, p.type === 'Vidange' ? PLAGES.vidangeMin : PLAGES.achat[0], PLAGES.achat[1], ' DT');
  if (p.solde_lu !== '' && p.solde_lu != null) hors('solde', 'Solde carte', +p.solde_lu, PLAGES.solde[0], PLAGES.solde[1], ' DT');
  if (!(p.compteur > 0)) e.push({ champ: 'compteur', propose: null, texte: 'Compteur manquant' });
  else if (b.compteurMin != null && p.compteur < b.compteurMin)
    e.push({ champ: 'compteur', propose: null, texte: 'Compteur ' + p.compteur + ' inférieur au dernier relevé avant cette date (' + b.compteurMin + ')' });
  else if (b.compteurMax != null && p.compteur > b.compteurMax)
    e.push({ champ: 'compteur', propose: null, texte: 'Compteur ' + p.compteur + ' trop haut : plus de ' + (v.unite === 'h' ? PLAGES.h + ' h' : PLAGES.km + ' km') + ' depuis le dernier relevé (' + (b.compteurMax - (v.unite === 'h' ? PLAGES.h : PLAGES.km)) + ')' });
  return e;
}

/**
 * Score du mois sur 100 : conso 50, régularité 25, budget 15, conformité 10 (pondération choisie par Fares).
 * conso et objectif en L/100 ; anomalies = pleins passés en « À vérifier » ; retards = pleins envoyés > 2 j après le ticket.
 */
function score(conso, objectif, anomalies, depense, budget, retards) {
  var sConso = !conso || !objectif ? 50 : conso <= objectif ? 50 : Math.max(0, 50 * (1 - (conso / objectif - 1) / 0.3));
  var sReg = Math.max(0, 25 - 8 * anomalies);
  var sBud = !budget || depense <= budget ? 15 : 15 * budget / depense;
  var sConf = Math.max(0, 10 - 5 * retards);
  return Math.round(sConso + sReg + sBud + sConf);
}

/**
 * État d'un document (visite, assurance, vignette, permis) vu par le chauffeur.
 * date : fin de validité connue ('' si aucune) ; enAttente : un envoi attend la validation de l'admin.
 * Un document validé n'est plus modifiable par le chauffeur, sauf pour le renouveler (échu ou à 30 jours ou moins).
 */
function etatDocument(date, enAttente, aujourdhui) {
  var j = date ? jours(aujourdhui, date) : null;
  var etat = enAttente ? 'avalider' : !date ? 'manquant' : j < 0 ? 'echu' : j <= 30 ? 'bientot' : 'ok';
  return { etat: etat, jours: j, modifiable: etat !== 'ok' };
}

/** Recharge proposée = solde désiré − dernier solde lu, arrondie au dinar supérieur. */
function rechargeProposee(soldeDesire, solde) { return Math.max(0, Math.ceil(soldeDesire - solde)); }

if (typeof module !== 'undefined') module.exports = { moisDe: moisDe, moisVerrouille: moisVerrouille, jours: jours, ageVehicule: ageVehicule, etatVidange: etatVidange, controles: controles, score: score, etatDocument: etatDocument, rechargeProposee: rechargeProposee, consoGlissante: consoGlissante, consoPeriode: consoPeriode, plages: plages, PLAGES: PLAGES };
