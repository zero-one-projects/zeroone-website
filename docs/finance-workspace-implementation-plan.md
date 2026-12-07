# Finance, Bookkeeping and Owner Workspace — Implementation Plan

Prepared: November 12, 2026 (Asia/Manila).
Status: repository and local-schema review completed; pre-implementation design.
Source: the user's Final System Enhancement Plan and supplied UI references.

This document presents the technical plan requested before production code changes.
It does not represent completed finance functionality, migrated data, or provisioned logins.

## 1. Confirmed account mapping

| Person | Login email | Account treatment |
| --- | --- | --- |
| Alriza Palahuddin | admin@zerooneitinc.com | Reuse existing user ID 1; retain current credentials. |
| Paul John Peligro | ceo@zerooneitinc.com | Reuse if present in the target deployment; otherwise create one personal account through secure account setup. |
| Al Khalid Palahuddin | bdtech@zerooneitinc.com | Reuse if present in the target deployment; otherwise create one personal account through secure account setup. |

These emails were supplied by the user. The inspected local database contains only the
first account, currently named ZeroOne Admin. A production database must be inspected
independently before provisioning; local IDs must not be assumed to match production.

Owner profiles bind to immutable user IDs. Display names and corporate titles do not
control permissions. Paul is CEO / Programmer 1; Khalid is Corporate Secretary /
Programmer 2; Alriza is Treasurer / Office Admin. Project sharing is distinct from
corporate ownership interests. Company reserve is not a user or fourth owner.

New logins use expiring, single-use account-setup tokens stored as hashes. Do not
request passwords in chat, create shared/default passwords, email credentials, or
create duplicate accounts. Setup links are made available to the authorized admin;
no external messages are sent automatically as part of provisioning.

## 2. What exists today

| Area | Inspected implementation | Reuse / gap |
| --- | --- | --- |
| Frontend | React 19, react-scripts, Tailwind and existing admin-theme CSS | Retain the admin shell, sidebar styling, cards, dialogs, tables, quotation wizard and document layouts. |
| API | Express on Node.js 22, Sequelize, MySQL | Add finance and owner services within the existing API. |
| Login | JWT; users has unique email, numeric admin/superadmin roles, active flag and existing password hashing | Add persistent capabilities and owner identity; recheck active account and permissions on protected requests. |
| Route guards | Frontend primarily checks whether an admin token exists; most API routers allow either broad admin role | Neither is sufficient for Alriza-only finance or assigned-project restrictions. |
| Clients | clients, including payment-model grouping and status | Link existing client IDs; do not recreate client records. |
| Sales documents | quotations, quotation_contracts, quotation_response_history, contract_files, contract_templates | Preserve frozen signed versions, signatures, client links and existing confirmation workflow. |
| Recurring billing | billing_statements and pos_subscriptions | Reference existing statement IDs and agreed recurring rates, including maintenance. |
| Verified collection records | quotation_payments with immutable records, idempotency and duplicate-reference checks | Reuse these as verified source payments; do not treat receipt uploads or quotation amounts as collected money. |
| Client receipt evidence | quotation_payment_proofs stores protected file bytes and hashes | Reuse the storage/access pattern, not these quotation-specific rows for owner receipts. |
| Notifications | Quotation response history/read receipts and an in-app bell; quotation_notifications is also an outbound delivery queue | Extend the in-app presentation and recipient scoping; do not put private finance events into the outbound quotation mail queue. |
| Schema changes | Existing migrate.js plus optional startup sequelize.sync({ alter: true }) | New finance changes need explicit, versioned, resumable migrations rather than automatic startup schema alteration. |
| Finance entities | No project-finance, owner-earnings, reimbursement, cash-account or general-ledger tables in the inspected schema | These are new modules, not existing balances that can safely be inferred. |

Existing integration points include models/index.js, middleware/auth.js,
routes/auth.routes.js, routes/payment-verification.routes.js,
utils/payment-verification.js, routes/billing.routes.js, utils/quotation-workflow.js,
App.js and pages/AdminDashboardPage.js.

## 3. Access-control design

Capabilities are evaluated from the active database account and bound owner profile,
not trusted from localStorage, request-body owner IDs, job titles or old JWT role claims.
A current-user endpoint supplies the frontend's effective permissions.

