# Saved work in Sandbox

This experiment follows the direct-invoice status migration. The guarded SQL checks the original status, launch, work item mapping and partial invoice function bodies. It changes only the existing status RPC, adds its private progress table, and guards edits to closed plans. The RPC remains restricted to authenticated callers, with its original contractor, billing and owner checks for transitions. There are no new role grants, backfills or exposure of private costs.

## Flow

- Use Work → New Job with a fictional local contact and a title. A saved standard plan can close and reopen without a work item or a document. Editing requires reopening. An inspection checklist, legacy import, service request or document-specific draft keeps its separate lifecycle.
- Save real scope lines. Work items → Mark complete asks for confirmation before turning the saved scope into a service job and marking that item completed in the same transaction. The launch ledger keeps the original draft identity. No customer approval is inferred. Subsequent completion uses the exact work item in the linked active job. Concurrent or stale changes require a fresh status read.
- Review partial invoice uses the existing completed, priced, unreserved selection and draft reservation flow. Hourly calculations are separate from item prices. Explicitly priced labor lines are eligible. Unpriced items cannot be selected. Review the subtotal before creating any unsent invoice.
- Closing work and settling an invoice remain independent. An owner can reopen a job linked by this flow even when it has no invoice. Existing direct invoice and approved estimate paths retain their own checks.

## Verification and withdrawal

Run `python3 tests/work/saved-job-progress.py` with PostgreSQL server binaries on PATH. It initializes a temporary Unix-socket cluster and loads the repository launch and partial-invoice functions, with synthetic tables and stubbed identity/relationship checks. It never connects to a hosted database. Local WebKit tests use the job closeout Preview flag with fictional fixtures.

To withdraw this UI, return to the preceding protected Preview. Retain the server guard and status records. Older clients cannot change closed plans. Reopen affected plans through this build only on explicit owner instruction. To withdraw the new RPC operations, first stop new testing and verify no closed plans or incomplete work depend on them. With separate authorization, check the deployed body fingerprint, replace just the status function with its prior body from servsync-direct-job-status.sql using CREATE OR REPLACE and verify the original ACL and fingerprint. Keep the private table, trigger and launch history. Do not rerun the original table creation or revoke grants, delete work or undo invoices.

The approved Sandbox-only difference is recorded in the rollout ledger. It has no Production or Demo parity approval.
