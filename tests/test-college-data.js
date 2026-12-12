const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const code = fs.readFileSync(require.resolve('../college-data.js'), 'utf8');
const window = {};
const context = { window, URLSearchParams, URL, AbortController, fetch: async () => { throw new Error('network disabled in deterministic test'); }, setTimeout, clearTimeout, console };
vm.createContext(context);
vm.runInContext(code, context);
const d = window.CollegeTabData;
assert.ok(d);
const row = {
  id: 123456, ope8_id: '00123400', ope6_id: '001234',
  'school.name': 'Example University', 'school.city': 'Example', 'school.state': 'NY', 'school.ownership': 1,
  'school.school_url': 'example.edu', 'school.price_calculator_url': 'example.edu/npc', 'school.degrees_awarded.predominant': 3,
  '2025.cost.tuition.in_state': 20000, '2025.cost.tuition.out_of_state': 35000,
  '2025.cost.booksupply': 1200, '2025.cost.roomboard.oncampus': 15000, '2025.cost.roomboard.offcampus': 16000,
  '2025.cost.otherexpense.oncampus': 3000, '2025.cost.otherexpense.offcampus': 4000, '2025.cost.otherexpense.withfamily': 2500,
  '2025.cost.attendance.academic_year': 39200, '2025.cost.avg_net_price.public': 18000, '2025.cost.avg_net_price.private': null
};
const rec = d.normalizeScorecardRow(row);
assert.strictEqual(rec.canonicalId, 'ipeds:123456');
assert.strictEqual(rec.costs.tuitionFeesInState.value, 20000);
assert.strictEqual(rec.costs.tuitionFeesInState.source.academicYear, '2025-26');
assert.strictEqual(rec.costs.averageNetPricePrivate.value, null);
const fallback = d.normalizeScorecardRow({ ...row, '2025.cost.booksupply': null, 'latest.cost.booksupply': 987 });
assert.strictEqual(fallback.costs.booksSupplies.value, 987);
assert.strictEqual(fallback.costs.booksSupplies.source.academicYear, 'latest available');
const merged = d.mergeVerifiedSchoolPublished(rec, {
  unitId: '123456', academicYear: '2026-27', sourceUrl: 'https://example.edu/coa',
  costs: { tuitionInState: 21000, mandatoryFeesInState: 1000, transportationOnCampus: 800, personalOnCampus: 1500 }
});
assert.strictEqual(merged.publishedCosts.values.tuitionInState.value, 21000);
assert.strictEqual(merged.publishedCosts.values.mandatoryFeesInState.source.provider, 'School-published cost of attendance');
assert.strictEqual(merged.costs.tuitionFeesInState.value, 20000);
(async () => {
  const bundled = JSON.parse(fs.readFileSync(require.resolve('../data/ipeds-2025-identity.json'), 'utf8'));
  assert.strictEqual(bundled.source.surveyYear, '2025');
  assert.ok(bundled.rows.length > 5000);
  assert.strictEqual(new Set(bundled.rows.map(row => row[0])).size, bundled.rows.length);
  const paths = [];
  let unavailable = false;
  let clock = Date.parse('2026-12-11T07:00:00Z');
  class TestClock extends Date { static now() { return clock; } }
  let directoryAvailable = true;
  const sandbox = { ...context, window: {}, Date: TestClock, fetch: async url => {
    paths.push(url);
    if (url === 'data/ipeds-2025-identity.json' && directoryAvailable) return { ok: true, json: async () => bundled };
    if (unavailable) return { ok: false, status: 429, headers: { get: () => '120' }, text: async () => 'quota' };
    return { ok: true, json: async () => ({ results: [row] }) };
  }};
  vm.runInNewContext(code, sandbox);
  const data = sandbox.window.CollegeTabData;
  assert.strictEqual((await data.searchInstitutions('Example University')).source, 'College Scorecard API');
  assert.strictEqual(paths.length, 1, 'live search must not download the directory');
  unavailable = true;
  const storrs = await data.searchInstitutions('University of Connecticut');
  assert.strictEqual(storrs.source, 'bundled IPEDS directory');
  const uconn = storrs.results.find(s => s.unitId === '129020');
  assert.strictEqual(uconn.identity.city, 'Storrs');
  assert.deepStrictEqual(Object.keys(uconn.costs), [], 'missing costs must not become zero');
  clock += 60_000;
  const boston = await data.searchInstitutions('Northeastern University');
  assert.ok(boston.results.some(s => s.unitId === '167358' && s.identity.city === 'Boston'));
  const empty = await data.searchInstitutions('totally hypothetical college xyz xyz xyz');
  assert.strictEqual(empty.results.length, 0);
  assert.strictEqual(empty.source, 'bundled IPEDS directory');
  assert.strictEqual(paths.filter(url => url === 'data/ipeds-2025-identity.json').length, 1);
  const callsBeforeRetry = paths.filter(url => url.startsWith(data.API_BASE)).length;
  assert.strictEqual(callsBeforeRetry, 2, 'only the first rate-limited lookup may reach the provider');
  await assert.rejects(data.fetchInstitutionByUnitId('129020'), /429/);
  assert.strictEqual((await data.fetchInstitutionHistory(uconn)).historyError.includes('429'), true);
  assert.strictEqual(paths.filter(url => url.startsWith(data.API_BASE)).length, callsBeforeRetry,
    'cost and history must respect the same backoff');
  clock += 60_001;
  unavailable = false;
  assert.strictEqual((await data.searchInstitutions('Example University')).source, 'College Scorecard API');
  unavailable = true;
  directoryAvailable = false;
  const broken = { ...sandbox, window: {} };
  vm.runInNewContext(code, broken);
  await assert.rejects(broken.window.CollegeTabData.searchInstitutions('Example'), /429/);
  console.log('PASS test-college-data');
})().catch(error => { console.error(error); process.exitCode = 1; });
