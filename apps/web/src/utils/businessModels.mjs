// Persist terms with each quotation; legacy documents have no businessTerms snapshot.
export const modelLabels = { project: 'Custom Development', subscription: 'Custom Subscription System', pos: 'Cloud-Based POS System', sync_court: 'Sync Court', hybrid: 'Hybrid Solutions' };
export const termLabels = { ownership: 'Software ownership', paymentStructure: 'Payment structure', support: 'Maintenance and support', warranty: 'Warranty period', recurringTerms: 'Subscription / maintenance terms' };
export const automaticTermKeys = ['ownership', 'paymentStructure', 'recurringTerms'];
export const recurringFeeLabel = document => document.quoteType === 'hybrid' ? 'Maintenance Fee' : 'Subscription Fee';
export const isInitialMonthlySubscription = document => document.posPurpose === 'new'
  || (['subscription', 'sync_court'].includes(document.quoteType) && !document.existingProjectId);
export function monthlySubscriptionCommencement(document) {
  const { monthlySubscription, contractDetails, posPurpose } = document;
  if (posPurpose === 'upgrade') return `The new permanent monthly subscription takes effect after client approval and electronic signing, from ${contractDetails?.effectiveDate || 'the agreed upgrade effective date'}.`;
  const revised = !isInitialMonthlySubscription(document) && Number(monthlySubscription.additionalAmount) > 0;
  return `The ${revised ? 'revised monthly subscription' : 'monthly subscription'} will only commence after the official Go-Live of your ${monthlySubscription.systemName || 'System'}.`;
}
export const defaultBillingRule = type => type === 'hybrid' ? 'From the agreed maintenance commencement date.' : 'After the official system go-live date.';
export function defaultBusinessTerms(type) {
  const clientOwned = ['project', 'hybrid'].includes(type);
  return {
    ownership: clientOwned ? 'The Client owns the completed system, subject to the signed agreement.' : 'ZeroOne retains ownership of the software. The Client receives usage rights according to the signed subscription agreement.',
    paymentStructure: type === 'project' ? 'One-time development fee, payable according to the agreed payment milestones.' : type === 'hybrid' ? 'One-time system development/purchase fee plus a separate monthly Maintenance Fee.' : type === 'subscription' ? 'One-time setup/development fee plus a separate monthly Subscription Fee.' : 'Setup fee, if applicable, plus a separate recurring Subscription Fee.',
    support: type === 'project' ? 'Three months of free warranty and support after official Go-Live. Further maintenance is optional, separately agreed and charged.' : type === 'hybrid' ? 'ZeroOne provides maintenance and technical support according to the agreed maintenance scope.' : 'ZeroOne provides maintenance and technical support according to the subscription agreement.',
    warranty: type === 'project' ? 'Three months from the official Go-Live date.' : 'As specified in the signed agreement.',
    recurringTerms: type === 'project' ? 'No recurring maintenance is included after the free period. Optional maintenance requires a separate agreement.' : type === 'hybrid' ? 'Monthly maintenance starts on the agreed maintenance commencement date and covers only the agreed scope.' : 'Subscription billing begins after official Go-Live, according to the signed agreement.'
  };
}
export function normalizeBusinessTerms(input, type) {
  if (input === undefined && type !== 'hybrid') return undefined;
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) fail('Business model terms must be an object.');
  const defaults = defaultBusinessTerms(type);
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    const value = input?.[key] ?? fallback;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) fail(`Enter ${termLabels[key].toLowerCase()} of up to 2,000 characters.`);
    return [key, automaticTermKeys.includes(key) ? defaults[key] : value.trim()];
  }));
}
export function businessLines(document) {
  if (!document.businessTerms) return [];
  return ['BUSINESS MODEL & AGREED TERMS', modelLabels[document.quoteType] || '',
    'These client-specific terms govern ownership, warranty and support where a general contract template differs.',
    ...Object.entries(termLabels).map(([key, label]) => `${label}: ${document.businessTerms[key]}`)];
}
export function businessContractLines(document) {
  const lines = businessLines(document);
  if (!lines.length) return [];
  const money = value => `${document.currency} ${Number(value || 0).toFixed(2)}`;
  const pos = document.quoteType === 'pos';
  const posPayment = `${document.currency} ${Number(document.total || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const itemLines = (document.items || []).flatMap(item => {
    const genericPosSetup = pos && item.chargeType === 'setup' && /^(?:one-time )?setup fee$/i.test((item.description || '').trim());
    const period = item.chargeType === 'recurring' ? document.billingPeriod || 'monthly' : 'one-time';
    const scope = (item.scope || []).map(section => `${section.title}: ${section.details}`);
    return genericPosSetup ? scope : [`${item.description} (${period}): ${money(item.amount ?? Number(item.quantity) * Number(item.unitPrice))}`, ...scope];
  });
  return [...lines, 'AGREED COMMERCIAL DETAILS',
    ...(!pos ? [`One-time charges: ${money(document.total)}`] : []),
    ...(document.hasRecurring ? [`${recurringFeeLabel(document)}: ${money(document.recurringTotal)} / ${document.billingPeriod === 'yearly' ? 'year' : 'month'}`] : []),
    ...(document.contractDetails?.billingCommencement ? [`Billing commencement: ${document.contractDetails.billingCommencement}`] : []),
    ...(document.contractDetails?.paymentTerms ? [`Payment terms: ${document.contractDetails.paymentTerms}`] : []),
    ...(pos ? [`One-time payment: ${posPayment}`] : []),
    ...itemLines];
}
export function starterContract(type) {
  return `${modelLabels[type]} AGREEMENT\n\nThe accepted quotation defines the agreed deliverables, scope, pricing, timeline, payment instructions and validity.\n\n${Object.entries(defaultBusinessTerms(type)).map(([key, value]) => `${termLabels[key]}\n${value}`).join('\n\n')}\n\nClient-specific business terms and commercial details saved with this quotation form part of this agreement. Changes to scope, pricing or recurring fees require a separately approved quotation or addendum.`;
}
