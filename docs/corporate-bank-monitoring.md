# Corporate banks and project finance

Money Flow & Reports (`/admin/finance/flow`) monitors the existing AUB Peso and Dollar Savings bank accounts. The currency-to-account association is stored in `finance_corporate_banks`. The additive migration binds an existing bank only when its corporate name and currency identify it unambiguously; otherwise Alriza selects it through Bank routing settings in Money Flow & Reports. No migration creates a balance, receipt, or payment.

PHP and USD balances, histories, reserve allocations, and monthly operating funds are separate. There is no combined currency total or implicit conversion. The recorded bank balance is the sum of actual signed account movements across all dates; period opening, closing, income, fees, paid expenses, and other outflows have separate labels. Bank statements remain the basis for reconciliation.

## Receipts

Add Project and Edit Project can save a receiving bank in the project’s currency. Record Payment and automatic allocation use that bank for future receipts in the same currency, including setup fees, milestones, subscriptions, and maintenance. Projects using the company default follow the currency routing in Money Flow & Reports. If routing has not been configured, select an active saved bank in the payment currency. Add a savings account in Money Flow & Reports when the list is empty. Existing verified quotation and invoice sources retain their identity and may be allocated once. Request identifiers, currency/reference claims, immutable source rows, and unique movement keys protect against duplicate entry.

A bill is not a receipt. Only confirming money actually received creates a bank movement. The same receipt powers Client Records, project balances, income reporting, and bank histories. Monthly records retain project/client, solution type, service period, and billing period.

## Payout eligibility and available funds

The Payout project selector includes only projects with a positive confirmed receipt allocated to a bank account in the project currency. An active status, approved quotation, contract price, or confirmation awaiting account allocation does not qualify. Fully allocated or paid projects remain visible for their history. Existing monthly-income exclusions from owner sharing still apply.

New allocations are capped by recorded setup/development collections net of processing fees, less approved project expenses, approved reserve recoveries, and already committed allocations. Completed payouts covered by those allocations are not subtracted a second time. Approval repeats this check so a newly approved expense cannot leave a stale calculation eligible. Actual owner payments recheck collected funds after approved expenses, reserve recoveries, and prior payouts, alongside the owner's individual remaining share and the paying bank's recorded balance. Project expense approval and payout operations lock the project to serialize these balance decisions.

## Expenses and reimbursements

When charging a selected project, the new expense/reimbursement form requires a solution type and filters projects to active projects in the expense currency with at least one confirmed collected payment. The workflow API validates that eligibility. The intended paying bank is stored separately on the expense payment plan as `planned_account_id`.

Selecting Company Reserve creates a general company expense with no project association, even if a stale project ID is submitted. It does not require an active project, project income, or an allocated reserve share. New general expenses are not recoverable project advances and cannot be selected as project payout deductions. Historical recoverable advances keep their original treatment. Money Flow & Reports displays general expense histories separately for PHP and USD, including approval, actual paid amounts, outstanding amounts, and payment status.

Creating, submitting, approving, or selecting a deduction for an expense does not debit a bank. Only an actual supplier/reimbursement payment creates a negative account movement. The payment form defaults to the intended bank; the actual account is retained on the payment and its movement. Expense payments and project cost assignments are separate linked records.

## Accounting

With reviewed Finance Settings and account mappings, the existing transaction service automatically posts source-linked cash receipts/disbursements journals and ledger entries in the same transaction as the payment. Expense approval accounting remains separate from cash payment accounting. Project expenses and actual payments are available in project expense tracking.

Reviewing Finance Settings also attempts to post existing unposted sources once. Synchronize accounting in Money Flow & Reports can retry those sources. Synchronization never creates a second movement or receipt. Closed periods, missing classifications, and prerequisites remain pending review; the system does not invent an exchange rate, reopen a period, or mark unreviewed classifications as approved. Bank histories show the posting status.

## Verification

- `npm run test:finance -w apps/api` runs against a disposable isolated schema, including currency routing, monthly receipts, funded-project validation, planned versus actual payment, duplicate prevention, bank histories, and journal synchronization.
- `CI=true npm test -w apps/web -- --watch=false --runInBand src/finance` checks the Finance UI.
- `node --test apps/api/src/finance/bank-monitoring.test.js` verifies separate currency totals and source metadata.
- `npm run build` checks production compilation and lint.

The separate Company Reserve sidebar section has been removed. Old `/admin/finance/funds` and `/admin/finance/reserve` links display Money Flow & Reports for compatibility. Company Reserve remains an internal expense classification, not a second bank monitoring page.
