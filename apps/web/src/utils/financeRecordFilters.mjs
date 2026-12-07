// Shared by table previews and report exports so the same search returns the same rows.
export function filterFinanceRecords(rows, search = '', status = '') {
  const needle = String(search).trim().toLowerCase();
  return rows.filter(row => {
    const state = row.reimbursement_status || row.status;
    if (status && state != null && state !== status) return false;
    return !needle || Object.values(row).some(value => value != null &&
      (typeof value === 'object' ? JSON.stringify(value) : String(value)).toLowerCase().includes(needle));
  });
}
