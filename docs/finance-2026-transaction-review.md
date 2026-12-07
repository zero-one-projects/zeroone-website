# 2026 transaction support — checked and completed

Reviewed the existing Finance module before making changes. The existing page layout,
12 Finance menu entries, six Bookkeeping subpages, owner workspaces, and permissions
are retained. No Historical Transactions page was added.

| Requirement | Existing behavior retained | Missing behavior completed |
| --- | --- | --- |
| Actual past dates | Date validation has no creation-date cutoff. Existing cash, payment, expense, recognition and journal forms accept actual 2026 dates. | Expense approval now uses the expense's actual date, rather than today's date. Deferred source posting defaults to its original date. |
| Four books | Cash Receipts, Cash Disbursements and General Journal reports classify posted journal entries; the General Ledger reads those same posted lines. | Preserved the single posting/source relationship; no extra ledger entries are manually inserted for another book. |
| Reporting | Posted entries are selected by accounting date for monthly, quarterly, annual date ranges and financial statements. | Added isolated tests showing entries dated before system creation appear in the appropriate 2026 reports. |
| Date entered | Every existing transaction table has a system-created timestamp, separate from its business date. | Both dates are visible in registers/books. Ledger views retain original source entry timestamps even when posting happens later. |
| Duplicate protection | Unique request IDs, payment references, journal references and source posting keys. | Added a transaction-reference registry across source forms and journal entry. A fresh request ID cannot re-enter the same cash reference, including concurrent requests. Existing references are checked without rewriting history. |
| Supporting evidence | Protected PDF/JPG/PNG expense uploads with file hashes and owner/Alriza access checks. | Reused that upload control in cash, payment, recognition, journal and source-posting forms. Private document links are retained alongside the financial source and accessible from the registers/books. |
| Approval/posting | Existing finance API authorization is limited to Alriza. | Retained it and added service-level checks for approval/posting. Paul/Khalid cannot post historical transactions. |
| Closed periods | Journal creation/posting checks the closed-month lock. Posted journals are immutable; reversals/adjustments are available. | Cash-source recording also respects the lock. A different accounting date requires an explicit adjustment reason; original date and reason are preserved and audited. |

## How to enter a previous 2026 transaction

Use the existing appropriate form:

- **Cash & Bank Accounts → Receipt / Disbursement / Transfer** for actual cash/bank
  movements. Enter the actual transaction date, reference, accounts and classification,
  and attach the supporting document if available.
- **Expenses & Payables / Project Expenses / Reimbursements** for expense approval and
  related payable workflows. Approving an expense does not create a cash payment.
- **Bookkeeping → New Journal Entry** for reviewed non-cash entries/accruals/adjustments.
- **Income & Receivables** for existing verified collections, billing payments and
  explicit reviewed recognition. Allocate an existing verified payment instead of
  re-entering the same receipt as another transaction.

In cash/payment forms, **Actual transaction date** is the original business date. In
New Journal Entry, use that date as the accounting date when the period is open; if
they differ, enter **Original transaction date (if different)** as well.

Check the existing accounting-period controls for months the company has already closed.
If the original accounting period is open, use the original actual date. There is no
minimum date tied to the app, account, project, chart, or record creation time.

If it is closed, choose an **open accounting date** in the same form and supply the
**Authorized adjustment reason**. The original transaction date is retained separately.
The adjustment affects the chosen open period's reports; it does not silently alter
the closed period. Existing period locks are retained; this change does not automatically
reopen closed books. Original date and system entry/posting timestamps remain auditable.

Where mappings/policies still require review, a source is pending accounting rather
than automatically recognized as posted. **Bookkeeping → Pending Accounting Sources →
Review & Post** retains the original date and requires the same adjustment controls.
Configured approved postings update the appropriate journal and Ledger from one record.

Use the existing From/To filters for 2026 reports. Monthly and quarterly summaries group
by accounting date. For annual statements select the 2026 year/date range (for example,
Income Statement from 2026-01-01 through 2026-12-31); creating entries today does not move
their open-period accounting dates into today's month.

## Data protection and migration

Migration `002_2026_transaction_controls` adds nullable original-date/adjustment metadata
and append-only reference/document links. Existing financial amounts, source dates,
created timestamps and posted entries are not rewritten. Legacy book views derive
original/entered dates from existing source records where available. Supporting uploads
remain protected in the existing database-backed file storage.

The current local database was privately backed up before the additive migration.
No sample historical transactions were inserted into it. The 2026 examples below run
only in the disposable integration-test schema.

## Verification

`npm run test:finance -w apps/api` now checks:

- January receipt, February disbursement and March accrual entered after their actual dates.
- The three journals and General Ledger share the same balanced posted entries.
- January–March monthly totals, Q1 totals, and 2026 annual income/expense totals.
- Original transaction dates, current entry timestamps and posting timestamps.
- Private supporting documents, including denial to another owner.
- Request retries, fresh request IDs with duplicate references, attempts to re-enter a
  cash reference as a manual journal, and concurrent duplicate submissions.
- Closed-period rejection with atomic rollback, documented open-period adjustments,
  and preservation of the original closed-month date.
- Deferred posting using the original transaction date, and historical expense approval.
- Reimbursement payments do not count the underlying expense a second time.
- Existing permission, distribution, payment, report/export, reversal and period checks.

Frontend checks cover entering a past 2026 date in the existing cash form, the document
upload field, the read-only original source date and the conditional adjustment reason.

These are application accounting-record controls. Existing reviewed classifications
and accounting policy settings remain required before production posting.
