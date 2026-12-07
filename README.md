# ZeroOne Monorepo

This repository contains the ZeroOne frontend and backend apps in one npm-workspaces monorepo.

Use Node.js 22.14 or newer for the API. The editor and API share native ES module helpers for project scope and milestone calculations; Docker uses Node.js 22.

## Structure

```text
apps/
  web/  React website and landing page
  api/  Node.js REST API with Express, Sequelize, and MySQL
```

## Commands

Install all workspace dependencies from the repository root:

```bash
npm install
```

Run the website:

```bash
npm start
```

Build the website:

```bash
npm run build:web
```

Test the website:

```bash
npm run test:web
```

Run the API:

```bash
cp apps/api/.env.example apps/api/.env
npm run dev:api
```

The API expects a MySQL database configured through `apps/api/.env`.
The website contact form posts to the API at `REACT_APP_API_URL`, which defaults to `http://localhost:4000` in development.
Copy `apps/web/.env.example` to `apps/web/.env` to configure frontend variables such as `REACT_APP_CHAT_STORAGE_TTL_HOURS`, which defaults to `24`.

## Contact Form Email

The contact form sends email through Microsoft Graph from the API server. Prefer configuring these values from the admin dashboard at `/admin/mail-config`; they will be stored in the database. The same keys can also be set in `apps/api/.env` as fallback values:

```bash
MS_TENANT_ID=your-tenant-id
MS_CLIENT_ID=your-application-client-id
MS_CLIENT_SECRET=your-client-secret-value
MS_SENDER_EMAIL=info@zerooneitinc.com
MS_RECIPIENT_EMAIL=info@zerooneitinc.com
```

The Microsoft Entra app registration must have Microsoft Graph `Mail.Send` application permission with admin consent. The sender mailbox in `MS_SENDER_EMAIL` must exist in your Microsoft 365 tenant.
The Microsoft client secret value does not include its expiration date, so enter the expiration date manually in the admin Mail Config screen.

## Quotation business models

The Quotation List includes reference/client/project search, a status filter, colored badges,
and preview, edit/review, PDF, and More actions. More contains the existing copy-link and
OTP-protected deletion actions; checkbox selection still supports bulk deletion. The status
filter runs on the API before pagination, using the same Draft, Shared, Accepted, Requote,
Changed and Expired classification as the UI. Shared means a saved client link is available;
no email delivery, client view or rejection is inferred. Preview and PDF actions open the saved
quotation in an isolated print window and retain the existing browser Print / Save PDF flow.


Quotation creation uses five steps: Project Details, Scope & Features, Pricing & Billing,
Terms & Contract, and Review & Generate. Back/Next and the step list preserve the current
draft. Next validates the current panel; saving validates every step and opens the panel
containing a missing field. A live summary and model rules remain alongside the editor.
The quotation preview, saving, client links and PDF actions are available in Review & Generate.
Recent quotations are under a collapsible sidebar section; the full Quotation List remains
available. Mobile screens use a compact horizontal step list.


The quotation editor keeps the existing ZeroOne styling and offers Custom Development,
Subscription-Based Solutions (Ready-Made or Custom Subscription), and Hybrid Solutions.
Ready-made solutions include Cloud-Based POS and Sync Court. Custom Development defaults
to editable 30/50/20 milestones, client ownership subject to the agreement, and three months
of free warranty/support after official Go-Live. Further maintenance is optional and separately
charged. Both subscription subtypes retain ZeroOne software ownership; custom subscriptions
use setup/development plus monthly recurring fees starting after official Go-Live. Hybrid
uses client ownership, a one-time development/purchase fee, and separate monthly maintenance.

New quotations automatically snapshot ownership, payment structure and recurring billing rules
from the selected model in `document.businessTerms`. These model rules are read-only in the
editor and enforced by the API, including when terms are omitted or stale ownership text is
submitted. Support and warranty details remain editable. Hybrid recurring charges use
**Maintenance Fee**; ZeroOne-owned subscriptions use **Subscription Fee**. These client-specific clauses govern those subjects where a
general template differs. They appear in quotation previews, contract reviews, signed PDFs and
uploaded-PDF appendices. Contracts has a separate Hybrid template; existing custom subscription,
POS and Sync Court template keys are retained. If no custom subscription or Sync Court text
is configured, a starter agreement is loaded for new quotations. Uploaded PDFs and saved
client overrides remain available. Review the client-specific terms before sharing.

All models support included/optional feature scope, item scope sections, hardware and additional
services. Only selected optional features increase one-time charges. Recurring charges and their
tax remain separate from the one-time total and signing payment amount. Hybrid monthly billing
uses the signed maintenance lines only. Client Records distinguishes Custom Subscription from
Hybrid. Existing saved/signed quotations keep their original terms; there is no bulk conversion
or new schema migration.

Validation: `node --test apps/api/src/utils/business-models.test.js`; set
`RUN_BUSINESS_MODEL_DB_TESTS=true` to run
`node --test apps/api/src/utils/business-models.integration.test.js`. The database test creates
and removes temporary records and mocks outbound notification jobs. Frontend coverage is in
`apps/web/src/components/BusinessModels.test.js` and the existing quotation/contract tests.

## Client Quotation Responses

Custom Development now defaults to the full acceptance/signature flow and **30% upfront / 50% development milestone / 20% go-live** installments. Administrators can edit names, descriptions and percentages; all three must total exactly 100% to save. Installments allocate the final project cost after discount and tax using cumulative cent rounding, and never add charges. The upfront milestone controls the payment instruction amount after signing. Existing documents without milestones keep their old payment terms; an unsigned legacy draft can explicitly enable the new schedule.