| Capability | Alriza | Paul | Khalid |
| --- | --- | --- | --- |
| Existing company Dashboard | Full | Full | Restricted owner dashboard |
| Clients, Quotations, Contracts, Billing | Full | Full | No company-wide access; assigned client/project details through My Workspace only |
| Finance and company financial reports | Full | Denied | Denied |
| Expense and reimbursement approval | Sole approver | Denied | Denied |
| Deductible selection and sharing-rule approval | Sole approver | Denied | Denied |
| Distribution approval and payout/payment recording | Sole approver | Denied | Denied |
| Bank accounts, journal posting, reconciliation and period close | Full | Denied | Denied |
| My Workspace | Own records | Own records | Own records |
| Other owners' individual earnings | Finance access | Denied | Denied |

Retain existing Content, Chat KB and other established sections and styling, with
access explicitly mapped during the permission inventory. Follow the supplied owner
navigation references; do not grant unrelated capabilities based on a corporate title.

Implementation safeguards:

- Add server middleware for capabilities and project membership, plus service-level checks inside transactions.
- Finance authorization requires the bound Alriza identity. Admin, superadmin and CEO labels alone do not satisfy it.
- Paul and Khalid's owner endpoints derive the requester from authentication and filter every query by that identity.
- Check assignment before returning project/client details or accepting an expense. Changing a URL, project ID or owner ID cannot expand access.
- Owner response serializers return their own allocations and permitted project aggregates; they never return other owners' allocations, company account numbers or company journals.
- Apply authorization to exports, attachments, notification counts and detail endpoints, not just visible pages.
- Block unauthorized frontend routes and API requests. Recheck account deactivation and permission changes without waiting for an old token to expire.
- Keep public quotation, billing-link and signing-session authorization separate and functioning as before.

## 4. Proposed schema and migration groups

Reuse users, clients, quotations, quotation_contracts, billing_statements,
pos_subscriptions and quotation_payments as source records. New source references
must be foreign keys or validated links, with immutable document versions where applicable.

The following are logical table groups; a migration specification will define column
sizes, indexes and foreign keys before execution.

| Migration group | New structures | Key constraints / purpose |
| --- | --- | --- |
| 001: Identity and migration tracking | schema_migrations, owner_profiles, permission_grants, account_setup_tokens | Unique owner key; unique owner user_id; existing unique user email; hashed expiring setup tokens; explicit capabilities. |
| 002: Project finance | finance_projects, project_assignments, project_share_rule_versions | Link existing client, quotation and signed contract version; unique assignment; approved percentage-rule history; lifecycle dates and status. |
| 003: Expenses and evidence | project_expenses, finance_attachments, expense_approval_events, expense_deductible_events | One underlying expense; protected receipt; separate approval/deduction history; project-specific versus operating classification. |
| 004: Reimbursements | reimbursement_requests, reimbursement_payments | At most one request for an underlying expense; separate immutable partial payments; unique idempotency and transaction references. |
| 005: Distributions | project_distribution_versions, owner_earnings, earnings_payouts, company_reserve_allocations, company_reserve_movements | Unique project/version and version/beneficiary; frozen calculation inputs; supersession/adjustment links; cumulative payout safeguards. |
| 006: Source integration and cash | financial_source_events, financial_transactions, bank_accounts, bank_reconciliations, reconciliation_items, payment_applications | Unique source type/ID/event version; link existing payments and bills; account-specific cash movements; explicit applications to receivables. |
| 007: Bookkeeping | chart_of_accounts, accounting_periods, journal_entries, journal_entry_lines, finance_settings_versions | Balanced posting; unique references and source posting keys; immutable posted history; period locks; reviewed classification mappings. |
| 008: Audit and in-app delivery | finance_audit_logs, workspace_notifications | Append-only actor/action/before/after/reason metadata; private recipient-scoped events with read state and idempotent event keys. |

Use DECIMAL amounts and currency codes in storage, integer minor units for calculations,
and UTC audit timestamps with Asia/Manila business-date/report boundaries. Do not combine
PHP and USD totals without an explicit recorded conversion; show per-currency totals by default.

MySQL DDL can commit implicitly: migrations must be recorded, resumable and safe to rerun,
not described as wholly transactional. Back up and test restore before applying changes.
Migrate schema before enabling the new modules. Preserve old records; do not drop, rewrite
or silently backfill signed documents, historical collections or accounting balances.

