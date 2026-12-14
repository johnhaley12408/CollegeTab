const CURRENT_PLAN_KEY = 'collegetab.currentPlan.v1';
const SAVED_PLANS_KEY = 'collegetab.savedPlans.v1';
const SETTINGS_KEY = 'collegetab.settings.v1';
const LEGACY_KEYS = {
  current: 'futureledger.currentPlan.v1',
  saved: 'futureledger.savedPlans.v1',
  settings: 'futureledger.settings.v1'
};

const CURRENT_YEAR = new Date().getFullYear();
const START_YEAR_MIN = CURRENT_YEAR - 8;
const START_YEAR_MAX = CURRENT_YEAR + 20;
const VALID_ROLES = new Set(['student', 'family', 'advisor']);
const VALID_YEARS = new Set(['1', '2', '3', '4', '5', '6', '7', '8']);
const VALID_PROGRAMS = new Set(['', 'associate', 'bachelor', 'certificate', 'other']);
const VALID_PRIORITIES = new Set(['cost', 'debt', 'income', 'wealth']);
const BUDGET_CATEGORIES = Object.freeze(['housing','food','transportation','healthcare','entertainment','charity','misc']);
const DEFAULT_SECTIONAL_INFLATION = Object.freeze({ housing:3.2, food:3.0, transportation:2.9, healthcare:2.7, entertainment:2.6, charity:2.5, misc:2.5 });

