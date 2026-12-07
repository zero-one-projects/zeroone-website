export function billingStatus(bill, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const dueOn = bill.document?.dueOn;
  const overdue = Boolean(dueOn && dueOn < today);
  const paid = Boolean(bill.paidAt);
  const needsPaymentReview = Boolean(!paid && dueOn && dueOn <= today && Number(bill.document.amountDue ?? bill.document.total) > 0);
  return { overdue, paid, needsPaymentReview, canShare: !overdue && !paid, label: paid ? 'Paid' : needsPaymentReview ? overdue ? 'Overdue — check payment' : 'Due today — check payment' : 'Unpaid' };
}