Any rollback disables new application paths while retaining financial/audit history.
A rollback must not delete posted entries or payments.

## 5. Project integration and calculation engine

Create or link project finance records explicitly from approved quotations; retain the
existing client, quotation, contract and billing references. Add assignment, status and
start/completion/Go-Live dates without altering the signed commercial document.

Track separately:

1. Contract value and projected sharing basis.
2. Explicitly recognized revenue.
3. Verified client collections, with their original payment source IDs.
4. Approved revenue basis for distribution.
5. Approved expenses selected as deductible.
6. Approved earnings liabilities, actual payouts and company reserve allocation.

Default sharing applies to the one-time Custom Development and Hybrid portions only.
Subscription revenue and Hybrid Maintenance Fees remain visible in Finance but do not
automatically enter project sharing. Quotation creation, acceptance, signing and billing
statement generation never automatically recognize revenue or collected cash.

Default allocation rules:

| Beneficiary | Default share |
| --- | ---: |
| Paul | 35% |
| Khalid | 35% |
| Alriza | 10% |
| Company reserve | 20% |

Backend calculation:

- Net distributable = approved project revenue basis minus the selected, approved deductible expenses.
- Reject a negative result. Validate nonnegative percentages that total exactly 100%.
- Allocate minor units using deterministic cumulative rounding, ensuring every cent is allocated once and totals reconcile.
- For 300,000 less 40,000, allocate 91,000 / 91,000 / 26,000 / 52,000.
- The company reserve beneficiary is typed separately from owner beneficiaries.

A calculation version snapshots its basis, source document hashes, expense IDs and
approved expense versions, share-rule version, amounts, author and approval timestamp.

Approval locks that snapshot. Later expense or percentage changes produce a new version
with a supersedes/adjustment relationship. Do not sum repeated full allocations as new
entitlements. Reconcile prior approved entitlements and every payout across versions;
record approved differences explicitly. If prior payment exceeds revised entitlement,
require an authorized adjustment rather than hiding the difference or creating a negative payout.

Distribution approval is separate from releasing cash. Partial payouts require an approved
payable, an actual funding account and sufficient recorded funds in the same currency.
An uncollected projection is never sufficient authority to pay. Lock the project/allocation
and funding account during payment; enforce idempotency and cumulative payment limits.

Project lifecycle: Projected → Under Review → Approved → Partially Distributed → Fully
Distributed → Closed. Distribution workflow: Draft → For Review → Approved → Partially
Paid → Fully Paid. Project execution status remains a separate operational field.

## 6. Expense and reimbursement workflows

The expense is the single underlying cost. A reimbursement request references it;
approving or paying the reimbursement must not create a second expense.

Expense approval and deductible selection are distinct actions with different audit events.
Only Alriza can perform either. Include an expense in sharing only when it is approved,
selected, linked to that project, and in the appropriate currency and calculation version.
Operating expenses do not become project deductions automatically.

Expense states: Draft, Submitted, Under Review, Approved, Rejected, Cancelled.
Deductible states: Not Selected, Included, Excluded.

Owner reimbursement flow:

1. The authenticated owner chooses an assigned project, category, expense date, amount,
   currency, payment method and purpose.
2. Upload a PDF/JPG/PNG receipt, or provide a documented exception where permitted.
3. Store protected evidence outside publicly served upload paths. Validate actual file
   type, size and hash; authorize every read/download against the related record.
4. Submission creates a private in-app notification for Alriza in the same transaction.
5. Alriza marks Under Review, approves or rejects with a recorded reason.
6. Approval establishes a payable, not payment and not deductible status.
7. Alriza records full or partial actual payments against a funding account and reference.
8. Notify the requester; update their reimbursement and payment histories.

Reimbursement states: Submitted, Under Review, Approved, Rejected, Partially Paid, Paid.
Reject unsupported transitions and amounts exceeding the remaining approved balance.
Use transaction locking and unique request keys to prevent duplicate expenses/payments.

Alriza's personally submitted expenses require supporting receipts and an explicit
self-approval audit flag, even though she is the sole approver. Do not silently apply
ordinary third-party approval or a receipt exception to this case.

Reimbursement payments and owner-earnings payouts remain different records, payable
balances, source types and ledger postings. Neither payment reduces the requester's
individual share as a personal deduction.

