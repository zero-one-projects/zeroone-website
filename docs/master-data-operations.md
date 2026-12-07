# Master Data

Master Data is visible only to Alriza, with the same restriction enforced on every API request. The existing Finance access and owner earnings roles are preserved.

## Users

The Users tab lists the existing CEO (Paul), Khalid, Alriza and any added Sales Admin accounts. Add User creates an inactive account; Create Setup Link issues a private single-use link valid for 24 hours. The user chooses their own password and their account becomes active after setup. Links are not emailed automatically. Password hashes and salts are never exposed in this list.

Existing owner profiles retain their owner keys and permissions. Their name, email and corporate/project titles can be edited. Additional Sales Admin accounts do not receive Finance or Master Data access. Duplicate emails and duplicate CEO/Khalid owner bindings are rejected. Alriza cannot deactivate her own account. Deactivating a user also revokes outstanding setup links.

## Subscription systems

Only subscription-based systems are stored in this catalog. Cloud-Based POS and Sync Court are seeded without changing existing settings on repeated migrations. Additional systems become available under Subscription-Based Solutions in Add Client.

Appear in Billing controls new billing for clients assigned to that catalog system. When off, these clients are excluded from the Client / Company billing dropdown and the API rejects new statements for that system, including direct requests. Client records and existing statement/PDF/link/payment history remain available. Custom Development and Hybrid are managed in Clients and are not catalog entries.

The catalog does not itself create clients or billing statements: add a client first, choose their subscription system, save their billing details, and then select the client in Create Billing.

## Migration

Back up the database and run `npm run db:migrate:master-data -w apps/api`. This adds only the catalog and its two defaults. User and system changes are recorded in the existing audit log.
