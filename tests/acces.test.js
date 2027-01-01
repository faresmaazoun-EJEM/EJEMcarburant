// Une page HtmlService donne à celui qui la reçoit toutes les fonctions du serveur sans « _ » à la fin. Deux règles, vérifiées ici :
// un visiteur sans compte ejem.tn ne reçoit jamais une telle page, et une fonction sans « _ » contrôle elle-même le compte.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const google = require('./google-simule');
const DIR = path.join(__dirname, '../apps-script');

/** Sans contrôle du compte : points d'entrée, calculs purs de Logique.gs, déclencheur et fonctions à lancer dans l'éditeur. */
const PERMISES = ['doPost', 'doGet', 'installer', 'alertesQuotidiennes', 'lierKilometrage'];

test('sans compte ejem.tn : du texte simple, aucune page', () => {
  const g = google('2026-12-05'); g.installer();
  for (const u of ['', 'quelquun@gmail.com', 'x@ejem.tn.pirate.com']) {
    g.utilisateur = u; const r = g.doGet();
    assert.match(r.t, /réservé/); assert.equal(r.html, undefined); assert.equal(r.fichier, undefined);
  }
});

test('toute fonction sans « _ » contrôle le compte, ou figure dans la liste', () => {
  const ouvertes = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.gs') && x !== 'Logique.gs')) {
    const s = fs.readFileSync(path.join(DIR, f), 'utf8');
    for (const m of s.matchAll(/^(?:async )?function\s*\*?\s*(\w*[^_\W])\s*\(/gm)) {
      const corps = s.slice(m.index, s.indexOf('\n}', m.index)).split('\n').slice(0, 3).join('\n');
      if (!/\badmin_\(\)/.test(corps)) ouvertes.push(m[1]);
    }
    assert.doesNotMatch(s, /^(var|let|const)\s+\w*[^_\W]\s*=\s*(async\s*)?(function|\()/m, f + ' : fonction cachée dans une variable');
  }
  assert.deepEqual(ouvertes.sort(), [...PERMISES].sort());
});
