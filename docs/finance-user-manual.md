# ZeroOne Finance user manual

Updated November 14, 2026. Open http://localhost:3000/admin/finance/dashboard.

The main Finance screens are **Overview & Income**, **Projects**, **Expenses & Reimbursements**, **Company Funds**, and **Money Flow & Reports**. Existing records remain connected; no payment is recreated by opening these screens.

## Projects and client payments

Client Records uses one combined list for all solution categories. Each client shows their solution type description beneath the company name; a client linked to approved projects in several categories shows those types together. Search by company, contact, solution type, project or reference, and use the Active/Inactive status filter. Existing records, IDs, contract documents and financial links are preserved.

Quotations has four categories: **Custom Development**, **Subscription-Based Solutions**, **Custom Subscription Systems**, and **Hybrid Solutions**. Under Project Details, check **Existing client** and choose from the saved client directory to fill only the company name, email, address and contact. It does not import an earlier system, agreement, scope, price or contract. Configure those fields for the new quotation. The selected quotation category remains your choice, including another solution for an existing client. The quotation retains the client link without duplicating or changing the original registration; new quotations still follow their usual approval/signing flow. Inactive clients appear in the dropdown and must be reactivated before selection. Uncheck Existing client to enter new client details.

1. Register an in-person client under **Client Records → Add Client**. Enter the in-person agreement details and agreed setup/development price. Attach the signed contract now or later. Online clients follow quotation, signing and administrator approval as usual.
2. Open **Finance → Projects**. Registered in-person clients and approved online agreements appear automatically under their business-model tab.
3. Open the project. Check its agreed price, payment milestones and official Go-Live date. Correct missing agreement details in the client’s Billing Setup before collecting a new setup payment.
4. Select the setup fee or milestone. Use **Record Payment** for an actual receipt, selecting the receiving bank/cash account, actual date, gross amount and reference. Partial payments leave the remainder outstanding.
5. If you need to request payment, use **Generate / Open Bill**. Review the saved statement, then send or download it. Creating a bill does not collect money. Opening an already billed stage returns the same statement.
6. Confirm the payment against the saved bill when received. The same collection updates the project, Client Record and Overview & Income.

Client Records has a **Manage Project Payments & Billing** button that opens the project workspace in a popup. For a single project it opens that project directly; multiple projects can be selected inside. Close the popup to refresh the client record after payment changes. A receipt already confirmed elsewhere may need **Allocate account**, rather than another payment entry.

For a ₱1,699 client payment with an ₱8.49 HitPay fee, record gross ₱1,699 and fee ₱8.49. The client is fully paid; the bank increases by ₱1,690.51. Use the reviewed processing-fee expense classification. The fee is not a client discount or unpaid balance.

Historical currency differences or missing agreed prices display **Needs review**. Do not interpret a cross-currency remainder as client debt or change original payments to force agreement.

Registration and payment method are separate. **In-person agreement** requires recorded in-person signing details; **Online registration** follows the online agreement flow. Historical records with no method show **Existing client — registration method not recorded** until their source is confirmed. A bank transfer is a payment method and does not change how the agreement was registered.

Manually added clients are labeled in the client list and record header. Open **View Record**, then select **Upload Contract** in the record header to attach an existing PDF (maximum 2 MB). The client list and record body have no duplicate upload forms. The original file is stored privately and can be downloaded under the client’s contract records. Uploading an existing agreement does not create an online acceptance, signature or payment. Existing attachments are preserved; a second upload cannot silently replace them. The Transfer Section action has been removed from the client screens.

Generate subsequent monthly bills from the existing project or client record. Send the saved bill, then confirm the actual receipt once. Bill credits reduce the amount due and are recorded separately from income and processing fees. Monthly period balances retain saved bill credits and prices.

## Setup fees and monthly billing

All setup fees are collected through ZeroOne, including systems with their own monthly payment service.

- **Custom Development:** development milestones; no automatic monthly subscription.
- **Subscription-Based Solutions:** setup fee plus monthly subscription.
- **Custom Subscription Systems:** setup fee plus monthly subscription.
- **Hybrid:** development milestones plus monthly maintenance.