**Features & Scope of Work** is separate from pricing. Features have categories, titles, descriptions, ordering, and Included or Optional Add-On status. Included features are covered by the base project price. Optional add-ons affect the total only when marked agreed; those prices appear automatically in the pricing summary and must not be entered a second time as line items. Unselected options are clearly excluded from the total and deliverables. The quotation, contract review, print layout, and signed/final PDF retain the final scope, timeline, pricing and milestones. Uploaded project PDFs receive the same project appendix; the appendix governs installment percentages where a general template differs.

New full Custom Development agreements save an immutable client-signed PDF and a separate finalized PDF on authorized admin confirmation, reusing the existing contract ledger. Confirmation and payment verification remain separate. Payment verification requires selecting a milestone; immutable payment records retain its ID, name, percentage and amount in the existing agreement JSON. Partial payments, remaining balances and per-milestone statuses are shown. Development readiness requires both admin confirmation and full verification of the upfront milestone. Signing and receipt uploads do not verify payments. Signed agreements are locked; changed scope or pricing requires a separate quotation/addendum. No new schema migration is needed if the existing contract and payment tables are installed.

Validation: `node --test apps/api/src/utils/custom-development.test.js`; `RUN_CUSTOM_DEVELOPMENT_DB_TESTS=true node --test apps/api/src/utils/custom-development.integration.test.js`. The integration test cleans up temporary records and mocks outbound notification jobs.

Clients can submit at most **two revision requests per quotation**, across all saved versions and replacement links. Only successfully recorded requests count. The client page shows the remaining allowance and disables revision requests once both are used; acceptance remains available. The API enforces the limit before issuing revision codes and again inside the locked response transaction. Existing response history (including the last pre-history response) supplies the count, so no schema migration is required. Test with `RUN_QUOTATION_REQUOTE_DB_TESTS=true node --test apps/api/src/utils/quotation-requote.integration.test.js`; temporary records are cleaned up and notification jobs are mocked.

Quotation types include **One-time payment**, **Custom subscription**, **Cloud-Based POS System**, and **Sync Court Subscription**. Sync Court has separate setup and recurring subscription line items, monthly/yearly pricing, its own contract template/PDF in Contracts, subscription agreement titles, and the existing verified acceptance/signing/payment flow. It uses the same setup/add-on/recurring-charge options and 100% initial one-time payment default as POS. The initial setup row remains editable; enabling the monthly Go-Live option adds the base subscription row, with additional charges appearing only when entered. Sync Court contract text and payment terms stay blank until its own agreement is uploaded or configured in Contracts; POS contract terms are not copied. Configure the agreement before using the signing flow. No prices are assumed. Signed monthly Sync Court quotations are eligible for Billing, and their clients appear under subscription client records. No schema migration is needed for the new quotation type.

Contract printing uses an A4 service agreement; subscription and POS contracts also include a payment annex based on the supplied POS PDFs: repeated letterhead/footer, watermark, numbered terms, client/scope/pricing tables, and signature blocks. The POS starter wording is imported from `Zero One - POS.pdf` and remains editable in Contracts. Example amounts, minimum periods, grace periods, and termination formulas from the payment PDF are not defaults. Enter the agreed client-specific values under **Contract & payment agreement details** in the quotation editor. **Contract / Save PDF** prints saved quotations; **Print Signed Contract / Save PDF** in response history prints the original signed snapshot. Clients review the contract before signing and can download and print the signed PDF after their signature is saved, using their verified signing session.

Admin **Contracts** (`/admin/contracts`) manages separate terms for one-time projects, custom subscriptions, and POS setup/add-ons. Save the appropriate template before creating a subscription or POS quotation, or enter client-specific terms in the quotation. Saving copies the selected terms into the quotation; later template edits do not alter existing documents or signed history. Run the database migration when deploying to create `contract_templates`.

The quotation editor supports one-time charges, setup fees, requested feature add-ons, and monthly/yearly subscription line items. `total` is the one-time amount including its discount and tax; `recurringTotal` is the separate subscription amount including recurring tax, per billing period. Discounts apply only to one-time charges. The preview/PDF, client and internal emails, signing review, and history show recurring charges separately. Contract PDF styling can be adapted separately from the quotation layout.

Accepted quotations also queue a separate receipt to the verified client email. The receipt includes a **Review & Sign Contract** link that opens the saved agreement and email-verification flow directly. `CLIENT_WEB_URL` controls the trusted website origin used in email links (defaults to `http://localhost:3000` in development and `https://zerooneitinc.com` in production). The link respects quotation validity and revocation; it contains no signing proof and does not bypass verification. Client and internal notifications are separate queue jobs so retries do not resend an already completed notification to the other audience.

Acceptance uses **email code → explicit quotation acceptance → signing-choice popup → contract signature → payment step**. Choosing **Sign Later** or closing a popup preserves acceptance and the verified signing session in the current tab's `sessionStorage`; refreshing that tab also restores it. The session is bound to the verified email, quotation version, frozen terms, and share link, and expires with the quotation. The ten-minute OTP itself remains single-use. A new tab without that session verifies the accepting email again. Signing opens the complete formatted contract in an isolated preview, then accepts a drawn or typed signature with explicit consent. New Custom Development quotations use editable 30/50/20 installments; previously saved or signed documents keep their recorded terms.

Signing preserves the original acceptance timestamp and terms, updates response history, and atomically queues separate email jobs for the verified client and the billing/sales teams. Each receives a server-generated signed PDF attachment built from the frozen document and recorded signature. Failed email delivery retries without undoing signing or resending a completed job to the other audience. The verified tab can download its signed PDF through the protected `POST /api/quotations/:token/signed-contract` route. Public quotation GETs never include signing sessions or private signatures.