## 7. Source payments, receivables and cash

Use durable, uniquely keyed source events to integrate existing verified payments and
saved billing statements. Read their original values; do not duplicate or re-verify them.
Historical import is explicit, idempotent and reconciled, not automatic revenue recognition.

Existing verified quotation payments do not identify a company bank-account ledger.
Alriza must associate an existing collection with its actual account before it changes that
account's balance. Unmapped verified collections appear as reconciliation work, not as
invented cash-on-hand deposits.

Use payment applications to link collections to existing bills/project obligations. Clearly
separate unbilled contract balance from invoiced receivables so contract totals and bills
are not added together as two debts. Support recurring statement collections without
reclassifying them as one-time project payments.

Cash/bank movement types include receipts, disbursements, transfers, capital contributions
and advances. Link transfer legs with one transfer ID and keep them out of revenue and
expense metrics. Opening balances and reconciliation adjustments require recorded sources,
authorization and balanced accounting treatment.

Reserve allocation, earmarking, release and actual transfer are separate events. Creating
the 20% reserve allocation does not create an expense, journal entry or bank transfer.

## 8. Bookkeeping and financial settings

Provide a chart of accounts with Assets, Liabilities, Equity, Income and Expenses, plus
cash, banks, receivables, payables, advances, capital and the three revenue categories.
Account mappings and treatment of owner compensation/reserve remain configurable.

Posting service requirements:

- Draft → reviewed/approved → posted, with a unique reference and source/version key.
- Each line uses valid active accounts and nonnegative amounts, with one debit or credit side.
- Sum debits and credits in minor units; refuse an unbalanced entry.
- Lock the accounting period during posting/closing to prevent races.
- Freeze posted headers and lines. Reject edits/deletions; corrections use linked reversals or adjustments.
- Keep cash receipts, cash disbursements and general-journal classification distinct.
- Preserve source links, approver, timestamps, reason and before/after audit records.
- Support opening balances, reconciliation and accounting-period closing.
- Review mappings/settings before production posting. Financial events awaiting a mapping
  remain visible as pending accounting work; they must not silently appear as posted.

Do not select payroll, dividends, contractor compensation or another legal/accounting
classification for owner earnings automatically. Do not classify reserve allocation as
an expense. A settings change is versioned and cannot silently repost old transactions.

The only accounting policy decisions left configurable pending professional review are:

1. Precise earnings/revenue-recognition and eligible distribution basis.
2. Treatment of shareholder/officer compensation.
3. Treatment of company reserve allocations.

The operational permissions, 35/35/10/20 default, separate approvals and payment workflows
are confirmed requirements, not open design questions.

## 9. Dashboards, owner pages and notifications

Add two groups to the existing sidebar rather than replacing it:

- Finance & Bookkeeping: all 12 sections specified in the requirements; Alriza only.
- My Workspace: My Dashboard, My Projects, My Earnings, My Reimbursements, My Payment
  History, My Profile; all three owners, filtered to their own authorized records.

Reuse existing admin typography, purple accents, panels, responsive tables, dialogs,
notification bell conventions and pagination. Reference images guide the new pages;
retain existing client, quotation, contract and billing layouts and workflows.

Finance Dashboard uses real source/posted data for recognized revenue, collections,
expenses, net income, cash, banks, receivables, payables, reimbursements, approved unpaid
earnings, reserve and project profitability. Show zero/empty states rather than sample
financial amounts. Apply Today/Month/Quarter/Year/custom dates, client, project and model
filters consistently. Charts and comparison percentages must reflect matching periods
and currencies, with undefined comparisons handled explicitly.

Owner Dashboard distinguishes projected versus approved earnings, paid versus payable,
and pending versus paid reimbursements. My Projects may show permitted project-wide
aggregates and the viewer's allocation; omit other owners' individual earnings from the
response itself, not just the screen.

Extend the in-app notification service with recipient-scoped finance/owner events and
read state, reusing the existing bell presentation. Finance notifications go only to
Alriza; requester/earnings notifications only to the affected owner. Gate target URLs and
unread counts by the same permissions. Do not send finance events through the quotation
email queue or expose quotation activity to Khalid.

## 10. Reporting and exports

