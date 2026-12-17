# Owner job closeout (Sandbox)
Work → open a job → Line items → Job closeout keeps the pre-tax estimate, gross recorded invoice payments, incurred expenses, and planned cost separate. Save private plan keeps materials, hours, and internal hourly cost on the verified job chain. A new plan uses the unique linked draft, accepted estimate, or job; existing exact aliases keep the same plan through conversion. Ambiguous or broken links fail closed. An unsent estimate is labeled as such; no customer billing rate is used as internal cost.

Only the active contractor owner can read or save a plan. The server checks contractor profile role, exact current workspace ownership, authorized work scope, and active expense enrollment. No direct table access or new access for the office, platform admin, homeowner, technician, anonymous or service role. Private planned amounts never change receipts, estimates, invoices, customer views or PDFs; no data is written to browser storage. Missing or ambiguous collection or sales-tax data is not treated as profit. A stale revision cannot overwrite another change; repeating the exact same request does not create a new revision.

## Job page comparison

In Work, select New Job, choose the customer, enter the job title and create the job. The saved plan opens in Scope & Pricing. Add expense stays with the line item tools. Job closeout expands below them for the owner, even with zero expenses. Save private plan is separate from saving the customer document.

After starting field work, the saved job uses the same header, customer, scope and line item layout. Job details opens the existing field controls. Documents appears when linked documents exist. The saved lines are read-only here. Approval, billing, job status and customer delivery keep their existing controls.

| Before at 4a3f31b | Editable plan | Saved field job | Reopened in progress | Completed |
| --- | --- | --- | --- | --- |
| ![Previous job page](job-page/previous.png) | ![Planning](job-page/planning.png) | ![First save](job-page/saved.png) | ![Reopened](job-page/reopened.png) | ![Completed](job-page/completed.png) |

[Desktop at completion](job-page/desktop.png). These WebKit captures use the app components with fictional records and simulated host callbacks with no authenticated data. The first column shows the old in-progress screen. The remaining columns follow one example with no recorded expenses.

## Local validation
Run Vite with `VITE_SERVSYNC_DEV_JOB_EXPENSES=true VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW=true npm run dev -- --host 127.0.0.1`. The local Playwright test in `tests/e2e/private-expense-dialog.spec.ts` injects a fictional job, quote, partial payment and expense ledger, blocks all non-loopback requests, then saves and reopens the private plan through the simulated RPC. The local WebKit test in `tests/e2e/job-document-continuity.spec.ts` mounts the Work list, New Job form, pricing composer and saved view at 390 and 1280 pixels. It simulates creation, adoption and lifecycle updates in memory. It does not perform a live conversion or completion. The Sandbox allowlist and disabled-by-default build flag exclude Production and Demo. `node --import tsx --test tests/expenses/*.test.ts tests/work/job-workspace.test.ts` runs the data and workspace tests.

The exact SQL in `servsync-owner-job-plan.sql` was rehearsed twice on disposable PostgreSQL with the same Sandbox work-scope and enrollment helper definitions, using fake identities. Verified owner edits, link conversion, stored zero, exact-retry idempotency, conflict detection, held workspace denial and absence of direct API role grants. The role checks included office, contractor admin, assigned technician, homeowner, platform admin, anonymous and cross-workspace. SQL was applied to the explicitly approved ServSync Sandbox only; no live records were used. Postflight confirmed private forced RLS and only the new authenticated RPC grant, no rows created by installation, and preserved enrollment/restart statuses.

## Boundary
The named review branch can activate the UI only on a Vercel Preview whose existing configuration matches the exact Sandbox backend. Its build refuses a missing or mismatched backend. Hosted browser verification with a confirmed fictional owner and job is still required. No shared configuration change or production release is part of this approval. Do not apply this migration to Demo or Production without a fresh explicit decision.

CPA export is separate. Do not assign lifetime invoice balances to a year by invoice or job date; actual dated payments, refunds, tax and incurred costs need their own verification.

## Review evidence for the layout change

The protected Preview for `684468a0` built against the expected Sandbox target and redirected anonymous requests to Vercel authentication. Local checks passed for the 13 browser scenarios, 62 Work and expense cases, and 31 architecture cases. This revision used no signed-in hosted records.

After Preview verification the Sandbox Help Studio catalog had no published matches for the contractor Work, Jobs or Drafts routes or the job page, pricing, field work, expense and closeout controls. The earlier Drafts walkthrough brief describes a separate entry path. No Help content was changed.