Under **Payment after signing**, set the initial payment percentage and bank/payment instructions before sharing a quotation. New Custom Development quotations default to the upfront milestone percentage (30%); new Cloud-Based POS quotations default to 100% of one-time setup/add-on charges after signing and before setup begins. Custom subscription percentages must be set to match their agreed terms. The payment step calculates initial payment from one-time charges, keeps recurring charges separate, and directs clients to billing when no bank instructions are set. It does not collect payment or mark a payment as received. Requotes still require an email code and requested changes without contract signing.

**Contract Signed – Payment Details** separates the total contract/one-time amount, **Amount Currently Due**, and **Balance Scheduled After This Payment**. A 30,000 contract with a configured 50% initial payment shows 15,000 due and 15,000 scheduled afterward. Recurring subscriptions stay separate. Unknown initial percentages show **See signed agreement** rather than assuming the full contract is due. These figures describe the initial payment schedule; they are not a ledger of confirmed payments or later milestones. New POS quotations also include payment terms stating that the setup fee is payable in full upon signing and before setup/configuration begins, with the subscription starting at official go-live and payment subject to verification. These terms appear in the contract payment annex and signed payment page. Explicit agreed payment percentages and terms are preserved, and previously signed documents are not changed.

Clients can **Submit Proof of Payment** after signing, entering the amount paid, payment date, transaction reference, optional notes, and one PDF/JPG/PNG receipt up to 2 MB. The verified signing session is required; returning clients verify the signing email again. Proof files are validated and stored privately in `quotation_payment_proofs`, with the verified client identity and frozen contract details. A separate retryable email job sends the receipt and client/contract/payment information to both **sales@zerooneitinc.com** and **billing@zerooneitinc.com**. Proof and email job are saved atomically, and retrying the same submission does not queue duplicate email. The admin quotation editor lists submissions and provides authenticated downloads. New submissions are **Awaiting verification**. Authorized staff can record verification or rejection separately; uploading alone does not confirm receipt of funds. Receipt reviews do not automatically change billing statement balances. There is a 60-second submission cooldown and a maximum of 20 receipts per quotation version. Run `npm run db:migrate -w apps/api` when deploying to create the new private proof table. Test with `RUN_PAYMENT_PROOF_DB_TESTS=true node --test apps/api/src/utils/payment-proof.integration.test.js` (temporary records, email mocked).

In the quotation editor, **Client response options → After the client accepts** chooses the delivery flow per quotation. New quotations default to quotation-only delivery. **Offer contract signing and payment** keeps the existing signing and payment flow. **Quotation only — send contract and payment details later** hides contract and payment configuration and lets clients accept, request a requote, or decide later. Accepting still requires email verification; the confirmation page and client receipt explain that another email will follow with the contract, payment details, and terms. Send that follow-up separately when ready; it is not sent automatically. **Decide Later** leaves the quotation unanswered and lets the client return before the link expires.

Quotation-only links do not expose draft contract or bank details, offer signing, or create signing sessions. Their accepted status does not show a pending signature. The mode is stored with the quotation document, so changing it after acceptance creates a new document version that needs another response. Existing quotations retain the full flow. No database migration is needed for this setting.

The admin **Notifications** bell shows client quotation acceptances and requote requests, with an unread count, the client's message, and links to the quotation editor. It refreshes every 30 seconds and lists the latest 50 responses. Red badges on the Quotation List tab and each quotation row show unread response counts for the signed-in administrator. These counts cover all saved responses, including those beyond the latest 50, and refresh when notifications are marked read. Opening a notification marks it read; administrators can also mark an individual notification or all notifications as read. Read status is saved separately for each administrator and persists across sessions. Notifications use saved response history independently of email delivery, retain the original response across quotation edits, and exclude deleted quotations. Run `npm run db:migrate -w apps/api` when deploying to create `quotation_notification_reads`; existing response history appears in the feed. Test database behavior with `RUN_QUOTATION_ACTIVITY_DB_TESTS=true node --test apps/api/src/utils/quotation-activity.integration.test.js` (temporary records, no email).

After a verified single or bulk deletion, one success confirmation is queued for `info@zerooneitinc.com`, listing the removed quotation references, projects, client companies, requesting administrator, and deletion time in Manila. The confirmation is saved in the same transaction as deletion and delivered only after commit, using the existing retrying mail worker. Failed deletion attempts do not generate success emails.

Shared quotations include **Accept Quotation** and **Request Requote**. Both require a six-digit verification code delivered to the client's company or Gmail inbox, then explicit confirmation. Requotes also require a description of the requested changes. This is passwordless email verification; Google or Microsoft account OAuth is not required.

Before submitting a requote, clients see a confirmation warning that the link will expire, with **Print / Save Quotation PDF**, a sales@zerooneitinc.com contact link, and options to go back or confirm sending. Returning to the form preserves their entered code and requested changes. A successful requote request immediately deactivates its client link in the same transaction as the response and notification. The client sees a confirmation that a new link will follow. The admin must edit and save the quotation before generating a replacement link; saving alone does not reactivate the old link. After saving a revision, the editor asks whether to generate a new client link and shows the copy-link dialog after generation. The old link stays unavailable permanently. Acceptance, response history, and in-app notifications are retained. No database migration is required for this link lifecycle. Test with `RUN_QUOTATION_REQUOTE_DB_TESTS=true node --test apps/api/src/utils/quotation-requote.integration.test.js`; it uses temporary records, mocks email jobs, and checks rollback as well as revocation and regeneration.

