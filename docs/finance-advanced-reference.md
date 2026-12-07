# Earlier Finance screens — advanced reference

This reference describes the earlier screens, which remain available for detailed accounting and historical records. Use finance-user-manual.md for the main workflow. Use the practice workspace to learn the flow with sample transactions. Your real records are stored separately. Check for the **Practice workspace** banner before entering samples.

Open Finance at http://localhost:3000/admin/finance/dashboard. Sign in with Alriza's Finance account for the full workflow. Paul can edit operational tracking; Khalid has view-only operational access. Full accounting approval and posting are restricted to Alriza.

## 1. What each screen is for

| Screen | Use it for |
|---|---|
| Finance Dashboard | Review collections, posted expenses, recorded cash/bank balances, allocations and pending work. |
| Income & Receivables | Check unpaid bills, view confirmed payments, allocate payments to receiving accounts and record revenue recognition. |
| Expenses & Payables | Submit, approve and pay company expenses. The Owner-Funded Purchases tab handles personal-card purchases and reimbursements. |
| Project Finance | Link eligible approved quotations, assign owners, set sharing percentages and calculate distributions. |
| Project Expenses | Review project-specific costs and select which approved costs reduce the sharing basis. |
| Reimbursements | Track money owed to someone who paid a company expense, including partial repayments. |
| Owner Earnings & Payouts | Review calculated/approved shares and record actual owner payments. |
| Company Reserve | Review company allocations and earmark or release amounts for a project. |
| Cash & Bank Accounts | Monitor bank/cash balances, record official account movements and reconcile statements. |
| Bookkeeping | Review pending accounting sources, post entries, inspect journals, reverse errors and manage periods. |
| Financial Reports | Open reports and export PDF or Excel using the selected filters. |
| Finance Settings | Configure recognition policy, owner/reserve treatment and account mappings used for posting. |

## 2. Understand the four stages

**Recorded → reviewed/approved → posted → paid or collected** are separate concepts. A record can also be paid operationally while its accounting posting is still pending.

- **Tracking** records an obligation, monitoring snapshot or reported payment.
- **Approval** confirms a request or allocation. It does not prove money moved.
- **Posting** includes the transaction in the official books.
- **Payment/collection** records actual money received or sent from a named account.

For example, approving a reimbursement does not repay the owner. Recording its tracking payment also requires the official accounting step before the bank ledger changes. Check both payment and accounting statuses.

## 3. Set up accounts and Finance Settings first

1. Open **Cash & Bank Accounts**. For actual bookkeeping, expand **Official accounting workflows**.
2. Use **Add Account** to create the accounts needed for your samples, such as “Practice AUB” and “Practice Company Cash.” Select bank or cash, currency and the asset ledger account.
3. Start at zero if you are testing a new transaction flow. If you enter an opening balance, use **Receipt / Disbursement / Transfer → opening**, with its date, reference, evidence and reviewed counter-account. Do not also enter the same opening funds as income.
4. Open **Finance Settings**. Review the recognition/earnings policy, owner compensation treatment, company reserve treatment and account mappings. Save the settings with a supporting reason. Posting requires reviewed classifications.
5. In practice, use clearly identified sample assumptions. Returning to the real workspace does not copy those settings or sample entries into your real books.

**Add Savings Account** and **Edit Monitoring** belong to the monitoring screen. A reported balance is a dated snapshot; it is not a deposit or opening journal. Use the official workflow for money movements.

## 4. Connect the client and project

1. Add the sample client through **Client Records / Add Client**.
   **Add Client is exclusively for in-person transactions.** Enter the signing date and signatory, optionally attach the signed PDF (up to 2 MB), and confirm the details. No quotation or online signature is required for this offline agreement. If the copy is unavailable, attach it later through **View Record → Contract signed in person → Attach Signed Contract**. Contract start and go-live dates remain separate from the signing date. Registering this agreement does not itself create any payment or Finance entry. Online clients must instead complete the quotation, signing and administrator approval workflow; their records are created or linked automatically.
2. Create the quotation and complete its required approval/acceptance steps. Practice emails and verification codes appear in **Sample email inbox**.
3. Open **Project Finance → Link Approved Quotation**. Choose the eligible quotation, assigned owners and sharing percentages.
4. Use the project's **Manage** action to review its financial status, dates and sharing percentages.

Link the existing quotation rather than creating another client or entering the same project again. If the quotation is not available for linking, finish the applicable approval requirements first.

Historical records imported before the system may instead appear in **Client Records → View Record → Linked Finance history**. Their manually recorded allocations are separate from the new-project distribution workflow.

