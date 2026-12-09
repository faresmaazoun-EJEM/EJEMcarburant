/**
 * EJEM Primes – lecture d'Odoo 19 (API JSON-2), en LECTURE SEULE ABSOLUE.
 * Seules les méthodes de la liste LECTURE_ODOO sont permises : aucune création, modification ni suppression n'est possible
 * depuis ce code, même si la clé API en aurait le droit.
 * Tous les modèles et champs lus sont ici, pour qu'une montée de version d'Odoo se corrige à un seul endroit.
 */

var LECTURE_ODOO = ['search_read', 'read', 'search_count', 'fields_get'];
var ODOO = {
  employes: { modele: 'hr.employee', champs: ['name', 'department_id', 'job_title', 'active', 'user_id', 'contract_date_start', 'date_start'] },
  conges: { modele: 'hr.leave', champs: ['employee_id', 'number_of_days', 'request_date_from', 'request_date_to'] },
  solde: { modele: 'hr.employee', champs: ['allocation_remaining_display'] },
  commissions: { modele: 'sale.commission.report', champs: ['user_id', 'date_from', 'date_to', 'commission'] },
  // Reprise des primes saisies dans Odoo Studio (cahier des charges §11), une seule fois avant le retrait.
  saisies: { modele: 'x_saisie_des_primes', champs: ['x_name', 'x_studio_date', 'x_studio_type'] },
  saisiesLignes: { modele: 'x_saisie_des_primes_line_7cd51', champs: ['x_saisie_des_primes_id', 'x_studio_salarie', 'x_studio_jours', 'x_studio_remarque'] },
  moisOdoo: { modele: 'x_primes_du_mois', champs: ['x_name', 'x_studio_premier_jour_du_mois', 'x_studio_selection_field_1qs_1k8c80735'] },
  moisOdooLignes: { modele: 'x_primes_du_mois_line_e3105', champs: ['x_primes_du_mois_id', 'x_studio_salarie', 'x_studio_inventaire', 'x_studio_haccp',
    'x_studio_activite_ejem_print', 'x_studio_gestion_magasin', 'x_studio_ajustement_jours', 'x_studio_conges_consommes',
    'x_studio_commission_odoo', 'x_studio_prime_brute_retenue', 'x_studio_remarque'] }
};

/** Appel Odoo en lecture. Refuse toute autre méthode que celles de LECTURE_ODOO. */
function odooLire_(modele, methode, corps) {
  if (LECTURE_ODOO.indexOf(methode) < 0) throw new Error('Odoo : méthode « ' + methode + ' » interdite (lecture seule)');
  var p = PropertiesService.getScriptProperties(), url = String(p.getProperty('ODOO_URL') || '').trim().replace(/\/+$/, ''), base = p.getProperty('ODOO_DB'), cle = p.getProperty('ODOO_CLE');
  if (!url || !base || !cle) throw new Error('Odoo non configuré : lancer configurerOdoo() (voir le guide d\'installation)');
  var rep = UrlFetchApp.fetch(url + '/json/2/' + modele + '/' + methode, {
    method: 'post', contentType: 'application/json',
    headers: { 'Authorization': 'bearer ' + cle, 'X-Odoo-Database': base },
    payload: JSON.stringify(corps || {}), muteHttpExceptions: true
  });
  var code = rep.getResponseCode(), texte = rep.getContentText();
  if (code !== 200) {
    var msg = texte;
    try { var j = JSON.parse(texte); msg = j.message || (j.error && (j.error.message || j.error.data && j.error.data.message)) || texte; } catch (e) { }
    throw new Error('Odoo ne répond pas (' + code + ') : ' + String(msg).slice(0, 200));
  }
  return JSON.parse(texte);
}

/** Garde seulement les champs qui existent dans cette version d'Odoo (ex. contract_date_start). */
function champsExistants_(modele, voulus) {
  var cle = 'CHAMPS_' + modele, c = CacheService.getScriptCache(), dispo = c.get(cle);
  if (!dispo) { dispo = JSON.stringify(Object.keys(odooLire_(modele, 'fields_get', { attributes: ['type'] }))); c.put(cle, dispo, 21600); }
  dispo = JSON.parse(dispo);
  return voulus.filter(function (f) { return dispo.indexOf(f) >= 0; });
}
function chercher_(def, domaine, extra) {
  var corps = { domain: domaine, fields: champsExistants_(def.modele, def.champs) };
  Object.keys(extra || {}).forEach(function (k) { corps[k] = extra[k]; });
  return odooLire_(def.modele, 'search_read', corps);
}
function m2oId_(v) { return Array.isArray(v) ? v[0] : (v || ''); }
function m2oNom_(v) { return Array.isArray(v) ? v[1] : ''; }

/** Test de connexion (Paramètres). */
function odooTester_() {
  var n = odooLire_('hr.employee', 'search_count', { domain: [] });
  return { message: 'Connexion Odoo correcte : ' + n + ' salariés actifs lus.' };
}

/** Tous les employés (actifs et archivés), pour l'import. */
function odooEmployes_() {
  return chercher_(ODOO.employes, [], { context: { active_test: false } }).map(function (e) {
    return {
      id: String(e.id), nom: e.name || '', departement_id: String(m2oId_(e.department_id)), departement: m2oNom_(e.department_id),
      poste: e.job_title || '', date_embauche: String(e.contract_date_start || e.date_start || '').slice(0, 10),
      actif: e.active === false ? 'non' : 'oui', user_id: String(m2oId_(e.user_id) || '')
    };
  });
}

/** Congés payés validés dont la date de DÉBUT est dans le mois (règle tranchée le 08/12/2026). */
function odooConges_(ids, mois) {
  var debut = mois + '-01', fin = moisSuivant(mois) + '-01', r = {};
  chercher_(ODOO.conges, [['employee_id', 'in', ids.map(Number)], ['state', '=', 'validate'],
    ['holiday_status_id', '=', Number(params_().type_conges || 1)], ['request_date_from', '>=', debut], ['request_date_from', '<', fin]])
    .forEach(function (l) { var id = String(m2oId_(l.employee_id)); r[id] = r2((r[id] || 0) + num(l.number_of_days)); });
  return r;
}

/** Commissions du mois par compte utilisateur Odoo (périodes comprises dans le mois). */
function odooCommissions_(userIds, mois) {
  var debut = mois + '-01', fin = moisSuivant(mois) + '-01', r = {};
  if (!userIds.length) return r;
  chercher_(ODOO.commissions, [['user_id', 'in', userIds.map(Number)], ['date_from', '>=', debut], ['date_to', '<', fin]])
    .forEach(function (l) { var id = String(m2oId_(l.user_id)); r[id] = r3((r[id] || 0) + num(l.commission)); });
  return r;
}

/** Solde de congés au jour d'impression, par salarié (texte affiché par Odoo). */
function odooSoldes_(ids) {
  var r = {};
  try {
    odooLire_('hr.employee', 'read', { ids: ids.map(Number), fields: champsExistants_('hr.employee', ODOO.solde.champs), context: { active_test: false } })
      .forEach(function (e) { r[String(e.id)] = e.allocation_remaining_display; });
  } catch (e) { }
  return r;
}