Code delivery uses the Microsoft Graph sender configured in **Mail Config**, with the `MS_*` environment variables above as fallback. Until a valid sender is configured, the client page reports that verification is unavailable and does not record a response. Codes expire after ten minutes, allow five attempts, and can be used once. If a quotation specifies a client email, only that address can respond.

Verification emails use a branded HTML layout with a large selectable code. Clients can select and copy it directly in their email app; no extra link is required. Clipboard access inside email is controlled by the email app. The older `/verification-code` page remains available for previously issued emails.

After verified acceptance, a confirmation is queued for both `billing@zerooneitinc.com` and `sales@zerooneitinc.com` using the same mail sender. It includes the accepted quotation reference, project, client name and verified email, total, message, and acceptance time in Manila. The acceptance and notification are saved in one transaction. A background worker retries temporary delivery failures and resumes pending work after an API restart. Verified requote requests notify both `sales@zerooneitinc.com` and `billing@zerooneitinc.com`, including the changes requested by the client. When the admin saves a changed quotation following a requote, a separate internal **Revised quotation saved** email is queued for both mailboxes with the saved scope, updated prices, original requested changes, and administrator details. Saving without changes does not queue another email. The revision and its notification are committed together; temporary delivery failures retry through the existing worker. No revised quotation is emailed to the client automatically.

The quotation list shows the response status, and the editor shows the verified responder and message. Responses are bound to the reviewed document version; editing the quotation marks an earlier response as outdated. Expired or revoked links cannot submit responses. Run `npm run db:migrate -w apps/api` when deploying to create the verification table and response column.

The editor's **Response history** retains verified requotes, acceptances, client comments, and quotation snapshots across revisions. The quotation list uses icon actions for opening, copying links, and deleting. Checkboxes and **Select all** select quotations on the current page; **Delete selected** uses one verification code for the exact selected group. Codes are sent only to `info@zerooneitinc.com`, expire after ten minutes, allow five attempts, and are bound to the requesting administrator, selection, and quotation versions. Bulk deletion is atomic: if any quotation changes or deletion fails, the entire group remains untouched. Deleting removes quotations from active views and disables their share links while retaining history internally. Run the database migration when deploying to create the history table and `deleted_at` column. Database deletion safeguards can be tested with `RUN_QUOTATION_DB_TESTS=true node --test apps/api/src/utils/quotation-deletion.integration.test.js`; this uses temporary test quotations and mocks email delivery.

Create the auth users table and first superadmin:

```bash
npm run db:migrate -w apps/api
npm run db:seed:superadmin -w apps/api
```

User roles are numeric: `0` is superadmin and `1` is admin.
For local development, `SYNC_DB_ON_START=true` and `SEED_SUPERADMIN_ON_START=true` let `npm start` create/update tables and seed the superadmin automatically.

The website uses clean client-side URLs such as `/about-us` and `/admin/login`.
Your frontend host must rewrite unknown routes to `index.html` so page refreshes work.

## Docker VPS Deployment

The repository includes a Docker Compose production setup with:

- `web`: Nginx serving the built React app and proxying `/api` to the API service
- `api`: Node.js Express API
- `mysql`: MySQL 8.4 with a persistent Docker volume

By default, the `web` service binds to `127.0.0.1:3100` so this stack can run beside other live apps on the same VPS without taking public port `80`.

On the VPS, point these DNS records to the server public IP:

```text
zerooneitinc.com      A      your-vps-ip
www.zerooneitinc.com  A      your-vps-ip
```

Create the production environment file from the sample:

```bash
cp .env.docker.example .env
```

Edit `.env` and replace every password/secret value. Use strong values for:

```bash
MYSQL_ROOT_PASSWORD=
MYSQL_PASSWORD=
JWT_SECRET=
ADMIN_PASSWORD=
```

Build and start the stack:

```bash
docker compose up -d --build
```

Check the running containers:

```bash
docker compose ps
docker compose logs -f api
```

The website will be served on:

```text
http://127.0.0.1:3100
```

The browser calls the API through the same domain:

```text
http://127.0.0.1:3100/api
```

For public traffic, add an external Nginx reverse proxy on the VPS that routes `zerooneitinc.com` and `www.zerooneitinc.com` to `http://127.0.0.1:3100`. For HTTPS, either enable a CDN/proxy such as Cloudflare in front of the VPS or add a certificate manager/reverse proxy on the server.

## GitHub CI/CD

Two GitHub Actions workflows are included:

- `.github/workflows/ci.yml`: runs on pull requests and pushes to `main` or `develop`
- `.github/workflows/deploy.yml`: deploys to the VPS on pushes to `develop` and can also be run manually

CI checks:

```text
npm ci
npm run test:web
npm run build:web
node --check for API entry files
docker compose config validation
```

Before the first deployment, prepare the VPS:

```bash
sudo mkdir -p /opt/zeroone-website
sudo chown -R "$USER":"$USER" /opt/zeroone-website
cd /opt/zeroone-website
```

Create the production env file on the VPS:

```bash
nano .env
```

Use `.env.docker.example` as the template and fill the real production secrets. The GitHub deployment intentionally does not upload `.env`, so production secrets stay only on the server.

Add these GitHub repository secrets in **Settings > Secrets and variables > Actions**:

```text
VPS_HOST      your VPS IP address or zerooneitinc.com
VPS_USER      SSH username, for example ubuntu or root
VPS_PORT      SSH port, usually 22
VPS_SSH_KEY   private SSH key that can connect to the VPS
VPS_APP_DIR   /opt/zeroone-website
```

The deploy workflow packages the checked-out commit, uploads it to `VPS_APP_DIR`, preserves the server `.env`, and runs:

```bash
docker compose --env-file .env up -d --build --remove-orphans
```

