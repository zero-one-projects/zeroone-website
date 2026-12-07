# Client-based billing

Add Client → Client Record / Billing Setup → Billing → Create Billing → Select Client / Company → Generate Billing.

Add the client before creating a statement. Billing Setup can be filled in when adding the client or later in their record. Existing systems do not need a new quotation: save the agreed project title, currency, Go-Live date and fees. Alternatively, choose an approved quotation belonging to that client when generating a reminder.

| Client model | Available statements |
| --- | --- |
| Custom Development | Development payment milestones |
| Ready-Made Subscription | Monthly Subscription Fee |
| Custom Subscription | Monthly Subscription Fee |
| Hybrid | Development milestones and Monthly Maintenance Fee |

Development milestones default to 30%, 50%, and 20%; percentages are editable and must total 100%. Milestone installments use cumulative cent rounding and previously verified quotation milestone payments reduce the reminder amount. Monthly statements exclude one-time development charges.

Billing shows statements for the selected month, with search and a registered-client filter. Choose Create Billing, then select a registered client/company to load their saved billing details. Manage those details in their Client Record. Each client record contains its own billing history, PDF preview/download, client links, email review and existing protected deletion controls. Sending remains an explicit action.

The billing channel can be ZeroOne Billing or Client Website Billing. Website billing marks where payment is handled; it does not install or activate automatic payments on external websites. Generating statements here requires selecting ZeroOne Billing in the client record.

Duplicate monthly statements for a source/month and repeated milestone reminders are blocked. Hybrid monthly maintenance and a development milestone may be billed in the same month. Previously recorded official Go-Live dates remain locked for the billing agreement. Existing POS rate histories remain effective even if the original quotation is archived.

Existing statement documents, amounts, share links and finance payment references are preserved. Migration links an old statement to a saved client only when identity matches unambiguously. An unmatched manual statement can be explicitly linked to a registered client from its row after confirmation; this updates the association without rewriting the original document. Existing unclassified bills for a client/month require review before another monthly statement can be created.

Before updating another environment, back up its database and run:

```sh
npm run db:migrate:client-billing -w apps/api
```

The migration is rerunnable. It adds client billing profiles, statement client associations and source keys, then replaces the old quotation/month unique constraint so separate milestones can share a billing month.
