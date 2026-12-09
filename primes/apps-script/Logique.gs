/**
 * EJEM Primes – règles de calcul pures (sans Google), testées par tests/logique.test.js.
 * Jours à 2 décimales, montants en TND à 3 décimales.
 */

/** Lit un nombre saisi : « 0,5 », « 0.5 », « −0,25 » (signe moins typographique), « 1 000,500 ». Vide = 0. */
function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(',', '.');
  var n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

/** Comme num(), mais renvoie NaN si la saisie n'est pas un nombre (pour refuser « abc »). */
function numStrict(v) {
  if (v === null || v === undefined || String(v).trim() === '') return 0;
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}

function r2(x) { return Math.round((x + 1e-9 * Math.sign(x)) * 100) / 100; }
function r3(x) { return Math.round((x + 1e-9 * Math.sign(x)) * 1000) / 1000; }
function moisDe(date) { return String(date).slice(0, 7); }
function moisSuivant(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7) + 1; if (n > 12) { n = 1; a++; } return a + '-' + (n < 10 ? '0' : '') + n; }
function moisPrecedent(m) { var a = +m.slice(0, 4), n = +m.slice(5, 7) - 1; if (n < 1) { n = 12; a--; } return a + '-' + (n < 10 ? '0' : '') + n; }
var NOMS_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
function libelleMois(m) { return NOMS_MOIS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
/** Formats français : 2 décimales pour les jours, 3 pour les TND, signe moins typographique. */
function fj(x) { return fmtNombre(r2(num(x)), 2); }
function ft(x) { return fmtNombre(r3(num(x)), 3); }
function fmtNombre(x, d) {
  var neg = x < 0, s = Math.abs(x).toFixed(d), p = s.split('.');
  p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (neg ? '−' : '') + p[0] + (d ? ',' + p[1] : '');
}
function dateFr(iso) { iso = String(iso || ''); return iso.length >= 10 ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : iso; }

/**
 * Contrôle des jours d'une ligne selon son type. Renvoie un message d'erreur, ou '' si c'est bon.
 * Malus : négatif obligatoire. Autres : positif ou nul. Bornes min / max et pas : seulement s'ils sont définis.
 */
function controlerJours(type, valeur, nom) {
  var v = numStrict(valeur), qui = nom ? ' (' + nom + ')' : '';
  if (isNaN(v)) return type.nom + qui + ' : « ' + valeur + ' » n\'est pas un nombre';
  if (type.categorie === 'Malus') { if (!(v < 0)) return 'Malus' + qui + ' : les jours doivent être négatifs (ex. −0,25)'; }
  else if (v < 0) return type.nom + qui + ' : les jours ne peuvent pas être négatifs';
  var mn = String(type.min).trim() === '' ? null : num(type.min), mx = String(type.max).trim() === '' ? null : num(type.max);
  if (type.categorie === 'Évaluation' && v === 0) return '';
  if (mn !== null && v < mn - 1e-9) return type.nom + qui + ' : minimum ' + fj(mn) + ' j';
  if (mx !== null && v > mx + 1e-9) return type.nom + qui + ' : maximum ' + fj(mx) + ' j';
  var pas = String(type.pas).trim() === '' ? 0 : num(type.pas);
  if (pas > 0) { var q = v / pas; if (Math.abs(q - Math.round(q)) > 1e-6) return type.nom + qui + ' : par pas de ' + fj(pas) + ' j'; }
  return '';
}

/**
 * Totaux d'une ligne du mois.
 * auto  : { groupe: jours } venant du journal (le groupe des malus est « Malus »)
 * evals : { idType: jours } saisis dans le mois
 * Total jours de prime = tout sauf malus + évaluations + ajustement ; net = total + malus (négatif).
 * Prime brute = commission (indicative, Direction) + ou − le montant fixé par Fares.
 */
function totauxLigne(l, groupesMalus) {
  var auto = l.auto || {}, evals = l.evals || {}, prime = 0, malus = 0;
  Object.keys(auto).forEach(function (g) { if ((groupesMalus || ['Malus']).indexOf(g) >= 0) malus += num(auto[g]); else prime += num(auto[g]); });
  Object.keys(evals).forEach(function (k) { prime += num(evals[k]); });
  prime += num(l.ajust_jours);
  return {
    jours_prime: r2(prime), malus: r2(malus), net: r2(prime + malus),
    prime_brute: r3(num(l.commission) + num(l.montant_adj))
  };
}

/**
 * Calcule les colonnes automatiques du mois à partir du journal.
 * evenements : [{ date, type_id, lignes: [{ salarie_id, jours }] }] ; types : { id: { groupe, categorie } }
 * Renvoie { salarie_id: { groupe: jours } } pour le mois demandé.
 */
function autoDuMois(evenements, types, mois) {
  var r = {};
  evenements.forEach(function (e) {
    if (moisDe(e.date) !== mois) return;
    var t = types[e.type_id];
    if (!t || t.categorie === 'Évaluation') return;
    var g = t.groupe || t.nom;
    (e.lignes || []).forEach(function (l) {
      var s = String(l.salarie_id);
      r[s] = r[s] || {};
      r[s][g] = r2((r[s][g] || 0) + num(l.jours));
    });
  });
  return r;
}

/**
 * Salariés du mois : actifs non exclus, plus ceux qui ont un événement dans le mois (même partis depuis), moins les exclus.
 */
function salariesDuMois(salaries, auto) {
  var ids = {};
  salaries.forEach(function (s) { if (String(s.actif) === 'oui' && String(s.exclu) !== 'oui') ids[String(s.id)] = true; });
  Object.keys(auto).forEach(function (id) { var s = salaries.filter(function (x) { return String(x.id) === id; })[0]; if (!s || String(s.exclu) !== 'oui') ids[id] = true; });
  return Object.keys(ids);
}

/* ---------- Prêts (sans intérêts) ---------- */

/** Total remboursé d'un prêt : seuls les remboursements appliqués d'un mois validé comptent. */
function rembourse(pret, remboursements) {
  return r3(remboursements.filter(function (r) { return String(r.pret_id) === String(pret.id) && String(r.valide) === 'oui'; })
    .reduce(function (a, r) { return a + num(r.montant); }, 0));
}
function resteDu(pret, remboursements) { return r3(num(pret.montant) - rembourse(pret, remboursements)); }

/**
 * Remboursement d'un prêt pour un mois : celui saisi par Fares s'il existe, sinon la proposition (non appliquée).
 * Proposition = mensualité, plafonnée au reste dû avant ce mois ; 0 avant la première mensualité.
 */
function remboursementDuMois(pret, mois, remboursements) {
  var saisi = remboursements.filter(function (r) { return String(r.pret_id) === String(pret.id) && r.mois === mois; })[0];
  var avant = r3(num(pret.montant) - remboursements.filter(function (r) {
    return String(r.pret_id) === String(pret.id) && String(r.valide) === 'oui' && r.mois < mois;
  }).reduce(function (a, r) { return a + num(r.montant); }, 0));
  var propose = mois < pret.debut || avant <= 0 ? 0 : r3(Math.min(num(pret.mensualite), avant));
  if (saisi) return { pret_id: pret.id, mois: mois, propose: propose, montant: r3(num(saisi.montant)), applique: String(saisi.applique) === 'oui', valide: String(saisi.valide) === 'oui', reste_avant: avant };
  return { pret_id: pret.id, mois: mois, propose: propose, montant: propose, applique: false, valide: false, reste_avant: avant };
}

/** Contrôle d'un remboursement saisi : ni négatif, ni plus que le reste dû avant le mois. */
function controlerRemboursement(montant, resteAvant) {
  var v = numStrict(montant);
  if (isNaN(v)) return 'Remboursement : « ' + montant + ' » n\'est pas un nombre';
  if (v < 0) return 'Remboursement : le montant ne peut pas être négatif';
  if (v > resteAvant + 1e-6) return 'Remboursement : ' + ft(v) + ' TND dépasse le reste dû (' + ft(resteAvant) + ' TND)';
  return '';
}
