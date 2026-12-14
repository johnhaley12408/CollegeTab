# CollegeTab first-tester walkthrough

**Purpose:** Find out whether someone can tell which offer costs less after aid and which still needs financing, without entering salary, loans, or savings. This is a 10-minute usability check, not a real estimate, pricing survey, or launch approval.

## Before the session

- Open a private preview of the draft revision, not the live site. Record the revision, device, browser, and date.
- Use a fresh tester profile on the same browser and preview address throughout. Do not clear anyone's existing browser data. No accounts, cards, actual aid letters, or personal finances.
- For a desktop dry run, follow [Run locally](README.md#run-locally). For the actual phone check, use an approved private preview that the phone can open. Chrome, Firefox, and Linux WebKit checks do not replace physical iPhone Safari.

## Give the tester this task

> Make a plan called *Practice offers* for one year of college, with this calendar year as the starting year. Find any two distinct universities by searching for their names. Use the first for Offer A and the second for Offer B. Use the fictional practice figures below, not the schools' prices. Then tell me which offer costs less after scholarships, how much is still unfunded at each school, and how you know. Don't enter career, loan, budget, or savings details.

| Practice input | Offer A | Offer B |
| --- | ---: | ---: |
| Tuition override | $28,000 | $15,000 |
| Required fees override | $2,000 | $3,000 |
| Housing and food | $8,000 | $9,000 |
| Books and supplies | $1,000 | $1,000 |
| Transportation | $500 | $500 |
| Personal expenses | $500 | $500 |
| Recurring grants and scholarships | $27,000 | $10,000 |
| Family contribution | $13,000 | $13,000 |
| Growth rate override | 0% | 0% |

If you’d rather enter one number for tuition and fees, use the combined override: $30,000 for Offer A or $18,000 for Offer B. Don’t add that amount on top of the separate figures.

> Now refresh once and check the same figures. Make a second disposable practice plan, then reopen *Practice offers* from Saved plans. Are the two offers and your answers still there?

## Moderator's check (keep this separate until the task ends)

| Expected for one year | Offer A | Offer B |
| --- | ---: | ---: |
| Projected cost | $40,000 | $29,000 |
| Cost after grants | $13,000 | $19,000 |
| Funding gap after family contribution | $0 | $6,000 |

The school with the higher sticker price has the lower after-grant cost. The $6,000 is a funding gap, not a loan balance or payment. Repayment estimates should remain blank without a complete scenario. If school search falls back to IPEDS, identity may be available with cost fields blank; the fictional overrides should still work.

After the comparison is saved and reopened on a physical phone, rotate it to landscape and back. The same two school totals and funding gaps should stay reachable and unchanged. This is separate from the automated viewport check.

Observe the first point of confusion before giving help. Mark whether the tester answered both questions correctly without coaching, whether both columns stayed visible in portrait, and whether the numbers survived refresh and reopening. If a step fails, note the label or exact error and whether it can be repeated. Keep notes anonymous. A pass here is evidence for tester readiness, not authorization to share, deploy, or decide pricing.

## Optional follow-up: unknown is not zero

Run this only after recording the first task, and don't explain the dash first.

> In the practice plan, clear Offer B's annual family contribution so the field is blank. Leave Offer A alone. Go back to Compare. What do the two funding gaps tell you now? Can you still compare the cost after grants?

**Moderator only:** Offer A should still show a **$0** gap. Offer B should show a **dash**, not $0, while keeping its known **$19,000** cost after grants. Note whether the tester finds and understands the explanation above the table without help. Restore Offer B's contribution to **$13,000** and check that its **$6,000** gap returns. These are fictional edits only.
