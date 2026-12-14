# CollegeTab

Interactive CollegeTab front-end, college-cost/data foundation, standalone financial engine, and core school-scenario comparison experience.

## Run locally

Serve the folder rather than opening it only as a `file://` URL so browser data/API behavior is consistent:

```bash
cd collegetab
python -m http.server 8080 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8080/`. Select **Build your plan** to complete setup without signing in, or **Saved plans** to pick up from the same browser and site address. Use fictional figures for testing. Clearing this site's browser data removes local plans. When another tab changes a plan, the older tab pauses saves until refreshed. Note any unsaved edits before refreshing. If the browser cannot archive your current plan, it stays open; CollegeTab does not delete another plan to make room.

## Browser smoke test

With Python 3 and Chrome or Chromium installed, run `python tests/run-browser-smoke.py`. The runner uses a fresh browser profile and synthetic schools. It exercises setup, comparison at four widths, and reopening a saved plan. On a physical phone, also check that both Compare columns stay visible and that the saved comparison survives a refresh; desktop Chromium coverage is not a Safari test.

The [10-minute tester walkthrough](QA_BETA.md) checks the real decision on a physical phone using fictional offers.

GitHub CI runs the same fixture in Chrome, WebKit, and Firefox. To repeat the latter two locally, install `playwright==1.58.0` in a test environment, run `python -m playwright install webkit firefox`, then run `python tests/run-playwright-smoke.py webkit` or `python tests/run-playwright-smoke.py firefox`. The WebKit and Firefox runners also send real keystrokes to the menu, browser navigation, and search retry controls in a 390-pixel viewport. These are desktop browser engines, not physical iPhones or Safari. The runners intercept external HTTP traffic and flag unexpected requests during the synthetic plan walkthrough. They do not contact the font provider or the federal school-search endpoint.

For owner approvals, phone testing, and preserving saved plans during recovery, see the [release checklist](RELEASE_CHECKLIST.md).

To make a local desktop ZIP from a reviewed commit in your clone, run `python scripts/build-desktop-preview.py <commit> CollegeTab-preview.zip`. The builder uses committed files only. The ZIP includes a Python 3 launcher, a build ID and file checksums. It does not upload or deploy anything.

## Main files

- `index.html` — public landing page
- `app.html` / `app.js` / `app.css` — CollegeTab workspace, college-cost workflow, and scenario UI
- `college-data.js` — canonical college data adapter, College Scorecard/IPEDS enrichment, and provenance
- `college-cost-math.js` — pure tested college-cost calculations
- `state-tax-data-2026.js` — 50 states + DC 2026 wage-income planning baseline
- `financial-engine.js` — standalone deterministic financial engine with category-specific living-cost inflation; no DOM/UI calculations
- `FINANCIAL_ENGINE.md` — formulas, assumptions, sources, and limitations for Steps 6 + 7
- `COLLEGE_COST_DATA.md` — college-cost/data architecture and rules
- `data/college-record.schema.json` — canonical institution record schema
- `scripts/build-ipeds-directory.mjs` — official IPEDS Directory normalizer
- `QA_STEPS_3_4.md` — prior college workflow/data review
- `QA_STEPS_6_7.md` — required logic → aesthetic → functionality review for the financial engine and scenario experience
- `QA_SECTIONAL_INFLATION.md` — required logic → aesthetic → functionality review for category-specific inflation
- `QA_DYNAMIC_SAVINGS.md` — required logic → aesthetic → functionality review for tax-aware contribution sliders
- `tests/run-all.sh` — deterministic validation suite

## Nationwide IPEDS directory

CollegeTab uses the live Scorecard search first. When live search fails and no matching cached result exists, the bundled [IPEDS HD2025 directory](https://nces.ed.gov/ipeds/datacenter/DataFiles.aspx?year=2025&surveyNumber=1) supplies school identities only. It does not contain tuition, fees, or cost history; use the school's own cost figures if enrichment is unavailable. Regenerate the fallback from the official UTF-8 HD2025 CSV with:

```bash
node scripts/build-ipeds-directory.mjs --input /path/to/hd2025.csv --survey-year 2025 \
  --source-url https://nces.ed.gov/ipeds/complete-data-files/HD2025.zip \
  --compact --out data/ipeds-2025-identity.json
```

For a custom full canonical directory rather than the bundled fallback:

```bash
node scripts/build-ipeds-directory.mjs \
  --input /path/to/HD2025.csv \
  --survey-year 2025 \
  --out data/ipeds-directory.json
```

Then configure `window.COLLEGETAB_DIRECTORY_URL` before `college-data.js` is loaded in production.

## Financial-engine principle

`financial-engine.js` is independent of the UI. `app.js` maps sourced/user inputs into the engine and renders the engine output. It must not contain duplicate tax, loan, inflation, investment, or net-worth formulas.

Every ready scenario exposes a versioned model ID plus the exact canonical input snapshot needed to reproduce the calculation.
