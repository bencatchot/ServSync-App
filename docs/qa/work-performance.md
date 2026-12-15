# Work performance regression check

Scope: contractor Work on the hosted Sandbox, touch WebKit at 390 × 844. Compare the tested #617 head (da99eca5) with the performance code (12cc287e). The test uses fictional customers and documents, with sends, payments, and other unrelated mutations blocked.

1. Use a local fictional customer with two properties, select the second property, create a job, add a priced line and terms, and save as an unsent estimate. After the saved confirmation, return to Job overview. Repeat independently for an invoice.
2. Reopen each job, change its saved document scope, and update the document. Verify the saved title, matching ID, edited scope, and unsent state using the same authorized contractor context.
3. Trace Sandbox REST requests only, from confirmation through the overview settling and separately after updating the saved document. Both initial saves went from 47 to 18 requests through overview; both updates went from 38 to 9 requests. Ten requests for unrelated resources became zero in each scenario. These are counts from controlled runs, not a claim of comparable wall-clock latency.
4. The connected homeowner's visible/focus polling is unchanged. The existing WebKit tests independently confirm the correct estimate accepted/declined and invoice paid revision updates without losing unsaved fields. Do not classify these reads as dashboard reloads.
5. Compare the main app asset on the two protected releases using identical local gzip settings: 560,235 bytes before; 505,068 bytes after. Help Studio and Marketing UI load on selection. Help Studio was observed loading on selection as a fictional platform admin, and search returned no matching walkthroughs for the nine affected keywords.
6. Unit and static checks: 41 Work tests, 31 architecture tests, TypeScript and production build; 10 local browser regression checks. No database, permissions, native build, or live release changes.

Potential next phase: batch initial Financials card totals only with a separately reviewed data contract that preserves tenant scope, per-job access, and receipt privacy. No batching or migration is part of this change.