Visitor country lookup uses the no-signup `country.is` API from the backend. The lookup is cached in memory
for 24 hours per IP address. If the lookup service is unavailable, visitor tracking still works, but countries
display as `Unknown`.

### Uploaded PDF contracts

Contracts provides **Default Contract** and **Uploaded PDF** options for each quotation type. Uploading selects the PDF for new quotations without changing the saved default text or formatting. The default editor remains under **Edit default contract**, and administrators can switch back at any time. PDF uploads are limited to 2 MB / 100 pages and must be readable, unencrypted PDFs. Run the database migration when deploying to create private `contract_files` storage and the template source fields. Files are stored in the database rather than the public uploads directory.

Each quotation snapshots its selected PDF ID, filename, size, page count, and SHA-256 hash. Replacing a template PDF creates a new file version; existing quotations, signing proofs, response history, and queued signed copies continue to reference the assigned version. The client reviews that PDF and e-signs through the existing verified session. Signed copies preserve the uploaded pages and append an acceptance/signature page linked to the PDF hash and quotation. They are downloaded and emailed through the existing signed-copy flow. PDF pages are not automatically filled or reformatted; client details are recorded on the added signing page. Bank/payment instructions remain a separate step after signing.

### Monthly subscription billing

Open **Sales & Contract → Billing** (`/admin/billing`) to manage monthly billing. Run the API database migration
before using it (`npm run db:migrate -w apps/api`). Select a custom monthly
subscription with a currently accepted quotation and signed contract, record its
actual system go-live date, choose the billing month and due date, and generate a
statement. Download or preview its PDF from Billing history and send it manually
to the client. No automatic email or payment collection is triggered.

Statements snapshot the client's recurring charges, tax, and payment instructions;
setup fees and other one-time charges are excluded. A subscription can have one
statement per calendar month. Billing cannot precede go-live; the first statement
records the go-live date for later months. Statements use the full monthly amount
without automatic proration. Due dates initially default to seven days after issue
and can be changed before generation. Saved statements retain their original
amounts and client details if the quotation is subsequently edited.

### Client records

The admin sidebar includes **Client Record**, with Custom Subscription and One-time
Payment tabs. Use **Add Client** to register a client directly with their payment type, name,
email, contact person, and address. The directory also includes clients from
active saved quotations; POS is excluded. Matching client name and email are grouped within each payment type.
Search by client, email, contact person, project, or quotation reference, then open
a record to review quotation/contract status and linked monthly bills. Directly added clients remain available without a quotation. Matching quotations
are linked by payment type, normalized client name, and email; duplicate client
registrations within the same payment type are rejected. Subscription records also
link to Billing and allow previously generated billing PDFs to be downloaded.

### Manual billing statements and client links

In **Sales & Contract → Billing**, select **Manual billing statement**, enter the client,
line items, issue/due dates, tax, and payment instructions, then **Generate Billing**.
Manual billing does not require a quotation or signed subscription. The PDF uses the
same company logo as quotations. **Copy Client Link** creates an unguessable link
that opens the PDF without a login; anyone holding that link can view it.
**Disable Link** revokes access; generating another link creates a new token.
Run `npm run db:migrate -w apps/api` before deploying this change. Client links
need the deployed site/API to be publicly reachable; localhost links work only locally.

### Email billing statements

Saved billing statements offer **Send to Client**. Review the recipient, optional CC addresses, and
message, then send the PDF attachment using **billing@zerooneitinc.com** as both
sender and reply address, with a CC copy to the billing mailbox. Billing reuses Mail Config's Microsoft Graph credentials;
the application needs permission to send from the billing mailbox. Other mail
continues to use the configured sender. The email includes a client PDF link when
`CLIENT_WEB_URL` is configured with a public HTTPS site; local emails attach the PDF.
The UI records Microsoft's acceptance time and recipient, which does not guarantee
inbox delivery. Reopen the send dialog to intentionally send another copy.
No client email is sent automatically when a statement is saved.

Manual billing now defaults to non-VAT: PDFs omit the Tax column and VAT summary
row and include the supplied non-VAT payment-notification note. Existing statements
with recorded VAT retain their tax details. **Advance payment / deduction** reduces
the amount due after charges (and recorded VAT where applicable); enter optional
deduction details for the PDF. Deductions must be nonnegative and cannot exceed
the total. Full deduction produces zero due. Each statement snapshots its deduction;
credits are not automatically carried over or applied again to another month.

### OTP-protected billing deletion

Billing history offers **Delete** for a single statement and checkboxes plus
**Delete Selected** for multiple statements on the current page. **Send Deletion
Code** emails a six-digit OTP from and to **billing@zerooneitinc.com** using the
existing Microsoft Graph credentials. Enter the code, then **Confirm Delete**.
The OTP expires after ten minutes, permits five attempts, and is bound to the
requesting administrator, exact selection, and statement versions. Resends have
a 60-second cooldown. A changed statement requires a new code. Bulk deletion is
atomic; a failure leaves all selected statements intact. Deletion permanently
removes the statements and disables public PDF links; previously emailed or
downloaded copies remain. Run the migration before deploying this feature.
Test with `RUN_BILLING_DB_TESTS=true node --test apps/api/src/utils/billing-deletion.integration.test.js`;
this uses temporary records and mocked email delivery.

### Client status and directory

Use **Clients → Add Client** to register clients. **Clients → Client Records**
is the search and review workspace, with no Add Client button. It defaults to
Active clients; switch the status filter to Inactive or All clients as needed.
Search remains available while viewing a profile. The directory and each profile
show an explicit status, and **Deactivate Client / Reactivate Client** updates it.
Client activity is maintained separately from quotation acceptance or contract
signing. Existing clients and new clients default to Active; new clients can also
be registered as Inactive. Status is scoped to the client's payment type and does
not change quotations, contracts, billing statements, or user access. Run the
migration before deploying to add `clients.is_active`.