## 5. Record client payments once

For an existing bill, use its normal payment confirmation flow, then check **Income & Receivables**.

1. Find the bill under **Existing Billing Statements & Receivables**.
2. If it is already confirmed paid, find it under **Confirmed Billing Payments — Account Allocation**.
3. If **Awaiting account allocation** is greater than zero, select **Allocate account**. Choose the receiving cash/bank account and verify the payment date, amount and reference.
4. For an unpaid existing statement, **Record Payment** lets you choose the statement and receiving account and record a collection. Do not repeat a payment already confirmed or allocated elsewhere.
5. Check **Bookkeeping → Pending Accounting Sources** for any accounting still awaiting **Review & Post**.

**Receiving bank** text on the payment confirmation describes the receipt. Account allocation identifies the actual Finance account. A paid bill can therefore still await allocation.

### HitPay or other processing fees

In the bill's payment confirmation, choose bank payment and enable **A payment processor deducted a fee**. Enter the processor and either the fee or the net deposit; the other amount is calculated.

| Example | Amount |
|---|---:|
| Client pays / bill settled | ₱1,699.00 |
| HitPay fee | ₱8.49 |
| Bank receives | ₱1,690.51 |

Allocate the confirmed receipt to the bank and select the processing-fee expense account when requested. The client remains fully paid. The fee is separate from the net bank receipt; it is not an unpaid client balance or a discount on the bill.

**Record Recognized Revenue** is a separate action for recording revenue under your selected policy. Collection and recognition describe different events. Do not use revenue recognition as another bank deposit.

## 6. Record and pay an expense

1. Open **Expenses & Payables → Add Expense**, or **Project Expenses → Add Expense** for a project cost.
2. Select the project when relevant. Enter category, expense date, amount, currency, method, unique reference and purpose. Attach the receipt or permitted supporting exception.
3. Submit the record. A draft uses **Submit draft** before review.
4. Use **Review** to approve or reject it, with the required evidence and reason. Your own expense has additional self-approval requirements.
5. For an approved project cost, use **Deductible** to select whether it reduces the distribution basis. Approval alone does not select it for sharing calculations.
6. When actually paid, use **Record payment**, selecting the source cash/bank account, actual date, amount and reference.
7. Check payment status and any pending accounting posting.

A company-paid expense is an expense plus a payment. A personally funded expense also creates an obligation to reimburse the person. Avoid entering both as two separate purchases.

## 7. Reimburse someone who paid personally

Use **Reimbursements → Add Reimbursement Tracking** for an operational record. Enter the expense, original payer, reimbursement recipient, date, amount, category, reference and evidence. Select **Reimbursement obligation** and the appropriate tracking status.

1. Approve the tracking record when appropriate.
2. Record actual repayments with **Record Payment**. Partial payments leave a remaining obligation.
3. For official accounting, Alriza uses **Submit to Accounting**, then **Review Accounting Expense**.
4. Use **Post Payment [reference]** for tracked repayments that still need posting, selecting the actual company cash/bank account.

Tracking approval and payment history do not automatically prove the official accounting is complete. Do not also enter a second unrelated expense or payment for the same reimbursement.

**Bank replenishment tracking** is a target to move money back into an account. It is not an owner expense and does not create a deposit. Record the actual movement as an account transfer.

### Owner-funded installment purchases

Open the **Owner-Funded Purchases** tab. Use **Add Owner-Funded Purchase** to record the original purchase once, the owner who paid and the installment schedule.

- **Record Owner Card Payment** tracks the owner paying their personal card.
- **Record Company Reimbursement** tracks the company repaying the owner.
- Personal card interest/fees remain separate unless **Agree Company Fees** documents a company agreement to reimburse them.
- Follow the existing accounting review/posting workflow for company bank entries.

The original purchase, personal card payments and company reimbursements must not each be counted as another purchase expense.

## 8. Calculate shares and pay the owners

1. Review approved and selected deductible project expenses.
2. Open **Project Finance → Calculate**.
3. Choose the basis: **collected**, **recognized**, or **contract projection**. Use a real available source for payable shares; projected earnings are not proof of collected money.
4. Review the calculation in **Owner Earnings & Payouts → Distribution Versions — Approved and Projected**.
5. Use **Approve** for an eligible reviewed distribution.
6. After an actual owner payment, use **Record payout / Record Payment**, selecting the approved distribution, owner, account, date, amount and reference.

The screens distinguish projected earnings, approved allocations, already paid and remaining payable. A client payment does not automatically mean the owners have received their shares. Calculating or approving a company share does not deposit it into a bank.