Use **Go-Live & Monthly Settings** to record the official start date and whether ZeroOne or the client’s system handles monthly billing. Online prices come from the approved agreement; price changes need their approval flow.

Monthly service starts at Go-Live and follows that anniversary date. For example, January 31 starts a January 31–February 27 cycle, followed by February 28–March 30. No separate automatic bill is issued just by saving Go-Live. Existing annual agreements keep their annual billing flow.

In **Master Data**, whether a system appears in Billing controls its **monthly** billing availability. Hiding it does not disable setup collections.

- ZeroOne-managed monthly billing: select the month, generate/open its bill, send it, then record its receipt.
- Externally managed monthly billing: record the actual monthly payment directly in Projects; do not generate a duplicate bill.

**Issued monthly bills pending** shows unpaid issued statements. **Expected monthly balance** also includes agreed service periods not yet billed; it is not proof that an invoice has been issued. Monthly receipts remain separate from setup/development income and are excluded from owner payout calculations.

## Overview & Income

Choose month, quarter or year, currency and optional project. Income uses actual receipt dates; the billing month can be different.

The seven categories separate custom development, hybrid development, ready-made setup fees, custom subscription setup fees, and the three monthly subscription/maintenance groups. Gross collections, processing fees and net receipts are shown separately.

The summary cards show **Total monthly income**, **Monthly expenses paid**, **Actual monthly income**, **Custom project income**, **Setup fee income**, and **Processing fees** for the selected month/quarter/year and currency. Monthly income combines subscription and maintenance collections; custom project income combines Custom Development and Hybrid development receipts. Setup fees are separate.

**Actual monthly income = monthly collections − monthly processing fees − actual company payments for expenses charged to Monthly operating funds.** An unpaid expense or installment does not reduce this cash result yet. Personal card payments, project costs, reserve costs and owner payouts are excluded. The total processing-fee card covers all categories; the Actual monthly income card deducts only the fees on monthly collections. Negative monthly results remain visible.

Expand **View monthly expense deductions** to see the expense, company payment date, expense/payment references, paying account and deducted amount. Expenses are deducted by company payment date, even when the original purchase happened in a different month. With a project filter, unassigned company-wide expenses are excluded: use **All projects** to see the full monthly operating result. The Actual monthly income card is the selected period’s result; Company Funds shows the accumulated monthly fund balance.

Client collections are not the same as ZeroOne’s company share. Use Company Funds for allocations and Money Flow for where the money actually moved.

## Expenses and reimbursements

1. Open **Expenses & Reimbursements → Add Expense / Reimbursement**.
2. Enter the full purchase amount once, original date, category and a required unique reference number. The supporting receipt/document is optional; no receipt exception reason is required.
3. Identify who paid personally, or the supplier/person the company must pay.
4. Choose the funding pool: **Selected project**, **Company reserve**, or **Monthly operating funds**. Select the project where applicable.
5. Choose full payment or installments. For installments, build and review the company repayment dates and amounts; their principal must equal the original purchase total.
6. Submit for review. Approve or reject with a review reason. Own expenses require the additional self-approval confirmation.
7. Use **Record payment** only when the company actually pays. Select the source account, actual date and amount. Partial payments leave an outstanding balance.

The original expense date determines expense reporting; installment due dates are shown separately. Recording an installment payment does not create another expense.

Existing operational reimbursement requests are under the **Reimbursement requests** tab. Their tracking/accounting status remains visible; submit or post them through their existing controls when required. Do not re-enter an earlier request as a second expense.

### Personal credit cards

Enter the original purchase once. Select **Personal credit card**, the person who paid and their card schedule. Card principal, interest and fees are separate from the company reimbursement schedule.

- **Record card payment** records the person paying their own card. It does not move company bank money or reduce what the company owes them.
- **Record company payment** repays the person from an actual company account and reduces the company obligation.
- Card interest and fees are not automatically added to company costs.