Use **Transfer Section** in the client list or profile to correct a client's
classification. Select the destination and confirm the transfer. The client's ID,
activity status, saved quotations, contracts, billing history, payments, and
Finance links are retained. Destination duplicates are rejected rather than merged.
Review future billing setup after moving between development and subscription
sections. Run `npm run db:migrate -w apps/api` before deploying to create the
client identity aliases used to retain historical links.

USD billing uses the AUB Dollar Savings Account (310-19-000104-1, Swift AUBKPHMM) when standard payment instructions apply. Custom instructions are retained. Newly copied or emailed client links open a billing page with buttons to copy the payment details, account number, and Swift code, plus the PDF. Existing direct PDF links continue to work. No database migration is required.

POS contract order details use the approved quotation's client, reference, package, setup line items, recurring charges, additional feature items, effective date/billing commencement, and agreed minimum period. Setup and add-on amounts are before quotation-level discounts/tax; recurring fees include quoted recurring tax. Monthly and yearly plans are labelled separately. Template previews leave client-specific values blank. The signing review and signed PDF use these details, including an appended order summary for uploaded PDF contracts. Signed copies use the saved accepted quotation snapshot; no example prices or minimum subscription periods are inserted. No database migration is required.

POS quotations now include POS Subscription, Existing POS Subscription Upgrade, and Additional One-Time Customization Only purposes. New monthly clients default to zero; the base monthly subscription is editable and any additional monthly charge is added to it. Upgrades link to the original signed monthly POS subscription, load its latest agreed rate, and require a positive additional monthly charge and an agreed effective date. Saving, sharing, and accepting an unsigned upgrade do not change the active subscription. Verified electronic signing locks the client-signed addendum; its permanent rate revision becomes active after authorized ZeroOne confirmation following client signing; a stale baseline, different client/currency/tax, or an earlier effective date is rejected. One-time customizations retain their signed history without changing the recurring rate. Existing quotations without a purpose retain their existing terms.

The permanent monthly fee clause appears in new monthly POS agreements and upgrade addenda, including the review and signed PDF. Administrators can download signed agreements/addenda from the linked subscription's rate history. Billing uses the original subscription ID across upgrades, retains one bill per subscription/month, and preserves saved statements. The selected rate is the signed rate effective on the issue date within the billed month; issue dates outside that month use its nearest boundary. Full-month billing remains unchanged, without automatic proration. Rates persist through subsequent renewals and do not revert when a one-time customization is signed. Future-dated upgrades remain scheduled until their effective date. Run `npm run db:migrate -w apps/api` when deploying to create `pos_subscriptions`. Test with `RUN_POS_DB_TESTS=true node --test apps/api/src/utils/pos-upgrade.integration.test.js`; temporary records are cleaned up and notification delivery is mocked.

POS agreements offer an Agreement effective date rule. New POS forms default to Effective upon electronic signing; clients see that condition before acceptance and the signed PDF records the actual server signing date in Asia/Manila. An agreed calendar date can be selected instead; existing fixed-date quotations retain their dates. Client name and business address come from the quotation. Full POS contracts require these details before sharing, accepting, or signing. Clients can review the complete agreement before confirming quotation acceptance. The agreed date rule and party details remain bound to the accepted document version. A signing-triggered effective date is stored with the signature without changing the accepted quotation snapshot. Provider name, address, and phone are copied from the shared company profile identity when the quotation is saved.

Uploaded POS PDFs use text fields named `zeroone.agreementDate`, `zeroone.clientName`, and `zeroone.clientAddress`; `zeroone.providerDetails` fills the provider paragraph from the saved company profile. The configured POS PDF has been versioned with these fields at the existing introduction blanks. The original PDF is retained; values are filled and flattened in each quotation's review/download and signed copy. Newly saved POS quotations record whether their PDF supports the required fields. Existing accepted/signed PDFs retain their original versions. Save the quotation before opening its completed PDF preview. No schema migration is required. Test with `RUN_CONTRACT_AUTOFILL_DB_TESTS=true node --test apps/api/src/utils/contract-autofill.integration.test.js`; notification delivery is mocked and temporary records are removed.

Filled POS PDF details use the agreement's 11.04-point body size and 13.44-point line spacing. The acceptance review page matches the uploaded page dimensions, blue heading, company letterhead, watermark, and footer. Embedded Carlito fonts keep the Calibri-compatible layout consistent across machines; short fields no longer auto-enlarge or shrink. Recorded signed PDF bytes remain unchanged. Successful POS creates and updates clear the editor to a fresh POS form, retaining the saved quotation in the list and offering its client link. Revised quotations can still generate a replacement link after the editor clears. Failed saves retain the entered values.

Uploaded POS signed copies use that same layout for **Electronic Signature & Acceptance** and every appended page: source page dimensions, embedded fonts, blue headings, watermark, matching letterhead/footer, and continuous page numbers. Long commercial rows paginate within the body area, and the client signature and audit details stay together. The signed document snapshot, consent, signature, timestamp, and quoted prices remain unchanged. Existing recorded originals are retained; a formatting-only replacement is a separate copy rather than an overwrite of the signed PDF.

