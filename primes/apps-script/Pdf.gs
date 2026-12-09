/**
 * EJEM Primes – rapports PDF (tous les rapports sont en PDF, avec le logo officiel EJEM).
 * Réservés à la Direction. Le récap comptable et la fiche salarié ne montrent JAMAIS la commission.
 */

function pdf_(q) {
  var r = {
    journal: pdfJournal_, recap: pdfRecap_, fiches: pdfFiches_, croisee: pdfCroisee_,
    historique: pdfHistorique_, prets: pdfPrets_, echeancier: pdfEcheancier_
  }[q.rapport];
  if (!r) throw new Error('Rapport inconnu');
  var d = r(q), html = gabarit_(d.titre, d.sous, d.corps);
  var blob = Utilities.newBlob(html, 'text/html', 'rapport.html').getAs('application/pdf');
  var nom = ('EJEM Primes - ' + d.titre + (d.fichier ? ' - ' + d.fichier : '')).replace(/[\\/:*?"<>|]+/g, '-');
  // Nom de fichier sans accents ni tirets typographiques : certains navigateurs refusent sinon le nom proposé.
  nom = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—·]/g, '-').replace(/[^\x20-\x7e]/g, '').replace(/ {2,}/g, ' ') + '.pdf';
  return { nom: nom, base64: Utilities.base64Encode(blob.getBytes()) };
}

function gabarit_(titre, sous, corps) {
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#1d1d1f;margin:0}' +
    '.ent{width:100%;border-bottom:2px solid #714B67;margin-bottom:12px}.ent td{vertical-align:middle;border:none;padding:0 0 8px 0}' +
    'h1{font-size:16pt;margin:0}h2{font-size:12pt;margin:14px 0 6px 0;color:#714B67}.sous{color:#555;font-size:9.5pt;margin-top:3px}' +
    'table.t{width:100%;border-collapse:collapse;margin-bottom:8px}table.t th{background:#f3eef2;text-align:left;font-size:9pt;padding:5px 6px;border-bottom:1px solid #bbb}' +
    'table.t td{padding:4px 6px;border-bottom:1px solid #e3e3e8}table.t td.n,table.t th.n{text-align:right}tr.tot td{font-weight:bold;border-top:1.5px solid #333;border-bottom:none}' +
    '.saut{page-break-after:always}.note{color:#555;font-size:8.5pt;margin-top:10px}.neg{color:#a1261e}' +
    '</style></head><body>' + entete_(titre, sous) + corps +
    '<p class="note">Imprimé le ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy à HH:mm') + ' · EJEM Primes</p></body></html>';
}
function entete_(titre, sous) {
  return '<table class="ent"><tr><td style="width:70px"><img src="data:image/png;base64,' + LOGO_PNG_B64 + '" style="height:56px"></td>' +
    '<td><h1>' + esc_(titre) + '</h1><div class="sous">' + esc_(sous) + '</div></td></tr></table>';
}
/** Tableau : colonnes [libellé, 'n' si nombre], lignes de cellules déjà formatées (texte échappé ici). */
function tab_(cols, lignes, total) {
  var h = '<table class="t"><tr>' + cols.map(function (c) { return '<th' + (c[1] ? ' class="n"' : '') + '>' + esc_(c[0]) + '</th>'; }).join('') + '</tr>';
  lignes.forEach(function (l) { h += '<tr>' + l.map(function (v, i) { return '<td' + (cols[i][1] ? ' class="n"' : '') + '>' + esc_(v) + '</td>'; }).join('') + '</tr>'; });
  if (total) h += '<tr class="tot">' + total.map(function (v, i) { return '<td' + (cols[i][1] ? ' class="n"' : '') + '>' + esc_(v) + '</td>'; }).join('') + '</tr>';
  return h + '</table>';
}
function nomSalarie_(id) { return (salariesParId_()[String(id)] || {}).nom || '?'; }