Use **Earlier personal-card purchases** for purchases already recorded in the older owner-funded workflow. Do not duplicate the historical printer there and in a new expense plan.

### Company reserve recovery

When company reserve temporarily pays a cost, select **Company reserve** and mark it recoverable. Record the actual company payment. The paid, unrecovered amount becomes available to recover from a later project allocation.

In that project’s payout calculation, select the reserve expense and the amount to recover. This restores the reserve allocation without creating a second expense or another client receipt. Any unused portion stays pending for a later allocation.

## Project and milestone payouts

1. Open a project and choose **Calculate payout** for a setup fee or development milestone.
2. Select confirmed, account-allocated collections. A collection already included in an approved allocation cannot be used twice. Historical allocations are preserved and excluded from a second allocation.
3. Select approved expenses to deduct. You may deduct only part of an expense now; the remaining deductible amount carries forward. Processing fees are deducted once automatically.
4. Set owner percentages and ZeroOne’s reserve percentage, totaling 100%.
5. Review the calculation, then approve the allocation.
6. Record actual owner payouts separately, selecting recipient, date, amount, reference and paying account. Partial payouts leave the remaining amount payable.

For example: ₱10,000 collected less ₱1,000 approved deductions leaves ₱9,000. At 35% / 35% / 10% / 20%, Paul gets ₱3,150, Khalid ₱3,150, Alriza ₱900 and ZeroOne ₱1,800.

Selecting a deduction does **not** pay the expense. Approving an allocation does **not** pay an owner or deposit a company share. Monthly subscription/maintenance income cannot be selected for these payouts.

## Company Funds and bank balances

**Savings Overview** appears in Company Funds and Money Flow & Reports. It shows peso and dollar bank accounts together, independently of report currency/date filters. Choose **Edit Savings** beside an account, enter **Current savings**, **Balance as of** and **Amount to replenish**, then select **Save Savings**. The expected balance is calculated as current savings plus replenishment. Use **Add Savings Account** for another PHP or USD account.

These entries are dated monitoring figures and planned replenishments; saving them does not create a deposit, income, transfer or journal. Leaving current savings blank uses the account’s recorded transactions instead. Record the actual deposit or transfer separately when money arrives. For example, ₱62,801.18 + ₱22,519.12 = ₱85,320.30. PHP and USD are shown separately and are never added together.

Company Funds separates company reserve allocations, monthly operating funds and pending reserve recovery. These are allocations of money, not extra bank deposits.

Bank/cash cards show recorded balances and any dated monitoring snapshot. A calculated balance is not a verified bank statement. Unpaid allocations may reserve part of a balance; available money can be negative where history is incomplete.

Use **Manage Cash, Bank & Transfers** to add accounts, record actual transfers and reconcile statements. Depositing company cash into AUB is a transfer: cash decreases and AUB increases. It is not another project receipt or new income.

Do not replace a historical personal-account receipt with a business-account receipt unless an actual transfer/correction supports it.

## Money Flow & Reports

Choose the reporting period/currency. The account rollforward shows opening balance, inflows, outflows and closing balance across the account. Its detail table can be filtered to a selected project. Internal transfers have two sides and are excluded from Income.

Download Excel or PDF reports for Income, Expenses or Money Flow. **Advanced accounting tools** retains posting, journals, chart of accounts, general ledger, trial balance and detailed reports. Settings still requires reviewed account mappings and policy before classified posting; the reconstruction does not silently approve those settings.

Use adjustments/reversals to correct posted sources and keep their audit history. Preserve original dates and state a reason when a later accounting date is necessary.

## Samples and historical records

Do not enter practice transactions in the real workspace. The optional saved practice database is separate; only enter samples when the Practice workspace banner is visible. No switch has been made as part of this update.

Historical amounts, original contracts, confirmations, fees, expenses, payouts and journals are preserved. Missing contract amounts, currency settlement differences, unconfirmed owner payouts and unknown funding sources remain review items rather than invented transactions.

The earlier detailed screens are documented in [Finance advanced reference](finance-advanced-reference.md).