Full POS agreements include **Electronic Acceptance and Confirmation**. Client signing saves the signature, server signing date/time, and original signed PDF atomically, displays the existing payment instructions, and sets **Pending Admin Confirmation**. In the admin quotation editor, open **Review Signed Contract** and then choose **Confirm Agreement**. Confirmation requires an active administrator account and the exact original PDF hash; it records the administrator's name and timestamp separately from the client's signature. A single durable confirmation email job is queued with the final PDF for the verified signing email; failed delivery retries through the existing mail worker. Repeated confirmations preserve the first administrator and timestamp. Earlier pre-sign approvals are retained as prior audit records and require post-sign confirmation; already finalized records remain unchanged. POS recurring rates/billing become active only after client signing and administrator confirmation.

The signing transaction stores a client-signed PDF and its SHA-256. Administrator confirmation stores a separate finalized PDF, its SHA-256, and finalization time. Downloads use these recorded bytes and verify integrity instead of regenerating the contract. The client-signed original remains available separately from the final copy. Accepted document, signature, OTP identity/consent details, staff identity, role, IP/user-agent, reviewed PDF hash, document version, and acceptance times are retained. Client signing locks the agreement against editing through the admin API and form. Changes to pricing or subscription terms require a separate agreement/addendum. Pre-existing signed snapshots retain their earlier terms; no provider approval is invented for them.

**Verify Payment** is a separate admin action. Record the payment date, received amount, reference number, and method after checking the funds. The immutable payment ledger records the administrator, verification timestamp, signed version, and optional note. Only a verified payment sets **Paid**; signing, confirmation, or a receipt upload does not. Paid indicates a verified payment exists, and does not imply every installment or future subscription charge is settled. Repeated requests and duplicate transaction references cannot create duplicate payments. Receipt submissions have a separate **Review Receipt** action that preserves the client's reported amount/file and records the review without setting Paid or altering billing balances.

Manual verification uses `POST /api/admin/quotations/:id/verify-payment`; `GET /api/admin/quotations/:id/payments` lists recorded payments for the current signed version. The shared service retains payment source, provider transaction identifiers, and idempotency for a future trusted HitPay adapter. No HitPay webhook or automatic confirmation is enabled; public/admin request bodies cannot select or impersonate a payment-provider event.

Run `npm run db:migrate -w apps/api` before deploying to create `quotation_contracts` and `quotation_payments`, and add `quotations.contract_state`, `quotations.payment_state`, `quotation_contracts.prior_provider_acceptance`, and `quotation_payment_proofs.verification`. Test with `RUN_CONTRACT_ACCEPTANCE_DB_TESTS=true node --test apps/api/src/utils/contract-acceptance.integration.test.js` and `RUN_PAYMENT_VERIFICATION_DB_TESTS=true node --test apps/api/src/utils/payment-verification.integration.test.js` (temporary users/records, external notifications mocked).

### Finance and owner workspaces

The existing admin now includes Alriza-only Finance & Bookkeeping and individual owner
workspaces. Apply `npm run db:migrate:finance -w apps/api` before starting the updated
API. See [finance setup and operations](docs/finance-workspace-operations.md) for owner
account setup, reviewed accounting policies, workflows and validation commands.


### Billing due dates and payment review

Client billing links and Send to Client are available through the statement's due date in Asia/Manila and expire after that day. Previously issued public links are also blocked after the due date. Authenticated preview and PDF download remain available. Mark as Paid requires confirmation that funds were received and verified, records the administrator and timestamp, and revokes the client link. It does not send an email or post a Finance ledger entry.

A red Clients sidebar count and Client Records reminder list include unpaid positive-balance statements from their due date onward. Reminders clear after payment confirmation and refresh every 30 seconds and when billing payment status changes. Apply the database migration before deploying (`npm run db:migrate -w apps/api`) to add billing payment fields and the subscription catalog category.

Master Data expands into Users, Subscription-Based Solutions, Custom Subscription-Based Solutions, and Contracts. Each solution has an Appear in Billing setting. Custom subscription clients can link a catalog solution in Billing Setup; hiding a solution prevents new bill generation and removes its clients from billing selection while preserving existing statements. Contracts retains its existing sales access; users and system catalogs remain restricted to the Master Data administrator.

After the billing due date, sharing, sending, deletion buttons, and bulk-selection checkboxes are hidden. Paid statements have the same restrictions. The API blocks single and bulk deletion, including OTP confirmations requested before a statement became overdue or paid. Preview and PDF download remain available.


### Paid client billing reflected in Finance

Mark as Paid saves an immutable confirmed billing collection in the same transaction as the billing status. Finance → Income & Receivables shows the bill as paid with zero outstanding, includes the confirmed amount in collections totals/charts, and offers account allocation. Existing Paid bills are brought in by the migration. Prior partial invoice collections are deducted from the confirmation amount to prevent duplicate totals.

The receiving cash/bank account is allocated through Finance's existing invoice collection flow, restricted to Alriza. Allocating a confirmed collection changes the account balance without counting a second collection or a second payment against the receivable. Revenue recognition and posted accounting continue to use the reviewed Finance settings and accounting period controls. Source records are immutable. Repeat payment confirmations and migration runs do not duplicate collections.

Deploy with the normal API migration (`npm run db:migrate -w apps/api`) after Finance is installed, or the Finance migration. The additive migration creates `finance_billing_confirmations`, adds `finance_invoice_payments.confirmation_id`, and reflects existing Paid bills. No receiving account is assumed. Verify this flow with `node apps/api/src/finance/finance.integration.test.js`, which uses an isolated disposable database.


Mark as Paid now requires payment mode (Cash or Bank), actual payment date, payment reference, and confirmation that funds were received and verified. Bank name, transfer channel, and notes are optional. Details are recorded atomically with Paid status and the Finance collection source. Previously paid bills without details offer Add Payment Details; repeated identical submissions are safe, and existing payment details cannot be replaced through this flow. Details are retained in an immutable Finance record. Finance reports use the actual payment date and prefill that date and reference for account allocation. Run the API migration to add `billing_statements.payment_details` and `finance_billing_payment_details`.

