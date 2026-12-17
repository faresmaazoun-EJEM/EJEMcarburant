// EJEM Pilotage supprimé (17/12/2026) : l'action « pilotage » n'existe plus.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');

test('l\'action « pilotage » n\'existe plus', () => {
  const code = fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8');
  assert.ok(!/pilotage/i.test(code));
  assert.ok(!fs.existsSync(__dirname + '/../apps-script/Pilotage.gs'));
});
