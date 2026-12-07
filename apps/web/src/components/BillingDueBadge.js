export default function BillingDueBadge({ count }) {
  if (!count) return null;
  return <span role="status" aria-label={`${count} bills due for payment review`} title="Unpaid bills due today or overdue" className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{count}</span>;
}
