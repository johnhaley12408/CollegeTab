from pathlib import Path
from bs4 import BeautifulSoup
import sys
root=Path(__file__).resolve().parents[1]
errors=[]
html=(root/'app.html').read_text()
soup=BeautifulSoup(html,'html.parser')
ids={x.get('id') for x in soup.find_all(attrs={'id':True})}
required={
 'projectionSharedForm','projectionScenarioForm','projectionSchoolSelect','projectionOutput','projectionAuditBody',
 'loanPlanTable','loanRateTable','resetLoanPlanButton','simpleLoanSummary','simplePrivateFields','loanAdvancedDetails','projectionFederalDebt','projectionPrivateDebt','projectionParentDebt','projectionLoanFees',
 'compareTotalCostA','compareDebtA','compareFederalDebtA','comparePrivateDebtA','compareParentDebtA','compareSalaryA','compareTakeHomeA','compareDebtFreeA','compareNetWorthA',
 'compareTotalCostB','compareDebtB','compareFederalDebtB','comparePrivateDebtB','compareParentDebtB','compareSalaryB','compareTakeHomeB','compareDebtFreeB','compareNetWorthB'
}
for item in sorted(required-ids): errors.append(f'missing scenario UI #{item}')
for obsolete in ['federalStudentTermYears','parentPlusTermYears','blendedLoanApr','loanApr']:
    if f'name="{obsolete}"' in html or f"name='{obsolete}'" in html: errors.append(f'obsolete loan UI field remains: {obsolete}')
if 'TIERED STANDARD' not in html: errors.append('current-law Tiered Standard baseline must be visible in loan UI')
if 'href="app.css?v=' not in html: errors.append('app stylesheet must be versioned so Pages updates are not hidden by a stale browser cache')
if 'ANNUAL LOAN PRICING + FEE ASSUMPTIONS' not in html: errors.append('annual loan pricing/fee provenance controls missing')
for script in ['state-tax-data-2026.js','loan-engine.js','financial-engine.js','app.js']:
    pos=html.find(f'src="{script}"')
    if pos<0: errors.append(f'missing script {script}')
loan_pos=html.find('src="loan-engine.js"')
engine_pos=html.find('src="financial-engine.js"')
app_pos=html.find('src="app.js"')
if loan_pos>=0 and engine_pos>=0 and loan_pos>engine_pos: errors.append('loan engine must load before financial engine')
if engine_pos>=0 and app_pos>=0 and engine_pos>app_pos: errors.append('financial engine must load before app.js')
appjs=(root/'app.js').read_text()
css=(root/'app.css').read_text()
mobile_rules=css.split('@media (max-width: 820px) {',1)[1].split('@media (max-width: 520px)',1)[0]
if '.compare-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }' not in mobile_rules:
    errors.append('small-screen comparison must keep both school values in two shrinkable columns')
if '.compare-row > span { grid-column: 1 / -1; }' not in mobile_rules:
    errors.append('small-screen comparison must give each metric label the full row')
if '.compare-row { min-width:' in mobile_rules:
    errors.append('small-screen comparison must not require a minimum row width')

for forbidden in ['socialSecurityRate: 0.062','standardDeduction: {','function federalIncomeTax(','function repaymentSchedule(','Math.pow(1 + career.salaryGrowthRate']:
    if forbidden in appjs: errors.append(f'financial math leaked into UI: {forbidden}')
if 'CollegeTabLoanEngine' not in appjs: errors.append('UI does not consume dedicated loan engine')
for guided_field in ['name="fundingPreference"','name="privateAprAssumption"','name="privateFeeRateAssumption"']:
    if guided_field not in html: errors.append(f'guided loan input missing: {guided_field}')
if 'PRIOR DEBT, REPAYMENT OPTIONS + YEAR-BY-YEAR OVERRIDES' not in html:
    errors.append('complex loan inputs must remain behind the advanced disclosure')
if 'buildAutomaticLoanPlan' not in appjs: errors.append('guided loan UI does not build the annual plan automatically')
if "scenario.fundingPreference === 'custom' && Array.isArray(scenario.loanRows)" not in appjs:
    errors.append('guided plans must rebuild automatically while custom/legacy annual rows remain preserved')
