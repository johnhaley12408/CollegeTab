# CollegeTab release checklist

This checklist prepares a release. It does not authorize a preview, merge, deployment, or tester invitation.

## 1. Identify the candidate

- [ ] Record the exact candidate commit, its CI run, and the tested build or preview. Chrome, Firefox, and Linux WebKit must pass for the candidate. Narrow desktop browser tests are not a physical iPhone test.
- [ ] Use fictional offers for validation. Do not ask testers for aid letters, real finances, or accounts; test access does not include pricing, billing, or sign-up.
- [ ] Before publishing anything, obtain owner approval for the destination and audience. A private phone preview must use a separate, stable site address with verified access. Record its exact revision.

## 2. Test the user experience

- [ ] Run the [first-tester walkthrough](QA_BETA.md) on a physical iPhone in regular Safari. Keep the same browser profile and address for the session. Verify that both columns fit, that the tester can identify the cheaper offer after aid and the remaining funding gap without coaching, and that their answer survives refresh and reopening a saved plan.
- [ ] Check that the current plan and archive still open on an existing desktop browser after an update. Use synthetic plans. Include $0 family funding, combined tuition and fees, and first-year-only aid. Record the tester's first point of confusion and the device, browser, and commit. No sensitive values or screenshots with personal data.
- [ ] Treat an unexplained wrong cost, missing plan, false successful save, or blocked first-run phone flow as a stop. Fix it and repeat the affected checks. Leave pricing and monetization decisions until user testing is evaluated.

## 3. Plan recovery before a release

- [ ] Record which exact build is served at the live address and how an authorized operator can replace it. The main branch commit alone does not prove which build is live. Do not assume a change of address or browser brings local plans along.
- [ ] Test the previous build against synthetic data from the candidate before considering a rollback. A baseline code rollback is **not** a data rollback. Current and archived plans share browser-local storage keys across the known revisions. The old app can read a plan yet omit newer fields when it normalizes and saves it.
- [ ] If users have already saved under the candidate, prefer a compatible forward fix that preserves their plan fields. Do not roll back to a writable older build if its round-trip test shows any field loss. A rollback is only eligible after an authorized operator verifies preservation in both current and archived plans on the same test origin, including after edits and re-upgrading. Clearing site data is not a recovery step. If preservation has not been shown, pause and get the owner's decision before changing production.
- [ ] After any separately approved production change, check the intended revision at the user entry point, repeat the short fictional-offer and saved-plan checks, and record the results. Recovery actions require their own approval.

### Recorded rollback check

Using synthetic plans, the saved-plan normalizers in baseline `fb852e6` and candidate `4b0bb76` preserved the baseline's split tuition, fees, and recurring scholarship going forward. In the reverse direction, the baseline dropped the candidate's combined tuition-and-fees override and first-year-only scholarship when normalizing it for a new save. Returning to the candidate did not reconstruct either value. This was a local schema dry run, not a production rollback or a device test.

To reproduce this specific check, run `node tests/check-rollback-schema.cjs fb852e6263c03dbed3b664fddfdf979948c57d98` in a clone that contains the baseline. The check intentionally verifies the known field-loss behavior; a passing result is **not** confirmation of safe rollback.
