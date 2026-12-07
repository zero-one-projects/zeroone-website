export function userAccess(user) {
  const roles = {
    alriza: { title: 'Treasurer / Finance Admin', summary: 'Full administration, financial tracking, official accounting approval and posting.', finance: 'Full Finance access' },
    paul: { title: 'CEO / Operational Finance', summary: 'Sales, My Workspace, and management of cash/bank monitoring, reimbursements, and owner-funded purchases. Official accounting approval and posting are restricted.', finance: 'Manage financial tracking' },
    khalid: { title: 'Corporate Secretary / View-only Finance', summary: 'Assigned My Workspace and view-only cash/bank monitoring, reimbursements, and owner-funded purchases.', finance: 'View-only financial tracking' }
  };
  const role = roles[user.ownerKey] || { title: 'Sales Admin', summary: 'Sales and client administration. Finance tracking and official accounting are unavailable.', finance: 'No Finance access' };
  return { title: user.accessTitle || role.title, summary: user.accessSummary || role.summary, finance: role.finance };
}
