// Shared by the editor and API so money and installment rounding agree.
const defaultMilestones = () => [
  { id: 'upfront', name: 'Upfront Payment', percentage: 30, description: 'Upon contract signing and acceptance, before development begins.' },
  { id: 'development', name: 'Second Milestone', percentage: 50, description: 'Upon completion and client approval of the agreed development milestone.' },
  { id: 'go_live', name: 'Go-Live Payment', percentage: 20, description: 'Upon final acceptance, before or upon system deployment.' }
];
const isDevelopment = document => (!document.quoteType || document.quoteType === 'project') && Array.isArray(document.paymentMilestones);
function projectFeeDescription(item) {
  if (item.chargeType && item.chargeType !== 'one_time') return item.description;
  const label = item.description?.trim();
  return !label || /^(?:(?:base|current|additional) )?(?:(?:monthly|yearly) )?(?:subscription(?: (?:fee|plan|charge))?|maintenance fee)$|^one-time charge$/i.test(label)
    ? 'Project fee' : item.description;
}
const cents = value => Math.round((Number(value) || 0) * 100);
const visibleProjectFeatures = document => (document.projectFeatures || []).filter(feature => feature.status !== 'excluded');
const supportsFeaturePricing = document => ['subscription', 'pos', 'sync_court'].includes(document.quoteType);
const featureCharges = document => visibleProjectFeatures(document).filter(feature =>
  (feature.status === 'optional' && feature.selected) ||
  (feature.status === 'included' && supportsFeaturePricing(document) && cents(feature.price) > 0)
).map(feature => ({ ...feature, amount: cents(feature.price) / 100 }));
function setupImplementationCents(document, itemAmountsInCents) {
  const setup = (document.items || []).reduce((sum, item, index) =>
    sum + (item.chargeType === 'setup' ? itemAmountsInCents[index] : 0), 0);
  return featureCharges(document).reduce((sum, feature) => sum + cents(feature.amount), setup);
}
function milestoneAmounts(document, total = document.total) {
  if (!isDevelopment(document)) return [];
  const totalCents = cents(total);
  let allocated = 0;
  let cumulativePercent = 0;
  return document.paymentMilestones.map((milestone, index) => {
    cumulativePercent += Number(milestone.percentage || 0);
    const amount = Math.round(totalCents * cumulativePercent / 100) - allocated;
    allocated += amount;
    return { ...milestone, amount: amount / 100 };
  });
}
function validateDevelopment(input, { billingPrices = false } = {}) {
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const project = !input.quoteType || input.quoteType === 'project';
  const string = (value, label, max, required = true) => {
    if (typeof value !== 'string' || (required && !value.trim()) || value.trim().length > max) fail(`Enter a valid ${label} (up to ${max} characters).`);
    return value.trim();
  };
  const money = (value, label, max = 100000000) => {
    if (!['string', 'number'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > max || Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) > 0.00001) fail(`Enter a valid ${label} with up to two decimal places.`);
    return Number(value);
  };
  let paymentMilestones;
  if (project && input.paymentMilestones !== undefined) {
    if (!Array.isArray(input.paymentMilestones) || input.paymentMilestones.length !== 3) fail('Configure all three project payment milestones.');
    paymentMilestones = input.paymentMilestones.map((milestone, index) => {
      if (!milestone || milestone.id !== defaultMilestones()[index].id) fail('Keep the upfront, development, and go-live milestone identifiers.');
      return { id: milestone.id, name: string(milestone.name, 'milestone name', 180), description: string(milestone.description, 'milestone description', 2000), percentage: money(milestone.percentage, 'milestone percentage', 100) };
    });
    if (paymentMilestones.reduce((sum, milestone) => sum + cents(milestone.percentage), 0) !== 10000) fail('Payment milestone percentages must total 100%.');
  }
  let projectFeatures;
  if (input.projectFeatures !== undefined) {
    if (!Array.isArray(input.projectFeatures) || input.projectFeatures.length > 100) fail('Use at most 100 project features.');
    const ids = new Set();
    projectFeatures = input.projectFeatures.map(feature => {
      if (!feature || typeof feature !== 'object') fail('Enter a valid project feature.');
      const id = string(feature.id, 'feature identifier', 80);
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) fail('Use a unique identifier for each feature.');
      ids.add(id);
      if (!['included', 'optional', 'excluded'].includes(feature.status)) fail('Choose a valid inclusion option for each feature.');
      if (feature.selected !== undefined && typeof feature.selected !== 'boolean') fail('Choose whether the optional add-on is agreed.');
      const excluded = feature.status === 'excluded';
      if (feature.subFeatures !== undefined && (!Array.isArray(feature.subFeatures) || feature.subFeatures.length > 99)) fail('Use at most 100 sub features per feature.');
      const subFeatures = feature.subFeatures?.map(name => string(name, 'sub feature', 300, !excluded));
      let price = 0;
      if (feature.status === 'included') {
        if (billingPrices) price = money(feature.price === '' ? 0 : feature.price ?? 0, 'feature price');
        else if (supportsFeaturePricing(input)) price = money(feature.price, 'feature price');
      } else {
        price = money(excluded && feature.price === '' ? 0 : feature.price ?? 0, 'feature price');
      }
      return {
        id,
        category: string(feature.category ?? '', 'feature category', 180, !excluded),
        title: string(feature.title ?? '', 'feature title', 300, !excluded),
        description: string(feature.description ?? '', 'feature description', 5000, false),
        ...(subFeatures?.length ? { subFeatures } : {}),
        status: feature.status,
        selected: feature.status === 'included' || (feature.status === 'optional' && feature.selected === true),
        price
      };
    });
  }
  return { ...(paymentMilestones ? { paymentMilestones, initialPaymentPercent: paymentMilestones[0].percentage } : {}), ...(projectFeatures ? { projectFeatures } : {}) };
}
function developmentContractText(text, document) {
  if (!isDevelopment(document)) return text;
  const schedule = `10. PAYMENT TERMS\nThe total project cost is allocated to the following milestones; these are installments, not additional charges.\n\n${milestoneAmounts(document).map((milestone, index) => `${index + 1}. **${milestone.percentage}% ${milestone.name}** — ${document.currency} ${milestone.amount.toFixed(2)}. ${milestone.description}`).join('\n')}\n\nDevelopment may proceed only after administrator confirmation of the signed agreement and verification of the required upfront payment. Scope or pricing changes require a separately approved quotation or addendum.\nEnd of project payment schedule.`;
  if (/10\. PAYMENT TERMS[\s\S]*?(?=\n11\.)/.test(text)) return text.replace(/10\. PAYMENT TERMS[\s\S]*?(?=\n11\.)/, `${schedule}\n\n`);
  if (/10\. PAYMENT TERMS[\s\S]*?End of project payment schedule\./.test(text)) return text.replace(/10\. PAYMENT TERMS[\s\S]*?End of project payment schedule\./, schedule);
  return `${text || ''}\n\n${schedule}\nThis project payment schedule governs the installment amounts and percentages wherever a general template states a different schedule.`.trim();
}
function milestoneBalances(document, payments) {
  return milestoneAmounts(document).map(milestone => {
    const paidCents = payments.filter(payment => (payment.milestoneId || payment.agreement?.milestone?.id) === milestone.id).reduce((sum, payment) => sum + cents(payment.amount), 0);
    return { ...milestone, verifiedAmount: paidCents / 100, remaining: Math.max(0, cents(milestone.amount) - paidCents) / 100, status: paidCents >= cents(milestone.amount) ? 'paid' : paidCents > 0 ? 'partial' : 'unpaid' };
  });
}
function developmentLines(document) {
  const features = visibleProjectFeatures(document);
  if (!isDevelopment(document) && !features.length) return [];
  const money = amount => `${document.currency} ${Number(amount || 0).toFixed(2)}`;
  const featureHeading = feature => `${feature.category} / ${feature.title}${
    feature.status === 'optional' ? (feature.selected ? ' — Optional Add-On — Agreed' : ' — Optional Add-On — Not included') : ''
  }`;
  if (!isDevelopment(document)) return ['FEATURES & SCOPE OF WORK', ...features.flatMap(feature => [
    featureHeading(feature), ...(feature.description ? [feature.description] : []),
    ...(feature.subFeatures || []).map(name => `• ${name}`),
    ...(feature.status === 'optional' ? [`One-time add-on price: ${money(feature.price)}. ${feature.selected ? 'Included in one-time charges.' : 'Excluded from charges and agreed deliverables.'}`] : []),
    ...(feature.status === 'included' && supportsFeaturePricing(document) && cents(feature.price) > 0 ? [`One-time feature price: ${money(feature.price)}.`] : [])
  ])];
  return [
    'CUSTOM DEVELOPMENT — AGREED PROJECT DETAILS',
    `Project: ${document.title}`, `Total project cost: ${money(document.total)}`,
    ...(document.timeline ? [`Development timeline: ${document.timeline}`] : []),
    'FEATURES & SCOPE OF WORK',
    ...features.flatMap(feature => [
      featureHeading(feature),
      ...(feature.description ? [feature.description] : []),
      ...(feature.subFeatures || []).map(name => `• ${name}`),
      ...(feature.status === 'optional' ? [`Add-on price: ${money(feature.price)}. ${feature.selected ? 'Included in project total.' : 'Excluded from the total and agreed deliverables.'}`] : [])
    ]),
    'PROJECT PRICING',
    ...(document.items || []).map(item => `${projectFeeDescription(item)}: ${money(item.amount ?? Math.round(Number(item.quantity) * cents(item.unitPrice)) / 100)}`),
    ...featureCharges(document).map(feature => `Agreed add-on — ${feature.title}: ${money(feature.amount)}`),
    `Discount: ${money(document.discount)}; tax: ${money(document.tax)}; total project cost: ${money(document.total)}.`,
    'PAYMENT MILESTONES',
    'This project schedule governs the installment percentages and amounts, including where a general contract template states a different schedule. Milestones are installments of the total project cost, not extra charges.',
    ...milestoneAmounts(document).map(milestone => `${milestone.percentage}% — ${milestone.name}: ${money(milestone.amount)}. ${milestone.description}`),
    'Development proceeds only after administrator confirmation of the signed agreement and verification of the required upfront payment. Changes to agreed scope or pricing require a separately approved quotation or addendum.'
  ];
}
export { defaultMilestones, isDevelopment, projectFeeDescription, visibleProjectFeatures, supportsFeaturePricing, featureCharges, setupImplementationCents, milestoneAmounts, validateDevelopment, developmentContractText, milestoneBalances, developmentLines };