if "updateSimpleLoanControls(form, { borrowingRequired: false })" not in appjs:
    errors.append('private-loan fields must not remain required when the college path needs no borrowing')
loan_head_rule=css.split('.loan-planner__head {',1)[1].split('}',1)[0] if '.loan-planner__head {' in css else ''
if 'grid-template-columns: minmax(0,1fr);' not in loan_head_rule:
    errors.append('financing heading and help copy must stack inside the half-width scenario panel')
loan_enrollment_help=soup.find(id='loanEnrollmentHelp')
dependency_picker=soup.find('select', attrs={'name':'dependencyStatus'})
if not loan_enrollment_help or 'full-time federal Direct Loan limits' not in loan_enrollment_help.get_text() or 'Custom annual mix' not in loan_enrollment_help.get_text():
    errors.append('guided loan setup must disclose full-time assumptions and provide a custom alternative')
if not dependency_picker or dependency_picker.get('aria-describedby') != 'loanEnrollmentHelp':
    errors.append('dependency picker must be linked to the loan enrollment note')
advanced=soup.find(id='loanAdvancedDetails')
for advanced_id in ['loanPlanTable','loanRateTable','resetLoanPlanButton']:
    if not advanced or not advanced.find(id=advanced_id): errors.append(f'advanced loan control escaped disclosure: #{advanced_id}')
if advanced and advanced.find(attrs={'name':'fundingPreference'}): errors.append('basic funding choice must remain outside advanced controls')
if 'Finish financing:' not in appjs: errors.append('incomplete financing must block forward navigation with a clear message')

if "const compareDone = plan.schools.some(school => calculateScenarioForSchool(school).result?.ready);" not in appjs:
    errors.append('one complete model must mark the review step complete')
for required_copy in ['SECOND MODEL OPTIONAL', 'Your completed model does not need more input.', 'COMPLETE ONE MODEL TO REVIEW YOUR PLAN.']:
    if required_copy not in appjs: errors.append(f'compare readiness copy missing: {required_copy}')
if 'COMPLETE BOTH MODELS TO SEE THE LONG-RANGE DIFFERENCE.' in appjs:
    errors.append('compare view still mislabels an optional second model as required setup')
if 'CollegeTabFinancialEngine?.projectCollegeFinancing?.({' not in appjs:
    errors.append('annual loan planner must derive funding rows from the financial engine')
if 'Array.isArray(model?.rows)' in appjs:
    errors.append('annual loan planner still reads nonexistent calculateSchoolModel rows')

if 'data-rate-field="privateApr"' not in appjs: errors.append('year-specific private APR input missing from annual loan pricing table')
if 'data-rate-field="privateFeeRate"' not in appjs: errors.append('year-specific private fee input missing from annual loan pricing table')
for obsolete_private in ['name="privateApr"','name="privateOriginationFeeRate"']:
    if obsolete_private in html: errors.append(f'global private pricing field remains: {obsolete_private}')
for required_call in ['CollegeTabFinancialEngine.projectScenario','CollegeTabFinancialEngine.compareScenarios']:
    if required_call not in appjs: errors.append(f'UI does not consume engine: {required_call}')
engine=(root/'financial-engine.js').read_text()
if 'JSON.stringify(result.input, null, 2)' not in appjs: errors.append('projection audit must expose canonical reproducibility input')
if 'Future-policy convention:' not in appjs: errors.append('projection audit must disclose future-policy convention')
if 'Deferred Parent PLUS interest is modeled to capitalize' not in (root/'loan-engine.js').read_text(): errors.append('loan engine must disclose Parent PLUS capitalization behavior')
if 'Private in-school cash outflow:' not in appjs: errors.append('audit must disclose private interest-only pre-graduation cash flow')
for fn in ['projectCollegeFinancing','repaymentSchedule','projectSalary','federalIncomeTax','stateIncomeTax','ficaTax','retirementContribution','inflateExpense','emergencyFundTarget','calculateNetWorth','opportunityCost','projectScenario']:
    if f'function {fn}' not in engine: errors.append(f'engine missing {fn}')
if errors:
    print('\n'.join('FAIL '+e for e in errors)); sys.exit(1)
print('PASS test-scenario-ui')
