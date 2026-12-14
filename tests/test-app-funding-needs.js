const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Engine = require('../financial-engine.js');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const start = appSource.indexOf('function projectUpfrontCollegeCosts');
const end = appSource.indexOf('\nfunction effectiveLoanRows', start);
assert.ok(start >= 0 && end > start, 'annualFundingNeedsForModel must remain directly testable');

const buildNeeds = new Function(
  'window',
  `${appSource.slice(start, end)}; return annualFundingNeedsForModel;`
)({ CollegeTabFinancialEngine: Engine });

const needs = buildNeeds({
  annualCost: 30000,
  growthRate: 0.03,
  projectionBaseYear: 2026,
  projectionStartYear: 2027,
  validYears: 4,
  grantsAnnual: 10000,
  familyAnnual: 5000
});

assert.strictEqual(needs.length, 4, 'four attendance years must produce four annual loan-plan rows');
assert.deepStrictEqual(needs.map(row => row.academicYearIndex), [1, 2, 3, 4]);
assert.deepStrictEqual(needs.map(row => row.calendarStartYear), [2027, 2028, 2029, 2030]);
assert.ok(needs.every(row => Number.isFinite(row.netNeed) && row.netNeed > 0));
assert.deepStrictEqual(buildNeeds({}), [], 'incomplete college inputs must not fabricate funding rows');

const uncovered = buildNeeds({
  annualCost: 20000, growthRate: 0.1, projectionBaseYear: 2026, projectionStartYear: 2026,
  validYears: 2, grantsAnnual: 21000, familyAnnual: 0
});
assert.deepStrictEqual(uncovered.map(row => row.netNeed), [0, 1000],
  'funding that exceeds first-year cost must not cover a later shortfall');
console.log('PASS test-app-funding-needs');

const readinessStart = appSource.indexOf('function renderScenarioReadiness(');
const readinessEnd = appSource.indexOf('\nfunction renderCompare()', readinessStart);
assert.ok(readinessStart >= 0 && readinessEnd > readinessStart);
const renderReadiness = new Function(
  `${appSource.slice(readinessStart, readinessEnd)}; return renderScenarioReadiness;`
)();
const emptyCard = {};
renderReadiness(emptyCard, null, {}, 'b');
assert.match(emptyCard.innerHTML, /Complete your first school/);
assert.doesNotMatch(emptyCard.innerHTML, /first plan is ready/);
renderReadiness(emptyCard, null, {}, 'b', true);
assert.match(emptyCard.innerHTML, /Your first plan is ready/);
assert.match(appSource, /bundleB, 'b', resultA\?\.ready === true/);
console.log('PASS test-compare-readiness');