Bank payment confirmations can also record a payment processor (such as HitPay) and its fee. Enter either the deduction or the net deposit; the form calculates the other amount. The client remains paid for the full statement balance. Finance shows the gross client payment, processing fee, and net receipt separately. Allocate the full remaining confirmed payment in Income & Receivables and choose an active expense account for the fee. With reviewed Finance settings and the receiving account ledger configured, allocation records only the net bank movement and posts a balanced journal for the gross settlement and fee expense. Retries do not duplicate payments or fees. Existing payments retain their recorded details. Fee data uses the existing payment-details JSON fields; no additional migration is required for fees.

Historical receipt amount corrections retain the original immutable confirmations and allocations. The normal API/Finance migration adds `finance_billing_receipt_adjustments`, an immutable signed adjustment source. Finance collections, charts, allocation balances and receivables include these corrections as of their effective dates. A manually authorized correction must also update the effective receipt document and record its matching account movement, balanced journal and audit trail in the same transaction. A receipt correction is not a new expense or processing fee. No public correction endpoint is enabled.

Historical owner payout amount corrections use immutable `finance_payment_adjustments` and matching correcting movements/journals. The normal Finance migration creates `finance_effective_payments`, which applies these corrections while preserving original payment rows. Finance, owner payment history and reimbursement calculations read that view; manual reconciliations must also use it rather than summing the uncorrected `finance_payments` table. No public payout-correction endpoint is enabled. Separately funded expenses with an unknown funding source remain flagged for reconciliation; do not invent a cash/bank source or a transfer.

Confirmed historical company allocations appear separately from monthly net client receipts on the Finance dashboard and Company Reserve page, and in the reserve report. They are reporting allocations, not bank balances or additional receipts. Pending historical team allocations are reserved against the relevant account and excluded from its displayed available funds; the underlying book balance remains visible. Reservations do not prove payment or create a cash movement. Actual bank/cash balances remain unverified until a dated statement or cash-count snapshot is supplied.


### Cash & Bank monitoring and reimbursement operations

The existing Cash & Bank Accounts and Reimbursements pages now provide operational tracking for Alriza and Paul, with read-only access for Khalid. Restricted operational APIs return only account monitoring and reimbursement data; Paul and Khalid do not gain access to other Finance modules. Reimbursement writes through My Workspace are also blocked for Khalid. Official expense approval, cash/bank movements, and journal posting remain Alriza-only.

Account monitoring retains a dated reported bank balance, replenishment target, expected balance, last-updated time, and transaction/change history. Expected balance is current monitoring balance plus target; saving a target or bank statement snapshot creates no deposit, movement, or journal. Recorded transaction balances remain separately visible. Reimbursements track original expense dates, payer, recipient, company/owner grouping, reimbursement versus bank-replenishment classification, receipts, operational status, and partial payments. Original 2026 dates are supported. Payment history is protected, concurrent edits are version checked, and search/date/owner/type/status filters and Excel/PDF exports are available.

Alriza can submit a tracked reimbursement to the existing accounting expense workflow, approve that linked source through Expenses & Payables, and post its recorded payment once. The tracking and accounting views reuse that expense and payment rather than counting both. Bank replenishment targets are never submitted as expenses. Receipts can be attached to unlinked tracking records after payment without editing the obligation or payment evidence. Existing official sources retain their original approval and period-close controls. Operational approval is distinct from official accounting approval.

No sample Excel rows or example balances were imported. Run the normal API or Finance migration to create the operational tracking tables and payment-history protections. Verify with the disposable `node apps/api/src/finance/finance.integration.test.js` suite.


### Owner-funded credit card installment purchases

Expenses & Payables and Reimbursements include an Owner-Funded Purchases tab, using the existing operational UI and reimbursement sources. Alriza and Paul can manage tracking; Khalid can view purchases, schedules, payments, and evidence. Paul and Khalid receive scoped access to the existing Expenses & Payables entry for this tracking only, while other Finance endpoints and official approval/posting remain restricted to Alriza.

Record the original company purchase, purchase date, funding owner, personal credit card label, currency, and unique original reference once. A matching existing reimbursement/accounting source is reused after identity, amount, and date checks. Installment principal must equal the original purchase cost. Editable due dates, principal, interest, and fees are separate; month-end schedule generation preserves exact cents. Owner-to-card payments never reduce company debt or create company bank movements. Company reimbursements reuse existing partial-payment tracking and posting controls and never reduce the owner's remaining card installments.

Interest and installment fees remain personal charges until an explicit written company agreement is saved. Agreed fees create a separately identified reimbursement obligation; the original purchase principal is unchanged. Statement charge updates are audited and cannot overwrite company-agreed fee obligations. Original purchase and agreed fee terms cannot be changed through the generic reimbursement editor. Repeated requests and references are protected from duplicate expense sources or reimbursement payments. Historical purchases and card/company payments from 2026 are supported, and actual future payments are rejected.

Purchase receipts, installment statements, owner payment proof, and company reimbursement proof use the existing private receipt upload/download infrastructure. Payment and evidence history is immutable. Schedules with payments, related evidence, agreed fees, or accounting linkage require a documented adjustment rather than overwriting source history. Original expense approval and actual company-payment posting continue through existing Expenses & Payables / Reimbursements controls. No installments automatically recognize additional expenses or deduct company funds.

The normal API or Finance migration creates the owner purchase, installment, personal payment, and evidence tables through the existing operations migration. No sample purchases are seeded. Verify with the disposable Finance integration suite and the OwnerPurchases frontend tests.
