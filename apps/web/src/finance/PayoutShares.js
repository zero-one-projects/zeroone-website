/* global BigInt */
import { money } from './WorkflowFields';

import { defaultPayoutShares } from '../utils/payoutShares.mjs';

export { defaultPayoutShares };
const names = { alriza: 'Alriza', khalid: 'Khalid', paul: 'Paul', reserve: 'ZeroOne reserve' };
const order = ['alriza', 'khalid', 'paul', 'reserve'];

// Match the API's cumulative cent rounding so every cent is assigned once.
export function previewShares(net, shares) {
 const cents = Math.round(Number(net) * 100);
 const percentages = Object.fromEntries(Object.keys(shares).map(key => [key, Math.round(Number(shares[key] || 0) * 100)]));
 if (!Number.isSafeInteger(cents) || cents < 0 || Object.values(percentages).some(n => !Number.isFinite(n) || n < 0 || n > 10000) || Object.values(percentages).reduce((a,b) => a+b, 0) !== 10000) return null;
 let cumulative = 0, assigned = 0;
 return Object.fromEntries(Object.keys(shares).map(key => {
  cumulative += percentages[key];
  const through = Number((BigInt(cents) * BigInt(cumulative) + 5000n) / 10000n);
  const amount = (through - assigned) / 100;
  assigned = through;
  return [key, amount];
 }));
}

export function PayoutSharePreview({ net, shares = defaultPayoutShares, currency, recipients }) {
 const amounts = previewShares(net, shares);
 if (!amounts) return <p role="status">Enter percentages totaling 100% and keep deductions within the selected payments to calculate shares.</p>;
 return <PayoutShareTable label="Calculated share preview" amounts={amounts} shares={shares}
  recipients={recipients || order.map(key => ({ key, name: names[key] }))} currency={currency} />;
}

export function PayoutShareTable({ label, amounts, shares, recipients, currency }) {
 return <table className="payout-share-table" aria-label={label}>
  <thead><tr><th scope="col">Recipient</th><th scope="col">Share</th><th scope="col">Amount</th></tr></thead>
  <tbody>{recipients.map(({ key, name }) => <tr key={key}>
   <th scope="row">{name}</th>
   <td>{Number(shares[key] || 0)}%</td>
   <td>{money(amounts[key], currency)}</td>
  </tr>)}</tbody>
 </table>;
}

export function sumShareCents(allocations, key) {
 return allocations.reduce((total, allocation) => total + Math.round(Number(allocation.snapshot.amounts[key] || 0) * 100), 0);
}

export function ProjectOwnerShares({ allocations, payments, currency, recipients }) {
 const approved = allocations.filter(allocation => allocation.status === 'approved');
 const awaitingApproval = allocations.filter(allocation => allocation.status === 'for_review');
 const rows = new Map((recipients || order.map(key => ({ key, name: names[key] })))
  .filter(recipient => recipient.key !== 'reserve').map(recipient => [recipient.key, recipient.name]));
 for (const allocation of [...approved, ...awaitingApproval]) {
  for (const owner of allocation.snapshot.owners) {
   if (!rows.has(owner.key)) rows.set(owner.key, owner.name);
  }
 }
 rows.set('reserve', names.reserve);
 return <section className="finance-card finance-table-card">
  <h2>Shares for this project</h2>
  <p className="mb-4">Approve an allocation before recording a payout.</p>
  <div className="finance-table-scroll">
   <table className="project-owner-shares" aria-label="Shares for this project">
    <thead><tr>
     <th scope="col">Recipient</th>
     <th scope="col">Approved share</th>
     <th scope="col">Paid</th>
     <th scope="col">Remaining</th>
     <th scope="col">Awaiting approval</th>
    </tr></thead>
    <tbody>{[...rows].map(([key, name]) => {
     const isReserve = key === 'reserve';
     const pending = sumShareCents(awaitingApproval, key);
     const total = sumShareCents(approved, key);
     const paid = isReserve ? 0 : approved.reduce((amount, allocation) => {
      const owner = allocation.snapshot.owners.find(o => o.key === key);
      if (!owner) return amount;
      return payments.filter(payment => payment.distribution_id === allocation.id && payment.kind === 'earnings' &&
       payment.currency === currency && Number(payment.beneficiary_id) === Number(owner.id))
       .reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), amount);
     }, 0);
     return <tr key={key}>
      <th scope="row">{name}{isReserve && <small className="block font-normal">Retained company funds</small>}</th>
      <td>{money(total / 100, currency)}</td>
      <td>{isReserve ? '—' : money(paid / 100, currency)}</td>
      <td>{isReserve ? '—' : money(Math.max(0, total - paid) / 100, currency)}</td>
      <td>{money(pending / 100, currency)}</td>
     </tr>;
    })}</tbody>
   </table>
  </div>
 </section>;
}
