# Job costs and completion (Sandbox)

## Owner review

Work → New Job → choose the customer and property and enter a title. After the first save, **Job actions** below Customer documents holds **Add expense**, expense history and **Job costs & profit**, even with zero expenses. The pricing table keeps Price Book and Use template. Use Edit in the header for the selected customer, property and title. The service address is resolved against current sharing for the exact property. A service address never supplies a missing billing address.

**Details** on each editable line opens its type, equipment and optional fields. Choose Material or Service / Other for shared-rate labor hours. The default Labor type uses its own price. Switching to Whole job retains the per-line values but only the job hours contribute to shared-rate labor. Existing priced Labor lines remain additional charges.

Model and serial number are visibly labeled lines at the end of the customer description. They appear on both customer documents. Planning items have no dedicated equipment columns. Existing catalog specifications remain separate document-only data. Private notes and costs stay out of the customer description.

**Labor pricing** beside Add line uses the existing shared customer rate. Whole job takes hours directly. By line item uses hours on Material and Other lines. Priced Labor lines remain additive. Empty and zero prices have different meanings. **Document settings** contains terms, scheduling and invoice adjustments. Preview and Send as offer separate document choices. On saved documents, Details contains activity and billing. The existing editors open over the job. Issued work stays read-only.

**Job costs & profit** and the close review first subtract recorded expenses from the current pre-tax working price or the identified estimate. On a $300 job, a $20 expense shows $280 immediately. This provisional comparison excludes unrecorded costs. The ledger must load before it can show a zero. Use **Add expense** to record more costs with or without a receipt.

After the first item is completed, the owner view checks the linked saved scope against every current source item, including open items. It shows the original working price only when those links and prices still agree. A completed subset or progress invoice cannot supply the full job price.

Billing and collections remain separate. Only issued invoices contribute to the invoiced amount before tax. The cash comparison uses recorded collections when tax can be separated. An unpaid invoice does not increase collections.

**Planned materials, labor & mileage** is optional. Enter total miles for the entire job or choose **By trip**. Multiply the base-to-jobsite round trip by visits. For hardware runs, add either separate round trips or only extra miles per affected visit. Total mode replaces the trip breakdown. The owner enters a dollar cost per mile with up to three decimals. The comparison rounds once to cents after all travel.

In Sandbox, **Save estimated costs** saves the active mileage mode, distance, rate and relevant visit or store counts with materials and labor. Return through Work and expand the same panel to see the saved breakdown. To remove a travel plan, select Total miles, clear both miles and rate, then save. Explicit zero remains distinct from clearing. On a backend without mileage support, the panel labels travel as preview only and saves only materials and labor. The owner can see travel alone without a full plan. Total planned costs and projected margin require complete materials and labor inputs. Neither the ledger nor customer pricing is changed.

The [Sandbox migration](../migration-review/servsync-owner-planned-travel.sql) adds one nullable private JSONB column and replaces the existing owner function in place. The legacy save action preserves travel. Only a read returning the travel field enables the new save action. A null travel value means omitted, while explicit zero is retained. Rehearse with `psql -X -v ON_ERROR_STOP=1 -f tests/expenses/planned-travel.sql` on a fresh disposable cluster. The fixture stubs identity, enrollment and scope. Never run the fixture on a shared database. Withdrawal can use the preceding client with the new function left intact to preserve data. Only ServSync Sandbox received migration `20261218165828`. No Production rollout is included. Saved mileage consists of numbers and trip choices only. Manual entry needs no location data or routing service.

**Estimate road mileage** is optional for the active planning job. In **Job costs & profit**, open the planned costs, select Total miles or By trip and enter your own rate. For store trips, select By trip and choose the trip type. Expand Estimate road mileage to check the selected service address, enter a private base and optionally a hardware store. Use fictional addresses only in Sandbox. **Calculate mileage** requests an estimate. **Use these miles** fills the editable distance fields. **Save estimated costs** saves the numeric plan. Editing a number, switching jobs or changing the addresses cancels a pending suggestion.

Each standard visit is base → job → base. A separate store run is job → store → job. A detour uses base → store → job → base minus the standard visit. For example, two 12-mile visits with two 3-mile detours equal 30 miles. The route preview never creates an expense. Check the distance before applying it. An unavailable, ambiguous or incomplete address, missing key or provider error leaves manual entry available.