const routeMeta = {
  overview: ['Overview', 'Your plan, with one clear next step.'],
  onboarding: ['01 · Setup', 'Start with the basics.'],
  colleges: ['02 · College cost', 'Search, source and price the college path.'],
  projection: ['03 · Career + loans', 'Set income, location and the borrowing stack.'],
  budget: ['04 · Monthly budget', 'Turn a state preset into your monthly allowances.'],
  savings: ['05 · Savings', 'Protect the emergency fund, then allocate the rest.'],
  compare: ['06 · Compare', 'Put completed paths next to each other.'],
  saved: ['Saved plans', 'Keep the versions worth comparing.'],
  account: ['Preferences', 'Workspace preferences and defaults.'],
  billing: ['Test access', 'Payments are not enabled in this build.']
};

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function safeParse(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

function readStorage(key, fallback = null) {
  try { return safeParse(localStorage.getItem(key), fallback); } catch { return fallback; }
}

const PLAN_STORAGE_KEYS = [CURRENT_PLAN_KEY, SAVED_PLANS_KEY];
const PLAN_CHANGED_ELSEWHERE = 'Another tab changed the saved plans. Saving is paused here. Note any unsaved edits, then refresh this tab.';
const PLAN_READ_FAILED = 'CollegeTab couldn’t read your saved plans. Saving is paused so nothing is overwritten. Note any unsaved edits before reopening in the same browser.';
let planStorageOutdated = false;
let planStorageReadFailed = false;

function planStorageIssue() {
  return planStorageReadFailed ? PLAN_READ_FAILED : planStorageOutdated ? PLAN_CHANGED_ELSEWHERE : '';
}

function setPlanStorageNotice(message) {
  const notice = $('#planStorageNotice');
  if (!notice) return;
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
}

function showPlanStorageNotice() {
  if (planStorageIssue()) markSaveFailed();
}

function checkPlanStorage() {
  if (planStorageIssue()) return false;
  try {
    if (PLAN_STORAGE_KEYS.every(key => localStorage.getItem(key) === planStorageSnapshot.get(key))) return true;
    planStorageOutdated = true;
  } catch {
    planStorageReadFailed = true;
    renderSaved();
  }
  showPlanStorageNotice();
  return false;
}

function writeStorage(key, value) {
  try {
    const sharedPlanKey = PLAN_STORAGE_KEYS.includes(key);
    const serialized = JSON.stringify(value);
    // Check both keys before every plan write, even if the storage event has not fired yet.
    if (sharedPlanKey && !checkPlanStorage()) return false;
    localStorage.setItem(key, serialized);
    if (sharedPlanKey) planStorageSnapshot.set(key, serialized);
    return true;
  } catch {
    return false;
  }
}

function readSettings() {
  const raw = readStorage(SETTINGS_KEY, {});
  const defaultRole = VALID_ROLES.has(raw?.defaultRole) ? raw.defaultRole : '';
  return {
    defaultRole,
    currency: 'USD',
    reduceMotion: Boolean(raw?.reduceMotion)
  };
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() || `plan-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function cleanId(value) {
  const text = typeof value === 'string' ? value : '';
  return /^[A-Za-z0-9_-]{6,100}$/.test(text) ? text : makeId();
}

function nowIso() {
  return new Date().toISOString();
}

function migrateLegacyStorage() {
  try {
    if (!localStorage.getItem(CURRENT_PLAN_KEY) && localStorage.getItem(LEGACY_KEYS.current)) localStorage.setItem(CURRENT_PLAN_KEY, localStorage.getItem(LEGACY_KEYS.current));
    if (!localStorage.getItem(SAVED_PLANS_KEY) && localStorage.getItem(LEGACY_KEYS.saved)) localStorage.setItem(SAVED_PLANS_KEY, localStorage.getItem(LEGACY_KEYS.saved));
    if (!localStorage.getItem(SETTINGS_KEY) && localStorage.getItem(LEGACY_KEYS.settings)) localStorage.setItem(SETTINGS_KEY, localStorage.getItem(LEGACY_KEYS.settings));
  } catch { /* Migration is best-effort only. */ }
}

function nullableMoney(value, max = 250000) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= max ? Math.round(number) : null;
}

function nullableRate(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= -10 && number <= 25 ? Math.round(number * 10) / 10 : null;
}

function nullableNumber(value, min, max, precision = 2) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return null;
  const factor = 10 ** precision;
  return Math.round(number * factor) / factor;
}

function normalizeLoanRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 8).map((row, index) => ({
    academicYearIndex: Number.isInteger(Number(row?.academicYearIndex)) ? Number(row.academicYearIndex) : index + 1,
    calendarStartYear: Number.isInteger(Number(row?.calendarStartYear)) ? Number(row.calendarStartYear) : CURRENT_YEAR + index,
    subsidizedGross: nullableMoney(row?.subsidizedGross, 100000) ?? 0,
    unsubsidizedGross: nullableMoney(row?.unsubsidizedGross, 100000) ?? 0,
    parentPlusGross: nullableMoney(row?.parentPlusGross, 100000) ?? 0,
    privateGross: nullableMoney(row?.privateGross, 500000) ?? 0,
    directApr: nullableNumber(row?.directApr, 0, 100, 3) ?? 6.52,
    parentPlusApr: nullableNumber(row?.parentPlusApr, 0, 100, 3) ?? 9.07,
    directFeeRate: nullableNumber(row?.directFeeRate, 0, 25, 3) ?? 1.057,
    parentPlusFeeRate: nullableNumber(row?.parentPlusFeeRate, 0, 25, 3) ?? 4.228,
    privateApr: nullableNumber(row?.privateApr, 0, 100, 3),
    privateFeeRate: nullableNumber(row?.privateFeeRate, 0, 25, 3)
  }));
}

function normalizeBudget(value = {}) {
  const legacyHousing = nullableMoney(value.housingAnnual, 1000000);
  const legacyOther = nullableMoney(value.otherAnnual, 1000000);
  const raw = value.budget && typeof value.budget === 'object' ? value.budget : {};
  const rawRates = raw.inflationRates && typeof raw.inflationRates === 'object' ? raw.inflationRates : {};
  const presetRates = window.CollegeTabCostOfLiving2026?.inflationPreset?.()?.rates || DEFAULT_SECTIONAL_INFLATION;
  return {
    food: nullableMoney(raw.food, 100000),
    housing: nullableMoney(raw.housing, 100000) ?? (legacyHousing == null ? null : Math.round(legacyHousing / 12)),
    transportation: nullableMoney(raw.transportation, 100000),
    healthcare: nullableMoney(raw.healthcare, 100000),
    entertainment: nullableMoney(raw.entertainment, 100000),
    charity: nullableMoney(raw.charity, 100000),
    misc: nullableMoney(raw.misc, 100000) ?? (legacyOther == null ? null : Math.round(legacyOther / 12)),
    inflationRates: Object.fromEntries(BUDGET_CATEGORIES.map(key => [key, nullableNumber(rawRates[key], 0, 20, 2) ?? presetRates[key]])),
    inflationSource: typeof raw.inflationSource === 'string' ? raw.inflationSource : 'bls-cpi-2026-07-planning-preset',
    source: typeof raw.source === 'string' ? raw.source : (legacyHousing != null || legacyOther != null ? 'legacy-custom' : ''),
    sourceState: /^[A-Z]{2}$/.test(String(raw.sourceState || '').toUpperCase()) ? String(raw.sourceState).toUpperCase() : ''
  };
}

function normalizeScenario(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const legacyPrivateApr = nullableNumber(value.privateApr, 0, 100, 3);
  const legacyPrivateFeeRate = nullableNumber(value.privateOriginationFeeRate, 0, 25, 3);
  const normalizedLoanRows = normalizeLoanRows(value.loanRows).map(row => ({ ...row,
    privateApr: row.privateApr == null && row.privateGross > 0 && legacyPrivateApr != null ? legacyPrivateApr : row.privateApr,
    privateFeeRate: row.privateFeeRate == null && row.privateGross > 0 && legacyPrivateFeeRate != null ? legacyPrivateFeeRate : row.privateFeeRate
  }));
  // Existing saved annual rows predate the guided workflow. Keep them as an
  // explicit custom plan instead of silently rebuilding or reclassifying them.
  const inferredFundingPreference = normalizedLoanRows.length ? 'custom' : 'private';
  const firstPrivateRow = normalizedLoanRows.find(row => row.privateGross > 0.005);
  return {
    startSalary: nullableMoney(value.startSalary, 5000000),
    workState: /^[A-Z]{2}$/.test(String(value.workState || '').toUpperCase()) ? String(value.workState).toUpperCase() : '',
    localIncomeTaxRate: nullableNumber(value.localIncomeTaxRate, 0, 25, 2) ?? 0,
    budget: normalizeBudget(value),
    dependencyStatus: ['dependent','independent','dependent_plus_denied'].includes(value.dependencyStatus) ? value.dependencyStatus : '',
    priorFederalStudentPrincipal: nullableMoney(value.priorFederalStudentPrincipal, 1000000) ?? 0,
    priorFederalSubsidizedPrincipal: nullableMoney(value.priorFederalSubsidizedPrincipal, 1000000) ?? 0,
    priorParentPlusPrincipal: nullableMoney(value.priorParentPlusPrincipal, 1000000) ?? 0,
    fundingPreference: ['private','parent_plus','federal_only','custom'].includes(value.fundingPreference) ? value.fundingPreference : inferredFundingPreference,
    privateAprAssumption: nullableNumber(value.privateAprAssumption, 0, 100, 3) ?? legacyPrivateApr ?? firstPrivateRow?.privateApr ?? null,
    privateFeeRateAssumption: nullableNumber(value.privateFeeRateAssumption, 0, 25, 3) ?? legacyPrivateFeeRate ?? firstPrivateRow?.privateFeeRate ?? null,
    privateTermYears: nullableNumber(value.privateTermYears, 1, 50, 0) ?? 10,
    privateGraceMonths: nullableNumber(value.privateGraceMonths, 0, 60, 0) ?? 6,
    privateInSchoolPaymentMode: ['deferred','interest_only'].includes(value.privateInSchoolPaymentMode) ? value.privateInSchoolPaymentMode : 'deferred',
    privateCapitalizeAtRepayment: typeof value.privateCapitalizeAtRepayment === 'boolean' ? value.privateCapitalizeAtRepayment : true,
    extraMonthlyPayment: nullableMoney(value.extraMonthlyPayment, 1000000) ?? 0,
    loanRows: normalizedLoanRows
  };
}

function normalizeProjection(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const legacyRetirement = nullableNumber(value.retirementRate, 0, 100, 2);
  const rawAlloc = value.allocations && typeof value.allocations === 'object' ? value.allocations : {};
  const rawContributionRates = value.contributionRates && typeof value.contributionRates === 'object' ? value.contributionRates : {};
  const default401 = legacyRetirement != null ? Math.min(100, legacyRetirement) : 50;
  return {
    graduationAge: nullableNumber(value.graduationAge, 16, 80, 0) ?? 22,
    targetAge: nullableNumber(value.targetAge, 17, 100, 0) ?? 40,
    filingStatus: ['single', 'married_joint'].includes(value.filingStatus) ? value.filingStatus : 'single',
    salaryGrowthRate: nullableNumber(value.salaryGrowthRate, -50, 50, 2) ?? 3,
    inflationRate: nullableNumber(value.inflationRate, 0, 20, 2) ?? 2.5,
    employerContributionRate: nullableNumber(value.employerContributionRate ?? value.employerMatchRate, 0, 100, 2) ?? 0,
    investmentReturnRate: nullableNumber(value.investmentReturnRate, -50, 100, 2) ?? 7,
    emergencyMonths: nullableNumber(value.emergencyMonths, 0, 24, 2) ?? 3,
    cashHysaRate: nullableNumber(value.cashHysaRate, 0, 25, 2) ?? 3.5,
    k401Available: typeof value.k401Available === 'boolean' ? value.k401Available : true,
    hsaCoverage: ['none','self','family'].includes(value.hsaCoverage) ? value.hsaCoverage : 'none',
    contributionRates: {
      k401: nullableNumber(rawContributionRates.k401, 0, 100, 2) ?? nullableNumber(rawAlloc.k401, 0, 100, 2) ?? default401,
      hsa: nullableNumber(rawContributionRates.hsa, 0, 100, 2) ?? nullableNumber(rawAlloc.hsa, 0, 100, 2) ?? 0,
      roth: nullableNumber(rawContributionRates.roth, 0, 100, 2) ?? nullableNumber(rawAlloc.roth, 0, 100, 2) ?? (legacyRetirement != null ? 0 : 25),
      brokerage: nullableNumber(rawContributionRates.brokerage, 0, 100, 2) ?? nullableNumber(rawAlloc.brokerage, 0, 100, 2) ?? (legacyRetirement != null ? 100-default401 : 25)
    },
    startingEmergencySavings: nullableMoney(value.startingEmergencySavings, 10000000) ?? 0,
    startingCash: nullableMoney(value.startingCash, 10000000) ?? 0,
    starting401k: nullableMoney(value.starting401k ?? value.startingRetirement, 10000000) ?? 0,
    startingHsa: nullableMoney(value.startingHsa, 10000000) ?? 0,
    startingRoth: nullableMoney(value.startingRoth, 10000000) ?? 0,
    startingBrokerage: nullableMoney(value.startingBrokerage ?? value.startingInvestments, 10000000) ?? 0,
    savingsConfirmed: value.savingsConfirmed === true
  };
}

function normalizeSchool(school) {
  if (!school || typeof school !== 'object' || typeof school.name !== 'string') return null;
  const name = school.name.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!name) return null;
  const rawUnitId = String(school.unitId || school.record?.unitId || '').replace(/\D/g, '').slice(0, 12);
  const record = school.record && typeof school.record === 'object' ? JSON.parse(JSON.stringify(school.record)) : null;
  const id = rawUnitId ? `ipeds-${rawUnitId}` : cleanId(school.id);
  const rawCost = school.cost && typeof school.cost === 'object' ? school.cost : {};
  const rawOverrides = rawCost.overrides && typeof rawCost.overrides === 'object' ? rawCost.overrides : {};
  const yearsCandidate = String(rawCost.years || '');
  return {
    id,
    unitId: rawUnitId,
    name,
    location: typeof school.location === 'string' ? school.location.slice(0, 120) : '',
    ownership: typeof school.ownership === 'string' ? school.ownership.slice(0, 60) : '',
    record,
    cost: {
      residency: rawCost.residency === 'out_of_state' ? 'out_of_state' : 'in_state',
      living: ['oncampus', 'offcampus', 'withfamily'].includes(rawCost.living) ? rawCost.living : 'oncampus',
      years: VALID_YEARS.has(yearsCandidate) ? yearsCandidate : '',
      growthRate: nullableRate(rawCost.growthRate),
      overrides: {
        tuitionFeesTotal: nullableMoney(rawOverrides.tuitionFeesTotal, 350000),
        tuition: nullableMoney(rawOverrides.tuition),
        mandatoryFees: nullableMoney(rawOverrides.mandatoryFees, 100000),
        roomBoard: nullableMoney(rawOverrides.roomBoard, 150000),
        booksSupplies: nullableMoney(rawOverrides.booksSupplies, 50000),
        transportation: nullableMoney(rawOverrides.transportation, 75000),
        personalExpenses: nullableMoney(rawOverrides.personalExpenses, 75000),
        grantsScholarships: nullableMoney(rawOverrides.grantsScholarships),
        firstYearGrant: nullableMoney(rawOverrides.firstYearGrant),
        familyContribution: nullableMoney(rawOverrides.familyContribution)
      }
    },
    scenario: normalizeScenario(school.scenario)
  };
}

function freshPlan(name = 'Untitled plan', { applyDefaults = false } = {}) {
  const now = nowIso();
  const defaultRole = applyDefaults ? readSettings().defaultRole : '';
  return {
    id: makeId(),
    name: String(name || '').trim().slice(0, 60) || 'Untitled plan',
    createdAt: now,
    updatedAt: now,
    profile: {
      role: defaultRole,
      startYear: '',
      yearsEnrolled: '',
      programType: '',
      priorities: []
    },
    schools: [],
    compare: { aId: '', bId: '' },
    career: { careerName: '', startSalary: '' },
    projection: normalizeProjection({})
  };
}

function normalizePlan(input) {
  const base = freshPlan();
  if (!input || typeof input !== 'object') return base;

  const rawProfile = input.profile && typeof input.profile === 'object' ? input.profile : {};
  const startYearNumber = Number(rawProfile.startYear);
  const startYear = Number.isInteger(startYearNumber) && startYearNumber >= START_YEAR_MIN && startYearNumber <= START_YEAR_MAX
    ? String(startYearNumber)
    : '';
  const yearsEnrolled = VALID_YEARS.has(String(rawProfile.yearsEnrolled || '')) ? String(rawProfile.yearsEnrolled) : '';
  const programType = VALID_PROGRAMS.has(String(rawProfile.programType || '')) ? String(rawProfile.programType || '') : '';
  const priorities = Array.isArray(rawProfile.priorities)
    ? [...new Set(rawProfile.priorities.map(String).filter(value => VALID_PRIORITIES.has(value)))]
    : [];

  const seenKeys = new Set();
  const schools = Array.isArray(input.schools)
    ? input.schools.reduce((result, rawSchool) => {
        const school = normalizeSchool(rawSchool);
        if (!school) return result;
        const key = school.unitId ? `unit:${school.unitId}` : `name:${school.name.toLocaleLowerCase()}`;
        if (seenKeys.has(key)) return result;
        seenKeys.add(key);
        result.push(school);
        return result;
      }, [])
    : [];

  const rawCareer = input.career && typeof input.career === 'object' ? input.career : {};
  const careerName = typeof rawCareer.careerName === 'string' ? rawCareer.careerName.trim().slice(0, 80) : '';
  const salaryCandidate = rawCareer.startSalary === '' || rawCareer.startSalary == null ? '' : Number(rawCareer.startSalary);
  const startSalary = salaryCandidate === '' || !Number.isFinite(salaryCandidate) || salaryCandidate < 0 || salaryCandidate > 1000000
    ? ''
    : Math.round(salaryCandidate);

  const compareInput = input.compare && typeof input.compare === 'object' ? input.compare : {};
  const schoolIds = new Set(schools.map(school => school.id));
  const aId = schoolIds.has(compareInput.aId) ? compareInput.aId : '';
  const bId = schoolIds.has(compareInput.bId) && compareInput.bId !== aId ? compareInput.bId : '';

  const createdAt = typeof input.createdAt === 'string' && !Number.isNaN(new Date(input.createdAt).valueOf()) ? input.createdAt : base.createdAt;
  const updatedAt = typeof input.updatedAt === 'string' && !Number.isNaN(new Date(input.updatedAt).valueOf()) ? input.updatedAt : createdAt;

  return {
    ...base,
    id: cleanId(input.id),
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 60) : 'Untitled plan',
    createdAt,
    updatedAt,
    profile: {
      role: VALID_ROLES.has(rawProfile.role) ? rawProfile.role : '',
      startYear,
      yearsEnrolled,
      programType,
      priorities
    },
    schools,
    compare: { aId, bId },
    career: { careerName, startSalary },
    projection: normalizeProjection(input.projection)
  };
}

migrateLegacyStorage();

const planStorageSnapshot = new Map();

function readPlanStorageAtStartup(key) {
  try {
    const raw = localStorage.getItem(key);
    planStorageSnapshot.set(key, raw);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    const valid = key === SAVED_PLANS_KEY ? Array.isArray(parsed)
      : parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
    if (valid) return parsed;
  } catch { /* Block writes rather than interpreting an unreadable record as empty. */ }
  planStorageReadFailed = true;
  return null;
}

const storedCurrent = readPlanStorageAtStartup(CURRENT_PLAN_KEY);
let plan = storedCurrent ? normalizePlan(storedCurrent) : freshPlan('Untitled plan', { applyDefaults: true });
let savedPlans = readPlanStorageAtStartup(SAVED_PLANS_KEY) || [];
if (!Array.isArray(savedPlans)) savedPlans = [];
savedPlans = savedPlans.filter(item => item && typeof item === 'object').map(normalizePlan).filter(hasMeaningfulPlanData);
let onboardingStep = 1;
let pendingDeletePlanId = '';
let pendingSchoolRemoval = null;
let toastTimer;
let selectedSchoolId = plan.schools[0]?.id || '';
let projectionSchoolId = plan.schools[0]?.id || '';
let collegeSearchTimer;
let collegeSearchToken = 0;
let lastCollegeSearchResults = [];
let lastCollegeSearchSource = 'none';
let costPersistTimer;

function hasMeaningfulPlanData(candidate) {
  const item = normalizePlan(candidate);
  return item.name !== 'Untitled plan'
    || Boolean(item.profile.role || item.profile.startYear || item.profile.yearsEnrolled || item.profile.programType || item.profile.priorities.length)
    || item.schools.length > 0
    || Boolean(item.career.careerName || item.career.startSalary !== '');
}

function ensureCompareSelection(targetPlan = plan) {
  const ids = targetPlan.schools.map(school => school.id);
  let aId = ids.includes(targetPlan.compare?.aId) ? targetPlan.compare.aId : (ids[0] || '');
  let bId = ids.includes(targetPlan.compare?.bId) && targetPlan.compare.bId !== aId ? targetPlan.compare.bId : '';
  if (!bId) bId = ids.find(id => id !== aId) || '';
  if (!aId && bId) aId = ids.find(id => id !== bId) || '';
  targetPlan.compare = { aId, bId };
}

function markSaving() {
  const status = $('#saveStatus');
  if (!status) return;
  status.classList.add('is-saving');
  status.innerHTML = '<i></i>Saving…';
}

function markSaved() {
  const status = $('#saveStatus');
  if (!status || planStorageIssue()) return;
  setPlanStorageNotice('');
  requestAnimationFrame(() => {
    if (planStorageIssue()) return;
    status.classList.remove('is-saving', 'is-error');
    status.innerHTML = '<i></i>Saved locally';
  });
}

function markSaveFailed() {
  setPlanStorageNotice(planStorageIssue() || 'Your latest change may not be saved. Keep this page open and try again.');
  const status = $('#saveStatus');
  if (!status) return;
  requestAnimationFrame(() => {
    status.classList.remove('is-saving');
    status.classList.add('is-error');
    status.innerHTML = planStorageIssue() ? '<i></i>Saving paused' : '<i></i>Local save unavailable';
  });
}

function archivePlan(planToArchive) {
  if (!hasMeaningfulPlanData(planToArchive) && !savedPlans.some(item => item.id === planToArchive.id)) return true;
  const snapshot = normalizePlan(JSON.parse(JSON.stringify(planToArchive)));
  const existingIndex = savedPlans.findIndex(item => item.id === snapshot.id);
  const nextSavedPlans = savedPlans.slice();
  if (existingIndex >= 0) nextSavedPlans[existingIndex] = snapshot;
  else nextSavedPlans.unshift(snapshot);
  // Never discard another plan to make room for this save.
  if (!writeStorage(SAVED_PLANS_KEY, nextSavedPlans)) return false;
  savedPlans = nextSavedPlans;
  return true;
}

function switchCurrentPlan(nextPlan) {
  if (!archivePlan(plan)) {
    markSaveFailed();
    showToast('Could not archive your current plan. It is still open.');
    return false;
  }
  if (!writeStorage(CURRENT_PLAN_KEY, nextPlan)) {
    markSaveFailed();
    showToast('Could not save the plan switch. Your current plan is still open.');
    return false;
  }
  plan = nextPlan;
  renderAll();
  markSaved();
  return true;
}

function persistPlan({ archive = false } = {}) {
  markSaving();
  ensureCompareSelection();
  plan.updatedAt = nowIso();
  const currentSaved = writeStorage(CURRENT_PLAN_KEY, plan);
  const archiveSaved = !archive || (currentSaved && archivePlan(plan));
  renderAll();
  const saved = currentSaved && archiveSaved;
  if (saved) markSaved();
  else {
    markSaveFailed();
    showToast('This browser could not save the latest local change.');
  }
  return saved;
}

function showPlanWriteError(selector) {
  const error = $(selector);
  error.textContent = planStorageIssue() || error.dataset.defaultMessage;
  error.hidden = false;
}

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = planStorageIssue() || message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
}

function closeMobileRail({ restoreFocus = false } = {}) {
  const rail = $('#appRail');
  const menu = $('#mobileMenuButton');
  if (restoreFocus && rail?.classList.contains('is-open')) menu?.focus({ preventScroll: true });
  rail?.classList.remove('is-open');
  menu?.setAttribute('aria-expanded', 'false');
  syncMobileRailAccessibility();
}

function setRoute(route, { pushHash = false, focusHeading = true } = {}) {
  const validRoute = Object.hasOwn(routeMeta, route) ? route : 'overview';
  const routeChanged = $('.workspace-view.is-active')?.dataset.view !== validRoute;
  let activeView;
  $$('.workspace-view').forEach(view => {
    const active = view.dataset.view === validRoute;
    if (active) activeView = view;
    view.classList.toggle('is-active', active);
    view.setAttribute('aria-hidden', String(!active));
  });
  $$('[data-route]').forEach(link => {
    const active = link.dataset.route === validRoute;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const [label, title] = routeMeta[validRoute];
  $('#workspaceSection').textContent = label;
  $('#workspaceTitle').textContent = title;
  document.title = `CollegeTab — ${label}`;

  if (pushHash && location.hash !== `#${validRoute}`) history.pushState(null, '', `#${validRoute}`);
  if (focusHeading && (routeChanged || pushHash)) {
    const heading = document.getElementById(activeView?.getAttribute('aria-labelledby'));
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  closeMobileRail();
  if (!routeChanged && !pushHash) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('reduce-motion');
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
}

function budgetComplete(school) {
  const b = school?.scenario?.budget || {};
  const valuesReady=BUDGET_CATEGORIES.every(key => Number.isFinite(b[key]) && b[key] >= 0);
  const ratesReady=BUDGET_CATEGORIES.every(key => Number.isFinite(b.inflationRates?.[key]) && b.inflationRates[key] >= 0 && b.inflationRates[key] <= 20);
  const stateAligned=!b.sourceState || !school?.scenario?.workState || b.sourceState===school.scenario.workState;
  return valuesReady && ratesReady && stateAligned;
}
function careerLoansComplete(school) {
  if (!school?.scenario?.startSalary && school?.scenario?.startSalary !== 0) return false;
  if (!school?.scenario?.workState) return false;
  const built = scenarioInputForSchool(school);
  const missing = window.CollegeTabFinancialEngine?.scenarioCompleteness?.(built.input)?.missing || [];
  return !missing.some(item => String(item).startsWith('college.') || String(item).startsWith('loan.') || String(item).startsWith('career.') || String(item).startsWith('ages.'));
}
function savingsComplete() {
  const p = plan.projection || {};
  const rates = p.contributionRates || {};
  const ratesReady = ['k401','hsa','roth','brokerage'].every(key => Number.isFinite(rates[key]) && rates[key] >= 0 && rates[key] <= 100);
  return p.savingsConfirmed===true && Number.isFinite(p.emergencyMonths) && Number.isFinite(p.cashHysaRate) && Number.isFinite(p.investmentReturnRate) && ratesReady && !(rates.k401>0 && p.k401Available===false) && !(rates.hsa>0 && p.hsaCoverage==='none');
}
function readiness() {
  const profileDone = Boolean(plan.profile.role && plan.profile.startYear && plan.profile.yearsEnrolled);
  const schoolDone = plan.schools.some(school => { const m=calculateSchoolModel(school); return m.projectedCost != null && m.fundingInputsComplete; });
  const careerDone = plan.schools.some(careerLoansComplete);
  const budgetDone = plan.schools.some(school => careerLoansComplete(school) && budgetComplete(school));
  const savingsDone = savingsComplete();
  // A complete plan is ready to review on Step 06. A second complete plan is
  // optional and only unlocks the side-by-side delta.
  const compareDone = plan.schools.some(school => calculateScenarioForSchool(school).result?.ready);
  const items = {
    profile:{done:profileDone,partial:false}, school:{done:schoolDone,partial:plan.schools.length>0&&!schoolDone},
    career:{done:careerDone,partial:plan.schools.some(s=>s.scenario?.startSalary!=null)&&!careerDone},
    budget:{done:budgetDone,partial:plan.schools.some(s=>Object.values(s.scenario?.budget||{}).some(Number.isFinite))&&!budgetDone},
    savings:{done:savingsDone,partial:false}, compare:{done:compareDone,partial:false}
  };
  const completeCount=Object.values(items).filter(x=>x.done).length;
  return {items,percent:Math.round(completeCount/6*100)};
}
function nextIncompleteRoute() {
  const state=readiness().items;
  if(!state.profile.done) return 'onboarding';
  if(!state.school.done) return 'colleges';
  if(!state.career.done) return 'projection';
  if(!state.budget.done) return 'budget';
  if(!state.savings.done) return 'savings';
  return 'compare';
}
function renderReadiness() {
  const state=readiness();
  $('#readinessPercent').textContent=`${state.percent}%`; $('#readinessBar').style.width=`${state.percent}%`;
  Object.entries(state.items).forEach(([key,item])=>{ const row=$(`[data-readiness="${key}"]`); if(!row)return; row.classList.toggle('is-done',item.done); row.classList.toggle('is-partial',item.partial); const status=$('em',row); status.textContent=item.done?'Complete':item.partial?'In progress':'Not started'; });
  const route=nextIncompleteRoute();
  const copy={
    onboarding:['Start with the basics.','Complete Step 01 once, then move straight into college cost.','Continue to Step 01'],
    colleges:['Price a college path.','Add a school and finish its sourced cost and funding inputs.','Continue to Step 02'],
    projection:['Set career + financing.','Choose the expected work state, starting salary and loan stack for a college path.','Continue to Step 03'],
    budget:['Build the monthly budget.','CollegeTab will preload a state-level monthly allowance that you can change category by category.','Continue to Step 04'],
    savings:['Choose the savings waterfall.','Set the emergency reserve and decide where surplus savings should go after it is full.','Continue to Step 05'],
    compare:['Compare completed paths.','Your setup is ready. Add a second complete path if you want a side-by-side decision.','Continue to Step 06']
  }[route];
  $('#nextActionTitle').textContent=copy[0]; $('#nextActionCopy').textContent=copy[1]; const button=$('#nextActionButton'); button.querySelector('span:first-child').textContent=copy[2]; button.dataset.routeButton=route;
  const hero=$('#heroContinueButton'); if(hero){ hero.dataset.routeButton=route; hero.querySelector('span:first-child').textContent=route==='compare'?'Review your plan':'Continue setup'; }
}

function renderPlanIdentity() {
  $('#railPlanName').textContent = plan.name;
  const nameInput = $('#planNameInput');
  if (nameInput && document.activeElement !== nameInput) nameInput.value = plan.name === 'Untitled plan' ? '' : plan.name;
  $('#metricColleges').textContent = plan.schools.length ? String(plan.schools.length) : '—';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

function sourceValue(record, key) {
  const value = record?.costs?.[key]?.value;
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}


function costHistoryBoundary(school) {
  return window.CollegeTabData?.costHistoryBoundary?.(school?.unitId || school?.record?.unitId) || null;
}

function comparableCostHistory(school) {
  const rows = school?.record?.history || [];
  const boundary = costHistoryBoundary(school);
  return boundary ? rows.filter(row => Number(row?.year) >= boundary.firstComparableYear) : rows;
}

function selectedCostSources(school) {
  const record = school?.record;
  const residency = school?.cost?.residency === 'out_of_state' ? 'out_of_state' : 'in_state';
  const living = school?.cost?.living || 'oncampus';
  const tuitionKey = residency === 'out_of_state' ? 'tuitionFeesOutOfState' : 'tuitionFeesInState';
  const roomKey = living === 'oncampus' ? 'roomBoardOnCampus' : living === 'offcampus' ? 'roomBoardOffCampus' : null;
  const otherKey = living === 'oncampus' ? 'otherExpensesOnCampus' : living === 'offcampus' ? 'otherExpensesOffCampus' : 'otherExpensesWithFamily';

  const completeHistory = comparableCostHistory(school)
    .slice()
    .sort((a, b) => Number(b.year) - Number(a.year))
    .find(entry => {
      if (!roomKey) return false;
      return [entry?.[tuitionKey]?.value, entry?.[roomKey]?.value, entry?.booksSupplies?.value, entry?.[otherKey]?.value]
        .every(value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0);
    });

  if (completeHistory) {
    return {
      tuitionFees: Number(completeHistory[tuitionKey].value),
      roomBoard: Number(completeHistory[roomKey].value),
      booksSupplies: Number(completeHistory.booksSupplies.value),
      otherCombined: Number(completeHistory[otherKey].value),
      tuitionSource: completeHistory[tuitionKey].source,
      roomSource: completeHistory[roomKey].source,
      booksSource: completeHistory.booksSupplies.source,
      otherSource: completeHistory[otherKey].source,
      tuitionKey,
      roomKey,
      otherKey,
      alignedAcademicYear: completeHistory.label,
      sourceMode: 'latest_complete_history'
    };
  }

  const boundary = costHistoryBoundary(school);
  const currentSource = key => {
    const item = key ? record?.costs?.[key] : null;
    if (!item || (boundary && (sourceAcademicStartYear(item.source) ?? 0) < boundary.firstComparableYear)) return null;
    return item.source || null;
  };
  const currentValue = key => !boundary || currentSource(key) ? sourceValue(record, key) : null;
  return {
    tuitionFees: currentValue(tuitionKey),
    roomBoard: roomKey ? currentValue(roomKey) : null,
    booksSupplies: currentValue('booksSupplies'),
    otherCombined: currentValue(otherKey),
    tuitionSource: currentSource(tuitionKey),
    roomSource: currentSource(roomKey),
    booksSource: currentSource('booksSupplies'),
    otherSource: currentSource(otherKey),
    tuitionKey,
    roomKey,
    otherKey,
    alignedAcademicYear: '',
    sourceMode: 'latest_alias'
  };
}

function sourceAcademicStartYear(source) {
  const match = String(source?.academicYear || '').match(/^(20\d{2})-/);
  return match ? Number(match[1]) : null;
}

function historyAnnualCost(entry, school) {
  const residency = school?.cost?.residency === 'out_of_state' ? 'out_of_state' : 'in_state';
  const living = school?.cost?.living || 'oncampus';
  const tuition = entry?.[residency === 'out_of_state' ? 'tuitionFeesOutOfState' : 'tuitionFeesInState']?.value;
  const books = entry?.booksSupplies?.value;
  const room = living === 'oncampus' ? entry?.roomBoardOnCampus?.value : living === 'offcampus' ? entry?.roomBoardOffCampus?.value : null;
  const other = living === 'oncampus' ? entry?.otherExpensesOnCampus?.value : living === 'offcampus' ? entry?.otherExpensesOffCampus?.value : entry?.otherExpensesWithFamily?.value;
  const rawValues = [tuition, room, books, other];
  if (rawValues.some(value => value === null || value === undefined || value === '')) return null;
  const values = rawValues.map(value => Number(value));
  if (values.some(value => !Number.isFinite(value) || value < 0)) return null;
  return values.reduce((sum, value) => sum + value, 0);
}

function historicalGrowthForSchool(school) {
  const observations = comparableCostHistory(school)
    .map(entry => ({ year: Number(entry.year), label: entry.label, value: historyAnnualCost(entry, school) }))
    .filter(item => Number.isInteger(item.year) && Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => a.year - b.year);
  const recent = observations.slice(-6);
  if (recent.length < 2) return { rate: null, period: '', observations: recent };
  const first = recent[0];
  const last = recent[recent.length - 1];
  const years = last.year - first.year;
  if (years <= 0 || first.value <= 0 || last.value <= 0) return { rate: null, period: '', observations: recent };
  const rate = window.CollegeTabCostMath?.cagr(first.value, last.value, years);
  if (!Number.isFinite(rate) || rate > 1) return { rate: null, period: '', observations: recent };
  return { rate, period: `${first.label} → ${last.label}`, observations: recent };
}

function calculateSchoolModel(school) {
  const source = selectedCostSources(school);
  const overrides = school?.cost?.overrides || {};
  const splitTuition = overrides.tuition != null && overrides.mandatoryFees != null;
  const splitOther = overrides.transportation != null && overrides.personalExpenses != null;
  const tuitionFees = overrides.tuitionFeesTotal ?? (splitTuition ? overrides.tuition + overrides.mandatoryFees : source.tuitionFees);
  const roomBoard = overrides.roomBoard != null ? overrides.roomBoard : source.roomBoard;
  const booksSupplies = overrides.booksSupplies != null ? overrides.booksSupplies : source.booksSupplies;
  const otherExpenses = splitOther ? overrides.transportation + overrides.personalExpenses : source.otherCombined;
  const components = [tuitionFees, roomBoard, booksSupplies, otherExpenses];
  const annualCost = window.CollegeTabCostMath?.sumComplete(components) ?? null;
  const complete = annualCost != null;
  const history = historicalGrowthForSchool(school);
  const growthRate = school?.cost?.growthRate != null ? school.cost.growthRate / 100 : history.rate;
  const years = Number(school?.cost?.years || plan.profile.yearsEnrolled || inferSchoolYears(school?.record) || 0);
  const validYears = Number.isInteger(years) && years >= 1 && years <= 8 ? years : 0;
  const hasCostOverride = overrides.tuitionFeesTotal != null || splitTuition || overrides.roomBoard != null || overrides.booksSupplies != null || splitOther;
  const sourceYears = [source.tuitionSource, source.roomSource, source.booksSource, source.otherSource]
    .map(sourceAcademicStartYear)
    .filter(Number.isInteger);
  const sameKnownSourceYear = !hasCostOverride && sourceYears.length === 4 && new Set(sourceYears).size === 1;
  const projectionBaseYear = sameKnownSourceYear ? sourceYears[0] : CURRENT_YEAR;
  const projectionStartYear = plan.profile.startYear ? Number(plan.profile.startYear) : null;
  const projectedCost = annualCost != null && growthRate != null && validYears && Number.isInteger(projectionStartYear)
    ? window.CollegeTabCostMath?.projectTotal({
        annualCost,
        annualGrowthRate: growthRate,
        baseYear: projectionBaseYear,
        startYear: projectionStartYear,
        attendanceYears: validYears
      }) ?? null
    : null;
  const grantsAnnual = overrides.grantsScholarships;
  const firstYearGrant = overrides.firstYearGrant ?? 0;
  const familyAnnual = overrides.familyContribution;
  const fundingInputsComplete = grantsAnnual != null && familyAnnual != null;
  const funding = validYears && fundingInputsComplete
    ? window.CollegeTabCostMath?.fundingTotal({ grantsAnnual, firstYearGrant, familyAnnual, attendanceYears: validYears }) ?? null
    : null;
  const financingInputs = { annualCost, growthRate, projectionBaseYear, projectionStartYear, validYears, grantsAnnual, firstYearGrant, familyAnnual };
  // A surplus in one attendance year must not hide a shortfall in another.
  const afterGrants = projectedCost != null && grantsAnnual != null
    ? projectUpfrontCollegeCosts(financingInputs, 0)?.totalBorrowedPrincipal ?? null
    : null;
  const upfrontFinancing = projectedCost != null && fundingInputsComplete
    ? projectUpfrontCollegeCosts(financingInputs)
    : null;
  const borrowing = upfrontFinancing?.totalBorrowedPrincipal ?? null;
  return {
    source,
    splitTuition,
    splitOther,
    tuitionFees,
    roomBoard,
    booksSupplies,
    otherExpenses,
    annualCost,
    history,
    growthRate,
    validYears,
    projectionBaseYear,
    projectionStartYear,
    projectedCost,
    afterGrants,
    funding,
    borrowing,
    annualFunding: upfrontFinancing?.rows || [],
    grantsAnnual,
    firstYearGrant,
    familyAnnual,
    fundingInputsComplete,
    hasCostOverride,
    sourceYearAligned: sameKnownSourceYear,
    complete
  };
}

function formatMoneyOrDash(value) {
  return Number.isFinite(value) ? money.format(Math.round(value)) : '—';
}

function sourceText(source) {
  if (!source) return 'Source unavailable';
  const bits = [source.provider, source.dataset, source.variable, source.academicYear].filter(Boolean);
  return bits.join(' · ');
}

function inferSchoolYears(record) {
  const degree = Number(record?.identity?.predominantDegreeCode);
  if (degree === 3) return '4';
  if (degree === 2) return '2';
  if (degree === 1) return '1';
  return '';
}

function renderSchoolList() {
  const shell = $('#schoolList');
  if (!shell) return;
  const count = plan.schools.length;
  $('#collegeCountLabel').textContent = `${count} ${count === 1 ? 'school' : 'schools'} added`;

  if (!count) {
    selectedSchoolId = '';
    shell.innerHTML = `
      <div class="school-empty">
        <div class="empty-graphic" aria-hidden="true"></div>
        <div><h3>NO SCHOOLS YET.</h3><p>Search the federal database above. CollegeTab stores the school by IPEDS UNITID so later data refreshes do not depend on matching a name.</p></div>
      </div>`;
    return;
  }

  if (!plan.schools.some(school => school.id === selectedSchoolId)) selectedSchoolId = plan.schools[0].id;

  shell.innerHTML = `<div class="school-items">${plan.schools.map((school, index) => {
    const model = calculateSchoolModel(school);
    const location = school.location || [school.record?.identity?.city, school.record?.identity?.state].filter(Boolean).join(', ') || 'Location unavailable';
    const hasFederalCosts = Boolean(Object.values(school.record?.costs || {}).some(item => item?.value != null) || school.record?.history?.length);
    const costStatus = model.complete && model.hasCostOverride ? 'COSTS INCLUDE OVERRIDES'
      : model.complete ? 'COST DATA'
      : hasFederalCosts ? 'COST INPUTS NEEDED' : 'COST SOURCE NEEDED';
    return `
    <article class="school-item${school.id === selectedSchoolId ? ' is-selected' : ''}" data-school-id="${escapeHtml(school.id)}" data-select-school="${escapeHtml(school.id)}" tabindex="0" role="button" aria-pressed="${school.id === selectedSchoolId}">
      <span class="school-item__num">${String(index + 1).padStart(2, '0')}</span>
      <div><strong>${escapeHtml(school.name)}</strong><small class="school-item__location">${escapeHtml(location)}${school.unitId ? ` · UNITID ${escapeHtml(school.unitId)}` : ''}</small></div>
      <div class="school-item__cost"><b>${formatMoneyOrDash(model.annualCost)}</b><small>current annual</small></div>
      <span class="school-item__status${model.complete ? ' is-ready' : ''}">${costStatus}</span>
      <button class="school-remove" type="button" aria-label="Remove ${escapeHtml(school.name)}" data-remove-school="${escapeHtml(school.id)}">×</button>
    </article>`;
  }).join('')}</div>`;
}

function setFormValue(id, value, placeholder = '') {
  const input = document.getElementById(id);
  if (!input) return;
  input.placeholder = placeholder;
  if (document.activeElement !== input) {
    input.value = value == null ? '' : String(value);
    input.removeAttribute('aria-invalid');
  }
}

function renderSourceLedger(school, model) {
  const body = $('#sourceLedgerBody');
  if (!body) return;
  const record = school.record;
  const fields = [
    ['Canonical institution ID', { provider: 'IPEDS / NCES', variable: 'UNITID', academicYear: '', releaseDate: window.CollegeTabData?.DATASET_RELEASE_DATE, note: 'Stable institution key used by CollegeTab.' }, school.unitId || '—'],
    ['Tuition + required fees', model.source.tuitionSource, formatMoneyOrDash(model.source.tuitionFees)],
    ['Room + board', model.source.roomSource, formatMoneyOrDash(model.source.roomBoard)],
    ['Books + supplies', model.source.booksSource, formatMoneyOrDash(model.source.booksSupplies)],
    ['Other expenses', model.source.otherSource, formatMoneyOrDash(model.source.otherCombined)]
  ];
  body.className = 'source-ledger-body';
  body.innerHTML = fields.map(([label, source, value]) => `
    <div class="source-row">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
      <p>${escapeHtml(source ? sourceText(source) + (source.note ? ` — ${source.note}` : '') : 'No federal value is available for this selected context; use a verified school-published value or user override.')}</p>
      <time>${escapeHtml(source?.releaseDate || '—')}</time>
    </div>`).join('');
}

function renderAnnualFunding(model) {
  const note = $('#annualFundingNote');
  const body = $('#annualFundingYears');
  if (!note || !body) return;
  const rows = model.annualFunding;
  body.hidden = !rows.length;
  note.textContent = rows.length
    ? 'Only funding used toward each year’s costs is shown. The gap is before loan fees and interest.'
    : 'Complete the cost projection and enter annual grants and family contribution to see the breakdown. Enter $0 when none is expected.';
  body.innerHTML = rows.map(row => `
    <li class="annual-funding-year">
      <strong>Year ${row.academicYearIndex} · ${row.calendarStartYear}–${String(row.calendarStartYear + 1).slice(-2)}</strong>
      <dl>
        <div><dt>Projected cost</dt><dd>${formatMoneyOrDash(row.cost)}</dd></div>
        <div><dt>Grants applied</dt><dd>${formatMoneyOrDash(row.grants)}</dd></div>
        <div><dt>Family contribution applied</dt><dd>${formatMoneyOrDash(row.familyContribution)}</dd></div>
        <div class="annual-funding-gap"><dt>Funding gap</dt><dd>${formatMoneyOrDash(row.borrowedPrincipal)}</dd></div>
      </dl>
    </li>`).join('');
}

function renderCostOutputs(school = plan.schools.find(item => item.id === selectedSchoolId)) {
  if (!school) return;
  const model = calculateSchoolModel(school);
  $('#tuitionEntryStatus').textContent = school.cost.overrides.tuitionFeesTotal != null
    ? `Using the combined override: ${formatMoneyOrDash(model.tuitionFees)}. Clear it to use the separate entries or federal figure.`
    : model.splitTuition ? 'Using both separate overrides below.'
      : model.source.tuitionFees != null ? 'Using the federal tuition and fees figure above.'
        : 'No federal tuition figure is available. Enter the combined amount or fill in both separate fields.';
  $('#annualCostOutput').textContent = formatMoneyOrDash(model.annualCost);
  $('#annualCostNote').textContent = model.complete
    ? `${school.cost.residency === 'out_of_state' ? 'Out-of-state' : 'In-state'} · ${school.cost.living === 'oncampus' ? 'on campus' : school.cost.living === 'offcampus' ? 'off campus' : 'with family'}${model.hasCostOverride ? ' · includes user override(s), treated as current-year values' : model.source.alignedAcademicYear ? ` · latest complete federal year ${model.source.alignedAcademicYear}` : ' · latest available federal values'}.`
    : 'One or more costs are missing. If federal figures are unavailable, enter the amounts from the school’s cost estimate.';
  $('#projectedCostOutput').textContent = formatMoneyOrDash(model.projectedCost);
  if (!Number.isInteger(model.projectionStartYear)) $('#projectedCostNote').textContent = 'Set the college start year in Setup.';
  else if (!model.validYears) $('#projectedCostNote').textContent = 'Choose expected years of attendance.';
  else if (model.growthRate == null) $('#projectedCostNote').textContent = 'Enter a growth rate or load enough historical observations.';
  else $('#projectedCostNote').textContent = `${model.validYears} year${model.validYears === 1 ? '' : 's'} · ${(model.growthRate * 100).toFixed(1)}% annual growth${plan.profile.startYear ? ` · starts ${plan.profile.startYear}` : ''}${model.sourceYearAligned ? ` · baseline ${model.projectionBaseYear}-${String(model.projectionBaseYear + 1).slice(-2)}` : ' · mixed/latest source vintages treated as current baseline'}.`;
  $('#fundingOutput').textContent = formatMoneyOrDash(model.funding);
  $('#fundingNote').textContent = model.fundingInputsComplete ? 'Total entered across all years. The gap applies funding separately each year.' : 'Enter both values explicitly; use $0 when none is expected.';
  $('#borrowingOutput').textContent = formatMoneyOrDash(model.borrowing);
  if (model.projectedCost == null) $('#borrowingNote').textContent = 'Complete the cost projection first.';
  else if (!model.fundingInputsComplete) {
    const missing = [
      model.grantsAnnual == null && 'annual grants and scholarships',
      model.familyAnnual == null && 'annual family contribution'
    ].filter(Boolean).join(' and ');
    $('#borrowingNote').textContent = `Enter ${missing}. Enter $0 if none.`;
  } else $('#borrowingNote').textContent = 'Adds each year’s uncovered costs, before loan fees and interest. Unused funding does not carry into later years.';
  renderAnnualFunding(model);
  renderSourceLedger(school, model);
}

function renderCollegeCostWorkspace() {
  const workspace = $('#collegeCostWorkspace');
  if (!workspace) return;
  const school = plan.schools.find(item => item.id === selectedSchoolId);
  if (!school) {
    workspace.hidden = true;
    return;
  }
  workspace.hidden = false;
  const model = calculateSchoolModel(school);
  const record = school.record;
  const identity = record?.identity || {};
  $('#costWorkspaceHeading').textContent = school.name.toUpperCase();
  $('#costWorkspaceMeta').textContent = school.unitId ? `IPEDS UNITID ${school.unitId} · ${identity.ownership || school.ownership || 'OWNERSHIP UNAVAILABLE'}` : 'UNVERIFIED MANUAL RECORD';
  $('#costWorkspaceLocation').textContent = [identity.city, identity.state].filter(Boolean).join(', ') || school.location || 'Location unavailable';
  const dataStatus = $('#costDataStatus');
  const hasFederalCosts = Boolean(Object.values(record?.costs || {}).some(item => item?.value != null) || record?.history?.length);
  if (model.complete && model.hasCostOverride) {
    dataStatus.textContent = 'COSTS INCLUDE OVERRIDES';
    dataStatus.className = 'cost-data-status fl-status fl-status--good';
  } else if (hasFederalCosts) {
    dataStatus.textContent = record?.historyError ? 'FEDERAL COSTS · HISTORY LIMITED' : 'FEDERAL COST DATA';
    dataStatus.className = `cost-data-status fl-status ${record?.historyError ? 'fl-status--warning' : 'fl-status--good'}`;
  } else {
    dataStatus.textContent = record?.unitId ? 'UNITID VERIFIED · COST SOURCE NEEDED' : 'SOURCE NEEDED';
    dataStatus.className = 'cost-data-status fl-status fl-status--danger';
  }

  $('#costResidency').value = school.cost.residency;
  $('#costLiving').value = school.cost.living;
  $('#costYears').value = school.cost.years || plan.profile.yearsEnrolled || inferSchoolYears(record);

  const inState = sourceValue(record, 'tuitionFeesInState');
  const outState = sourceValue(record, 'tuitionFeesOutOfState');
  const residencyDifference = inState != null && outState != null ? outState - inState : null;
  $('#residencyHelp').textContent = residencyDifference != null && residencyDifference !== 0
    ? `Federal reported difference: ${money.format(Math.abs(residencyDifference))} ${residencyDifference > 0 ? 'more for out-of-state' : 'less for out-of-state'}. Eligibility remains school-specific.`
    : 'No federal residency price difference is reported for this institution; eligibility rules can still vary.';

  $('#tuitionCombinedDisplay').textContent = formatMoneyOrDash(model.source.tuitionFees);
  $('#otherCombinedDisplay').textContent = formatMoneyOrDash(model.source.otherCombined);
  $('#tuitionCombinedSource').textContent = sourceText(model.source.tuitionSource);
  $('#otherCombinedSource').textContent = sourceText(model.source.otherSource);

  const overrides = school.cost.overrides;
  setFormValue('costTuitionFeesTotal', overrides.tuitionFeesTotal, 'Leave blank if not using a combined amount');
  setFormValue('costTuition', overrides.tuition, 'Leave blank if using a combined amount');
  setFormValue('costMandatoryFees', overrides.mandatoryFees, 'Leave blank unless verified');
  setFormValue('costRoomBoard', overrides.roomBoard ?? model.source.roomBoard, model.source.roomBoard == null ? 'No federal value — enter override' : '');
  setFormValue('costBooks', overrides.booksSupplies ?? model.source.booksSupplies, model.source.booksSupplies == null ? 'No federal value — enter override' : '');
  setFormValue('costTransportation', overrides.transportation, 'Leave blank to preserve federal combined total');
  setFormValue('costPersonal', overrides.personalExpenses, 'Leave blank to preserve federal combined total');
  setFormValue('costGrants', overrides.grantsScholarships, '0');
  setFormValue('costFirstYearGrant', overrides.firstYearGrant, 'Optional');
  setFormValue('costFamily', overrides.familyContribution, '0');
  setFormValue('costGrowthRate', school.cost.growthRate, model.history.rate != null ? (model.history.rate * 100).toFixed(1) : 'Enter rate');

  $('#roomBoardSource').textContent = overrides.roomBoard != null ? 'USER OVERRIDE' : sourceText(model.source.roomSource);
  $('#booksSource').textContent = overrides.booksSupplies != null ? 'USER OVERRIDE' : sourceText(model.source.booksSource);
  $('[data-reset-cost="roomBoard"]').disabled = model.source.roomBoard == null;
  $('[data-reset-cost="booksSupplies"]').disabled = model.source.booksSupplies == null;

  $('#historicalGrowthDisplay').textContent = model.history.rate != null ? `${(model.history.rate * 100).toFixed(1)}% / YR` : '—';
  const boundary = costHistoryBoundary(school);
  const growthPeriod = $('#historicalGrowthPeriod');
  if (model.history.rate != null) {
    growthPeriod.textContent = `${model.history.period} CAGR · ${model.history.observations.length} usable annual observations.`;
    if (boundary) growthPeriod.textContent += ' Predecessor institution prices are excluded.';
  } else if (school.cost.living === 'withfamily') {
    growthPeriod.textContent = 'Federal history does not include comparable housing costs for living with family. Enter a growth-rate override to continue.';
  } else if (record?.historyError) {
    growthPeriod.textContent = 'Historical federal data could not be loaded. Enter a projection growth-rate override to continue.';
  } else if (boundary || record?.history?.length) {
    growthPeriod.textContent = 'Not enough comparable cost history. Enter a projection growth-rate override to continue.';
  } else {
    growthPeriod.textContent = 'No comparable history is available yet. You can enter a growth-rate override.';
  }

  renderCostOutputs(school);
}

function projectUpfrontCollegeCosts(model, familyAnnual = model?.familyAnnual) {
  return window.CollegeTabFinancialEngine?.projectCollegeFinancing?.({
    annualCost: model?.annualCost,
    annualGrowthRate: model?.growthRate,
    baseYear: model?.projectionBaseYear,
    startYear: model?.projectionStartYear,
    attendanceYears: model?.validYears,
    grantsAnnual: model?.grantsAnnual,
    firstYearGrant: model?.firstYearGrant ?? 0,
    familyAnnual,
    loanApr: 0,
    interestAccruesInSchool: false,
    graceMonths: 0
  });
}

function annualFundingNeedsForModel(model) {
  const financing = projectUpfrontCollegeCosts(model);
  return Array.isArray(financing?.rows) ? financing.rows.map(row => ({
    academicYearIndex: row.academicYearIndex,
    calendarStartYear: row.calendarStartYear,
    netNeed: row.borrowedPrincipal
  })) : [];
}

function effectiveLoanRows(school, model) {
  const scenario = school?.scenario || normalizeScenario({});
  const needs = annualFundingNeedsForModel(model);
  if (!needs.length || !['dependent','independent','dependent_plus_denied'].includes(scenario.dependencyStatus)) return scenario.loanRows || [];
  if (scenario.fundingPreference === 'custom' && Array.isArray(scenario.loanRows) && scenario.loanRows.length === needs.length) return scenario.loanRows;
  const preference = scenario.fundingPreference === 'custom' ? 'private' : scenario.fundingPreference;
  const suggested = window.CollegeTabLoanEngine?.buildAutomaticLoanPlan?.({
    annualFundingNeeds: needs,
    dependencyStatus: scenario.dependencyStatus,
    priorFederalStudentPrincipal: scenario.priorFederalStudentPrincipal || 0,
    priorFederalSubsidizedPrincipal: scenario.priorFederalSubsidizedPrincipal || 0,
    remainingGapSource: preference,
    privateApr: scenario.privateAprAssumption == null ? null : scenario.privateAprAssumption / 100,
    privateFeeRate: scenario.privateFeeRateAssumption == null ? null : scenario.privateFeeRateAssumption / 100
  });
  return suggested ? suggested.map(row => ({
    ...row,
    directApr: row.directApr * 100,
    parentPlusApr: row.parentPlusApr * 100,
    directFeeRate: row.directFeeRate * 100,
    parentPlusFeeRate: row.parentPlusFeeRate * 100,
    privateApr: row.privateApr == null ? null : row.privateApr * 100,
    privateFeeRate: row.privateFeeRate == null ? null : row.privateFeeRate * 100
  })) : [];
}

function scenarioInputForSchool(school, projectionOverride = null) {
  const model = calculateSchoolModel(school);
  const scenario = school?.scenario || normalizeScenario({});
  const shared = projectionOverride ? normalizeProjection(projectionOverride) : (plan.projection || normalizeProjection({}));
  const rows = effectiveLoanRows(school, model);
  return {
    model,
    input: {
      college: {
        annualCost: model.annualCost,
        annualGrowthRate: model.growthRate,
        baseYear: model.projectionBaseYear,
        startYear: model.projectionStartYear,
        attendanceYears: model.validYears || null,
        grantsAnnual: model.grantsAnnual,
        ...(model.firstYearGrant > 0 ? { firstYearGrant: model.firstYearGrant } : {}),
        familyAnnual: model.familyAnnual
      },
      financing: {
        dependencyStatus: scenario.dependencyStatus,
        priorFederalStudentPrincipal: scenario.priorFederalStudentPrincipal,
        priorFederalSubsidizedPrincipal: scenario.priorFederalSubsidizedPrincipal,
        priorParentPlusPrincipal: scenario.priorParentPlusPrincipal,
        extraMonthlyPayment: scenario.extraMonthlyPayment,
        annualLoans: rows.map(row => ({
          academicYearIndex: row.academicYearIndex,
          calendarStartYear: row.calendarStartYear,
          subsidizedGross: row.subsidizedGross,
          unsubsidizedGross: row.unsubsidizedGross,
          parentPlusGross: row.parentPlusGross,
          privateGross: row.privateGross,
          directApr: row.directApr / 100,
          parentPlusApr: row.parentPlusApr / 100,
          directFeeRate: row.directFeeRate / 100,
          parentPlusFeeRate: row.parentPlusFeeRate / 100,
          privateApr: row.privateApr == null ? null : row.privateApr / 100,
          privateFeeRate: row.privateFeeRate == null ? null : row.privateFeeRate / 100
        })),
        privateTerms: {
          termMonths: scenario.privateTermYears * 12,
          graceMonths: scenario.privateGraceMonths,
          inSchoolPaymentMode: scenario.privateInSchoolPaymentMode,
          capitalizeAtRepayment: scenario.privateCapitalizeAtRepayment
        }
      },
      career: {
        startSalary: scenario.startSalary,
        salaryGrowthRate: shared.salaryGrowthRate / 100,
        workState: scenario.workState,
        filingStatus: shared.filingStatus,
        localIncomeTaxRate: scenario.localIncomeTaxRate / 100
      },
      expenses: {
        monthly: Object.fromEntries(BUDGET_CATEGORIES.map(key => [key, scenario.budget[key]])),
        inflationRates: Object.fromEntries(BUDGET_CATEGORIES.map(key => [key, scenario.budget.inflationRates[key] / 100]))
      },
      economy: { inflationRate: shared.inflationRate / 100 },
      wealth: {
        employerContributionRate: shared.employerContributionRate / 100,
        investmentReturnRate: shared.investmentReturnRate / 100,
        emergencyMonths: shared.emergencyMonths,
        cashHysaRate: shared.cashHysaRate / 100,
        k401Available: shared.k401Available,
        hsaCoverage: shared.hsaCoverage,
        contributionRates: { ...shared.contributionRates },
        startingEmergencySavings: shared.startingEmergencySavings,
        startingCash: shared.startingCash,
        starting401k: shared.starting401k,
        startingHsa: shared.startingHsa,
        startingRoth: shared.startingRoth,
        startingBrokerage: shared.startingBrokerage,
        confirmed: shared.savingsConfirmed === true
      },
      ages: { graduationAge: shared.graduationAge, targetAge: shared.targetAge },
      taxPolicy: { indexRate: shared.inflationRate / 100 }
    }
  };
}

function calculateScenarioForSchool(school) {
  if (!school || !window.CollegeTabFinancialEngine?.projectScenario) return { result: null, model: null, input: null };
  const built = scenarioInputForSchool(school);
  return { ...built, result: window.CollegeTabFinancialEngine.projectScenario(built.input) };
}

const SCENARIO_MISSING_LABELS = {
  'college.annualCost': 'complete annual college cost',
  'college.annualGrowthRate': 'college cost-growth rate',
  'college.baseYear': 'college cost base year',
  'college.startYear': 'college start year',
  'college.attendanceYears': 'years of attendance',
  'college.grantsAnnual': 'recurring grants / scholarships (enter $0 if none)',
  'college.firstYearGrant': 'first-year-only grant amount',
  'college.familyAnnual': 'family contribution (enter $0 if none)',
  'loan.dependencyStatus': 'federal dependency status',
  'loan.priorFederalStudentPrincipal': 'prior federal student debt',
  'loan.priorFederalSubsidizedPrincipal': 'prior subsidized federal principal',
  'loan.priorParentPlusPrincipal': 'prior Parent PLUS borrowing for this student',
  'loan.existingLoanDetailsRequired': 'detailed terms for existing federal loans (prior balances cannot be safely blended)',
  'loan.annualLoans': 'annual federal/private loan plan',
  'loan.privateApr': 'private-loan APR',
  'loan.privateFeeRate': 'private-loan origination fee',
  'loan.privateTermMonths': 'private-loan repayment term',
  'loan.privateGraceMonths': 'private-loan grace period',
  'loan.privateInSchoolPaymentMode': 'private in-school payment choice',
  'loan.privateCapitalization': 'private interest-capitalization choice',
  'loan.directAggregateLimit': 'federal Direct aggregate limit',
  'loan.subsidizedAggregateLimit': 'subsidized aggregate limit',
  'loan.parentPlusAggregateLimit': 'Parent PLUS aggregate limit',
  'career.startSalary': 'starting salary',
  'career.salaryGrowthRate': 'salary-growth assumption',
  'career.workState': 'work state',
  'career.filingStatus': 'tax filing status',
  'expenses.monthly.food': 'monthly food allowance',
  'expenses.monthly.housing': 'monthly housing allowance',
  'expenses.monthly.transportation': 'monthly transportation allowance',
  'expenses.monthly.healthcare': 'monthly healthcare allowance',
  'expenses.monthly.entertainment': 'monthly entertainment allowance',
  'expenses.monthly.charity': 'monthly charity allowance',
  'expenses.monthly.misc': 'monthly miscellaneous allowance',
  'expenses.inflationRates.housing': 'housing inflation rate',
  'expenses.inflationRates.food': 'food inflation rate',
  'expenses.inflationRates.transportation': 'transportation inflation rate',
  'expenses.inflationRates.healthcare': 'healthcare inflation rate',
  'expenses.inflationRates.entertainment': 'entertainment inflation rate',
  'expenses.inflationRates.charity': 'charity inflation rate',
  'expenses.inflationRates.misc': 'miscellaneous inflation rate',
  'economy.inflationRate': 'inflation assumption',
  'wealth.cashHysaRate': 'cash / HYSA yield assumption',
  'wealth.k401Available': '401(k) availability',
  'wealth.hsaCoverage': 'HSA eligibility',
  'savings.confirmed': 'confirm savings preferences in Step 05',
  'savings.contributionRates': 'valid savings slider settings',
  'savings.k401': 'valid 401(k) slider setting',
  'savings.hsa': 'valid HSA slider setting',
  'savings.roth': 'valid Roth IRA slider setting',
  'savings.brokerage': 'valid brokerage slider setting',
  'savings.k401Unavailable': 'set 401(k) to $0 or enable 401(k) access',
  'savings.hsaIneligible': 'set HSA to $0 or choose HSA eligibility',
  'wealth.employerContributionRate': 'employer retirement contribution',
  'wealth.investmentReturnRate': 'investment-return assumption',
  'wealth.emergencyMonths': 'emergency-reserve target',
  'ages.graduationAge': 'graduation age',
  'ages.targetAge': 'target age',
  'ages.targetAge>graduationAge': 'target age after graduation age'
};

function scenarioMissingCopy(result, max = 5) {
  const items = (result?.missing || []).map(key => {
    if (SCENARIO_MISSING_LABELS[key]) return SCENARIO_MISSING_LABELS[key];
    const yearMatch = String(key).match(/^loan\.year(\d+)\.(.+)$/);
    if (yearMatch) {
      const labels = { directAnnualLimit: 'federal Direct annual limit exceeded', subsidizedAnnualLimit: 'subsidized annual limit exceeded', parentPlusAnnualLimit: 'Parent PLUS annual limit exceeded', parentPlusIndependent: 'Parent PLUS used for an independent student', directApr: 'Direct Loan APR', directFeeRate: 'Direct Loan origination fee', parentPlusApr: 'Parent PLUS APR', parentPlusFeeRate: 'Parent PLUS origination fee', privateApr: 'private-loan APR', privateFeeRate: 'private-loan origination fee (enter 0 if none)', unfunded: 'unfunded college cost remains', overfunded: 'loan plan exceeds the funding need' };
      if (['privateApr','privateFeeRate','unfunded'].includes(yearMatch[2])) return labels[yearMatch[2]];
      return `year ${yearMatch[1]}: ${labels[yearMatch[2]] || yearMatch[2]}`;
    }
    return key;
  });
  const uniqueItems = [...new Set(items)];
  if (!uniqueItems.length) return 'Scenario inputs are incomplete.';
  const visible = uniqueItems.slice(0, max);
  const remainder = uniqueItems.length - visible.length;
  return `${visible.join(' · ')}${remainder > 0 ? ` · +${remainder} more` : ''}`;
}

function setMetric(id, value, formatter = formatMoneyOrDash) {
  const node = document.getElementById(id);
  if (node) node.textContent = value == null ? '—' : formatter(value);
}

function formatAge(value) {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function renderScenarioReadiness(node, school, bundle, side, firstModelReady = false) {
  if (!node) return;
  if (!school) {
    node.className = 'scenario-readiness scenario-readiness--empty';
    node.innerHTML = side === 'b'
      ? '<span class="fl-mono">SECOND MODEL OPTIONAL</span><strong>ADD ANOTHER COLLEGE TO COMPARE.</strong><small>' + (firstModelReady ? 'Your first plan is ready. Add a second school only if you want to compare.' : 'Complete your first school’s plan before comparing it with another.') + '</small>'
      : '<span class="fl-mono">MODEL INCOMPLETE</span><strong>ADD A COLLEGE.</strong><small>Choose a college path before building this scenario.</small>';
    return;
  }
  if (bundle.result?.ready) {
    node.className = `scenario-readiness scenario-readiness--ready scenario-readiness--${side}`;
    node.innerHTML = `<span class="fl-mono">MODEL READY · ${escapeHtml(bundle.result.fingerprint)}</span><strong>${escapeHtml(school.name)}</strong><small>All required scenario inputs are present. Recalculates deterministically from the stored assumptions.</small><button type="button" data-edit-scenario="${escapeHtml(school.id)}">EDIT MODEL →</button>`;
  } else {
    node.className = 'scenario-readiness scenario-readiness--missing';
    node.innerHTML = `<span class="fl-mono">INPUTS REQUIRED</span><strong>${escapeHtml(school.name)}</strong><small>${escapeHtml(scenarioMissingCopy(bundle.result))}</small><button type="button" data-edit-scenario="${escapeHtml(school.id)}">COMPLETE MODEL →</button>`;
  }
}

function renderCompare() {
  ensureCompareSelection();
  const selectA = $('#compareSelectA');
  const selectB = $('#compareSelectB');
  const ids = plan.schools.map(school => school.id);

  function optionsFor(side) {
    if (!plan.schools.length) return '<option value="">Add a college first</option>';
    const selected = side === 'a' ? plan.compare.aId : plan.compare.bId;
    const other = side === 'a' ? plan.compare.bId : plan.compare.aId;
    const placeholder = side === 'b' && plan.schools.length < 2 ? '<option value="">Add another college</option>' : '';
    return `${placeholder}${plan.schools.map(school => {
      const disabled = plan.schools.length > 1 && school.id === other;
      return `<option value="${escapeHtml(school.id)}"${school.id === selected ? ' selected' : ''}${disabled ? ' disabled' : ''}>${escapeHtml(school.name)}</option>`;
    }).join('')}`;
  }

  if (selectA) { selectA.innerHTML = optionsFor('a'); selectA.disabled = ids.length === 0; }
  if (selectB) { selectB.innerHTML = optionsFor('b'); selectB.disabled = ids.length < 2; }

  const a = plan.schools.find(school => school.id === plan.compare.aId);
  const b = plan.schools.find(school => school.id === plan.compare.bId);
  const bundleA = calculateScenarioForSchool(a);
  const bundleB = calculateScenarioForSchool(b);
  const resultA = bundleA.result;
  const resultB = bundleB.result;

  const headA = $('#compareHeadA');
  const headB = $('#compareHeadB');
  if (headA) headA.innerHTML = `<b>${a ? escapeHtml(a.name) : 'School A'}</b><small>${resultA?.ready ? escapeHtml(resultA.fingerprint) : a ? 'Model inputs required' : 'Add a college'}</small>`;
  if (headB) headB.innerHTML = `<b>${b ? escapeHtml(b.name) : 'School B'}</b><small>${resultB?.ready ? escapeHtml(resultB.fingerprint) : b ? 'Model inputs required' : 'Add another college'}</small>`;
  renderScenarioReadiness($('#compareReadinessA'), a, bundleA, 'a');
  renderScenarioReadiness($('#compareReadinessB'), b, bundleB, 'b', resultA?.ready === true);

  const compareYears = [];
  for (const [side, school, bundle] of [['A', a, bundleA], ['B', b, bundleB]]) {
    const costs = bundle.model || (school ? calculateSchoolModel(school) : null);
    const years = costs?.validYears || null;
    compareYears.push(years);
    setMetric(`compareYears${side}`, years, value => value ? `${value} year${value === 1 ? '' : 's'}` : '—');
    setMetric(`compareTotalCost${side}`, costs?.projectedCost);
    setMetric(`compareAfterGrants${side}`, costs?.afterGrants);
    setMetric(`compareFundingGap${side}`, costs?.borrowing);
  }
  const durationNote = $('#compareDurationNote');
  const differentDurations = compareYears.every(Boolean) && compareYears[0] !== compareYears[1];
  if (durationNote) durationNote.hidden = !differentDurations;
  $('#compareMetrics')?.setAttribute('aria-describedby', differentDurations ? 'compareMissingNote compareCostNote compareDurationNote' : 'compareMissingNote compareCostNote');

  const map = [
    ['compareDebt', r => r.college.graduationDebt, formatMoneyOrDash],
    ['compareFederalDebt', r => r.loan.student.federalDebtAtGraduation, formatMoneyOrDash],
    ['comparePrivateDebt', r => r.loan.student.privateDebtAtGraduation, formatMoneyOrDash],
    ['compareParentDebt', r => r.loan.parent.debtAtGraduation, formatMoneyOrDash],
    ['compareSalary', r => r.firstYear.salary, formatMoneyOrDash],
    ['compareTakeHome', r => r.firstYear.monthlyTakeHome, formatMoneyOrDash],
    ['compareLoanPayment', r => r.firstYear.monthlyLoanPayment, formatMoneyOrDash],
    ['compareDebtFree', r => r.debtFreeAge, formatAge],
    ['compareNetWorth', r => r.targetNetWorth, formatMoneyOrDash],
    ['compareFamilyOpportunity', r => r.familyContributionOpportunityCostAtTarget, formatMoneyOrDash]
  ];
  for (const [prefix, getter, formatter] of map) {
    setMetric(`${prefix}A`, resultA?.ready ? getter(resultA) : null, formatter);
    setMetric(`${prefix}B`, resultB?.ready ? getter(resultB) : null, formatter);
  }

  const targetAge = plan.projection?.targetAge || 40;
  $('#compareNetWorthLabel').textContent = `Net worth at age ${targetAge}`;
  $('#compareFamilyOpportunityLabel').textContent = `Family contribution future value at age ${targetAge}`;
  const verdict = $('#comparisonVerdict');
  if (verdict) {
    if (resultA?.ready && resultB?.ready) {
      const comparison = window.CollegeTabFinancialEngine.compareScenarios(resultA, resultB);
      const leader = comparison.wealthLeader === 'tie' ? null : comparison.wealthLeader === 'left' ? a : b;
      verdict.className = 'scenario-verdict scenario-verdict--ready';
      verdict.innerHTML = `<span class="fl-mono">MODELED NET-WORTH GAP AT AGE ${targetAge}</span><strong>${leader ? `${escapeHtml(leader.name)} LEADS BY ${formatMoneyOrDash(Math.abs(comparison.netWorthDelta))}` : 'MODELED NET WORTH IS EVEN'}</strong><small>That gap comes only from the inputs in these two models. Cost, debt, salary and cash-flow tradeoffs can point in different directions; CollegeTab does not convert them into an overall school ranking.</small>`;
    } else if (resultA?.ready || resultB?.ready) {
      const readySchool = resultA?.ready ? a : b;
      verdict.className = 'scenario-verdict scenario-verdict--ready';
      verdict.innerHTML = `<span class="fl-mono">PLAN READY</span><strong>${escapeHtml(readySchool.name)} IS COMPLETE.</strong><small>Add or finish a second college model to unlock the long-range side-by-side difference. Your completed model does not need more input.</small>`;
    } else {
      verdict.className = 'scenario-verdict';
      verdict.innerHTML = '<span class="fl-mono">SCENARIO SIGNAL</span><strong>COMPARE COSTS AS YOU GO.</strong><small>Costs and funding gaps appear as you enter them. Complete a scenario to see loan repayment and long-term estimates. A second school is optional.</small>';
    }
  }
}

function ensureProjectionSelection() {
  const ids = plan.schools.map(school => school.id);
  if (!ids.includes(projectionSchoolId)) projectionSchoolId = plan.compare?.aId && ids.includes(plan.compare.aId) ? plan.compare.aId : (ids[0] || '');
}

function stateOptions(selected = '') {
  const states = Object.entries(window.CollegeTabStateTaxData2026?.STATES || {})
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  return `<option value="">Choose state</option>${states.map(([code, item]) => `<option value="${escapeHtml(code)}"${code === selected ? ' selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}`;
}

function setFormElementValue(form, name, value) {
  const input = form?.elements?.[name];
  if (!input || document.activeElement === input) return;
  input.value = value == null ? '' : String(value);
}

function updateSimpleLoanControls(form, { requiresPrivate = null, borrowingRequired = true } = {}) {
  if (!form) return;
  const dependency = form.elements.dependencyStatus?.value || '';
  const preference = form.elements.fundingPreference?.value || 'private';
  const parentPlusOption = form.elements.fundingPreference?.querySelector?.('option[value="parent_plus"]');
  if (parentPlusOption) parentPlusOption.disabled = dependency !== 'dependent';
  if (preference === 'parent_plus' && dependency !== 'dependent') form.elements.fundingPreference.value = 'private';
  const activePreference = form.elements.fundingPreference?.value || 'private';
  const showPrivate = borrowingRequired && (activePreference === 'private' || requiresPrivate === true);
  const privateFields = $('#simplePrivateFields');
  if (privateFields) privateFields.hidden = !showPrivate;
  for (const name of ['privateAprAssumption','privateFeeRateAssumption']) {
    const input = form.elements[name];
    if (input) input.required = showPrivate;
  }
}

function renderSimpleLoanSummary(node, { needs = [], rows = [], check = null, preference = 'private' } = {}) {
  if (!node) return;
  if (!needs.length) {
    node.className = 'simple-loan-summary is-warn';
    node.innerHTML = '<p><b>COST INPUTS NEEDED</b><small>Complete the college-cost step first so CollegeTab can build the annual financing plan.</small></p>';
    return;
  }
  const totals = rows.reduce((sum, row) => ({
    direct: sum.direct + (row.subsidizedGross || 0) + (row.unsubsidizedGross || 0),
    parentPlus: sum.parentPlus + (row.parentPlusGross || 0),
    private: sum.private + (row.privateGross || 0)
  }), { direct: 0, parentPlus: 0, private: 0 });
  const netNeed = needs.reduce((sum, row) => sum + (row.netNeed || 0), 0);
  const missingPrivateTerms = totals.private > 0.005 && rows.some(row => row.privateGross > 0.005 && (row.privateApr == null || row.privateFeeRate == null));
  const status = check?.ready
    ? ['READY TO SAVE', 'CollegeTab built the annual borrowing plan automatically.']
    : missingPrivateTerms
      ? ['ONE DETAIL LEFT', 'Enter one estimated private-loan APR and fee above. CollegeTab will apply them across the generated annual tranches.']
      : preference === 'federal_only'
        ? ['GAP STILL OPEN', 'Federal Direct Loans do not cover the full cost. Choose Parent PLUS or private borrowing, or increase aid/family contribution.']
        : ['REVIEW NEEDED', scenarioMissingCopy({ missing: check?.errors || [] }, 3)];
  node.className = `simple-loan-summary${check?.ready ? ' is-ready' : ' is-warn'}`;
  node.innerHTML = `<div><span class="fl-mono">TOTAL COST GAP</span><strong>${formatMoneyOrDash(netNeed)}</strong></div><div><span class="fl-mono">FEDERAL DIRECT</span><strong>${formatMoneyOrDash(totals.direct)}</strong></div><div><span class="fl-mono">PARENT PLUS</span><strong>${formatMoneyOrDash(totals.parentPlus)}</strong></div><div><span class="fl-mono">PRIVATE</span><strong>${formatMoneyOrDash(totals.private)}</strong></div><p><b>${escapeHtml(status[0])}</b><small>${escapeHtml(status[1])}</small></p>`;
}

function currentLoanRowsFromForm(form, fallbackRows = []) {
  const table = $('#loanPlanTable');
  if (!form || !table) return fallbackRows;
  const rowNodes = $$('[data-loan-year]', table);
  if (!rowNodes.length) return fallbackRows;
  const rates = new Map($$('[data-rate-year]', $('#loanRateTable')).map(node => [Number(node.dataset.rateYear), {
    directApr: nullableNumber($('[data-rate-field="directApr"]', node)?.value, 0, 100, 3) ?? 6.52,
    parentPlusApr: nullableNumber($('[data-rate-field="parentPlusApr"]', node)?.value, 0, 100, 3) ?? 9.07,
    directFeeRate: nullableNumber($('[data-rate-field="directFeeRate"]', node)?.value, 0, 25, 3) ?? 1.057,
    parentPlusFeeRate: nullableNumber($('[data-rate-field="parentPlusFeeRate"]', node)?.value, 0, 25, 3) ?? 4.228,
    privateApr: nullableNumber($('[data-rate-field="privateApr"]', node)?.value, 0, 100, 3),
    privateFeeRate: nullableNumber($('[data-rate-field="privateFeeRate"]', node)?.value, 0, 25, 3)
  }]));
  return rowNodes.map((node, index) => {
    const yearIndex = Number(node.dataset.loanYear) || index + 1;
    const prior = fallbackRows.find(row => Number(row.academicYearIndex) === yearIndex) || {};
    const rate = rates.get(yearIndex) || prior;
    return {
      academicYearIndex: yearIndex,
      calendarStartYear: Number(node.dataset.calendarYear) || prior.calendarStartYear || CURRENT_YEAR + index,
      subsidizedGross: nullableMoney($('[data-loan-field="subsidizedGross"]', node)?.value, 100000) ?? 0,
      unsubsidizedGross: nullableMoney($('[data-loan-field="unsubsidizedGross"]', node)?.value, 100000) ?? 0,
      parentPlusGross: nullableMoney($('[data-loan-field="parentPlusGross"]', node)?.value, 100000) ?? 0,
      privateGross: nullableMoney($('[data-loan-field="privateGross"]', node)?.value, 500000) ?? 0,
      directApr: rate.directApr ?? 6.52,
      parentPlusApr: rate.parentPlusApr ?? 9.07,
      directFeeRate: rate.directFeeRate ?? 1.057,
      parentPlusFeeRate: rate.parentPlusFeeRate ?? 4.228,
      privateApr: rate.privateApr ?? null,
      privateFeeRate: rate.privateFeeRate ?? null
    };
  });
}

function loanRowsForEngine(rows = []) {
  return rows.map(row => ({
    ...row,
    directApr: row.directApr / 100,
    parentPlusApr: row.parentPlusApr / 100,
    directFeeRate: row.directFeeRate / 100,
    parentPlusFeeRate: row.parentPlusFeeRate / 100,
    privateApr: row.privateApr == null ? null : row.privateApr / 100,
    privateFeeRate: row.privateFeeRate == null ? null : row.privateFeeRate / 100
  }));
}

function loanRowFundingStatus(row, need) {
  const Loan = window.CollegeTabLoanEngine;
  if (!Loan) return { delta: null, label: 'ENGINE UNAVAILABLE', className: 'is-warn' };
  if ((row.privateGross || 0) > 0.005 && (row.privateApr == null || row.privateFeeRate == null)) {
    return { delta: null, label: 'ENTER PRIVATE APR + FEE', className: 'is-warn' };
  }
  const directNet = Loan.netFromGross((row.subsidizedGross || 0) + (row.unsubsidizedGross || 0), (row.directFeeRate || 0) / 100) || 0;
  const plusNet = Loan.netFromGross(row.parentPlusGross || 0, (row.parentPlusFeeRate || 0) / 100) || 0;
  const privateNet = Loan.netFromGross(row.privateGross || 0, ((row.privateFeeRate ?? 0) / 100)) || 0;
  const delta = (need?.netNeed || 0) - directNet - plusNet - privateNet;
  if (Math.abs(delta) <= 1) return { delta, label: 'FULLY FUNDED', className: 'is-good' };
  if (delta > 0) return { delta, label: `${money.format(delta)} UNFUNDED`, className: 'is-warn' };
  return { delta, label: `${money.format(Math.abs(delta))} OVER`, className: 'is-warn' };
}

function renderLoanPlanner(school, { preserveDomRows = false } = {}) {
  const table = $('#loanPlanTable');
  const rateShell = $('#loanRateTable');
  const status = $('#loanPlanStatus');
  const summary = $('#simpleLoanSummary');
  const form = $('#projectionScenarioForm');
  if (!table || !rateShell || !status || !form) return;
  if (!school) {
    table.innerHTML = '<p class="loan-plan-empty">Choose a college to build its financing stack.</p>';
    rateShell.innerHTML = '';
    status.textContent = '';
    if (summary) summary.innerHTML = '';
    return;
  }
  const model = calculateSchoolModel(school);
  const needs = annualFundingNeedsForModel(model);
  const scenario = school.scenario || normalizeScenario({});
  if (!needs.length || model.borrowing == null) {
    updateSimpleLoanControls(form, { borrowingRequired: false });
    table.innerHTML = '<p class="loan-plan-empty">Complete the college-cost workflow first. CollegeTab needs the annual funding gap before it can build loan tranches.</p>';
    rateShell.innerHTML = '';
    status.textContent = '';
    renderSimpleLoanSummary(summary);
    return;
  }
  if (model.borrowing <= 0.01) {
    updateSimpleLoanControls(form, { borrowingRequired: false });
    table.innerHTML = '<p class="loan-plan-empty">This college path has no modeled borrowing requirement after grants and family contribution. No loan assumptions are required.</p>';
    rateShell.innerHTML = '';
    status.className = 'loan-plan-status is-good';
    status.textContent = 'NO STUDENT OR PARENT BORROWING REQUIRED UNDER THE CURRENT COLLEGE-COST INPUTS.';
    renderSimpleLoanSummary(summary, { needs, rows: [], check: { ready: true }, preference: form.elements.fundingPreference?.value || scenario.fundingPreference });
    return;
  }
  const dependency = form.elements.dependencyStatus?.value || scenario.dependencyStatus;
  if (!['dependent','independent','dependent_plus_denied'].includes(dependency)) {
    table.innerHTML = '<p class="loan-plan-empty">Choose federal dependency status above. CollegeTab will then build a conservative federal-first starting plan you can override year by year.</p>';
    rateShell.innerHTML = '';
    status.className = 'loan-plan-status is-warn';
    status.textContent = 'DEPENDENCY STATUS IS REQUIRED BECAUSE FEDERAL DIRECT LOAN LIMITS DIFFER.';
    renderSimpleLoanSummary(summary, { needs, rows: [], preference: form.elements.fundingPreference?.value || scenario.fundingPreference });
    return;
  }
  const prior = nullableMoney(form.elements.priorFederalStudentPrincipal?.value, 1000000) ?? scenario.priorFederalStudentPrincipal ?? 0;
  const priorSubsidized = nullableMoney(form.elements.priorFederalSubsidizedPrincipal?.value, 1000000) ?? scenario.priorFederalSubsidizedPrincipal ?? 0;
  const priorParentPlus = nullableMoney(form.elements.priorParentPlusPrincipal?.value, 1000000) ?? scenario.priorParentPlusPrincipal ?? 0;
  updateSimpleLoanControls(form);
  const fundingPreference = form.elements.fundingPreference?.value || scenario.fundingPreference;
  const privateAprAssumption = nullableNumber(form.elements.privateAprAssumption?.value, 0, 100, 3);
  const privateFeeRateAssumption = nullableNumber(form.elements.privateFeeRateAssumption?.value, 0, 25, 3);
  const fallbackRows = effectiveLoanRows({ ...school, scenario: { ...scenario, dependencyStatus: dependency, priorFederalStudentPrincipal: prior, priorFederalSubsidizedPrincipal: priorSubsidized, priorParentPlusPrincipal: priorParentPlus, fundingPreference, privateAprAssumption, privateFeeRateAssumption } }, model);
  const rows = preserveDomRows ? currentLoanRowsFromForm(form, fallbackRows) : fallbackRows;
  updateSimpleLoanControls(form, { requiresPrivate: fundingPreference !== 'custom' && rows.some(row => row.privateGross > 0.005) });
  table.innerHTML = `
    <div class="loan-plan-row loan-plan-row--head"><span>Year</span><span>Net need</span><span>Direct subsidized</span><span>Direct unsubsidized</span><span>Parent PLUS</span><span>Private</span><span>Status</span></div>
    ${rows.map((row, index) => {
      const need = needs[index] || { netNeed: 0 };
      const funding = loanRowFundingStatus(row, need);
      const limit = window.CollegeTabLoanEngine?.annualLimit?.(dependency, row.academicYearIndex);
      return `<div class="loan-plan-row" data-loan-year="${row.academicYearIndex}" data-calendar-year="${row.calendarStartYear}">
        <div class="loan-plan-cell"><span>YEAR ${row.academicYearIndex}</span><strong>${escapeHtml(String(row.calendarStartYear))}</strong></div>
        <div class="loan-plan-cell loan-plan-cell--need"><span>AFTER AID + FAMILY</span><strong>${formatMoneyOrDash(need.netNeed)}</strong></div>
        <label class="loan-plan-cell loan-plan-cell--sub"><span>MAX ${formatMoneyOrDash(limit?.subsidized)}</span><input class="fl-input" data-loan-field="subsidizedGross" aria-label="Year ${row.academicYearIndex} Direct Subsidized gross loan" type="number" min="0" max="100000" step="50" value="${row.subsidizedGross || 0}"></label>
        <label class="loan-plan-cell loan-plan-cell--unsub"><span>DIRECT TOTAL MAX ${formatMoneyOrDash(limit?.combined)}</span><input class="fl-input" data-loan-field="unsubsidizedGross" aria-label="Year ${row.academicYearIndex} Direct Unsubsidized gross loan" type="number" min="0" max="100000" step="50" value="${row.unsubsidizedGross || 0}"></label>
        <label class="loan-plan-cell loan-plan-cell--plus"><span>${dependency === 'dependent' ? 'PARENT DEBT' : 'NOT AVAILABLE'}</span><input class="fl-input" data-loan-field="parentPlusGross" aria-label="Year ${row.academicYearIndex} Parent PLUS gross loan" type="number" min="0" max="20000" step="50" value="${row.parentPlusGross || 0}" ${dependency !== 'dependent' ? 'disabled' : ''}></label>
        <label class="loan-plan-cell loan-plan-cell--private"><span>STUDENT PRIVATE</span><input class="fl-input" data-loan-field="privateGross" aria-label="Year ${row.academicYearIndex} private gross loan" type="number" min="0" max="500000" step="50" value="${Math.round((row.privateGross || 0) * 100) / 100}"></label>
        <div class="loan-plan-cell loan-plan-cell--status ${funding.className}"><span>NET PROCEEDS</span><strong>${escapeHtml(funding.label)}</strong></div>
      </div>`;
    }).join('')}`;
  rateShell.innerHTML = `<div class="loan-rate-grid">
    <div class="loan-rate-row loan-rate-row--head"><span>Year</span><span>Direct APR</span><span>Direct fee</span><span>Parent PLUS APR</span><span>PLUS fee</span><span>Private APR</span><span>Private fee</span><span>Source status</span></div>
    ${rows.map(row => `<div class="loan-rate-row" data-rate-year="${row.academicYearIndex}">
      <strong>YEAR ${row.academicYearIndex}</strong>
      <label><input class="fl-input" data-rate-field="directApr" aria-label="Year ${row.academicYearIndex} Direct Loan APR" type="number" min="0" max="100" step="0.01" value="${row.directApr}"></label>
      <label><input class="fl-input" data-rate-field="directFeeRate" aria-label="Year ${row.academicYearIndex} Direct Loan fee" type="number" min="0" max="25" step="0.001" value="${row.directFeeRate}"></label>
      <label><input class="fl-input" data-rate-field="parentPlusApr" aria-label="Year ${row.academicYearIndex} Parent PLUS APR" type="number" min="0" max="100" step="0.01" value="${row.parentPlusApr}"></label>
      <label><input class="fl-input" data-rate-field="parentPlusFeeRate" aria-label="Year ${row.academicYearIndex} Parent PLUS fee" type="number" min="0" max="25" step="0.001" value="${row.parentPlusFeeRate}"></label>
      <label><input class="fl-input" data-rate-field="privateApr" aria-label="Year ${row.academicYearIndex} private loan APR" type="number" min="0" max="100" step="0.01" placeholder="${row.privateGross > 0 ? 'Required' : '—'}" value="${row.privateApr ?? ''}"></label>
      <label><input class="fl-input" data-rate-field="privateFeeRate" aria-label="Year ${row.academicYearIndex} private loan fee" type="number" min="0" max="25" step="0.001" placeholder="${row.privateGross > 0 ? 'Enter 0 if none' : '—'}" value="${row.privateFeeRate ?? ''}"></label>
      <small>${row.calendarStartYear === 2026 ? 'Federal: current 2026–27 inputs' : 'Federal: 2026–27 proxy'} · ${row.privateGross > 0 ? 'Private: lender terms required' : 'Private: unused'}</small>
    </div>`).join('')}
  </div>`;

  const loanInputRows = loanRowsForEngine(rows);
  const check = window.CollegeTabLoanEngine?.validateLoanPlan?.({
    annualFundingNeeds: needs,
    dependencyStatus: dependency,
    priorFederalStudentPrincipal: prior,
    priorFederalSubsidizedPrincipal: priorSubsidized,
    priorParentPlusPrincipal: priorParentPlus,
    annualLoans: loanInputRows,
    privateTerms: {
      termMonths: (nullableNumber(form.elements.privateTermYears?.value, 1, 50, 0) ?? scenario.privateTermYears) * 12,
      graceMonths: nullableNumber(form.elements.privateGraceMonths?.value, 0, 60, 0) ?? scenario.privateGraceMonths,
      inSchoolPaymentMode: form.elements.privateInSchoolPaymentMode?.value || scenario.privateInSchoolPaymentMode,
      capitalizeAtRepayment: (form.elements.privateCapitalizeAtRepayment?.value || (scenario.privateCapitalizeAtRepayment ? 'yes' : 'no')) === 'yes'
    }
  });
  if (check?.ready) {
    const priorNeedsDetail = prior > 0.01 || priorParentPlus > 0.01;
    status.className = priorNeedsDetail ? 'loan-plan-status is-warn' : 'loan-plan-status is-good';
    status.textContent = priorNeedsDetail
      ? 'NEW BORROWING PASSES LIMIT CHECKS · DETAILED EXISTING-LOAN TERMS ARE REQUIRED BEFORE REPAYMENT / NET-WORTH PROJECTION.'
      : (check.warnings?.length ? `PLAN FUNDS EVERY YEAR · ${check.warnings.join(' ')}` : 'PLAN FUNDS EVERY MODELED YEAR AND PASSES CURRENT FEDERAL LIMIT CHECKS.');
  } else {
    status.className = 'loan-plan-status is-warn';
    status.textContent = scenarioMissingCopy({ missing: check?.errors || [] }, 10).toUpperCase();
  }
  renderSimpleLoanSummary(summary, { needs, rows, check, preference: fundingPreference });
}

function fillProjectionForms(school) {
  const sharedForm = $('#projectionSharedForm');
  const scenarioForm = $('#projectionScenarioForm');
  const shared = plan.projection || normalizeProjection({});
  if (sharedForm) {
    for (const key of ['graduationAge','targetAge','filingStatus','salaryGrowthRate','inflationRate']) {
      setFormElementValue(sharedForm, key, shared[key]);
    }
  }
  if (scenarioForm) {
    const disabled = !school;
    $$('input, select, button', scenarioForm).forEach(node => { node.disabled = disabled; });
    const scenario = school?.scenario || normalizeScenario({});
    const stateSelect = scenarioForm.elements.workState;
    if (stateSelect && document.activeElement !== stateSelect) stateSelect.innerHTML = stateOptions(scenario.workState);
    setFormElementValue(scenarioForm, 'startSalary', scenario.startSalary);
    setFormElementValue(scenarioForm, 'localIncomeTaxRate', scenario.localIncomeTaxRate);
    setFormElementValue(scenarioForm, 'dependencyStatus', scenario.dependencyStatus);
    setFormElementValue(scenarioForm, 'priorFederalStudentPrincipal', scenario.priorFederalStudentPrincipal);
    setFormElementValue(scenarioForm, 'priorFederalSubsidizedPrincipal', scenario.priorFederalSubsidizedPrincipal);
    setFormElementValue(scenarioForm, 'priorParentPlusPrincipal', scenario.priorParentPlusPrincipal);
    setFormElementValue(scenarioForm, 'fundingPreference', scenario.fundingPreference);
    setFormElementValue(scenarioForm, 'privateAprAssumption', scenario.privateAprAssumption);
    setFormElementValue(scenarioForm, 'privateFeeRateAssumption', scenario.privateFeeRateAssumption);
    setFormElementValue(scenarioForm, 'privateTermYears', scenario.privateTermYears);
    setFormElementValue(scenarioForm, 'privateGraceMonths', scenario.privateGraceMonths);
    setFormElementValue(scenarioForm, 'privateInSchoolPaymentMode', scenario.privateInSchoolPaymentMode);
    setFormElementValue(scenarioForm, 'privateCapitalizeAtRepayment', scenario.privateCapitalizeAtRepayment ? 'yes' : 'no');
    setFormElementValue(scenarioForm, 'extraMonthlyPayment', scenario.extraMonthlyPayment);
    updateSimpleLoanControls(scenarioForm);
    renderLoanPlanner(school);
    const help = $('#projectionScenarioHelp');
    if (help) help.textContent = school
      ? `${school.name} keeps its own salary, work location, and annual federal/private loan stack.`
      : 'Choose a college above. Each school keeps its own salary, work location, and year-by-year loan stack.';
  }
}

function renderProjectionAudit(school, bundle) {
  const body = $('#projectionAuditBody');
  if (!body || !bundle.result?.ready) return;
  const result = bundle.result;
  const first = result.timeline[0];
  const retirementCapped = result.timeline.some(row => row.retirementDetail?.contributionCapped);
  const rows = result.timeline.map(row => `<tr><td>${escapeHtml(String(row.taxYear))}</td><td>${formatAge(row.ageEnd)}</td><td>${formatMoneyOrDash(row.salary)}</td><td>${formatMoneyOrDash(row.takeHome)}</td><td>${formatMoneyOrDash(row.loanPayments)}</td><td>${formatMoneyOrDash(row.loanBalance)}</td><td>${formatMoneyOrDash(row.netWorth)}</td></tr>`).join('');
  body.innerHTML = `
    <div class="audit-grid">
      <div><span class="fl-mono">ENGINE</span><strong>${escapeHtml(result.engineVersion)}</strong><small>${escapeHtml(result.fingerprint)}</small></div>
      <div><span class="fl-mono">FEDERAL TAX BASE</span><strong>2026 CURRENT LAW</strong><small>Future brackets + standard deduction use the model inflation rate as a current-law planning projection.</small></div>
      <div><span class="fl-mono">STATE TAX</span><strong>${escapeHtml(first?.taxDetail?.state?.stateName || school?.scenario?.workState || '—')}</strong><small>2026 wage-income planning baseline. Future thresholds are inflation-projected for comparison; local tax is only included when entered.</small></div>
      <div><span class="fl-mono">LOAN ENGINE</span><strong>${escapeHtml(result.loan?.engineVersion || 'TRANCHE MODEL')}</strong><small>Direct Subsidized, Direct Unsubsidized, private, and Parent PLUS are modeled as separate obligations.</small></div>
    </div>
    <div class="audit-formulas">
      <p><b>College inflation:</b> annual cost compounds by the selected college cost-growth rate from its projection base year.</p>
      <p><b>Loan disbursement timing:</b> each academic year's gross borrowing is modeled as two equal disbursements near the beginning of fall and spring terms. This is a planning convention until exact disbursement dates are available.</p>
      <p><b>Direct Subsidized:</b> no interest is charged in the model while the student is enrolled at least half-time or during the standard six-month grace period.</p>
      <p><b>Direct Unsubsidized:</b> interest begins with each modeled disbursement and continues through school and grace. Unpaid federal interest is tracked separately from principal unless a capitalization event is explicitly modeled.</p>
      <p><b>Private loans:</b> each academic-year private tranche uses its own entered lender APR and origination fee. The current scenario applies the entered private repayment term, in-school payment behavior, grace/deferment period, and capitalization setting across those tranches. Deferred private loans accrue interest during school; interest-only private loans report the in-school cash outflow instead of carrying that interest into graduation debt.</p>
      <p><b>Parent PLUS:</b> Parent PLUS is parent debt, not student debt. When used, CollegeTab assumes the parent requests in-school deferment plus six months after enrollment ends. Interest accrues during deferment and unpaid deferred interest is capitalized when modeled repayment begins.</p>
      <p><b>Repayment baseline:</b> new 2026+ federal Direct loans use the current-law Tiered Standard fixed-payment baseline. The repayment term is selected automatically from the borrower's modeled Direct principal balance: 10, 15, 20, or 25 years. Income-based RAP is not silently assumed.</p>
      <p><b>Origination fees:</b> Direct Loan, Parent PLUS, and entered private-loan fees reduce net proceeds delivered toward the college funding gap while the borrower still owes the gross amount borrowed. 2026–27 uses the current federal fee inputs; later first-disbursement fee schedules remain editable planning assumptions. A private tranche requires an explicit fee value, including 0% when the lender charges none.</p>
      <p><b>Federal rate years:</b> the 2026–27 federal interest rates are treated as exact for that award year. Later award-year rates are unknown and use the current rates only as editable planning proxies.</p>
      ${result.loan?.interest?.privateInterestPaidInSchool > 0 ? `<p class="audit-warning"><b>Private in-school cash outflow:</b> ${formatMoneyOrDash(result.loan.interest.privateInterestPaidInSchool)} of private-loan interest is modeled as paid before graduation. CollegeTab reports that cash outflow but does not guess whether the student or family paid it, so it is not silently deducted from either party's post-graduation assets.</p>` : ''}
      <p><b>Take-home:</b> gross wages − employee retirement contribution − modeled federal income tax − state/local income tax − FICA. Married-filing-jointly currently assumes the modeled salary is the household's only wage income.</p>
      <p><b>Sectional living-cost inflation:</b> housing, food, transportation, healthcare, entertainment, charity, and miscellaneous allowances each compound by their own saved annual rate. The starting values are editable July 2026 BLS category-CPI planning proxies, not forecasts. Entertainment and charity inflate with the monthly budget but remain outside the emergency-reserve target.</p>
      <p><b>401(k) first:</b> the employee's traditional 401(k) slider is applied before income taxes. Its annual maximum is the lower of the year-specific legal limit and the tax-aware amount that still covers modeled expenses and required student-loan payments. Federal and eligible state income taxes are then recalculated; FICA is not reduced.</p>
      <p><b>Dynamic post-tax sliders:</b> after any cash deficit and emergency-reserve gap, HSA, Roth IRA, and taxable-brokerage sliders use sequential dollar maximums based on the remaining cash and year-specific account limits. Cash/HYSA receives every unassigned dollar. HSA cash-flow tax benefits are not credited, so that contribution remains conservative.</p>
      <p><b>Retirement + wealth:</b> employee deferrals and the flat employer-contribution assumption are capped by modeled qualified-plan limits. Retirement and investments use the selected nominal return.</p>
      <p><b>Net worth:</b> retirement + taxable investments + emergency savings − cash deficit − remaining modeled student-loan balance.</p>
      <p><b>Family contribution opportunity cost:</b> each family contribution is grown from its modeled payment timing to the target age at the selected investment return. It is a counterfactual future value, not another cost charged by CollegeTab.</p>
      <p><b>Not included:</b> federal/state tax credits, itemized deductions, special deductions, spouse wages, investment tax drag, Social Security benefits, home equity/mortgage amortization, the Repayment Assistance Plan (RAP), forgiveness, temporary Auto Pay rate reductions, grandfathered federal-loan exceptions, exact lender variable-rate paths, or exact disbursement dates.</p>
      ${result.loan?.warnings?.length ? `<p class="audit-warning"><b>Loan-model warnings:</b> ${escapeHtml(result.loan.warnings.join(' '))}</p>` : ''}
      <p><b>Future-policy convention:</b> 2026 federal/state thresholds are projected with the model's policy index rate; the Social Security wage base uses that same proxy while the Additional Medicare threshold remains nominal under current law. These are scenario assumptions, not predictions of future legislation.</p>
      ${retirementCapped ? '<p class="audit-warning"><b>Retirement cap applied:</b> at least one modeled year requested contributions above the qualified-plan limits. CollegeTab used the capped contribution in taxes and net-worth calculations.</p>' : ''}
    </div>
    <details class="audit-input"><summary><span class="fl-mono">REPRODUCTION INPUT</span><strong>SHOW CANONICAL INPUT SNAPSHOT →</strong></summary><pre>${escapeHtml(JSON.stringify(result.input, null, 2))}</pre></details>
    <div class="audit-table-wrap"><table class="audit-table"><thead><tr><th>Tax year</th><th>Age</th><th>Salary</th><th>Take-home</th><th>Loan paid</th><th>Loan balance</th><th>Net worth</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderProjection() {
  ensureProjectionSelection();
  const select = $('#projectionSchoolSelect');
  if (select) {
    select.innerHTML = plan.schools.length
      ? plan.schools.map(school => `<option value="${escapeHtml(school.id)}"${school.id === projectionSchoolId ? ' selected' : ''}>${escapeHtml(school.name)}</option>`).join('')
      : '<option value="">Add a college first</option>';
    select.disabled = !plan.schools.length;
  }
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  fillProjectionForms(school);
  const bundle = calculateScenarioForSchool(school);
  const result = bundle.result;
  const empty = $('#projectionEmpty');
  const ready = $('#projectionReady');
  if (!school || !result?.ready) {
    if (empty) empty.hidden = false;
    if (ready) ready.hidden = true;
    const copy = $('#projectionMissingCopy');
    if (copy) copy.textContent = !school
      ? 'Add a college, complete its cost workflow, then build the scenario assumptions.'
      : `Still needed: ${scenarioMissingCopy(result, 8)}.`;
    return;
  }
  if (empty) empty.hidden = true;
  if (ready) ready.hidden = false;
  $('#projectionSchoolName').textContent = school.name;
  $('#projectionFingerprint').textContent = result.fingerprint;
  $('#projectionNetWorthKicker').textContent = `Net worth at age ${result.targetAge}`;
  setMetric('projectionTotalCost', result.college.totalCost);
  setMetric('projectionDebt', result.college.graduationDebt);
  setMetric('projectionFederalDebt', result.loan.student.federalDebtAtGraduation);
  setMetric('projectionPrivateDebt', result.loan.student.privateDebtAtGraduation);
  setMetric('projectionParentDebt', result.loan.parent.debtAtGraduation);
  setMetric('projectionLoanFees', result.loan.fees.totalOriginationFees);
  const federalDebtNote = $('#projectionFederalDebtNote');
  if (federalDebtNote) federalDebtNote.textContent = `Subsidized principal ${formatMoneyOrDash(result.loan.student.subsidizedPrincipalBorrowed)} · Unsubsidized principal ${formatMoneyOrDash(result.loan.student.unsubsidizedPrincipalBorrowed)} · accrued unsub interest ${formatMoneyOrDash(result.loan.student.federalAccruedInterestAtGraduation)}.`;
  const privateDebtNote = $('#projectionPrivateDebtNote');
  if (privateDebtNote) privateDebtNote.textContent = `Private principal ${formatMoneyOrDash(result.loan.student.privatePrincipalBorrowed)} · unpaid interest at graduation ${formatMoneyOrDash(result.loan.student.privateAccruedInterestAtGraduation)}${result.loan.interest.privateInterestPaidInSchool > 0 ? ` · ${formatMoneyOrDash(result.loan.interest.privateInterestPaidInSchool)} interest paid while enrolled` : ''}.`;
  const parentDebtNote = $('#projectionParentDebtNote');
  if (parentDebtNote) parentDebtNote.textContent = result.loan.parent.principalBorrowed > 0 ? `At graduation. Modeled repayment-start balance after post-enrollment deferment: ${formatMoneyOrDash(result.loan.parent.debtAtRepaymentStart)}.` : 'No Parent PLUS modeled in this path.';
  setMetric('projectionTakeHome', result.firstYear.monthlyTakeHome);
  setMetric('projectionDebtFreeAge', result.debtFreeAge, formatAge);
  setMetric('projectionNetWorth', result.targetNetWorth);
  setMetric('projectionFamilyOpportunity', result.familyContributionOpportunityCostAtTarget);
  setMetric('projectionFederalTax', result.firstYear.federalTax);
  setMetric('projectionStateTax', result.firstYear.stateTax);
  setMetric('projectionFicaTax', result.firstYear.ficaTax);
  setMetric('projectionLoanPayment', result.firstYear.monthlyLoanPayment);
  renderProjectionAudit(school, bundle);
}

function renderSaved() {
  const shell = $('#savedList');
  if (!shell) return;
  if (planStorageReadFailed) {
    shell.innerHTML = '<p>Saved plans can’t be displayed right now. This does not mean they were deleted.</p>';
    return;
  }
  const rows = [
    { ...plan, current: true },
    ...savedPlans.filter(item => item.id !== plan.id).map(normalizePlan)
  ];

  shell.innerHTML = rows.map(item => {
    const stamp = new Date(item.updatedAt || item.createdAt || Date.now());
    const when = Number.isNaN(stamp.valueOf()) ? 'Unknown date' : stamp.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const schoolCount = item.schools?.length || 0;
    const actions = item.current
      ? '<button type="button" data-route-button="overview">OPEN →</button>'
      : `<button type="button" data-load-plan="${escapeHtml(item.id)}">LOAD →</button><button class="saved-delete" type="button" data-delete-plan="${escapeHtml(item.id)}">DELETE</button>`;
    return `<article class="saved-item">
      <div><strong>${escapeHtml(item.name || 'Untitled plan')}</strong><small>${schoolCount} ${schoolCount === 1 ? 'school' : 'schools'} · Updated ${escapeHtml(when)}</small></div>
      <span>${item.current ? 'CURRENT' : 'LOCAL SAVE'}</span>
      <div class="saved-item__actions">${actions}</div>
    </article>`;
  }).join('');
}

function fillOnboardingFromPlan() {
  const form = $('#onboardingForm');
  if (!form) return;
  $$('input[name="role"]', form).forEach(input => { input.checked = input.value === plan.profile.role; });
  form.elements.startYear.value = plan.profile.startYear || '';
  form.elements.yearsEnrolled.value = plan.profile.yearsEnrolled || '';
  form.elements.programType.value = plan.profile.programType || '';
  $$('input[name="priorities"]', form).forEach(input => { input.checked = plan.profile.priorities.includes(input.value); });
  $('#planNameInput').value = plan.name === 'Untitled plan' ? '' : plan.name;
}


function scenarioSchoolOptions(selectedId) {
  return plan.schools.length ? plan.schools.map(s=>`<option value="${escapeHtml(s.id)}"${s.id===selectedId?' selected':''}>${escapeHtml(s.name)}</option>`).join('') : '<option value="">Add a college first</option>';
}
function budgetValuesFromForm(form) {
  return Object.fromEntries(BUDGET_CATEGORIES.map(key=>[key, nullableMoney(form.elements[key].value,100000)]));
}
function budgetInflationValuesFromForm(form) {
  return Object.fromEntries(BUDGET_CATEGORIES.map(key=>[key, nullableNumber(form.elements[`${key}InflationRate`]?.value,0,20,2)]));
}
function updateBudgetTotal() {
  const form=$('#budgetForm'); if(!form)return;
  const vals=budgetValuesFromForm(form); const complete=Object.values(vals).every(Number.isFinite);
  $('#budgetMonthlyTotal').textContent=complete?formatMoneyOrDash(Object.values(vals).reduce((a,b)=>a+b,0)):'—';
}
function renderBudget() {
  ensureProjectionSelection();
  const select=$('#budgetSchoolSelect'); if(select){select.innerHTML=scenarioSchoolOptions(projectionSchoolId); select.disabled=!plan.schools.length;}
  const school=plan.schools.find(s=>s.id===projectionSchoolId); const form=$('#budgetForm'); if(!form)return;
  const scenario=school?.scenario||normalizeScenario({}); const preset=window.CollegeTabCostOfLiving2026?.monthlyPreset?.(scenario.workState); const inflationPreset=window.CollegeTabCostOfLiving2026?.inflationPreset?.();
  const hasSaved=budgetComplete(school); const values=hasSaved?scenario.budget:(preset?.categories||{});
  BUDGET_CATEGORIES.forEach(key=>{ setFormElementValue(form,key,values[key]); setFormElementValue(form,`${key}InflationRate`,scenario.budget.inflationRates[key]); });
  const stateName=window.CollegeTabStateTaxData2026?.STATES?.[scenario.workState]?.name;
  const title=$('#budgetPresetTitle'), source=$('#budgetPresetSource'), btn=$('#applyStateBudgetPreset');
  if(title) title.textContent=preset?`${stateName?.toUpperCase()||scenario.workState} · ${formatMoneyOrDash(preset.monthlyTotal)} / MONTH`:'SET A WORK STATE IN STEP 03';
  if(source) source.textContent=preset?`Planning preset: BLS 2024 one-person spending translated with Q1 2026 MERIC/C2ER ${stateName||scenario.workState} cost indices. Edit every amount.`:'CollegeTab needs the expected work state before it can create a geographic preset.';
  if(btn) btn.disabled=!preset;
  const inflationSource=$('#inflationPresetSource'), inflationBtn=$('#applyInflationPreset');
  if(inflationSource) inflationSource.textContent=inflationPreset?'July 2026 BLS 12-month category CPI changes. Transportation and healthcare use services measures; charity and misc use the 2.5% core fallback. Edit any rate.':'Editable annual planning assumptions; the general model rate is used only if a category rate is unavailable.';
  if(inflationBtn) inflationBtn.disabled=!inflationPreset;
  const msg=$('#budgetFormMessage'); if(msg) msg.textContent=hasSaved && scenario.budget.sourceState && scenario.budget.sourceState!==scenario.workState ? 'Your saved budget was created for a different work state. Review it or apply the new state preset.' : (hasSaved?'Saved custom monthly budget.':'State preset loaded as a starting point. Save it or edit it first.');
  updateBudgetTotal();
}
const CONTRIBUTION_SLIDERS = Object.freeze({ k401:'contribution401k', hsa:'contributionHsa', roth:'contributionRoth', brokerage:'contributionBrokerage' });
function contributionRatesFromSliders(form) {
  return Object.fromEntries(Object.entries(CONTRIBUTION_SLIDERS).map(([key,name])=>{
    const input=form.elements[name]; const maximum=Number(input?.max)||0; const value=Number(input?.value)||0;
    const stored=Number(input?.dataset?.rate);
    return [key, nullableNumber(Number.isFinite(stored)?stored:(maximum>0?value/maximum*100:0),0,100,2)??0];
  }));
}
function projectionFromSavingsForm(form, contributionRates, confirmed=true) {
  return normalizeProjection({...plan.projection,
    emergencyMonths:form.elements.emergencyMonths.value,cashHysaRate:form.elements.cashHysaRate.value,
    employerContributionRate:form.elements.employerContributionRate.value,investmentReturnRate:form.elements.investmentReturnRate.value,
    k401Available:form.elements.k401Available.checked,hsaCoverage:form.elements.hsaCoverage.value,contributionRates,
    startingEmergencySavings:form.elements.startingEmergencySavings.value,startingCash:form.elements.startingCash.value,
    starting401k:form.elements.starting401k.value,startingHsa:form.elements.startingHsa.value,startingRoth:form.elements.startingRoth.value,
    startingBrokerage:form.elements.startingBrokerage.value,savingsConfirmed:confirmed
  });
}
function setContributionSlider(form, key, capacity) {
  const name=CONTRIBUTION_SLIDERS[key], input=form.elements[name]; if(!input)return;
  const maximum=Math.max(0,Math.floor(Number(capacity?.maxima?.[key])||0));
  const selected=Math.max(0,Math.min(maximum,Math.round(Number(capacity?.selected?.[key])||0)));
  input.max=String(maximum); input.value=String(selected); input.disabled=maximum<=0;
  const valueNode=$(`#${name}Value`), maxNode=$(`#${name}Max`);
  if(valueNode)valueNode.textContent=formatMoneyOrDash(selected);
  if(maxNode)maxNode.textContent=key==='k401'?formatMoneyOrDash(maximum):`MAX ${formatMoneyOrDash(maximum)}`;
}
function updateSavingsCapacityPreview() {
  const form=$('#savingsForm'); if(!form)return;
  const school=plan.schools.find(s=>s.id===projectionSchoolId); const message=$('#savingsCapacityMessage');
  let rates=contributionRatesFromSliders(form);
  if(!form.elements.k401Available.checked){rates.k401=0; form.elements.contribution401k.dataset.rate='0';}
  if(form.elements.hsaCoverage.value==='none'){rates.hsa=0; form.elements.contributionHsa.dataset.rate='0';}
  const previewProjection=projectionFromSavingsForm(form,rates,true);
  const built=school?scenarioInputForSchool(school,previewProjection):null;
  const result=built?window.CollegeTabFinancialEngine?.projectScenario?.(built.input):null;
  const capacity=result?.ready?result.firstYear?.savingsCapacity:null;
  for(const key of Object.keys(CONTRIBUTION_SLIDERS)) setContributionSlider(form,key,capacity);
  const postTax=$('#postTaxSavingsAvailable'), cash=$('#contributionCashValue'), help=$('#contribution401kHelp');
  if(postTax)postTax.textContent=capacity?formatMoneyOrDash(capacity.postTaxAvailable):'—';
  if(cash)cash.textContent=capacity?formatMoneyOrDash(capacity.selected.cash):'—';
  if(help)help.textContent=capacity?`Selected ${formatMoneyOrDash(capacity.selected.k401)} annually. The maximum already reflects modeled taxes, required expenses, loan payments, and the year-specific 401(k) limit.`:'Complete the college, career, loan, and monthly-budget steps to calculate a tax-aware maximum.';
  if(message)message.textContent=capacity?'DYNAMIC MAXIMUMS UPDATED · SAVED POSITIONS SCALE AGAINST EACH FUTURE YEAR’S AFFORDABLE AND LEGAL LIMITS.':(result?`STILL NEEDED: ${scenarioMissingCopy(result,4).toUpperCase()}.`:'CHOOSE A COMPLETE COLLEGE PATH TO CALCULATE SAVINGS CAPACITY.');
}
function renderSavings() {
  ensureProjectionSelection();
  const select=$('#savingsSchoolSelect'); if(select){select.innerHTML=scenarioSchoolOptions(projectionSchoolId); select.disabled=!plan.schools.length;}
  const form=$('#savingsForm'); if(!form)return; const p=plan.projection||normalizeProjection({});
  for(const [name,value] of Object.entries({ emergencyMonths:p.emergencyMonths,cashHysaRate:p.cashHysaRate,employerContributionRate:p.employerContributionRate,investmentReturnRate:p.investmentReturnRate,hsaCoverage:p.hsaCoverage,startingEmergencySavings:p.startingEmergencySavings,startingCash:p.startingCash,starting401k:p.starting401k,startingHsa:p.startingHsa,startingRoth:p.startingRoth,startingBrokerage:p.startingBrokerage })) setFormElementValue(form,name,value);
  if(document.activeElement!==form.elements.k401Available) form.elements.k401Available.checked=p.k401Available;
  for(const [key,name] of Object.entries(CONTRIBUTION_SLIDERS)) form.elements[name].dataset.rate=String(p.contributionRates[key]);
  updateSavingsCapacityPreview();
}

function renderAll() {
  renderPlanIdentity();
  renderReadiness();
  renderSchoolList();
  renderCollegeCostWorkspace();
  renderProjection();
  renderBudget();
  renderSavings();
  renderCompare();
  renderSaved();
  fillOnboardingFromPlan();
}

function setOnboardingStep(step) {
  onboardingStep = Math.max(1, Math.min(3, Number(step) || 1));
  $$('[data-onboarding-panel]').forEach(panel => panel.classList.toggle('is-active', Number(panel.dataset.onboardingPanel) === onboardingStep));
  $$('[data-onboarding-step]').forEach(button => {
    const active = Number(button.dataset.onboardingStep) === onboardingStep;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  $('#onboardingCounter').textContent = `${onboardingStep} / 3`;
  $('#onboardingBack').disabled = onboardingStep === 1;
  $('#onboardingNext').hidden = onboardingStep === 3;
  $('#onboardingFinish').hidden = onboardingStep !== 3;
}

function validateOnboardingStep(step) {
  const form = $('#onboardingForm');
  function showError(field, message) {
    setOnboardingStep(step);
    field.focus();
    showToast(message);
    return false;
  }
  if (step === 1) {
    if (!form.querySelector('input[name="role"]:checked')) {
      return showError(form.querySelector('input[name="role"]'), 'Choose who the plan is for before continuing.');
    }
  }
  if (step === 2) {
    const year = Number(form.elements.startYear.value);
    const years = String(form.elements.yearsEnrolled.value || '');
    if (!Number.isInteger(year) || year < START_YEAR_MIN || year > START_YEAR_MAX) {
      return showError(form.elements.startYear, `Enter a college start year from ${START_YEAR_MIN} through ${START_YEAR_MAX}.`);
    }
    if (!VALID_YEARS.has(years)) {
      return showError(form.elements.yearsEnrolled, 'Choose the expected number of years enrolled.');
    }
  }
  return true;
}

function navigateOnboardingStep(step) {
  for (let earlier = 1; earlier < step; earlier++) {
    if (!validateOnboardingStep(earlier)) return;
  }
  setOnboardingStep(step);
}

function saveOnboarding() {
  const form = $('#onboardingForm');
  const data = new FormData(form);
  const role = String(data.get('role') || '');
  const planName = String(data.get('planName') || '').trim();
  const startYear = String(data.get('startYear') || '');
  const yearsEnrolled = String(data.get('yearsEnrolled') || '');
  const programType = String(data.get('programType') || '');
  const priorities = data.getAll('priorities').map(String).filter(value => VALID_PRIORITIES.has(value));

  plan.name = planName.slice(0, 60) || plan.name || 'Untitled plan';
  plan.profile = {
    role: VALID_ROLES.has(role) ? role : '',
    startYear,
    yearsEnrolled,
    programType: VALID_PROGRAMS.has(programType) ? programType : '',
    priorities: [...new Set(priorities)]
  };
  const saved = persistPlan({ archive: true });
  showToast(saved ? 'Plan setup saved locally.' : 'Setup updated for this session; local storage is unavailable.');
  setRoute('colleges', { pushHash: true });
}

function loadSettings() {
  const settings = readSettings();
  const form = $('#settingsForm');
  if (!form) return;
  form.elements.defaultRole.value = settings.defaultRole;
  form.elements.currency.value = 'USD';
  form.elements.reduceMotion.checked = settings.reduceMotion;
  document.body.classList.toggle('reduce-motion', settings.reduceMotion);
}

function setupYearBounds() {
  const input = $('#startYearInput');
  if (!input) return;
  input.min = String(START_YEAR_MIN);
  input.max = String(START_YEAR_MAX);
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog?.showModal && !dialog.open) dialog.showModal();
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog?.open) dialog.close();
}

function syncMobileRailAccessibility() {
  const rail = $('#appRail');
  if (!rail) return;
  const mobile = matchMedia('(max-width: 820px)').matches;
  const open = rail.classList.contains('is-open');
  rail.inert = mobile && !open;
  if (mobile && !open) rail.setAttribute('aria-hidden', 'true');
  else rail.removeAttribute('aria-hidden');
}

function setCompareSide(side, value) {
  const validIds = new Set(plan.schools.map(school => school.id));
  if (!validIds.has(value)) return;
  if (side === 'a') {
    plan.compare.aId = value;
    if (plan.compare.bId === value) plan.compare.bId = plan.schools.find(school => school.id !== value)?.id || '';
  } else {
    plan.compare.bId = value;
    if (plan.compare.aId === value) plan.compare.aId = plan.schools.find(school => school.id !== value)?.id || '';
  }
  persistPlan({ archive: true });
}

// Route and plan interactions.
document.addEventListener('click', event => {
  const editScenario = event.target.closest('[data-edit-scenario]');
  if (editScenario) {
    const id = editScenario.dataset.editScenario;
    if (plan.schools.some(school => school.id === id)) projectionSchoolId = id;
    renderProjection();
    setRoute('projection', { pushHash: true });
    return;
  }

  const routeLink = event.target.closest('[data-route]');
  if (routeLink) {
    event.preventDefault();
    setRoute(routeLink.dataset.route, { pushHash: true });
    return;
  }

  const routeButton = event.target.closest('[data-route-button]');
  if (routeButton) {
    setRoute(routeButton.dataset.routeButton, { pushHash: true });
    return;
  }

  const removeSchool = event.target.closest('[data-remove-school]');
  if (removeSchool) {
    askToRemoveSchool(removeSchool.dataset.removeSchool);
    return;
  }

  const loadButton = event.target.closest('[data-load-plan]');
  if (loadButton) {
    const target = savedPlans.find(item => item.id === loadButton.dataset.loadPlan);
    if (!target) return;
    if (!switchCurrentPlan(normalizePlan(target))) return;
    showToast('Local plan loaded.');
    setRoute('overview', { pushHash: true });
    return;
  }

  const deleteButton = event.target.closest('[data-delete-plan]');
  if (deleteButton) {
    const target = savedPlans.find(item => item.id === deleteButton.dataset.deletePlan && item.id !== plan.id);
    if (!target) return;
    pendingDeletePlanId = target.id;
    $('#deletePlanError').hidden = true;
    $('#deletePlanCopy').textContent = `“${target.name}” will be removed from saved plans in this browser. This cannot be undone in the prototype.`;
    openDialog('deletePlanDialog');
    return;
  }

  const closeButton = event.target.closest('[data-close-dialog]');
  if (closeButton) {
    closeDialog(closeButton.dataset.closeDialog);
    return;
  }

  if (event.target.closest('[data-new-plan]')) {
    $('#newPlanNameInput').value = '';
    $('#newPlanError').hidden = true;
    openDialog('newPlanDialog');
  }
});

window.addEventListener('storage', event => {
  if (event.key !== null && !PLAN_STORAGE_KEYS.includes(event.key)) return;
  try {
    if (event.storageArea === localStorage) checkPlanStorage();
  } catch { /* An unavailable browser store is handled by the existing save errors. */ }
});
window.addEventListener('hashchange', () => setRoute(location.hash.slice(1) || 'overview'));
window.addEventListener('popstate', () => setRoute(location.hash.slice(1) || 'overview'));

$('#planNameButton')?.addEventListener('click', () => setRoute('saved', { pushHash: true }));
$('#mobileMenuButton')?.addEventListener('click', () => {
  const rail = $('#appRail');
  if (rail.classList.contains('is-open')) {
    closeMobileRail({ restoreFocus: true });
    return;
  }
  rail.classList.add('is-open');
  $('#mobileMenuButton').setAttribute('aria-expanded', 'true');
  syncMobileRailAccessibility();
  (rail.querySelector('a[aria-current="page"]') || rail.querySelector('a[data-route]'))?.focus({ preventScroll: true });
});

// Onboarding.
$$('[data-onboarding-step]').forEach(button => {
  button.addEventListener('click', () => navigateOnboardingStep(Number(button.dataset.onboardingStep)));
});
$('#onboardingBack')?.addEventListener('click', () => setOnboardingStep(onboardingStep - 1));
$('#onboardingNext')?.addEventListener('click', () => {
  navigateOnboardingStep(onboardingStep + 1);
});
$('#onboardingForm')?.addEventListener('submit', event => {
  event.preventDefault();
  if (!validateOnboardingStep(1) || !validateOnboardingStep(2)) return;
  saveOnboarding();
});

// College search + cost workflow.
function renderCollegeSearchResults(payload = { results: [], source: 'none' }, query = '') {
  const shell = $('#collegeSearchResults');
  const input = $('#collegeSearchInput');
  const state = $('#collegeSearchState');
  if (!shell || !input || !state) return;
  const results = Array.isArray(payload.results) ? payload.results : [];
  lastCollegeSearchResults = results;
  lastCollegeSearchSource = payload.source;
  const cleanQuery = String(query || '').trim();

  if (cleanQuery.length < 2) {
    shell.classList.remove('is-visible');
    shell.innerHTML = '';
    state.textContent = '2+ characters';
    return;
  }
  shell.classList.add('is-visible');
  if (payload.loading) {
    shell.innerHTML = '<div class="college-search-message">Searching the federal college index…</div>';
    state.textContent = 'SEARCHING';
    return;
  }
  if (payload.error && !results.length && payload.source !== 'bundled IPEDS directory') {
    shell.innerHTML = '<div class="college-search-message college-search-message--error"><strong>SCHOOL SEARCH UNAVAILABLE</strong><span>Check your connection and try again. Schools already in your plan are still available.</span><button class="fl-button fl-button--quiet college-search-retry" type="button" data-retry-college-search>Retry search</button></div>';
    state.textContent = 'SEARCH UNAVAILABLE';
    return;
  }
  if (!results.length) {
    const bundledOnly = payload.source === 'bundled IPEDS directory';
    shell.innerHTML = bundledOnly
      ? '<div class="college-search-message">No match in the backup directory. Try the full school name or city. Live search is unavailable.</div>'
      : '<div class="college-search-message">No matching undergraduate institutions found.</div>';
    state.textContent = '0 RESULTS';
    return;
  }

  const sourceLabel = payload.source === 'local cache' ? 'LOCAL CACHE' : payload.source === 'IPEDS canonical directory' ? 'IPEDS DIRECTORY' : payload.source === 'bundled IPEDS directory' ? 'IPEDS BACKUP · LIVE SEARCH UNAVAILABLE' : 'FEDERAL DATA';
  state.textContent = `${results.length} SHOWN · ${sourceLabel}`;
  shell.innerHTML = results.map((record, index) => {
    const identity = record.identity || {};
    const location = [identity.city, identity.state].filter(Boolean).join(', ') || 'Location unavailable';
    const alreadyAdded = plan.schools.some(school => school.unitId === record.unitId);
    const inState = sourceValue(record, 'tuitionFeesInState');
    const outState = sourceValue(record, 'tuitionFeesOutOfState');
    const price = inState ?? outState;
    return `<button class="college-search-result" type="button" data-search-result="${index}"${alreadyAdded ? ' disabled aria-disabled="true"' : ''}>
      <span class="college-search-result__id fl-mono">UNITID ${escapeHtml(record.unitId)}</span>
      <span class="college-search-result__main"><strong>${escapeHtml(identity.name || 'Unnamed institution')}</strong><small>${escapeHtml(location)} · ${escapeHtml(identity.ownership || 'Ownership unavailable')}</small></span>
      <span class="college-search-result__cost"><b>${formatMoneyOrDash(price)}</b><small>${price == null ? 'tuition + fees unavailable' : 'reported tuition + fees'}</small></span>
      <span class="college-search-result__action">${alreadyAdded ? 'ADDED' : 'ADD →'}</span>
    </button>`;
  }).join('');
}

async function runCollegeSearch(query) {
  const clean = String(query || '').trim().replace(/\s+/g, ' ');
  const token = ++collegeSearchToken;
  if (clean.length < 2) {
    renderCollegeSearchResults({ results: [] }, clean);
    return;
  }
  if (!window.CollegeTabData?.searchInstitutions) {
    renderCollegeSearchResults({ results: [], error: new Error('The college data module did not load.') }, clean);
    return;
  }
  renderCollegeSearchResults({ results: [], loading: true }, clean);
  try {
    const payload = await window.CollegeTabData.searchInstitutions(clean, { limit: 10 });
    const activeQuery = String($('#collegeSearchInput')?.value || '').trim().replace(/\s+/g, ' ');
    if (token !== collegeSearchToken || activeQuery !== clean) return;
    renderCollegeSearchResults(payload, clean);
  } catch (error) {
    const activeQuery = String($('#collegeSearchInput')?.value || '').trim().replace(/\s+/g, ' ');
    if (token !== collegeSearchToken || activeQuery !== clean) return;
    renderCollegeSearchResults({ results: [], error }, clean);
  }
}

async function addCollegeRecord(record) {
  if (!record?.unitId) {
    showToast('CollegeTab will only add a school after resolving its IPEDS UNITID.');
    return;
  }
  if (plan.schools.some(school => school.unitId === record.unitId)) {
    showToast('That college is already in this plan.');
    return;
  }
  const inferredYears = plan.profile.yearsEnrolled || inferSchoolYears(record);
  const school = normalizeSchool({
    id: `ipeds-${record.unitId}`,
    unitId: record.unitId,
    name: record.identity?.name || `Institution ${record.unitId}`,
    location: [record.identity?.city, record.identity?.state].filter(Boolean).join(', '),
    ownership: record.identity?.ownership || '',
    record,
    cost: { years: inferredYears }
  });
  if (!school) return;
  plan.schools.push(school);
  selectedSchoolId = school.id;
  ensureCompareSelection();
  persistPlan({ archive: true });
  renderCollegeSearchResults({ results: lastCollegeSearchResults, source: lastCollegeSearchSource }, $('#collegeSearchInput')?.value || '');
  showToast(`${school.name} added. Loading historical cost observations…`);

  // A changed plan or re-added institution may reuse this ID but not this object.
  let baseRecord = school.record;
  const hasCurrentCosts = Object.values(baseRecord?.costs || {}).some(item => item?.value != null);
  if (!hasCurrentCosts && window.CollegeTabData?.fetchInstitutionByUnitId) {
    try {
      const federalRecord = await window.CollegeTabData.fetchInstitutionByUnitId(school.unitId);
      if (federalRecord) {
        baseRecord = federalRecord;
        const current = plan.schools.includes(school) ? school : null;
        if (!current) return;
        current.record = federalRecord;
        current.location = [federalRecord.identity?.city, federalRecord.identity?.state].filter(Boolean).join(', ') || current.location;
        current.ownership = federalRecord.identity?.ownership || current.ownership;
        persistPlan({ archive: true });
      }
    } catch { /* Keep the canonical IPEDS identity even when Scorecard has no matching cost record. */ }
  }

  if (window.CollegeTabData?.fetchInstitutionHistory) {
    const enriched = await window.CollegeTabData.fetchInstitutionHistory(baseRecord);
    const current = plan.schools.includes(school) ? school : null;
    if (!current) return;
    current.record = enriched;
    persistPlan({ archive: true });
    const hasHistory = Boolean(enriched?.history?.length);
    showToast(enriched?.historyError || !hasHistory ? 'College added; some federal cost history is unavailable.' : 'College cost history loaded.');
  }
}

function updateSelectedSchoolCost(mutator, { archive = true } = {}) {
  const school = plan.schools.find(item => item.id === selectedSchoolId);
  if (!school) return;
  mutator(school);
  persistPlan({ archive });
}

$('#collegeSearchInput')?.addEventListener('input', event => {
  clearTimeout(collegeSearchTimer);
  const query = event.target.value;
  if (query.trim().length < 2) {
    ++collegeSearchToken;
    renderCollegeSearchResults({ results: [] }, query);
    return;
  }
  collegeSearchTimer = setTimeout(() => runCollegeSearch(query), 280);
});

$('#collegeSearchInput')?.addEventListener('keydown', event => {
  if (event.key !== 'ArrowDown') return;
  const first = $('#collegeSearchResults .college-search-result:not(:disabled), #collegeSearchResults [data-retry-college-search]');
  if (first) { event.preventDefault(); first.focus(); }
});

$('#collegeSearchResults')?.addEventListener('keydown', event => {
  if (event.target.closest('[data-retry-college-search]') && ['ArrowUp', 'Escape'].includes(event.key)) {
    event.preventDefault();
    $('#collegeSearchInput')?.focus();
    return;
  }
  const button = event.target.closest('[data-search-result]');
  if (!button || !['ArrowDown', 'ArrowUp', 'Escape'].includes(event.key)) return;
  const enabled = $$('[data-search-result]:not(:disabled)', event.currentTarget);
  const index = enabled.indexOf(button);
  event.preventDefault();
  if (event.key === 'Escape' || (event.key === 'ArrowUp' && index === 0)) {
    $('#collegeSearchInput')?.focus();
  } else if (index >= 0) {
    enabled[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  }
});

$('#collegeSearchResults')?.addEventListener('click', event => {
  if (event.target.closest('[data-retry-college-search]')) {
    const input = $('#collegeSearchInput');
    if (input) {
      clearTimeout(collegeSearchTimer);
      input.focus();
      runCollegeSearch(input.value);
    }
    return;
  }
  const button = event.target.closest('[data-search-result]');
  if (!button || button.disabled) return;
  const record = lastCollegeSearchResults[Number(button.dataset.searchResult)];
  if (record) {
    if (document.activeElement === button) $('#collegeSearchInput')?.focus();
    addCollegeRecord(record);
  }
});

$('#schoolList')?.addEventListener('click', event => {
  if (event.target.closest('[data-remove-school]')) return;
  const row = event.target.closest('[data-select-school]');
  if (!row) return;
  selectedSchoolId = row.dataset.selectSchool;
  renderSchoolList();
  renderCollegeCostWorkspace();
});

$('#schoolList')?.addEventListener('keydown', event => {
  if (!['Enter', ' '].includes(event.key) || event.target.closest('[data-remove-school]')) return;
  const row = event.target.closest('[data-select-school]');
  if (!row) return;
  event.preventDefault();
  selectedSchoolId = row.dataset.selectSchool;
  renderSchoolList();
  renderCollegeCostWorkspace();
  $$('[data-select-school]', event.currentTarget)
    .find(item => item.dataset.selectSchool === selectedSchoolId)?.focus();
});

$('#costResidency')?.addEventListener('change', event => updateSelectedSchoolCost(school => { school.cost.residency = event.target.value === 'out_of_state' ? 'out_of_state' : 'in_state'; }));
$('#costLiving')?.addEventListener('change', event => updateSelectedSchoolCost(school => { school.cost.living = ['oncampus', 'offcampus', 'withfamily'].includes(event.target.value) ? event.target.value : 'oncampus'; }));
$('#costYears')?.addEventListener('change', event => updateSelectedSchoolCost(school => { school.cost.years = VALID_YEARS.has(event.target.value) ? event.target.value : ''; }));

function validCollegeCostEdit(input, { announce = false } = {}) {
  if (input.type !== 'number' || !input.name) return false;
  if (input.validity.valid) {
    input.removeAttribute('aria-invalid');
    return true;
  }
  const firstInvalidEdit = input.getAttribute('aria-invalid') !== 'true';
  input.setAttribute('aria-invalid', 'true');
  if (announce || firstInvalidEdit) {
    const label = input.getAttribute('aria-label') || input.closest('label')?.querySelector('.fl-label')?.textContent || 'College cost';
    showToast(`${label}: ${input.validationMessage} The estimate still uses the last valid entry.`);
  }
  return false;
}

function flushPendingCostEdit() {
  if (costPersistTimer == null) return;
  clearTimeout(costPersistTimer);
  costPersistTimer = undefined;
  plan.updatedAt = nowIso();
  const currentSaved = writeStorage(CURRENT_PLAN_KEY, plan);
  const archiveSaved = currentSaved && archivePlan(plan);
  if (currentSaved && archiveSaved) markSaved(); else markSaveFailed();
}

window.addEventListener('pagehide', flushPendingCostEdit);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushPendingCostEdit();
});

$('#collegeCostForm')?.addEventListener('input', event => {
  if (!validCollegeCostEdit(event.target)) return;
  const school = plan.schools.find(item => item.id === selectedSchoolId);
  if (!school || !event.target.name) return;
  const name = event.target.name;
  if (name === 'growthRate') school.cost.growthRate = nullableRate(event.target.value);
  else if (Object.hasOwn(school.cost.overrides, name)) {
    const caps = { tuitionFeesTotal: 350000, mandatoryFees: 100000, roomBoard: 150000, booksSupplies: 50000, transportation: 75000, personalExpenses: 75000 };
    school.cost.overrides[name] = nullableMoney(event.target.value, caps[name] || 250000);
  }
  renderCostOutputs(school);
  clearTimeout(costPersistTimer);
  markSaving();
  costPersistTimer = setTimeout(() => {
    flushPendingCostEdit();
    renderSchoolList();
  }, 450);
});

$('#collegeCostForm')?.addEventListener('change', event => {
  if (!validCollegeCostEdit(event.target, { announce: true })) return;
  clearTimeout(costPersistTimer);
  costPersistTimer = undefined;
  persistPlan({ archive: true });
});

$('#collegeCostForm')?.addEventListener('click', event => {
  const reset = event.target.closest('[data-reset-cost]');
  if (!reset) return;
  const key = reset.dataset.resetCost;
  updateSelectedSchoolCost(school => { if (Object.hasOwn(school.cost.overrides, key)) school.cost.overrides[key] = null; });
});

function askToRemoveSchool(id) {
  const school = plan.schools.find(item => item.id === id);
  if (!school) return;
  pendingSchoolRemoval = { plan, school };
  $('#removeCollegeCopy').textContent = `This removes ${school.name} and its cost, aid, and loan inputs from this plan. Other schools stay in the plan.`;
  $('#removeCollegeError').hidden = true;
  openDialog('removeCollegeDialog');
}

$('#removeSelectedCollege')?.addEventListener('click', () => askToRemoveSchool(selectedSchoolId));
$('#confirmRemoveCollege')?.addEventListener('click', () => {
  const pending = pendingSchoolRemoval;
  if (!$('#removeCollegeDialog')?.open || pending?.plan !== plan || !plan.schools.includes(pending.school)) return;
  const nextPlan = { ...plan, schools: plan.schools.filter(item => item !== pending.school), updatedAt: nowIso() };
  ensureCompareSelection(nextPlan);
  if (!writeStorage(CURRENT_PLAN_KEY, nextPlan)) {
    showPlanWriteError('#removeCollegeError');
    return;
  }
  plan = nextPlan;
  const archived = archivePlan(plan);
  pendingSchoolRemoval = null;
  closeDialog('removeCollegeDialog');
  renderAll();
  $('#collegeSearchInput')?.focus();
  if (archived) markSaved();
  else markSaveFailed();
  showToast(archived ? `${pending.school.name} removed from this plan.`
    : 'School removed from the current plan, but the browser could not update the archived copy.');
});

$('#compareSelectA')?.addEventListener('change', event => setCompareSide('a', event.target.value));
$('#compareSelectB')?.addEventListener('change', event => setCompareSide('b', event.target.value));

// Scenario engine inputs. The UI stores assumptions; all financial math stays in financial-engine.js.
$('#projectionSchoolSelect')?.addEventListener('change', event => {
  const id = event.target.value;
  if (plan.schools.some(school => school.id === id)) projectionSchoolId = id;
  renderProjection(); renderBudget(); renderSavings();
});

$('#projectionSharedForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const next = normalizeProjection({
    ...plan.projection,
    graduationAge: form.elements.graduationAge.value,
    targetAge: form.elements.targetAge.value,
    filingStatus: form.elements.filingStatus.value,
    salaryGrowthRate: form.elements.salaryGrowthRate.value,
    inflationRate: form.elements.inflationRate.value
  });
  if (next.graduationAge != null && next.targetAge <= next.graduationAge) {
    showToast('Target age must be later than graduation age.');
    form.elements.targetAge.focus();
    return;
  }
  plan.projection = next;
  const saved = persistPlan({ archive: true });
  showToast(saved ? 'Shared scenario assumptions saved and recalculated.' : 'Scenario updated for this session; local storage is unavailable.');
});

$('#projectionScenarioForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (!school) { showToast('Choose a college scenario first.'); return; }
  const model = calculateSchoolModel(school);
  const fallbackRows = effectiveLoanRows(school, model);
  const loanRows = currentLoanRowsFromForm(form, fallbackRows);
  const nextScenario = normalizeScenario({
    ...school.scenario,
    startSalary: form.elements.startSalary.value,
    workState: form.elements.workState.value,
    localIncomeTaxRate: form.elements.localIncomeTaxRate.value,
    dependencyStatus: form.elements.dependencyStatus.value,
    priorFederalStudentPrincipal: form.elements.priorFederalStudentPrincipal.value,
    priorFederalSubsidizedPrincipal: form.elements.priorFederalSubsidizedPrincipal.value,
    priorParentPlusPrincipal: form.elements.priorParentPlusPrincipal.value,
    fundingPreference: form.elements.fundingPreference.value,
    privateAprAssumption: form.elements.privateAprAssumption.value,
    privateFeeRateAssumption: form.elements.privateFeeRateAssumption.value,
    privateTermYears: form.elements.privateTermYears.value,
    privateGraceMonths: form.elements.privateGraceMonths.value,
    privateInSchoolPaymentMode: form.elements.privateInSchoolPaymentMode.value,
    privateCapitalizeAtRepayment: form.elements.privateCapitalizeAtRepayment.value === 'yes',
    extraMonthlyPayment: form.elements.extraMonthlyPayment.value,
    loanRows
  });
  const loanCheck = window.CollegeTabLoanEngine?.validateLoanPlan?.({
    annualFundingNeeds: annualFundingNeedsForModel(model),
    dependencyStatus: nextScenario.dependencyStatus,
    priorFederalStudentPrincipal: nextScenario.priorFederalStudentPrincipal,
    priorFederalSubsidizedPrincipal: nextScenario.priorFederalSubsidizedPrincipal,
    priorParentPlusPrincipal: nextScenario.priorParentPlusPrincipal,
    annualLoans: loanRowsForEngine(nextScenario.loanRows),
    privateTerms: {
      termMonths: nextScenario.privateTermYears * 12,
      graceMonths: nextScenario.privateGraceMonths,
      inSchoolPaymentMode: nextScenario.privateInSchoolPaymentMode,
      capitalizeAtRepayment: nextScenario.privateCapitalizeAtRepayment
    }
  });
  if (!loanCheck?.ready) {
    const advanced = $('#loanAdvancedDetails');
    if (advanced && nextScenario.fundingPreference === 'custom') advanced.open = true;
    renderLoanPlanner({ ...school, scenario: nextScenario }, { preserveDomRows: true });
    showToast(`Finish financing: ${scenarioMissingCopy({ missing: loanCheck?.errors || [] }, 3)}.`);
    return;
  }
  school.scenario = nextScenario;
  const saved = persistPlan({ archive: true });
  const bundle = calculateScenarioForSchool(plan.schools.find(item => item.id === projectionSchoolId));
  showToast(saved ? 'Career + loan assumptions saved.' : 'Career + loan assumptions updated for this session.');
  setRoute('budget', { pushHash: true });
});

$('#projectionScenarioForm')?.addEventListener('change', event => {
  const form = event.currentTarget;
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (!school) return;
  const loanNames = new Set(['dependencyStatus','fundingPreference','privateAprAssumption','privateFeeRateAssumption','priorFederalStudentPrincipal','priorFederalSubsidizedPrincipal','priorParentPlusPrincipal','privateTermYears','privateGraceMonths','privateInSchoolPaymentMode','privateCapitalizeAtRepayment']);
  if (!loanNames.has(event.target?.name)) return;
  const rebuildNames = new Set(['dependencyStatus','fundingPreference','privateAprAssumption','privateFeeRateAssumption']);
  if (rebuildNames.has(event.target.name)) {
    updateSimpleLoanControls(form);
    school.scenario = normalizeScenario({
      ...school.scenario,
      dependencyStatus: form.elements.dependencyStatus.value,
      fundingPreference: form.elements.fundingPreference.value,
      privateAprAssumption: form.elements.privateAprAssumption.value,
      privateFeeRateAssumption: form.elements.privateFeeRateAssumption.value,
      loanRows: []
    });
    const advanced = $('#loanAdvancedDetails');
    if (advanced && form.elements.fundingPreference.value === 'custom') advanced.open = true;
    renderLoanPlanner(school);
  } else {
    renderLoanPlanner(school, { preserveDomRows: true });
  }
});

$('#loanPlanTable')?.addEventListener('change', () => {
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (school) renderLoanPlanner(school, { preserveDomRows: true });
});
$('#loanRateTable')?.addEventListener('change', () => {
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (school) renderLoanPlanner(school, { preserveDomRows: true });
});
$('#resetLoanPlanButton')?.addEventListener('click', () => {
  const form = $('#projectionScenarioForm');
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (!form || !school) return;
  const dependencyStatus = form.elements.dependencyStatus.value;
  if (!['dependent','independent','dependent_plus_denied'].includes(dependencyStatus)) { showToast('Choose federal dependency status first.'); return; }
  const model = calculateSchoolModel(school);
  const draft = normalizeScenario({
    ...school.scenario,
    dependencyStatus,
    fundingPreference: form.elements.fundingPreference.value,
    privateAprAssumption: form.elements.privateAprAssumption.value,
    privateFeeRateAssumption: form.elements.privateFeeRateAssumption.value,
    priorFederalStudentPrincipal: form.elements.priorFederalStudentPrincipal.value,
    priorFederalSubsidizedPrincipal: form.elements.priorFederalSubsidizedPrincipal.value,
    priorParentPlusPrincipal: form.elements.priorParentPlusPrincipal.value,
    loanRows: []
  });
  const loanRows = effectiveLoanRows({ ...school, scenario: draft }, model);
  school.scenario = normalizeScenario({ ...draft, loanRows });
  renderLoanPlanner(school);
  showToast('Automatic federal-first loan plan rebuilt.');
});

$('#editScenarioButton')?.addEventListener('click', () => {
  const id = plan.compare?.aId || plan.schools[0]?.id || '';
  if (id) projectionSchoolId = id;
  renderProjection();
  setRoute('projection', { pushHash: true });
});


$('#budgetSchoolSelect')?.addEventListener('change', event=>{ if(plan.schools.some(s=>s.id===event.target.value)) projectionSchoolId=event.target.value; renderBudget(); renderSavings(); renderProjection(); });
$('#savingsSchoolSelect')?.addEventListener('change', event=>{ if(plan.schools.some(s=>s.id===event.target.value)) projectionSchoolId=event.target.value; renderBudget(); renderSavings(); renderProjection(); });
$('#budgetForm')?.addEventListener('input', updateBudgetTotal);
$('#applyStateBudgetPreset')?.addEventListener('click', ()=>{ const school=plan.schools.find(s=>s.id===projectionSchoolId); const preset=window.CollegeTabCostOfLiving2026?.monthlyPreset?.(school?.scenario?.workState); const form=$('#budgetForm'); if(!preset||!form)return; Object.entries(preset.categories).forEach(([k,v])=>{if(form.elements[k])form.elements[k].value=v;}); updateBudgetTotal(); showToast('State monthly preset restored. Review it, then save.'); });
$('#applyInflationPreset')?.addEventListener('click', ()=>{ const preset=window.CollegeTabCostOfLiving2026?.inflationPreset?.(); const form=$('#budgetForm'); if(!preset||!form)return; Object.entries(preset.rates).forEach(([key,value])=>{const input=form.elements[`${key}InflationRate`];if(input)input.value=value;}); showToast('BLS sectional inflation preset restored. Review it, then save.'); });
$('#budgetForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const school = plan.schools.find(item => item.id === projectionSchoolId);
  if (!school) { showToast('Choose a college path first.'); return; }
  const budget = budgetValuesFromForm(form);
  const inflationRates = budgetInflationValuesFromForm(form);
  if (!Object.values(budget).every(Number.isFinite)) {
    showToast('Complete every monthly budget category, including explicit $0 values.');
    return;
  }
  if (!Object.values(inflationRates).every(Number.isFinite)) {
    showToast('Complete every sectional inflation rate, including explicit 0% values.');
    return;
  }
  school.scenario = normalizeScenario({ ...school.scenario, budget: {
    ...budget, inflationRates, inflationSource: 'custom-or-confirmed-bls-preset',
    source: 'custom-or-confirmed-preset', sourceState: school.scenario.workState
  } });
  if (!persistPlan({ archive: true })) {
    showToast('Could not fully save your budget. Keep this tab open and try saving again.');
    return;
  }
  showToast('Monthly budget + sectional inflation saved.');
  setRoute('savings', { pushHash: true });
});
$('#savingsForm')?.addEventListener('input', event=>{ const slider=event.target.closest?.('input[type="range"][name^="contribution"]'); if(slider){const maximum=Number(slider.max)||0; slider.dataset.rate=String(maximum>0?Math.max(0,Math.min(100,(Number(slider.value)||0)/maximum*100)):0);} updateSavingsCapacityPreview(); });
$('#savingsForm')?.addEventListener('change', event=>{ const form=event.currentTarget; if(event.target===form.elements.k401Available && !form.elements.k401Available.checked)form.elements.contribution401k.dataset.rate='0'; if(event.target===form.elements.hsaCoverage && form.elements.hsaCoverage.value==='none')form.elements.contributionHsa.dataset.rate='0'; updateSavingsCapacityPreview(); });
$('#savingsForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const contributionRates = contributionRatesFromSliders(form);
  if (!form.elements.k401Available.checked && contributionRates.k401 > 0) {
    showToast('Set the 401(k) slider to $0 or enable 401(k) access.');
    return;
  }
  if (form.elements.hsaCoverage.value === 'none' && contributionRates.hsa > 0) {
    showToast('Set the HSA slider to $0 or choose HSA eligibility.');
    return;
  }
  plan.projection = projectionFromSavingsForm(form, contributionRates, true);
  if (!persistPlan({ archive: true })) {
    showToast('Could not fully save your savings settings. Keep this tab open and try saving again.');
    return;
  }
  const result = calculateScenarioForSchool(plan.schools.find(item => item.id === projectionSchoolId)).result;
  showToast(result?.ready ? `Scenario calculated · ${result.fingerprint}` : `Saved. Still needed: ${scenarioMissingCopy(result, 3)}.`);
  renderProjection();
  setRoute('compare', { pushHash: true });
});
// Local prototype plan management.
$('#newPlanForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#newPlanNameInput').value.trim().slice(0, 60);
  if (!switchCurrentPlan(freshPlan(name || 'Untitled plan', { applyDefaults: true }))) {
    showPlanWriteError('#newPlanError');
    return;
  }
  closeDialog('newPlanDialog');
  setOnboardingStep(1);
  setRoute('onboarding', { pushHash: true });
  showToast('New local plan created.');
});