## 9. Transfer and reconcile money

For company cash deposited into AUB:

1. Open **Cash & Bank Accounts → Official accounting workflows**.
2. Choose **Receipt / Disbursement / Transfer → transfer**.
3. Select company cash as the source and AUB as the destination. Enter the actual amount, date, reference and supporting description/evidence.
4. Verify both account histories. The source decreases and the destination increases by the same amount.

This moves existing money; it creates no new income or owner payout.

Use **Bank Reconciliation** to compare recorded transactions with a dated bank statement. **Edit Monitoring** updates a snapshot, not the underlying transactions.

| Balance term | Meaning |
|---|---|
| Recorded book balance | Balance calculated from recorded account transactions. |
| Reported balance | Manually supplied bank statement or cash-count snapshot as of a date. |
| Pending allocations | Funds reserved for allocations whose payout/reconciliation remains pending. |
| Available after allocations | Current recorded/reported amount minus pending allocations. It can be negative when records need reconciliation. |
| Replenishment target | Planned additional funding, not money already received. |
| Company allocation | ZeroOne's share of a project; it does not establish which account currently holds the money. |

## 10. A complete sample to try

Use a sample custom-development project with ₱10,000 in total collections. Assign sample shares of Paul 35%, Khalid 35%, Alriza 10% and ZeroOne 20%.

1. Create and approve the sample quotation and link its project.
2. Record and allocate bill payments totaling ₱10,000 to **Practice AUB**, across the applicable milestones if needed.
3. Enter, approve, select as deductible and pay a ₱1,000 project expense from Practice AUB.
4. Calculate an eligible collected-basis distribution and review it before approval.
5. Record the three owner payments only after the sample distribution is approved.

| Step | Expected amount |
|---|---:|
| Client collection | ₱10,000 |
| Deductible expense paid | ₱1,000 |
| Remaining sharing basis | ₱9,000 |
| Paul: 35% | ₱3,150 |
| Khalid: 35% | ₱3,150 |
| Alriza: 10% | ₱900 |
| ZeroOne: 20% | ₱1,800 |
| Practice AUB after expense and all three owner payments | ₱1,800 |

This assumes zero opening balance, no processor fees or other transactions, and completed required approvals/postings. If you only approve the shares without recording payouts, the bank should not decrease by those shares.

## 11. Monthly subscription income and server costs

Monthly client receipts appear in **Income & Receivables**. Where historical allocations exist, the dashboard/reserve views also separate **Monthly client receipts — after processing fees** from project shares.

Record server, hosting, software and domain bills through **Expenses & Payables**, with the correct category, purpose, period and actual paying account. Use the same date/currency filters to compare monthly receipts and costs.

There is currently no separate automated monthly-subscription operating fund that earmarks every subscription receipt or automatically pays server bills. A monthly receipt's presence does not itself reserve that money for hosting. Project shares and subscription receipts should remain distinguishable in your review.

## 12. Reports, corrections and common questions

Use **Financial Reports → View report**, select dates/project/model/currency where available, then **Export PDF** or **Export Excel**. Bookkeeping also provides cash receipts, cash disbursements, general journal, general ledger and trial balance screens. Check whether a report describes transactions, posted accounting or allocations before comparing figures.

| Question | What to check |
|---|---|
| A client is paid, but the bank has not increased. | Confirm receiving-account allocation and pending posting. |
| A reimbursement is marked paid, but the bank is unchanged. | Check whether its tracked repayment has been posted to the company account. |
| A cost did not reduce owner shares. | Check project link, approval, deductible selection and the distribution version. |
| A bank transfer appears on two rows. | These are normally its outgoing and incoming sides, not two receipts. |
| The bank balance is shown, but not verified. | Add the dated statement/cash-count evidence and reconcile it; a calculated balance alone is not verification. |
| Posting is blocked. | Review Finance Settings, required evidence, account mappings and whether the accounting period is closed. |
| A duplicate-reference error appears. | Find the existing payment/source before adding another entry. |
| A posted entry is wrong. | Open Bookkeeping and use **Reverse / Adjust** with a date, new reference and reason, then record the correction. Preserve the original audit history. |

For historical transactions, use the actual transaction date when known. If a different accounting date is required, retain the original date and enter the authorized adjustment reason. Do not invent missing payment dates or recipients to make totals match.

Practice email codes are in **Sample email inbox**. To restore the real workspace later, run `npm run workspace:live` from the project folder with Node 22 and refresh the app after the API restarts. `npm run workspace:practice` returns to the saved samples. These switches do not merge the workspaces.
