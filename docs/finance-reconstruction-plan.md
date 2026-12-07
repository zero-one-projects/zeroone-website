# Finance reconstruction

Approved by the owner on November 14, 2026. Preserve all historical sources, private documents, roles and ledger controls. No real payment, expense, allocation or signing information is to be invented by migrations.

Implementation scope:

- Five main Finance screens: Overview & Income, Projects, Expenses & Reimbursements, Company Funds, Money Flow & Reports. Keep existing accounting workflows available as advanced tools.
- Projects automatically include manual in-person clients and approved online quotations. Four model tabs. One-time/setup balances separate from recurring periods.
- Shared payment sources update Client Records, project history and collections. Direct one-time receipts, bill payments, external recurring receipts; preserve deduplication and gross/fee/net amounts.
- Monthly subscription/maintenance begins at official Go-Live. Master Data controls only monthly bill eligibility, never setup collections. Existing systems can record external monthly payments without issuing duplicate bills.
- Project billing uses agreed setup/milestone/monthly charges, preserves bill delivery, reminders and source ownership, and prevents duplicate period/milestone statements.
- Income grouped by actual receipt month, quarter or year, with separate custom/hybrid development, ready-made/custom setup and recurring categories.
- Expense plans identify payer, payable recipient, allocation pool (project/reserve/monthly), installments and remaining balance. Personal-card payments remain separate from company reimbursements. Preserve earlier installment records.
- Approved expense amounts can be deducted partially across one-time allocation batches, with a global cap preventing repeated deduction. A deduction does not pay an expense. Reserve recovery is an allocation, not a second income/expense.
- Payout allocations belong to a project setup fee or development milestone. Reviewed percentages including company reserve total 100%; recurring receipts are ineligible. Actual/partial owner payouts preserve account and journal history.
- Reports distinguish collections, deductions, payouts, reserve recovery and internal account transfers. Existing detailed accounting reports remain accessible.

Validation: isolated database integration tests, browser-component tests, production build, and read-only before/after snapshots of real financial records during additive migrations.

Implemented November 14, 2026. Validation completed:

- All 49 frontend suites passed (244 tests); final affected Finance/Billing subset also passed after the historical collection guard.
- Disposable database integration suite passed, including the reconstructed payment, expense, payout, installment, reserve-recovery and export checks.
- Production web build succeeded. One earlier Master Data accessibility lint warning remains (redundant region role).
- Chrome verified all five main screens without runtime errors, with no page overflow at desktop 1440px or mobile 390px.
- Additive migration snapshots verify original live and saved practice financial sources and account totals are unchanged. Live mode remains active.
- Historical missing prices/currency settlement differences and unmatched old milestone schedules remain review items; no financial entries or settings approval were invented.

See [the updated user manual](finance-user-manual.md) for the main workflow and [the earlier advanced reference](finance-advanced-reference.md) for retained detailed screens.
