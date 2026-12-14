const fs = require('node:fs');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

function bind(source) {
  const storage = new Map();
  const cut = source.indexOf('\nmigrateLegacyStorage();');
  assert.ok(cut > 0);
  const normalizePlan = vm.runInNewContext(source.slice(0, cut) + '\nnormalizePlan;', {
    window: {}, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v) }
  });
  return p => JSON.parse(JSON.stringify(normalizePlan(p)));
}
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = 'app.js';
const ref = process.argv[2];
if (!ref || !/^[a-f0-9]{40}$/.test(ref)) throw Error('Pass the full baseline commit SHA.');
const candidate = bind(fs.readFileSync(path.join(root, app), 'utf8'));
const baseline = bind(execFileSync('git',['show', ref + ':' + app],{cwd:root,encoding:'utf8'}));
const seed = { id:'smoke-plan', name:'Fictional rollback exercise', profile: { role:'student', startYear: new Date().getFullYear(), yearsEnrolled:'2' }, schools:[{ id:'school-b',name:'Example Institute',cost:{years:'2',overrides:{ tuition:16000, mandatoryFees:1000, grantsScholarships:6000, familyContribution:5000 }}}],compare:{aId:'school-b'} };
const migrated = candidate(baseline(seed));
assert.equal(migrated.schools[0].cost.overrides.tuition, 16000);
assert.equal(migrated.schools[0].cost.overrides.mandatoryFees, 1000);
assert.equal(migrated.schools[0].cost.overrides.grantsScholarships, 6000);
assert.equal(migrated.schools[0].cost.overrides.tuitionFeesTotal, null);
assert.equal(migrated.schools[0].cost.overrides.firstYearGrant, null);
const draftEdited = candidate({...seed, schools:[{...seed.schools[0],cost:{...seed.schools[0].cost,overrides:{ ...seed.schools[0].cost.overrides, tuitionFeesTotal:20000, firstYearGrant:4500 }}}]});
const rollbackEdit = baseline(draftEdited);
assert.equal(draftEdited.schools[0].cost.overrides.tuitionFeesTotal,20000);
assert.equal(draftEdited.schools[0].cost.overrides.firstYearGrant,4500);
assert.equal(rollbackEdit.schools[0].cost.overrides.tuitionFeesTotal,undefined);
assert.equal(rollbackEdit.schools[0].cost.overrides.firstYearGrant,undefined);
assert.equal(rollbackEdit.schools[0].cost.overrides.grantsScholarships,6000);
assert.equal(candidate(rollbackEdit).schools[0].cost.overrides.tuitionFeesTotal,null);
assert.equal(candidate(rollbackEdit).schools[0].cost.overrides.firstYearGrant,null);
console.log('PASS: baseline data migrates forward; baseline normalization drops combined tuition and one-time aid on a round-trip; a re-upgrade does not restore either.');
