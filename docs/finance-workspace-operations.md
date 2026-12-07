# Finance and owner workspaces

Implemented in the existing Express/MySQL API and React admin shell. The earlier
[implementation plan](finance-workspace-implementation-plan.md) is the design record.
This enhancement has been applied to the local development database; it is not a
production deployment.

## Accounts and access

| Owner | Email | Access |
| --- | --- | --- |
| Alriza | admin@zerooneitinc.com | Existing admin access, exclusive Finance & Bookkeeping, own workspace |
| Paul | ceo@zerooneitinc.com | Existing Clients and Sales & Contract, own workspace; no Finance |
| Khalid | bdtech@zerooneitinc.com | Own assigned-project workspace; no company Sales or Finance |

Alriza's existing password is unchanged. Newly provisioned owner accounts are inactive
until their owner chooses a password. As Alriza, open **Finance & Bookkeeping → Finance
Settings → Owner Logins → Generate secure setup link**. Share each link privately with
the corresponding owner. Links expire after 24 hours, work once, and are replaced by
newly issued links. No credentials or invitations are automatically emailed.

Permissions use the current active database user and owner profile on every protected
request. JWT role claims, display names and CEO titles do not grant finance privileges.
Receipts and notification reads are scoped to their owner, with Alriza's finance access.

## Local startup and deployment order

Use Node.js 22.14 or newer. Install dependencies with `npm ci`. Configure the existing
`apps/api/.env` database/JWT settings, `CLIENT_WEB_URL` for the intended frontend, and
the frontend API URL as for the existing application.

1. Back up the target database. Inspect existing owner emails before migration.
2. Run `npm run db:migrate:finance -w apps/api` **before** serving the updated API.
3. Run `npm run dev:api` and `npm run dev:web` for local development.
4. Build the frontend with `npm run build:web` for a deployment through the existing
   hosting process. The application is not published by running this build.

The migration is additive, resumable and safe to repeat. MySQL DDL is not transactional.
It creates finance tables, seeds only the chart of accounts, and binds the confirmed
owners. It does not seed accounting balances, recognize quotation revenue, duplicate
clients/bills/payments, or alter existing credentials. Rollback should disable the new
application routes while retaining financial and audit history.

## Page arrangement and Bookkeeping navigation

All Finance pages use the same order: page title/description and actions at the top,
summary cards, search/status/date controls, then the relevant register or report.
Primary actions appear at the top right and move below the title on small screens.
Financial Reports opens a searchable report catalog; selecting a report shows its
preview and enables PDF/Excel exports in the header. Report exports apply the same
record search/status filters as the preview.

The 12 Finance sidebar entries are preserved. Bookkeeping expands to six subpages:
Chart of Accounts, Cash Receipts Journal, Cash Disbursements Journal, General Journal,
General Ledger and Trial Balance. Its parent link retains the source-posting, audit,
reversal and period-closing tools. These routes retain Alriza-only server authorization.
Paul and Khalid continue to use My Workspace for their personal records.

## First use

1. Review the three accounting policies in Finance Settings: recognition/distribution
   basis, shareholder/officer compensation treatment, and company reserve treatment.
   Configure ledger mappings and confirm professional review before posting. No default
   payroll/dividend classification is assumed.
2. Add actual cash/bank accounts and their asset ledger codes. Record evidenced opening
   balances when appropriate; new accounts begin at zero. Classify chart cash flows in
   Bookkeeping to avoid unclassified cash-flow activity.
3. Link approved quotations from Project Finance. Set assignments, sharing percentages,
   dates and financial status. Existing quotation, client, contract-version and billing
   references remain linked; signed sales documents are not edited by Finance.
4. Allocate existing verified quotation payments to an actual cash/bank account from
   Income & Receivables. Verify recurring statement payments against existing bills.
   Receipt uploads and quotation amounts are never treated as collected money.
5. Owners submit reimbursements with a receipt or documented exception. Approval and
   deductible selection are separate actions. Alriza's own expenses require a receipt
   and an explicit self-approval acknowledgment. A draft must contain the evidence
   needed for submission; it is not included in approvals or distributions.
6. Calculate a distribution, review its frozen version and approve it. Default sharing
   is Paul 35%, Khalid 35%, Alriza 10%, reserve 20%, on Custom Development/Hybrid one-time
   income only. Contract projections cannot authorize payout. Subscription/maintenance
   revenue does not automatically enter sharing.
7. Record actual partial payments from funded accounts. All prior-version payouts count
   toward remaining entitlements. Amounts cannot exceed approved balances. Reimbursement
   payments do not reduce the requester's personal earnings share.
8. Use Pending Accounting Sources in Bookkeeping to review sources recorded before
   settings/mappings were configured. Post prior allocation versions before their
   revisions and post approval liabilities before their associated payments. Changing
   mappings does not silently rewrite historical journals.
9. Reconcile cash/bank statements, review reports, and close accounting periods. Posted
   journals and financial source history cannot be edited/deleted; corrections require
   a reversing or adjusting entry in an open period. Revised distribution entitlements
   below amounts already paid are blocked for separate accounting review.

Reserve allocation and earmarking do not create expenses or bank transfers. Actual
reserve transfers are entered separately under Cash & Bank Accounts, linked to the
project and explicitly marked as reserve transfers. No transfer is executed through a
bank integration: these actions record transactions that have actually occurred.

## Reports and audit

All 18 required reports have JSON, PDF and native Excel (`.xlsx`) output. Excel exports
retain numeric monetary cells and include report source/filter notes. Income Statement,
Balance Sheet, Cash Flow, Trial Balance, General Ledger and monthly/quarterly results
use posted journals. Cash-flow transfers/openings are excluded; unclassified activity is
visible. Receivable/payable aging uses source balances through the selected ending date.
Operational project/allocation summaries show current approved and projected subledger
amounts; they are not a reconstruction of past distribution versions. Version history
is available separately in Owner Earnings & Payouts. Amounts remain separated by currency.
Tax-related reports are supporting records, not completed BIR returns.

Finance audit history is available to Alriza at `/api/admin/finance/audits`; it records
actor, action, before/after values, reason and related records. Audit rows are append-only.
Private finance events appear in the existing notification bell, separately from the
outbound quotation delivery queue.

## Validation

- `npm run test:finance -w apps/api` creates an isolated disposable MySQL database,
  clones schema only, runs the migration twice and checks actual transactional/API
  behavior. It requires local database permissions to create/drop that disposable
  schema and deletes it in cleanup. No business data is copied.
- `CI=true npm run test:web -- --runInBand` includes admin route placement, capability
  guards, owner summaries and retry-safe reimbursement form tests.
- `node --test apps/api/src/utils/*.test.js` runs existing backend unit coverage;
  optional legacy database suites remain opt-in via their existing flags.
- `npm run build:web` checks the production frontend bundle.

The finance integration suite covers the example ₱300,000 − ₱40,000 allocation,
independent deduction approval, immutable versions, partial reimbursements/payouts,
concurrent payout serialization, duplicate request/source protection, receipt isolation,
self-approval, current-user revocation, expiring single-use setup, reviewed posting,
reversal, period closing, all report endpoints and PDF/XLSX generation.

For entering previous transactions, see [2026 transaction review and verification](finance-2026-transaction-review.md).
