# Owner web workflow

This web release is an interim alternative to the expense-enabled workspace in draft PR #610. It starts from deployed web source 9f2a92cfc59f65922b8a9ead49d0b43dd084ecbe. Keep the live support, sign-in, signup, consent, safety and deletion behavior. No migration, access adjustment, mobile update or provider activation is part of this release.

## Boundaries

Regular Work remains the default. Work → Job workspace is available to every eligible owner. It requires the exact web target, matching owner ID and owner team role, and resolved durable draft entitlement for the active account and session. QA uses only the protected branch Preview on Sandbox. A missing context or failed lookup leaves the normal dashboard. This selects a user interface only. Existing authorized company users may still see the saved records through ordinary Work and Financials.

From Work choose Job workspace, then New Job. Choose the customer and exact property. Create job saves one planning draft. Scope & Pricing previews customer documents without dispatch. A normal Save can retain a plan. A payment schedule or other document-only settings require choosing an estimate or invoice draft. Explicit confirmation consumes the plan, preserving the existing linked output ID. Reopen through the job or regular Work and Financials. Previously accepted estimates use their existing schedules. Record offline payments through existing Financials only. No new issue, delivery, expense or receipt path is provided. Existing regular Work and Financials actions are unchanged.

## Release and fallback

- Validate the exact live commit, current entitlement and role, and the protected pilot and fallback with the same fictional records. Check a second eligible company and non-owner accounts. An anonymous request must reach deployment protection.
- Stage the Production build on the ServSync web project without assigning domains. Compare its public configuration fingerprint to the live baseline. Check recovery, sign-in, signup and safety links. Promote only the verified Production artifact.
- Stage the regular Work build from 4d22520de77ce4395928372dfe428ff6eeb5e955 against Production. The extra entry is disabled there. To withdraw, save pending changes, switch to that deployment and reload. Retain the existing draft, document and payment IDs. The original live deployment at 9f2a92cf remains a second fallback. No database rollback or data copy.

## Separate expense work before expansion

Keep the ledger stack separate. In a disposable database, enforce contractor enrollment on every expense RPC, including planning, job and estimate submission, assignments, paging, void and receipt read. Require exact active company membership and scoped authority as well as pilot status. Separate disabled, enrolled and read-only withdrawal so managers retain existing records while stale clients cannot submit. Test unenrolled owners against their own work, another company, office, admin, assigned and revoked techs, homeowners and platform operators. Replay a lost response and verify one entry across conversion.

Void removes a cost from totals and denies receipt reads while retaining bytes. Existing restrictive references can block deletion of an owner via the profile cascade. Define an operator-reviewed closure procedure before collecting receipts. Distinguish an employee leaving from last-owner closure, authorized succession and documented holds. Test removal of eligible private receipt bytes, dependent rows and identifying metadata in dependency order under an approved policy. Verify accounting records retained for legitimate shared use are minimal. Test interruption and repeat execution without data loss. Verify authorized and denied retrieval, expired holds and closure reconciliation after restoring a pre-closure local backup. Receipt bytes live in PostgreSQL, so bucket recovery alone is insufficient. Before a real rollout require evidence of hosted database recovery points, restore coverage and log redaction. No such policy, role, schema or hosted service change is included here.
