const { ContractTemplate } = require('../models');
const { defaultContractTexts } = require('./quotation-contract');
const { getContractFile, fileMetadata, contractSources } = require('./contract-files');
const { normalizeQuotation } = require('./quotation');
async function contractDefaults() {
  const rows = await ContractTemplate.findAll({ logging: false });
  return { ...defaultContractTexts, ...Object.fromEntries(rows.map((row) => [row.quoteType, row.terms])) };
}
async function contractFormats() {
  const rows = await ContractTemplate.findAll({ logging: false });
  return Object.fromEntries(rows.filter((row) => row.format).map((row) => [row.quoteType, row.format]));
}
async function prepareQuotation(input) {
  if (input?.existingClientId) {
    if (typeof input.existingClientId !== 'string' || !/^[a-f0-9]{64}$/.test(input.existingClientId)) throw Object.assign(new Error('Choose a saved client.'), { statusCode: 400 });
    const client = await require('../models').Client.findByPk(input.existingClientId, { logging: false });
    const identity = require('./client-records').clientId;
    if (!client || !client.isActive || identity(client.type, input.clientName, input.clientEmail) !== identity(client.type, client.clientName, client.clientEmail)) throw Object.assign(new Error('Choose an active saved client matching the client details.'), { statusCode: 400 });
  }
  if (input?.existingProjectId) {
    if (input.quoteType === 'pos' && !['upgrade', 'customization'].includes(input.posPurpose)) throw Object.assign(new Error('Choose a POS quotation purpose.'), { statusCode: 400 });
    const target = await require('../finance/workflow-projects').upgradeTarget(input.existingClientId, input.existingProjectId);
    input = { ...input, existingProjectId: target.id, existingProjectTitle: target.title };
  }
  if (input?.systemId && !(await require('../master-data/service').systems()).some(s => s.id === input.systemId && s.category === 'custom')) throw Object.assign(new Error('Choose an existing custom system from Master Data.'), { statusCode: 400 });
  if (!input || (input.contractText !== undefined && typeof input.contractText !== 'string')) return normalizeQuotation(input);
  // Quotation-only delivery does not require a contract template or PDF.
  if (input.clientFlow === 'quotation_only') return normalizeQuotation({ ...input, contractSource: 'default', contractPdf: undefined });
  if (input.contractSource === undefined && input.contractText === undefined) {
    const selected = (await contractSources())[input.quoteType || 'project'];
    if (selected?.source === 'pdf') input = { ...input, contractSource: 'pdf', contractPdf: selected.pdf };
  }
  if (input.contractSource === 'pdf') {
    const file = await getContractFile(input.contractPdf, input.quoteType === 'pos');
    if (file.quoteType !== (input.quoteType || 'project')) throw Object.assign(new Error('Choose a PDF for this quotation type.'), { statusCode: 400 });
    const document = normalizeQuotation({ ...input, contractSource: 'pdf', contractPdf: fileMetadata(file), contractText: '', contractStyle: undefined });
    if (document.quoteType === 'pos') document.contractAutofill = { version: 3, pdfFieldsReady: await require('./contract-autofill').hasContractFields(file.data), providerFieldsReady: await require('./contract-autofill').hasProviderField(file.data), introductionReady: await require('./contract-autofill').hasIntroductionField(file.data) };
    return document;
  }
  const defaults = await contractDefaults();
  const type = input.quoteType || 'project';
  const contractText = input.contractText?.trim() || defaults[type] || (input.businessTerms && ['subscription', 'sync_court'].includes(type) ? require('../../../web/src/utils/businessModels.mjs').starterContract(type) : '');
  const formats = await contractFormats();
  const contractStyle = input.contractStyle === undefined && contractText === defaults[type] ? formats[type] : input.contractStyle;
  return normalizeQuotation({ ...input, contractPdf: undefined, contractText, contractStyle });
}
module.exports = { contractDefaults, contractFormats, prepareQuotation };