The protected Refresh Preview for `codex/servsync-job-closeout-save-20261216` uses `POST /api/planned-mileage` only with the Sandbox backend. The server rechecks the owner plan, active draft, exact property and sharing, and compares the address fingerprint. The endpoint sends locations to [Geoapify geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/) and coordinates to [driving routes](https://apidocs.geoapify.com/docs/routing/) only on request. It returns numeric distances only. Base and store inputs are temporary. No separate address store, device location, shared logging geocoder or change to the ledger is involved.

Provider activation is separate. If authorized, bind server-only `SERVSYNC_GEOAPIFY_API_KEY` to this branch's Preview environment on `serv-sync-app-refresh` and rebuild the Preview. Never expose it via VITE. Verify the approved free quota, request limits, attribution and data handling before using real locations. A standard calculation can make two geocodes and one routing request. A store calculation can make three geocodes and two routing requests. Repeated visits reuse these distances. The instance-local burst brake does not enforce a provider-wide budget.

To save a plan, fill all three fields and enter zero for none. Business cost per hour is the internal labor cost. The planned comparison uses the full plan alone. Saving a plan never adds to expenses or changes the recorded-cost comparison.

A saved plan alone has no completion state. The draft constraint allows active, consumed and discarded. The direct status function requires a consumed source with an exact standalone invoice link. No button can safely close a planning record using these contracts. Adding an expense makes no difference to close eligibility. More job tools contains the optional field-work conversion after entering a line. It consumes the editable plan and creates a linked service job. No other action substitutes for that explicit conversion. Estimates use the accepted-estimate conversion path. Document-only settings need an explicit unsent save, and checklists still require their field workflow. Eligible saved service jobs and verified direct-invoice jobs have a separate **Close job** action. Use Job details for unsaved local field changes. Closing never requires sending an invoice or marking a payment. Open tasks keep their existing completion check. Scheduled billing stays separate.

**Close job** opens a review. **Add expense** switches the same dialog to the existing private expense entry. A confirmed save returns to refreshed costs. **Cancel** leaves the job open and keeps any expense already saved. **Confirm close** uses the existing job lifecycle or direct-job revision check. The saved service path checks company, job, status, timestamp and report state, and updates completion fields only. Visit and work-item synchronization still run. Only the owner sees this cost breakdown. The existing owner-only workspace gate and other roles’ existing paths are unchanged.

## Earlier layout evidence at 4e8b24ba

Historical captures below predate the compact layout and are retained for comparison only.

| Saved plan before (2f09a00c) | Same plan after | Eligible service job |
| --- | --- | --- |
| ![Toolbar before](job-page/plan-before-phone.png) | ![Clean editor](job-page/plan-after-phone.png) | ![Job actions](job-page/reopened.png) |
| [Desktop before](job-page/plan-before-desktop.png) | [Desktop after](job-page/plan-after-desktop.png) | [Desktop job actions](job-page/eligible-desktop.png) |

The same fictional Rental job has saved scope, zero expenses and a blank Line 1. Both revisions rendered all four document buttons in local WebKit. Each allowed document type renders Preview and Send as a pair. The missing Send as estimate seen elsewhere was not reproduced. On the revised screen the pricing hint precedes the controls. Tapping Send as estimate focuses the blank description with a Line 1 error. After pricing the work, separate estimate and invoice reviews can each be canceled without writing an output.

[Phone document controls](job-page/documents-phone.png) · [Desktop document controls](job-page/documents-desktop.png) · [Phone private inputs](job-page/costs-phone.png) · [Desktop private inputs](job-page/costs-desktop.png) · [Phone close review](job-page/review-phone.png) · [Desktop close review](job-page/review-desktop.png)

Local WebKit with fictional data and a simulated client verified both widths. A $120 working price less $15 materials and 1.5 hours at $30 gave $60 projected gross profit. Separately, a lost response and same-ID retry recorded $32.34 once, bringing expenses to $512.34. Against $2,500 billed and $1,000 collected, the review showed $1,987.66 billed margin to date and $487.66 collections less costs. The partly paid invoice remained unchanged. A separate direct invoice exercised a stale revision, explicit refresh, close and reopen. The mobile and desktop captures use local components, fictional responses and no external delivery. No authenticated hosted completion or device run was performed.

A new plan uses the unique linked draft, accepted estimate, or job; existing exact aliases keep the same plan through conversion. Ambiguous or broken links fail closed. An unsent estimate is labeled as such; no customer billing rate is used as internal cost.

Only the active contractor owner can read or save a plan. The server checks contractor profile role, exact current workspace ownership, authorized work scope, and active expense enrollment. No direct table access or new access for the office, platform admin, homeowner, technician, anonymous or service role. Private planned amounts never change receipts, estimates, invoices, customer views or PDFs; no data is written to browser storage. Missing or ambiguous collection or sales-tax data is not treated as profit. A stale revision cannot overwrite another change; repeating the exact same request does not create a new revision.

## Historical job page comparison

Work → New Job opens Scope & Pricing directly. Pick or add the customer and enter a job title. The first private save runs after a 900 ms pause with a valid selection and title. An empty visit saves nothing. The same editor stays open as the badge changes to Saved and the authorized expense tools appear. Additional edits use Save. Edits during the request and incomplete prices stay in the editor with an unsaved warning. Document-only settings still require the existing explicit choice. A confirmed failure allows a retry. If confirmation is lost, return to Work to check the saved jobs before trying again. The current create RPC allocates the ID, so the editor blocks a second create attempt after an uncertain result.

| Prior intake at 26077449 | New Job | Before first save | After first save |
| --- | --- | --- | --- |
| ![Previous intake](job-page/old-phone.png) | ![One editor](job-page/new-phone.png) | ![Filled](job-page/before-phone.png) | ![Saved](job-page/after-phone.png) |
| [Previous desktop](job-page/old-desktop.png) | [Desktop editor](job-page/new-desktop.png) | [Desktop filled](job-page/before-desktop.png) | [Desktop saved](job-page/after-desktop.png) |

The first-save captures are 390 × 844 and 1280 × 960 WebKit viewports at scroll origin. The test asserts identical document coordinates and widths for the toolbar, Preview, business banner, customer, Rental, title, scope and line items before and after the response and on reopen. It clicks Work's real New Job control and uses the app's editor frame, composer, save handler, request mapper and response reconciliation with an in-memory fictional RPC. Network requests outside the local origin are blocked. No authenticated hosted session or physical device was used.

After starting field work, the saved job keeps the same header and section order. This earlier version still placed Add expense beside the line tools. The owner can expand Job costs & profit even with zero expenses. Save estimated costs remains separate. Job details opens the field controls. Completing a simple service job in the workspace returns to that job without starting an invoice or recording payment. Direct invoices retain their separate Close job action. Review partial invoice opens the existing completed-item selection when prior billing can be reconciled and there is no payment schedule. Explicit invoice creation makes an unsent draft. Customer response still requires the homeowner or an authorized secure recipient. Contractor-recorded verbal approval needs a distinct supported operation.

| Before at 4a3f31b | Editable plan | Saved field job | Reopened in progress | Completed |
| --- | --- | --- | --- | --- |
| ![Previous job page](job-page/previous.png) | ![Planning](job-page/planning.png) | ![First save](job-page/saved.png) | ![Reopened](job-page/reopened.png) | ![Completed](job-page/completed.png) |

[Desktop at completion](job-page/desktop.png). These WebKit captures use the app components with fictional records and simulated host callbacks with no authenticated data. The first column shows the old in-progress screen. The remaining columns follow one example with no recorded expenses.

## Local validation
Run Vite with `VITE_SERVSYNC_DEV_JOB_EXPENSES=true VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW=true npm run dev -- --host 127.0.0.1`. The local Playwright test in `tests/e2e/private-expense-dialog.spec.ts` injects a fictional job, quote, partial payment and expense ledger, blocks all non-loopback requests, then saves and reopens the private plan through the simulated RPC. Run `tests/e2e/job-create-continuity.spec.ts` for New Job, saved job recovery and canceled estimate and invoice reviews. The compact-layout scenario checks the same fictional Rental through saved, unsent, issued, accepted, field work, invoice, completion and reopening. At both widths it compares nine landmarks with a 5 px tolerance in document coordinates and verifies the unpaid invoice stays unchanged. All linked status changes use fictional component inputs. The separate WebKit test in `tests/e2e/job-document-continuity.spec.ts` mounts the Work list, pricing composer and saved view at both widths. It simulates field adoption, lifecycle updates and the partial review callback in memory. It does not perform a live conversion or completion. The Sandbox allowlist and disabled-by-default build flag exclude Production and Demo. `node --import tsx --test tests/expenses/*.test.ts tests/work/job-workspace.test.ts` runs the data and workspace tests.

The exact SQL in `servsync-owner-job-plan.sql` was rehearsed twice on disposable PostgreSQL with the same Sandbox work-scope and enrollment helper definitions, using fake identities. Verified owner edits, link conversion, stored zero, exact-retry idempotency, conflict detection, held workspace denial and absence of direct API role grants. The role checks included office, contractor admin, assigned technician, homeowner, platform admin, anonymous and cross-workspace. SQL was applied to the explicitly approved ServSync Sandbox only; no live records were used. Postflight confirmed private forced RLS and only the new authenticated RPC grant, no rows created by installation, and preserved enrollment/restart statuses.

## Boundary
The named review branch can activate the UI only on a Vercel Preview whose existing configuration matches the exact Sandbox backend. Its build refuses a missing or mismatched backend. Hosted browser verification with a confirmed fictional owner and job is still required. No shared configuration change or production release is part of this approval. Do not apply this migration to Demo or Production without a fresh explicit decision.

CPA export is separate. Do not assign lifetime invoice balances to a year by invoice or job date; actual dated payments, refunds, tax and incurred costs need their own verification.

## Earlier review evidence for the saved layout

The protected Preview for `684468a0` built against the expected Sandbox target and redirected anonymous requests to Vercel authentication. Local checks passed for the 13 browser scenarios, 62 Work and expense cases, and 31 architecture cases. This revision used no signed-in hosted records.

After Preview verification the Sandbox Help Studio catalog had no published matches for the contractor Work, Jobs or Drafts routes or the job page, pricing, field work, expense and closeout controls. The earlier Drafts walkthrough brief describes a separate entry path. No Help content was changed.
