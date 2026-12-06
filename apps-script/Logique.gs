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
function controles(p, v, prec, aujourdhui) {
  var a = [];
  if (p.date > aujourdhui) a.push('Date du ticket dans le futur');
  else if (jours(p.date, aujourdhui) > 7) a.push('Ticket de plus de 7 jours');
  if (p.type !== 'Carburant') return a;

  var montantCalc = p.litres * p.prix;
  if (p.prix > 0 && Math.abs(montantCalc - p.montant) > Math.max(0.5, p.montant * 0.01))
    a.push('Montant incohérent : ' + p.litres + ' L × ' + p.prix + ' = ' + montantCalc.toFixed(3) + ' DT');
  if (v.reservoir && p.litres > v.reservoir * 1.05)
    a.push('Litres supérieurs au réservoir (' + v.reservoir + ' L)');
  if (p.carte && v.carte && String(v.carte).slice(-4) !== String(p.carte).slice(-4))
    a.push('Carte …' + String(p.carte).slice(-4) + ' différente de celle du véhicule (…' + String(v.carte).slice(-4) + ')');

  var dernier = prec ? +prec.compteur : +v.compteur;
  var d = p.compteur - dernier;
  if (!(d > 0)) { a.push('Compteur (' + p.compteur + ') pas supérieur au précédent (' + dernier + ')'); return a; }
  if (!prec) return a; // premier plein : pas de conso calculable
  var conso = v.unite === 'h' ? p.litres / d : p.litres / d * 100;
  var unite = v.unite === 'h' ? ' L/h' : ' L/100 km';
  if (v.objectif && conso > v.objectif * 1.3) a.push('Consommation anormale : ' + conso.toFixed(1) + unite + ' (objectif ' + v.objectif + ')');
  if (v.objectif && conso < v.objectif * 0.5) a.push('Consommation très basse : ' + conso.toFixed(1) + unite + ' (plein précédent incomplet ?)');
  return a;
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

if (typeof module !== 'undefined') module.exports = { moisDe: moisDe, moisVerrouille: moisVerrouille, jours: jours, ageVehicule: ageVehicule, etatVidange: etatVidange, controles: controles, score: score, etatDocument: etatDocument, rechargeProposee: rechargeProposee };
