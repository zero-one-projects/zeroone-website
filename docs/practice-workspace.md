# Local practice workspace

The local API now selects an isolated practice database. Existing client, billing, contract, expense, payment and journal history stays intact in the original database. No original business rows were deleted, archived or edited for this switch.

Existing owner/superadmin logins and the product catalog are retained as configuration. The practice workspace begins with no business transactions or bank balances. Add sample clients, quotations, contracts, bills and Finance entries through the normal screens. The banner identifies the active practice workspace.

Quotation, verification and billing email messages are captured in the sample inbox instead of sent externally. Use the **Sample email inbox** banner button while signed in with the Finance account to read sample verification codes. Public contact email sending is disabled while practicing. Stored sample message content is displayed as text, never executed as HTML.

Run with Node 22:

```
npm run workspace:live
npm run workspace:practice
```

Nodemon restarts automatically after either command. Restart a manually launched API after switching. The frontend can then be refreshed. Returning to practice retains any samples already entered; neither command resets or deletes either workspace.

The local mode selection is in the ignored `apps/api/workspace.local.json`; it contains database names and no credentials. API mode and database selection stay fixed together for each running process. Explicit integration-test databases bypass the local selection so tests cannot be redirected into practice or live data.

Initialization was checked with eight original client records, ten original bills and 91 original account movements preserved; the new practice workspace contained zero clients, bills and movements. No sample transactions were automatically created.