All 18 requested report families are included: Income Statement, Balance Sheet, Cash Flow,
Trial Balance, General Ledger, Cash Receipts, Cash Disbursements, General Journal, Monthly
Summary, Quarterly Summary, Project Profitability, Project Expenses, Owner Earnings &
Payouts, Reimbursements, Company Reserve, AR Aging, AP Aging and Tax Transaction Summaries.

Financial statements, journals and trial balance use posted journal records. Operational
reports use the approved source subledgers with explicit projected/approved/paid labels.
Do not substitute manually entered dashboard totals for financial statements.

Use the existing PDF generation infrastructure. Add a maintained Excel exporter for real
workbooks, with number/date types, currency labels, filters and safe text cells. PDF and
Excel exports must apply the same query filters and permissions as the screen. Verify
exported totals against the screen and ledger. Tax summaries are supporting transaction
records and are not represented as completed BIR returns.

## 11. Implementation order and deliverables

| Phase | Deliverables | Exit checks |
| --- | --- | --- |
| 1. Architecture and access | Versioned migrations, account linkage/setup, permissions, current-user API, direct-route guards and additive navigation | Alriza-only finance; Paul retains sales; Khalid denied sales/finance; all owners have personal workspace access; existing login works. |
| 2. Project finance | Source links, assignments, revenue/collection separation, expense approval and deduction controls, share-rule versions, projections and reserve | 300k/40k example reconciles; only selected approved expenses deduct; recurring revenue excluded by default. |
| 3. Reimbursements and workspace | Protected receipts, submission/review/rejection, partial payments, private notifications, owner dashboard/projects/profile/history | Ownership/assignment checks; receipt/exception validation; Alriza self-approval evidence; no duplicate expense. |
| 4. Distributions | Approval, frozen calculation versions, cross-version adjustments, partial payouts, reserve movements and personal earnings | No overpayment or duplicate payout under concurrent requests; other owners' allocations absent from owner APIs. |
| 5. Bookkeeping | Reviewed mappings, account/register views, balanced posting, source-event import, GL/TB, reconciliation and periods | Debits equal credits; posting is idempotent; closed-period writes denied; posted entries immutable. |
| 6. Reports and final integration | All report families, charts/filters, PDF/Excel exports, historical reconciliation, deployment/restore runbook | Statement/subledger reconciliation; export parity; full security and existing-module regression tests. |

Each phase includes migrations, backend services, UI, tests and a reviewable change set.
Do not mark the overall enhancement complete until all acceptance criteria are met.
Before rollout, validate the full workflow on a database copy, migrate explicitly,
reconcile source records, configure reviewed mappings, and then enable new modules.
Do not overwrite production data with screenshot examples or test fixtures.

## 12. Required test coverage

- Permissions: each owner, anonymous/inactive account, altered request owner/project IDs,
  guessed URLs, export/receipt/notification endpoints, stale tokens and changed grants.
- Money: exact 100% checks, cent rounding, zero/negative basis, multi-currency isolation,
  partial collections, recurring-fee exclusion and deterministic allocation totals.
- Approvals: independent expense, deductible, reimbursement, distribution and payment
  actions; forbidden state transitions; Alriza receipt/self-approval requirements.
- Concurrency: duplicate requests, replayed source events, simultaneous payouts,
  reimbursement balance limits, and posting versus accounting-period closing.
- History: signed documents unchanged; approved distribution snapshots unchanged;
  revised entitlements reconcile with prior payouts; journal reversals preserve originals.
- Reconciliation: collection imports are not duplicated; contract balances and invoices
  are not double-counted; transfers/reserves do not inflate income or expense.
- Bookkeeping: line validation, balanced posting, unique source/reference keys,
  immutable posted records, GL/TB agreement and statement/report reconciliation.
- Regressions: existing quotation wizard, previews, PDFs, client links, acceptance,
  revision requests, signing, payment verification, clients, billing and notifications.
- UI: role-appropriate menus, prohibited direct-route handling, empty states, filters,
  owner-only views, receipt workflows and responsive layouts matching existing styling.

## 13. Scope of this review

Completed in this planning stage: read the full requirements, inspected the repository,
inspected live local table names and non-password login fields, confirmed account emails,
identified reusable modules/security gaps, and documented migrations, workflow controls,
implementation order and validation requirements.

No finance tables, account permissions, logins or production application code have been
changed in this stage. No financial transaction or accounting posting has been created.
