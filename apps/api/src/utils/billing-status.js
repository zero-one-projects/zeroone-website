function manilaDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function billingStatus(row, now = new Date()) {
  const today = manilaDate(now);
  const dueOn = row.document?.dueOn;
  const validDue = typeof dueOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueOn);
  const paid = Boolean(row.paidAt);
  const overdue = Boolean(validDue && dueOn < today);
  const needsPaymentReview = Boolean(!paid && validDue && dueOn <= today && Number(row.document.amountDue ?? row.document.total) > 0);
  return { paymentDetails: row.paymentDetails || null, paidAt: row.paidAt || null, paidBy: row.paidBy || null, paymentStatus: paid ? 'paid' : needsPaymentReview ? overdue ? 'overdue' : 'due_today' : 'unpaid', overdue, needsPaymentReview, canShare: !overdue && !paid };
}

function requireBillDelivery(row) {
  if (!billingStatus(row).canShare) throw Object.assign(new Error('Client links and sending are disabled after the due date or once marked as paid. Preview and download remain available.'), { statusCode: 409 });
}

module.exports = { manilaDate, billingStatus, requireBillDelivery };