/* Journal des primes et des malus : tout le mois, ou un salarié sur le mois. */
function pdfJournal_(q) {
  var mois = exigerMois_(q.mois), types = typesParId_(), sal = salariesParId_(), corps = '';
  var evts = evenementsAvecLignes_().filter(function (e) { return moisDe(e.date) === mois; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
  if (q.salarie_id) {
    var lignes = [], tot = 0;
    evts.forEach(function (e) { e.lignes.forEach(function (l) { if (l.salarie_id === String(q.salarie_id)) { tot += num(l.jours); lignes.push([dateFr(e.date), (types[e.type_id] || {}).nom, e.detail, fj(l.jours), l.remarque]); } }); });
    corps = tab_([['Date'], ['Type'], ['Détail'], ['Jours', 'n'], ['Remarque']], lignes, ['Total', '', '', fj(tot), '']);
    return { titre: 'Primes et malus de ' + nomSalarie_(q.salarie_id), sous: libelleMois(mois), corps: corps, fichier: libelleMois(mois) };
  }
  evts.forEach(function (e) {
    corps += '<h2>' + esc_(dateFr(e.date) + ' · ' + ((types[e.type_id] || {}).nom || '?') + ' · ' + e.detail) + '</h2>';
    corps += tab_([['Salarié'], ['Jours', 'n'], ['Remarque']], e.lignes.map(function (l) { return [(sal[l.salarie_id] || {}).nom, fj(l.jours), l.remarque]; }),
      ['Total', fj(e.lignes.reduce(function (a, l) { return a + num(l.jours); }, 0)), '']);
  });
  if (!evts.length) corps = '<p>Aucune prime ni malus ce mois-ci.</p>';
  return { titre: 'Journal des primes et des malus', sous: libelleMois(mois) + ' · ' + evts.length + ' fiche(s)', corps: corps, fichier: libelleMois(mois) };
}

/* Récap comptable : jours de prime, malus, net, congés, prime brute, remboursement. Pas de commission. */
function pdfRecap_(q) {
  var m = moisOuvrir_({ mois: q.mois, profil: 'Direction' });
  if (!m.existe) throw new Error('Ce mois n\'existe pas encore');
  var lignes = m.lignes.map(function (l) { return [l.nom, fj(l.jours_prime), fj(l.malus), fj(l.net), fj(l.conges), ft(l.prime_brute), ft(l.remb_total), l.remarque]; });
  var s = function (k) { return m.lignes.reduce(function (a, l) { return a + num(l[k]); }, 0); };
  var corps = tab_([['Salarié'], ['Jours de prime', 'n'], ['Malus', 'n'], ['Net jours', 'n'], ['Congés', 'n'], ['Prime brute TND', 'n'], ['Remb. prêt TND', 'n'], ['Remarque']],
    lignes, ['Total', fj(s('jours_prime')), fj(s('malus')), fj(s('net')), fj(s('conges')), ft(s('prime_brute')), ft(s('remb_total')), '']);
  corps += '<p class="note">Net jours = jours de prime − malus. Remboursement de prêt à retenir sur la paie du mois. Salariés triés par ancienneté.</p>';
  return { titre: 'Récap primes – comptable', sous: m.libelle + ' · ' + m.statut, corps: corps, fichier: m.libelle };
}

/* Fiche salarié du mois : détail, évaluations, récap ; lignes à 0 masquées sauf le net ; pas de commission. */
function pdfFiches_(q) {
  var m = moisOuvrir_({ mois: q.mois, profil: 'Direction' });
  if (!m.existe) throw new Error('Ce mois n\'existe pas encore');
  var ids = (q.salarie_ids || []).map(String), lignes = m.lignes.filter(function (l) { return !ids.length || ids.indexOf(l.salarie_id) >= 0; });
  if (!lignes.length) throw new Error('Aucun salarié choisi');
  var sal = salariesParId_(), types = typesParId_(), evts = evenementsAvecLignes_().filter(function (e) { return moisDe(e.date) === m.mois; });
  var soldes = odooSoldes_(lignes.map(function (l) { return l.salarie_id; })), prets = table_('Prets'), rbs = table_('Remboursements');
  var corps = lignes.map(function (l, i) {
    var s = sal[l.salarie_id] || {}, h = '';
    h += '<p><b>' + esc_(s.nom) + '</b>' + (s.date_embauche ? ' · embauché(e) le ' + esc_(dateFr(s.date_embauche)) : '') + '</p>';
    var det = [];
    evts.forEach(function (e) { e.lignes.forEach(function (x) { if (x.salarie_id === l.salarie_id && num(x.jours)) det.push([dateFr(e.date), (types[e.type_id] || {}).nom, e.detail, fj(x.jours), x.remarque]); }); });
    h += '<h2>1. Primes et malus du mois</h2>' + (det.length ? tab_([['Date'], ['Type'], ['Détail'], ['Jours', 'n'], ['Remarque']], det) : '<p>Aucun événement ce mois-ci.</p>');
    var ev = m.evaluations.filter(function (t) { return num(l.evals[t.id]); }).map(function (t) { return [t.nom, fj(l.evals[t.id])]; });
    if (num(l.ajust_jours)) ev.push(['Ajustement Direction', fj(l.ajust_jours)]);
    if (ev.length) h += '<h2>2. Évaluations du mois</h2>' + tab_([['Évaluation'], ['Jours', 'n']], ev);
    var rec = [['Jours de prime', fj(l.jours_prime)]];
    if (num(l.malus)) rec.push(['Malus', fj(l.malus)]);
    rec.push(['Net jours de prime', fj(l.net)]);
    if (num(l.conges)) rec.push(['Congés pris dans le mois', fj(l.conges)]);
    var solde = soldes[l.salarie_id];
    if (solde !== undefined && solde !== null && String(solde) !== '' && num(solde)) rec.push(['Solde de congés (au jour d\'impression)', String(solde).replace('.', ',')]);
    if (num(l.prime_brute)) rec.push(['Prime brute (TND)', ft(l.prime_brute)]);
    if (num(l.remb_total)) {
      rec.push(['Remboursement de prêt du mois (TND)', ft(l.remb_total)]);
      var reste = prets.filter(function (p) { return p.salarie_id === l.salarie_id; }).reduce(function (a, p) { return a + remboursementDuMois(p, m.mois, rbs).reste_avant; }, 0) - l.remb_total;
      rec.push(['Reste dû après ce mois (TND)', ft(Math.max(reste, 0))]);
    }
    if (String(l.remarque || '').trim()) rec.push(['Remarque', l.remarque]);
    h += '<h2>Récapitulatif</h2>' + tab_([['Rubrique'], ['Valeur', 'n']], rec);
    return '<div' + (i < lignes.length - 1 ? ' class="saut"' : '') + '>' + h + '</div>';
  }).join('');
  return { titre: lignes.length === 1 ? 'Fiche de primes – ' + (sal[lignes[0].salarie_id] || {}).nom : 'Fiches de primes salariés', sous: m.libelle, corps: corps,
    fichier: m.libelle };
}

function pdfCroisee_(q) {
  var c = croisee_({ mois: q.mois });
  if (!c.existe) throw new Error('Ce mois n\'existe pas encore');
  var cols = [['Type']].concat(c.salaries.map(function (n) { return [n, 'n']; }));
  var corps = tab_(cols, c.lignes.map(function (l) { return [l.nom].concat(l.valeurs.map(fj)); }), ['Net jours'].concat(c.net.map(fj)));
  return { titre: 'Vue croisée', sous: c.libelle + ' · jours de prime par salarié', corps: corps, fichier: c.libelle };
}

function pdfHistorique_(q) {
  var h = historique_({ du: q.du, au: q.au, salarie_id: q.salarie_id, profil: 'Direction' }), corps = '';
  var periode = libelleMois(h.du) + ' – ' + libelleMois(h.au);
  if (q.salarie_id) {
    corps += tab_([['Mois'], ['Jours de prime', 'n'], ['Malus', 'n'], ['Net', 'n'], ['Congés', 'n'], ['Prime brute TND', 'n'], ['Remb. prêt TND', 'n']],
      h.detail.map(function (d) { return [d.libelle, fj(d.jours_prime), fj(d.malus), fj(d.net), fj(d.conges), ft(d.prime_brute), ft(d.remb)]; }),
      h.lignes[0] ? ['Total', fj(h.lignes[0].jours_prime), fj(h.lignes[0].malus), fj(h.lignes[0].net), fj(h.lignes[0].conges), ft(h.lignes[0].prime_brute), ft(h.lignes[0].remb)] : null);
    if (h.evenements.length) corps += '<h2>Détail des primes et malus</h2>' + tab_([['Date'], ['Type'], ['Détail'], ['Jours', 'n'], ['Remarque']],
      h.evenements.map(function (e) { return [dateFr(e.date), e.type, e.detail, fj(e.jours), e.remarque]; }));
    return { titre: 'Historique – ' + nomSalarie_(q.salarie_id), sous: periode, corps: corps, fichier: periode };
  }
  var s = function (k) { return h.lignes.reduce(function (a, l) { return a + num(l[k]); }, 0); };
  corps = tab_([['Salarié'], ['Jours de prime', 'n'], ['Malus', 'n'], ['Net', 'n'], ['Congés', 'n'], ['Prime brute TND', 'n'], ['Remb. prêt TND', 'n']],
    h.lignes.map(function (l) { return [l.nom, fj(l.jours_prime), fj(l.malus), fj(l.net), fj(l.conges), ft(l.prime_brute), ft(l.remb)]; }),
    ['Total', fj(s('jours_prime')), fj(s('malus')), fj(s('net')), fj(s('conges')), ft(s('prime_brute')), ft(s('remb'))]);
  return { titre: 'Historique de l\'équipe', sous: periode + ' · ' + h.mois.length + ' mois', corps: corps, fichier: periode };
}

function pdfPrets_() {
  var p = pretsLister_();
  var corps = tab_([['Salarié'], ['Date'], ['Montant prêté', 'n'], ['Mensualité', 'n'], ['Remboursé', 'n'], ['Reste dû', 'n'], ['Statut']],
    p.prets.map(function (x) { return [x.nom, dateFr(x.date), ft(x.montant), ft(x.mensualite), ft(x.rembourse), ft(x.reste), x.statut]; }),
    ['Total', '', ft(p.totaux.montant), '', ft(p.totaux.rembourse), ft(p.totaux.reste), '']);
  corps += '<p class="note">Prêts sans intérêts. Montants en TND. Seuls les remboursements des mois validés sont comptés.</p>';
  return { titre: 'État des prêts aux salariés', sous: 'Au ' + dateFr(aujourdhui_()), corps: corps, fichier: dateFr(aujourdhui_()).replace(/\//g, '-') };
}

/* Échéancier : tous les prêts d'un salarié (ou un seul prêt). */
function pdfEcheancier_(q) {
  var prets = table_('Prets').filter(function (p) { return q.pret_id ? p.id === q.pret_id : p.salarie_id === String(q.salarie_id); });
  if (!prets.length) throw new Error('Aucun prêt pour ce salarié');
  var corps = prets.map(function (p) {
    var e = echeancier_({ id: p.id });
    return '<h2>Prêt du ' + esc_(dateFr(p.date)) + ' : ' + esc_(ft(p.montant)) + ' TND · mensualité ' + esc_(ft(p.mensualite)) + ' TND</h2>' +
      tab_([['Mois'], ['Proposé', 'n'], ['Retenu', 'n'], ['État'], ['Reste dû après', 'n']], e.lignes.map(function (l) { return [l.libelle, ft(l.propose), ft(l.retenu), l.etat, ft(l.reste)]; }));
  }).join('');
  var nom = nomSalarie_(prets[0].salarie_id);
  return { titre: 'Échéancier de prêt – ' + nom, sous: 'Sans intérêts · montants en TND', corps: corps, fichier: nom };
}
