export function receivingAccount(data, currency, projectAccountId = null) {
 if (projectAccountId) return data.accounts.find(account => account.id === projectAccountId && account.currency === currency && account.kind === 'bank' && account.is_active !== false && account.is_active !== 0);
 const destination = data.bankDestinations?.find(bank => bank.currency === currency);
 if (destination) return data.accounts.find(account => account.id === destination.account_id && account.currency === currency && account.is_active !== false && account.is_active !== 0);
 // Older workspace payloads may not yet include routing metadata.
 if (data.bankDestinations) return null;
 const accounts = data.accounts.filter(account => (!account.kind || account.kind === 'bank') && account.currency === currency && account.is_active !== false && account.is_active !== 0);
 return accounts.length === 1 ? accounts[0] : null;
}
export const solutionTypes = [['project', 'Custom Development'], ['solutions', 'Subscription-Based Solutions'], ['subscription', 'Custom Subscription System'], ['hybrid', 'Hybrid Solutions']];
export const fundedProjects = projects => projects.filter(project => project.active && project.receipts?.some(receipt => receipt.currency === project.currency && Number(receipt.amount) > 0));