const storageStart = appSource.indexOf('function archivePlan(');
const storageEnd = appSource.indexOf('\nfunction persistPlan(', storageStart);
assert.ok(storageStart >= 0 && storageEnd > storageStart);
const bindStorageSwitch = new Function('writeStorage', 'markSaveFailed', 'markSaved', 'renderAll', 'showToast', 'initial', 'archive', appSource.slice(storageStart, storageEnd) + `
  const CURRENT_PLAN_KEY = 'current';
  const SAVED_PLANS_KEY = 'archive';
  const hasMeaningfulPlanData = candidate => Boolean(candidate.schools.length);
  const normalizePlan = candidate => candidate;
  let plan = initial;
  let savedPlans = archive;
  return { switchCurrentPlan, getCurrent: () => plan, getArchive: () => savedPlans };
`);
assert.match(appSource, /if \(!switchCurrentPlan\(normalizePlan\(target\)\)\) return/);
assert.match(appSource, /if \(!switchCurrentPlan\(freshPlan\(name/);

const active = { id: 'active', schools: ['A', 'B'], compare: { aId: 'A', bId: 'B' } };
const olderActive = { id: 'active', schools: ['A'] };
const savedTarget = { id: 'target', schools: ['C'], compare: { aId: 'C', bId: '' } };
const freshTarget = { id: 'fresh', schools: [] };

function exerciseSwitch(target, failKey, initial = active, initialArchive = [olderActive, savedTarget]) {
  const disk = { current: JSON.stringify(initial), archive: JSON.stringify(initialArchive) };
  const writes = [];
  const notices = [];
  const ui = bindStorageSwitch((key, value) => {
    writes.push(key);
    if (key === failKey) return false;
    disk[key] = JSON.stringify(value);
    return true;
  }, () => notices.push('failed'), () => notices.push('saved'),
  () => notices.push('rendered'), message => notices.push(message),
  initial, initialArchive);
  const switched = ui.switchCurrentPlan(target);
  return { switched, ui, disk, writes, notices };
}

for (const target of [savedTarget, freshTarget]) {
  const archiveFailed = exerciseSwitch(target, 'archive');
  assert.strictEqual(archiveFailed.switched, false);
  assert.strictEqual(archiveFailed.ui.getCurrent(), active);
  assert.deepStrictEqual(archiveFailed.writes, ['archive']);
  assert.strictEqual(archiveFailed.ui.getArchive()[0], olderActive);
  assert.deepStrictEqual(JSON.parse(archiveFailed.disk.current), active);
  assert.match(archiveFailed.notices.join(' '), /still open/);
  assert.ok(!archiveFailed.notices.includes('saved'));

  const currentFailed = exerciseSwitch(target, 'current');
  assert.strictEqual(currentFailed.switched, false);
  assert.strictEqual(currentFailed.ui.getCurrent(), active);
  assert.deepStrictEqual(currentFailed.writes, ['archive', 'current']);
  assert.deepStrictEqual(JSON.parse(currentFailed.disk.current), active);
  assert.deepStrictEqual(JSON.parse(currentFailed.disk.archive)[0], active);
  assert.ok(!currentFailed.notices.includes('saved'));

  const success = exerciseSwitch(target);
  assert.strictEqual(success.switched, true);
  assert.strictEqual(success.ui.getCurrent(), target);
  assert.deepStrictEqual(JSON.parse(success.disk.current), target);
  assert.deepStrictEqual(JSON.parse(success.disk.archive)[0], active);
  assert.deepStrictEqual(success.notices, ['rendered', 'saved']);
}

const empty = exerciseSwitch(savedTarget, 'archive', { id: 'blank', schools: [] });
assert.strictEqual(empty.switched, true);
assert.deepStrictEqual(empty.writes, ['current']);
const fullArchive = Array.from({ length: 20 }, (_, index) => ({
  id: 'existing-' + index, schools: ['S' + index]
}));
const full = exerciseSwitch(freshTarget, undefined, active, fullArchive);
assert.strictEqual(full.switched, true);
assert.deepStrictEqual(JSON.parse(full.disk.archive), [active, ...fullArchive],
  'archiving another plan must not silently discard an existing plan');
console.log('PASS test-local-plan-switch');

const LoanEngine = require('../loan-engine.js');
const effectiveRowsEnd = appSource.indexOf('\nfunction scenarioInputForSchool', end);
const makeEffectiveRows = new Function(
  'window', `${appSource.slice(start, effectiveRowsEnd)}; return effectiveLoanRows;`
)({ CollegeTabFinancialEngine: Engine, CollegeTabLoanEngine: LoanEngine });
const oneYear = {
  annualCost: 29000, growthRate: 0, projectionBaseYear: 2026, projectionStartYear: 2026,
  validYears: 1, grantsAnnual: 10000, familyAnnual: 13000
};
const scenario = { dependencyStatus: 'dependent', fundingPreference: 'private',
  privateAprAssumption: 8, privateFeeRateAssumption: 2 };
const [auto] = makeEffectiveRows({ scenario }, oneYear);
assert.strictEqual(auto.privateApr, 8, 'guided APR must be represented in UI percentage units');
assert.strictEqual(auto.privateFeeRate, 2, 'guided fee must be represented in UI percentage units');
assert.strictEqual(auto.privateGross, 569.52);
const [incomplete] = makeEffectiveRows({ scenario: { ...scenario, privateAprAssumption: null } }, oneYear);
assert.strictEqual(incomplete.privateApr, null);
assert.strictEqual(incomplete.privateFeeRate, null);
console.log('PASS test-guided-private-loan-percentages');

const vm = require('vm');
const federal = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'college-data.js'), 'utf8'), federal);
const historyModel = new Function('window', `
${appSource.slice(appSource.indexOf('function sourceValue('), appSource.indexOf('function calculateSchoolModel('))}
return { selectedCostSources, historicalGrowthForSchool };
`)({ ...federal.window, CollegeTabCostMath: require('../college-cost-math.js') });
const annualHistory = (year, annualCost) => {
  const field = value => ({ value, source: { academicYear: `${year}-${String(year + 1).slice(-2)}` } });
  return { year, label: field(0).source.academicYear, tuitionFeesInState: field(annualCost - 14000),
    booksSupplies: field(1000), roomBoardOnCampus: field(12000), otherExpensesOnCampus: field(1000) };
};
const historyRows = [annualHistory(2020, 52000), annualHistory(2021, 53000),
  annualHistory(2023, 86000), annualHistory(2024, 90000), annualHistory(2025, 93000)];
const changedCampus = { unitId: '118888', record: { history: historyRows }, cost: { living: 'oncampus' } };
const separated = historyModel.historicalGrowthForSchool(changedCampus);
assert.deepStrictEqual(separated.observations.map(x => x.year), [2023, 2024, 2025]);
assert.ok(Math.abs(separated.rate - ((93000 / 86000) ** 0.5 - 1)) < 1e-10);
assert.strictEqual(changedCampus.record.history.length, 5, 'retain predecessor rows in the underlying record');
assert.strictEqual(historyModel.historicalGrowthForSchool({ ...changedCampus, unitId: '167358' }).observations.length, 5);
assert.strictEqual(historyModel.historicalGrowthForSchool({ ...changedCampus, cost: { living: 'withfamily' } }).rate, null);
const oldOnly = { ...changedCampus, record: { history: historyRows.slice(0, 2), costs: historyRows[1] } };
assert.strictEqual(historyModel.selectedCostSources(oldOnly).tuitionFees, null);
assert.strictEqual(historyModel.historicalGrowthForSchool(oldOnly).rate, null);
console.log('PASS test-cost-history-continuity');