$('#confirmDeletePlan')?.addEventListener('click', () => {
  if (!pendingDeletePlanId) return;
  const nextSavedPlans = savedPlans.filter(item => item.id !== pendingDeletePlanId || item.id === plan.id);
  const removed = nextSavedPlans.length < savedPlans.length;
  if (removed && !writeStorage(SAVED_PLANS_KEY, nextSavedPlans)) {
    showPlanWriteError('#deletePlanError');
    return;
  }
  if (removed) savedPlans = nextSavedPlans;
  pendingDeletePlanId = '';
  closeDialog('deletePlanDialog');
  renderSaved();
  showToast(removed ? 'Saved local plan deleted.' : 'That plan is no longer available.');
});

// Settings.
$('#settingsForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const settings = {
    defaultRole: VALID_ROLES.has(form.elements.defaultRole.value) ? form.elements.defaultRole.value : '',
    currency: 'USD',
    reduceMotion: form.elements.reduceMotion.checked
  };
  const saved = writeStorage(SETTINGS_KEY, settings);
  document.body.classList.toggle('reduce-motion', settings.reduceMotion);
  showToast(saved ? 'Workspace preferences saved locally.' : 'This browser could not save workspace preferences.');
});

// Close dialogs on backdrop click, preserving clicks inside the card.
$$('.fl-dialog').forEach(dialog => dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
}));

// Reactive background + restrained custom cursor.
const cursor = $('.cursor-dot');
window.addEventListener('pointermove', event => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('reduce-motion');
  if (!reduced) {
    document.documentElement.style.setProperty('--mx', `${(event.clientX / Math.max(innerWidth, 1)) * 100}%`);
    document.documentElement.style.setProperty('--my', `${(event.clientY / Math.max(innerHeight, 1)) * 100}%`);
  }
  if (cursor) {
    cursor.style.left = `${event.clientX}px`;
    cursor.style.top = `${event.clientY}px`;
    cursor.classList.toggle('is-link', Boolean(event.target.closest('a, button, input, select, label')));
  }
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if ($('#appRail')?.classList.contains('is-open')) closeMobileRail({ restoreFocus: true });
});

const mobileMedia = matchMedia('(max-width: 820px)');
mobileMedia.addEventListener?.('change', syncMobileRailAccessibility);

// Initialize.
setupYearBounds();
ensureCompareSelection();
renderAll();
loadSettings();
setOnboardingStep(1);
syncMobileRailAccessibility();
if (planStorageIssue()) showPlanStorageNotice();
else if (storedCurrent) markSaved();
setRoute(location.hash.slice(1) || 'overview', { focusHeading: false });
