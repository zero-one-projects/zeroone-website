import CustomSubscriptionSystem from './CustomSubscriptionSystem';
import { defaultBusinessTerms, modelLabels, termLabels, starterContract, automaticTermKeys, recurringFeeLabel } from '../utils/businessModels.mjs';
import QuotationReviewDialog, { needsQuotationReview } from './QuotationReviewDialog';
import DevelopmentEditor from './DevelopmentEditor';
import { isDevelopment, validateDevelopment, featureCharges, developmentContractText, supportsFeaturePricing } from '../utils/developmentTerms';
import PosQuotationPurpose, { clearPosSubscription, matchesPosClient, usePosSubscriptions } from './PosQuotationPurpose';
import QuotationPaymentProofs from './QuotationPaymentProofs';
import ConfirmModal from './ConfirmModal';
import useQuotationResponseCounts from '../hooks/useQuotationResponseCounts';
import ResponseCountBadge from './ResponseCountBadge';
import MonthlySubscriptionSummary from './MonthlySubscriptionSummary';
import { additionalMonthlyChargeLabel, configureMonthlySubscription } from '../utils/quotation';
import { copyText } from '../utils/copyText';
import PdfContractView from './PdfContractView';
import ContractRichText from './ContractRichText';
import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { newQuotation, quotationTotals, quotationItemDescription, defaultBillingCommencement, defaultPosPaymentTerms, defaultHardwareTerms } from '../utils/quotation';
import QuotationDocument from './QuotationDocument';
import QuotationLinkDialog from './QuotationLinkDialog';
import QuotationListPanel from './QuotationListPanel';
import QuotationHistory from './QuotationHistory';
import SignedAgreement from './SignedAgreement';
import { printContract } from '../utils/printContract';
import '../quotations.css';

const newDraft = () => ({ ...newQuotation(), quoteType: '' });
const quotationSteps = ['Project Details', 'Scope & Features', 'Pricing & Billing', 'Terms & Contract', 'Review & Generate'];

const fieldClass = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-950 outline-none focus:border-[#817391] focus:bg-white';
const secondaryClass = 'rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40';
const primaryClass = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold shadow-sm disabled:cursor-not-allowed disabled:opacity-50';

export default function QuotationsPanel({ token, initialTab = 'create' }) {
  const [step, setStep] = useState(0);
  const [existingClientMode, setExistingClientMode] = useState(false);
  const [upgradeMode, setUpgradeMode] = useState(false);
  const [projectOptions, setProjectOptions] = useState(null);
  const [savedClients, setSavedClients] = useState([]), [clientsLoading, setClientsLoading] = useState(false), [clientsError, setClientsError] = useState('');
  const formRef = useRef(null);
  const [reviewId, setReviewId] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const responseCounts = useQuotationResponseCounts(token);
  const quotationId = new URLSearchParams(window.location.search).get('id');
  const [opening, setOpening] = useState(Boolean(quotationId));
  const [document, setDocument] = useState(newDraft);
  const [selected, setSelected] = useState(null);
  const [savedLink, setSavedLink] = useState(null);
  const [regeneratePrompt, setRegeneratePrompt] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [rows, setRows] = useState([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState(null);
  const [listError, setListError] = useState('');
  const [defaultContractText, setDefaultContractText] = useState('');
  const [defaultContractTexts, setDefaultContractTexts] = useState({});
  const [defaultContractFormats, setDefaultContractFormats] = useState({});
  const [defaultContracts, setDefaultContracts] = useState({});
  const [defaultPaymentInstructions, setDefaultPaymentInstructions] = useState('');
  const [pdfPreview, setPdfPreview] = useState(false);
  const pdfDialog = useRef(null);
  const contractLocked = Boolean(selected?.contractState?.locked || (selected?.clientResponse?.current && selected.clientResponse.signedAt));
  const needsSavedContractPdf = document.quoteType === 'pos' || Boolean(document.businessTerms);
  const pendingSolution = document.quoteType === 'solutions';
  const typeChosen = !pendingSolution && Boolean(selected || document.quoteType);
  const customDevelopment = !document.quoteType || document.quoteType === 'project';
  const subscriptionPricing = supportsFeaturePricing(document);
  const monthlyPricing = subscriptionPricing && document.posPurpose !== 'customization' && (document.billingPeriod || 'monthly') === 'monthly';
  const hasCurrentSubscription = Boolean(document.baseQuotationId || document.existingProjectId);
  const recurringItems = subscriptionPricing
    ? document.items.flatMap((item, index) => item.chargeType === 'recurring' ? [{ item, index }] : [])
    : [];
  const subscriptionBased = pendingSolution || ['pos', 'sync_court'].includes(document.quoteType);
  const upgradingSolution = upgradeMode || document.posPurpose === 'upgrade';
  const posLookup = usePosSubscriptions(token, upgradingSolution && document.quoteType === 'pos');

  useEffect(() => {
    if (!existingClientMode && !(upgradingSolution && typeChosen) && !document.existingClientId && !document.baseQuotationId) return undefined;
    const controller = new AbortController(); setClientsLoading(true); setClientsError('');
    fetch(`${getApiBaseUrl()}/api/admin/clients/directory`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }).then(async response => {
      const payload = await response.json(); if (!response.ok) throw new Error(payload.message || 'Unable to load saved clients.');
      if (!controller.signal.aborted) setSavedClients(payload.clients || []);
    }).catch(error => { if (!controller.signal.aborted) setClientsError(error.message); }).finally(() => { if (!controller.signal.aborted) setClientsLoading(false); });
    return () => controller.abort();
  }, [existingClientMode, upgradingSolution, typeChosen, document.existingClientId, document.baseQuotationId, token]);
  const isProjectUpgrade = document.existingProjectId !== undefined;
  const linkedPos = document.quoteType === 'pos' && ['upgrade', 'customization'].includes(document.posPurpose);
  const projectClientId = document.quoteType === 'pos' ? undefined : document.existingClientId;
  useEffect(() => {
    if (!projectClientId || !isProjectUpgrade) return undefined;
    const controller = new AbortController();
    setProjectOptions(null);
    fetch(`${getApiBaseUrl()}/api/admin/clients/${projectClientId}/quotation-projects`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Unable to load existing projects.');
      if (!controller.signal.aborted) setProjectOptions({ clientId: projectClientId, projects: result.projects || [] });
    }).catch(error => {
      if (!controller.signal.aborted) setProjectOptions({ clientId: projectClientId, projects: [], error: error.message });
    });
    return () => controller.abort();
  }, [projectClientId, isProjectUpgrade, token]);
  const currentProjectOptions = projectOptions?.clientId === projectClientId ? projectOptions : null;
  const totals = quotationTotals(document);
  const featureChargeRows = featureCharges(document);
  const monthlyPrice = document.monthlySubscription?.currentAmount ?? totals.recurringSubtotal;
  const additionalMonthlyPrice = document.monthlySubscription?.additionalAmount ?? 0;
  const additionalSubscription = recurringItems.find(({ item }) => item.subscriptionRole === 'additional')?.item;
  const additionalMonthlyDescription = additionalSubscription?.description === additionalMonthlyChargeLabel ? '' : additionalSubscription?.description || '';
  const money = (value) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: document.currency }).format(value);

  useEffect(() => {
    if (opening || contractLocked || pendingSolution || (selected && !document.businessTerms)) return;
    const defaults = defaultBusinessTerms(document.quoteType || 'project');
    const terms = { ...defaults, ...document.businessTerms, ...Object.fromEntries(automaticTermKeys.map(key => [key, defaults[key]])) };
    if (JSON.stringify(terms) === JSON.stringify(document.businessTerms)) return;
    setDocument(current => ({ ...current, businessTerms: terms }));
    if (selected) setDirty(true);
  }, [opening, contractLocked, pendingSolution, selected, document.quoteType, document.businessTerms]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError('');
    fetch(`${getApiBaseUrl()}/api/admin/quotations?page=1&scope=editable`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to load quotations.');
      if (!controller.signal.aborted) {
        setRows(payload.quotations.slice(0, 10));
        setDefaultContractText(payload.defaultContractText || '');
        setDefaultContractTexts(payload.defaultContractTexts || {});
        setDefaultContractFormats(payload.defaultContractFormats || {});
        setDefaultContracts(payload.defaultContracts || {});
        setDefaultPaymentInstructions(payload.defaultPaymentInstructions || '');
      }
    }).catch((error) => {
      if (!controller.signal.aborted) setListError(error.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, revision]);

  useEffect(() => {
    if (loading || selected || quotationId || document.contractText !== undefined) return;
    const terms = defaultContractTexts[document.quoteType || 'project'] || ((!document.quoteType || document.quoteType === 'project') ? defaultContractText : '');
    setDocument((current) => current.contractText === undefined ? { ...current, contractText: terms, contractSource: defaultContracts[current.quoteType || 'project']?.source || 'default', contractPdf: defaultContracts[current.quoteType || 'project']?.source === 'pdf' ? defaultContracts[current.quoteType || 'project'].pdf : undefined } : current);
  }, [loading, selected, quotationId, document.contractText, document.quoteType, defaultContractTexts, defaultContractText, defaultContracts]);

  useEffect(() => {
    if (loading || selected || quotationId) return;
    setDocument((current) => current.paymentInstructions === undefined ? { ...current, paymentInstructions: defaultPaymentInstructions } : current);
  }, [loading, selected, quotationId, defaultPaymentInstructions, document.paymentInstructions]);

  useEffect(() => {
    if (!quotationId) return undefined;
    const controller = new AbortController();
    setOpening(true);
    fetch(`${getApiBaseUrl()}/api/admin/quotations/${encodeURIComponent(quotationId)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async (response) => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to open quotation.');
      if (!controller.signal.aborted) {
        if (needsQuotationReview(payload.quotation)) { setReviewId(payload.quotation.id); setActiveTab('list'); }
        else { setSelected(payload.quotation); setDocument(payload.quotation.document); setUpgradeMode(payload.quotation.document.posPurpose === 'upgrade'); setExistingClientMode(false); setDirty(false); }
      }
    }).catch((error) => { if (!controller.signal.aborted) setNotice({ error: true, message: error.message }); })
      .finally(() => { if (!controller.signal.aborted) setOpening(false); });
    return () => controller.abort();
  }, [quotationId, token]);

  useEffect(() => {
    if (!pdfPreview) return undefined;
    const dialog = pdfDialog.current; const focus = window.document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); if (focus?.isConnected) focus.focus(); };
  }, [pdfPreview]);

  function changeContractSource(source) {
    setDocument((current) => ({ ...current, contractSource: source, contractPdf: source === 'pdf' ? current.contractPdf || defaultContracts[current.quoteType || 'project']?.pdf : undefined,
      contractStyle: undefined, contractText: source === 'pdf' ? '' : defaultContractTexts[current.quoteType || 'project'] || ((!current.quoteType || current.quoteType === 'project') ? defaultContractText : current.businessTerms && ['subscription', 'sync_court', 'hybrid'].includes(current.quoteType) ? starterContract(current.quoteType) : '') }));
    setDirty(true); setNotice(null);
  }

  function update(field, value) {
    setDocument((current) => ({ ...current, [field]: value, ...(field === 'contractText' ? { contractStyle: undefined } : {}),
      ...(field === 'items' ? { contractDetails: { ...current.contractDetails,
        ...(value.some(item => item.chargeType === 'hardware') && current.contractDetails?.hardwareTerms === undefined ? { hardwareTerms: defaultHardwareTerms } : {}),
        ...(value.some(item => item.chargeType === 'recurring') && !current.contractDetails?.billingCommencement ? { billingCommencement: defaultBillingCommencement } : {})
      } } : {})
    }));
    setDirty(true);
    setNotice(null);
  }

  function updateItem(index, field, value) {
    update('items', document.items.map((item, i) => {
      if (i !== index) return item;
      const next = { ...item, [field]: value };
      if (field === 'chargeType' && value !== item.chargeType) {
        const defaultLabel = quotationItemDescription({ ...item, description: '' }, document);
        if (item.description === defaultLabel || (item.chargeType === 'setup' && item.description === 'One-time setup fee')) next.description = '';
      }
      return next;
    }));
  }

  function updateMonthlySubscription(changes) {
    try { setDocument(configureMonthlySubscription(document, changes)); setDirty(true); setNotice(null); }
    catch (error) { setNotice({ error: true, message: error.message }); }
  }
  function changeBillingPeriod(billingPeriod) {
    if (billingPeriod === 'yearly' && document.monthlySubscription) {
      const items = document.items.filter(item => item.subscriptionRole !== 'additional').map(({ subscriptionRole, ...item }) => item);
      setDocument({ ...document, billingPeriod, items, monthlySubscription: undefined,
        contractDetails: { ...document.contractDetails, billingCommencement: defaultBillingCommencement } });
      setDirty(true);
      setNotice(null);
      return;
    }
    update('billingPeriod', billingPeriod);
  }
  function changeQuoteType(value) {
    if (value === document.quoteType) return;
    setUpgradeMode(false);
    const draft = newDraft();
    const readyMade = ['pos', 'sync_court'].includes(value);
    const template = defaultContracts[value];
    let items = draft.items;
    if (!['project', 'solutions'].includes(value)) {
      items = [
        { description: value === 'hybrid' ? 'System development / purchase fee' : value === 'subscription' ? 'One-time setup fee' : '',
          chargeType: value === 'hybrid' ? 'one_time' : 'setup', quantity: 1, unitPrice: 0 },
        { description: recurringFeeLabel({ quoteType: value }), chargeType: 'recurring', quantity: 1, unitPrice: 0 }
      ];
    }
    setDocument(value === 'solutions' ? { ...draft, quoteType: value, businessTerms: undefined } : {
      ...draft,
      quoteType: value,
      title: value === 'pos' ? 'Cloud-Based POS System' : value === 'sync_court' ? 'Sync Court Subscription' : '',
      businessTerms: defaultBusinessTerms(value),
      paymentMilestones: value === 'project' ? draft.paymentMilestones : undefined,
      posPurpose: value === 'pos' ? 'new' : undefined,
      contractSource: template?.source || 'default',
      contractPdf: template?.source === 'pdf' ? template.pdf : undefined,
      contractText: defaultContractTexts[value] || (value === 'project' ? defaultContractText : value === 'pos' ? '' : starterContract(value)),
      contractDetails: {
        billingCommencement: value === 'hybrid' ? 'From the agreed maintenance commencement date.' : defaultBillingCommencement,
        paymentTerms: value === 'pos' ? defaultPosPaymentTerms : '',
        ...(value === 'pos' ? { agreementDateRule: 'signing' } : {})
      },
      initialPaymentPercent: value === 'project' ? draft.initialPaymentPercent : readyMade ? 100 : '',
      paymentInstructions: defaultPaymentInstructions,
      items
    });
    setExistingClientMode(false);
    setStep(0);
    setPdfPreview(false);
    setSavedLink(null);
    setRegeneratePrompt(false);
    setDirty(true);
    setNotice(null);
  }
  function clearExistingClientDetails() {
    setDocument(current => ({ ...(current.quoteType === 'pos' ? clearPosSubscription(current) : current), existingClientId: undefined, existingProjectId: undefined, existingProjectTitle: undefined, ...(current.existingProjectId !== undefined && usesCustomSystem ? { systemId: undefined } : {}), clientName: '', clientEmail: '', clientAddress: '', contractDetails: { ...current.contractDetails, authorizedRepresentative: '' } }));
    setDirty(true); setNotice(null);
  }
  function chooseExistingClient(id) {
    const client = savedClients.find(c => c.id === id);
    if (!client) { clearExistingClientDetails(); return; }
    setDocument(current => ({ ...(current.quoteType === 'pos' && client.id !== current.existingClientId ? clearPosSubscription(current) : current), existingClientId: client.id, ...(client.id !== current.existingClientId ? { existingProjectId: undefined, existingProjectTitle: undefined, ...(current.existingProjectId !== undefined && usesCustomSystem ? { systemId: undefined } : {}) } : {}), clientName: client.clientName, clientEmail: client.clientEmail || '', clientAddress: client.clientAddress || '', contractDetails: { ...current.contractDetails, authorizedRepresentative: client.contactPerson || '' } }));
    setDirty(true); setNotice(null);
  }


  const usesCustomSystem = ['subscription', 'hybrid'].includes(document.quoteType);

  function chooseUpgradeProject(id) {
    const project = currentProjectOptions?.projects.find(option => option.id === id);
    setDocument(current => ({
      ...current, existingProjectId: id, existingProjectTitle: project?.title,
      ...(usesCustomSystem ? { systemId: project?.systemId } : {})
    }));
    setDirty(true);
    setNotice(null);
  }
  function selectStep(next, validate = false) {
    const selector = `[data-quotation-step="${step}"] :is(input, select, textarea)`;
    const invalid = validate && next > step && Array.from(formRef.current?.querySelectorAll(selector) || []).find(control => control.willValidate && !control.checkValidity());
    if (invalid) {
      setNotice({ error: true, message: `Complete the required fields in ${quotationSteps[step]}.` });
      invalid.reportValidity(); invalid.focus(); return;
    }
    setStep(next); setNotice(null);
    requestAnimationFrame(() => formRef.current?.querySelector(`[data-quotation-step="${next}"] h3`)?.focus());
  }

  function resetEditor() {
    if (quotationId) window.history.replaceState({}, '', '/admin/quotations');
    setStep(0);
    setSelected(null);
    setUpgradeMode(false);
    setDocument(newDraft());
    setExistingClientMode(false);
    setDirty(false);
    setNotice(null);
    setPdfPreview(false);
    setSavedLink(null);
    setRegeneratePrompt(false);
  }

  function changeWorkspaceTab(tab) {
    if (tab === activeTab || saving || sharing || opening) return;
    if (activeTab === 'create') resetEditor();
    setActiveTab(tab);
  }

  function openQuotation(row) {
    if (!row) { resetEditor(); return true; }
    if (needsQuotationReview(row)) {
      changeWorkspaceTab('list');
      setReviewId(row.id);
      return true;
    }
    if (dirty && !window.confirm('Discard your unsaved quotation changes?')) return false;
    setStep(0);
    setSelected(row);
    setUpgradeMode(row.document.posPurpose === 'upgrade');
    setDocument(row.document);
    setExistingClientMode(false);
    setDirty(false);
    setNotice(null);
    return true;
  }

  async function printQuotation() {
    try {
      await Promise.all(Array.from(window.document.querySelectorAll('.quotation-paper img')).map((image) => image.decode()));
      await window.document.fonts.ready;
      window.print();
    } catch {
      setNotice({ error: true, message: 'The quotation logo could not load. Please refresh the page before printing.' });
    }
  }

  async function changeSharing(revoke = false, quotation = selected, keepFormClear = false) {
    if (!quotation) return;
    setSharing(true);
    setNotice(null);
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/admin/quotations/${quotation.id}/share`, {
        method: revoke ? 'DELETE' : 'POST', headers: { Authorization: `Bearer ${token}` }
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to update client link.');
      if (!keepFormClear) setSelected(payload.quotation);
      if (!revoke) setSavedLink(payload.quotation);
      setRevision((value) => value + 1);
      setNotice({ error: false, message: revoke ? 'Client link revoked.' : 'Client link is ready to copy.' });
    } catch (error) { setNotice({ error: true, message: error.message }); }
    finally { setSharing(false); }
  }

  async function copyShareLink() {
    try {
      await copyText(`${window.location.origin}${selected.sharePath}`);
      setNotice({ error: false, message: 'Client link copied.' });
    } catch { setNotice({ error: true, message: 'Copy the link from the field below.' }); }
  }

  const clientChoices = upgradingSolution ? savedClients.filter(client => client.isActive !== false
    && posLookup.subscriptions.some(subscription => matchesPosClient(subscription, client))) : savedClients;
  const loadingClientChoices = clientsLoading || (upgradingSolution && posLookup.loading);
  const showSavedClient = upgradingSolution || existingClientMode || Boolean(document.existingClientId) || linkedPos;
  const savedClientPicker = showSavedClient && <label className="grid min-w-0 gap-2 text-sm font-bold text-slate-700">
    {subscriptionBased ? 'Select client' : 'Saved client'}
    <select className={fieldClass} required={!document.baseQuotationId} disabled={loadingClientChoices || !typeChosen || contractLocked} value={document.existingClientId || ''} onChange={event => chooseExistingClient(event.target.value)}>
      <option value="">{loadingClientChoices ? 'Loading clients…' : document.baseQuotationId && !document.existingClientId ? document.clientName : upgradingSolution && !clientChoices.length ? 'No clients with an eligible POS subscription' : 'Select a client'}</option>
      {upgradingSolution && document.existingClientId && !clientChoices.some(client => client.id === document.existingClientId) &&
        <option value={document.existingClientId} disabled>{document.clientName}</option>}
      {clientChoices.map(client => <option key={client.id} value={client.id} disabled={client.isActive === false}>
        {client.clientName} · {client.clientEmail || 'No email'}{client.isActive === false ? ' · Inactive' : ''}
      </option>)}
    </select>
  </label>;

  const billingPicker = document.quoteType && document.quoteType !== 'project' && (
    <label className="grid gap-2 text-sm font-bold text-slate-700">
      {document.quoteType === 'hybrid' ? 'Maintenance billing' : 'Subscription billing'}
      <select className={fieldClass} disabled={upgradingSolution || (monthlyPricing && Boolean(additionalSubscription)) || document.quoteType === 'hybrid' || (document.quoteType === 'subscription' && Boolean(document.businessTerms))} value={document.billingPeriod || 'monthly'} onChange={event => changeBillingPeriod(event.target.value)}>
        <option value="monthly">Monthly</option>
        <option value="yearly">Yearly</option>
      </select>
    </label>
  );

  const showProjectPicker = Boolean(projectClientId && showSavedClient);
  const showPosSubscription = document.quoteType === 'pos' && (upgradingSolution || linkedPos) &&
    Boolean(document.existingClientId || linkedPos);
  const showSeparateBilling = Boolean((!subscriptionBased || showSavedClient) && billingPicker && !showPosSubscription);
  const setupPickerCount = Number(showProjectPicker) + Number(usesCustomSystem || (showProjectPicker && isProjectUpgrade));

  async function save(event) {
    event.preventDefault();
    if (!typeChosen) {
      setNotice({ error: true, message: pendingSolution ? 'Choose a subscription solution before saving.' : 'Choose a quotation type before saving.' });
      formRef.current?.querySelector(pendingSolution ? '#subscription-solution' : '#quotation-type')?.focus();
      return;
    }
    if (upgradingSolution && (!hasCurrentSubscription || document.posPurpose !== 'upgrade')) {
      setStep(0);
      setNotice({ error: true, message: 'Select the existing POS subscription to upgrade.' });
      return;
    }
    if (isProjectUpgrade && !document.existingProjectId) {
      setStep(0);
      setNotice({ error: true, message: 'Select the existing project for this upgrade.' });
      return null;
    }
    if (showSavedClient && !document.existingClientId && !document.baseQuotationId) {
      setStep(0); setNotice({ error: true, message: 'Select an existing client before saving.' }); return;
    }
    const invalid = Array.from(formRef.current?.elements || []).find(control => control.willValidate && !control.checkValidity());
    if (invalid) {
      const invalidStep = Number(invalid.closest('[data-quotation-step]')?.dataset.quotationStep ?? 4);
      setStep(invalidStep);
      setNotice({ error: true, message: `Complete the required fields in ${quotationSteps[invalidStep]} before saving.` });
      requestAnimationFrame(() => { invalid.reportValidity(); invalid.focus(); });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      validateDevelopment(document);
      const response = await fetch(`${getApiBaseUrl()}/api/admin/quotations${selected ? `/${selected.id}` : ''}`, {
        method: selected ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ document: { ...document, items: document.items.map(item => ({
          ...item, description: quotationItemDescription(item, document)
        })) } })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || 'Unable to save quotation.');
      const showSavedLink = !selected || payload.quotation.document.quoteType === 'pos';
      if (payload.quotation.document.quoteType === 'pos') {
        setStep(0);
        window.history.replaceState({}, '', '/admin/quotations');
        setSelected(null);
        setPdfPreview(false); setRegeneratePrompt(false);
        setExistingClientMode(false);
        setUpgradeMode(false);
        setDocument({ ...newDraft(), clientFlow: payload.quotation.document.clientFlow });
        if (payload.quotation.clientResponse?.action === 'requote' && !payload.quotation.clientResponse.current && !payload.quotation.sharePath) setRegeneratePrompt({ quotation: payload.quotation, keepFormClear: true });
      } else if (!selected) {
        setStep(0);
        window.history.replaceState({}, '', '/admin/quotations');
        setSelected(null);
        setDocument(newDraft());
        setExistingClientMode(false);
      } else {
        setSelected(payload.quotation);
        setDocument(payload.quotation.document);
        if (payload.quotation.clientResponse?.action === 'requote' && !payload.quotation.clientResponse.current && !payload.quotation.sharePath) setRegeneratePrompt({ quotation: payload.quotation, keepFormClear: false });
      }
      // Both POS delivery modes offer the saved link after create or update.
      if (showSavedLink) setSavedLink(payload.quotation.sharePath ? payload.quotation : null);
      setDirty(false);
      setNotice({ error: false, message: `${payload.quotation.reference} saved successfully.` });
      setRevision((value) => value + 1);
    } catch (error) {
      setNotice({ error: true, message: error.message });
    } finally { setSaving(false); }
  }

  return (
    <div className="quotation-workspace max-w-[90rem]">
      <header className="quotation-controls mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Sales workspace</p>
          <h1 className="mt-3 text-4xl font-bold text-slate-950">{activeTab === 'create' ? 'Create Quotation' : 'Quotation List'}</h1>
          <p className="mt-3 text-sm text-slate-600">{activeTab === 'list' ? 'Create, manage, and track quotations.' : 'Create and send a professional quotation with contract and payment terms.'}</p>
        </div>
        <button className={activeTab === 'list' ? primaryClass : secondaryClass} type="button" disabled={saving || sharing || opening} onClick={() => { if (openQuotation(null)) setActiveTab('create'); }}><span aria-hidden="true">+ </span>New Quotation</button>
      </header>

      <div className="quotation-controls quotation-tabs mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist" aria-label="Quotation workspace" onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
        const next = event.key === 'Home' ? buttons[0] : event.key === 'End' ? buttons[buttons.length - 1] : buttons[(buttons.indexOf(event.target) + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
        next.click(); next.focus();
      }}>
        {['create', 'list'].map((tab) => <button key={tab} aria-label={tab === 'create' ? 'Create Quotation' : 'Quotation List'} id={`quotation-tab-${tab}`} type="button" role="tab" aria-selected={activeTab === tab} aria-controls={`quotation-panel-${tab}`} tabIndex={activeTab === tab ? 0 : -1} disabled={saving || sharing || opening} onClick={() => changeWorkspaceTab(tab)} className={`rounded-lg px-5 py-3 text-sm font-bold transition ${activeTab === tab ? 'admin-brand-surface shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-[#514568]'}`}>{<svg aria-hidden="true" width="20" height="22" viewBox="0 0 24 26" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 2h9l6 6v16H5V2Z" /><path d="M14 2v7h6M9 13h7M9 17h7M9 21h5" /></svg>}{tab === 'create' ? 'Create Quotation' : <>Quotation List <ResponseCountBadge count={responseCounts.unreadCount} /></>}</button>)}
      </div>
      {activeTab === 'create' ? <div role="tabpanel" id="quotation-panel-create" aria-labelledby="quotation-tab-create">
      {opening && <p className="quotation-controls mb-4 text-sm text-slate-500" role="status">Opening quotation...</p>}
      <div className="quotation-controls quotation-wizard-layout">
        <form ref={formRef} noValidate onKeyDown={event => { if (event.key === 'Enter' && event.target.tagName === 'INPUT' && step < 4) { event.preventDefault(); selectStep(step + 1, true); } }} className="quotation-wizard-form min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" onSubmit={save}>
          <fieldset disabled={saving || sharing || opening} className="grid min-w-0 gap-5 disabled:opacity-60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">{selected ? selected.reference : 'New quotation'}</h2>
              <span className="rounded-full bg-[#f4f1f7] px-3 py-1 text-xs font-bold text-[#514568]">{dirty ? 'Unsaved changes' : selected ? 'Saved' : 'Draft'}</span>
            </div>
            <section className="grid gap-4" aria-label="Quotation setup" data-quotation-step="0">
              {!subscriptionBased && <label className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" disabled={!typeChosen || contractLocked} checked={showSavedClient} onChange={event => {
                  setExistingClientMode(event.target.checked);
                  if (!event.target.checked) clearExistingClientDetails();
                }} />
                Existing client
              </label>}
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <label className={`grid min-w-0 gap-2 text-sm font-bold text-slate-700 ${!subscriptionBased && !savedClientPicker ? 'sm:col-span-2' : ''}`}>Quotation type<select id="quotation-type" className={fieldClass} required disabled={loading || contractLocked} value={subscriptionBased ? 'solutions' : typeChosen ? document.quoteType || 'project' : ''} onChange={event => changeQuoteType(event.target.value)}><option value="" disabled>Choose a quotation type</option><option value="project">Custom Development</option><option value="solutions">Subscription-Based Solutions</option><option value="subscription">Custom Subscription Systems</option><option value="hybrid">Hybrid Solutions</option></select></label>
                {subscriptionBased ? <label className="grid gap-2 text-sm font-bold text-slate-700">Subscription solution<select id="subscription-solution" className={fieldClass} required disabled={loading || contractLocked} value={pendingSolution ? '' : document.quoteType} onChange={event => changeQuoteType(event.target.value)}><option value="" disabled>Choose a subscription solution</option><option value="pos">Cloud-Based POS System</option><option value="sync_court">Sync Court - Booking System</option></select></label> : savedClientPicker}
              </div>
              <fieldset disabled={!typeChosen || contractLocked} className="grid min-w-0 gap-4">
              {subscriptionBased && <div className="grid items-start gap-4 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-bold text-slate-700">Quotation purpose
                  <select className={fieldClass} value={upgradingSolution ? 'upgrade' : showSavedClient ? 'existing' : 'new'} onChange={event => {
                    const purpose = event.target.value;
                    setExistingClientMode(purpose === 'existing');
                    setUpgradeMode(purpose === 'upgrade');
                    if (purpose !== 'existing' || upgradingSolution) clearExistingClientDetails();
                  }}>
                    <option value="new">New client</option>
                    <option value="existing">Existing client</option>
                    {document.quoteType === 'pos' && <option value="upgrade">Upgrade Current Solution</option>}
                  </select>
                </label>
                {showSavedClient ? savedClientPicker : !showPosSubscription && billingPicker}
              </div>}
              {showPosSubscription &&
                <PosQuotationPurpose document={document} token={token} required={upgradingSolution} billingPicker={billingPicker}
                  subscriptionLookup={upgradingSolution ? posLookup : undefined} onChange={value => {
                  setDocument(value); setDirty(true); setNotice(null);
                }} />}
              {(showProjectPicker || usesCustomSystem || showSeparateBilling) && <div className="grid items-start gap-4 sm:grid-cols-2">
                {showProjectPicker && <label className={`grid min-w-0 gap-2 text-sm font-bold text-slate-700 ${!isProjectUpgrade && !usesCustomSystem && !showSeparateBilling ? 'sm:col-span-2' : ''}`}>
                  Quotation for
                  <select className={fieldClass} value={isProjectUpgrade ? 'upgrade' : 'new'} onChange={event => chooseUpgradeProject(event.target.value === 'upgrade' ? '' : undefined)}>
                    <option value="new">New project</option>
                    <option value="upgrade">Upgrade to an existing project</option>
                  </select>
                </label>}
                {showProjectPicker && isProjectUpgrade && <div className="grid min-w-0 gap-2">
                  <label className="grid min-w-0 gap-2 text-sm font-bold text-slate-700">
                    {usesCustomSystem ? 'Custom subscription solution' : 'Existing project'}
                    <select className={fieldClass} required value={document.existingProjectId} onChange={event => chooseUpgradeProject(event.target.value)}>
                      <option value="">{!currentProjectOptions ? 'Loading projects…' : currentProjectOptions.projects.length ? 'Select a project' : 'No eligible projects found'}</option>
                      {document.existingProjectId && !currentProjectOptions?.projects.some(project => project.id === document.existingProjectId) &&
                        <option value={document.existingProjectId}>{document.existingProjectTitle}</option>}
                      {currentProjectOptions?.projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
                    </select>
                  </label>
                  {currentProjectOptions?.error && <p role="alert" className="text-sm text-red-700">{currentProjectOptions.error}</p>}
                </div>}
                {usesCustomSystem && !(showProjectPicker && isProjectUpgrade) &&
                  <CustomSubscriptionSystem token={token} value={document.systemId} onChange={value => update('systemId', value)} className="" />}
                {showSeparateBilling && <div className={setupPickerCount !== 1 ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>{billingPicker}</div>}
              </div>}
              {showSavedClient && clientsError && <p role="alert" className="text-sm text-red-700">{clientsError}</p>}
              {upgradingSolution && posLookup.error && !document.existingClientId && <div className="grid justify-items-start gap-2">
                <p role="alert" className="text-sm text-rose-700">{posLookup.error}</p>
                <button type="button" className={secondaryClass} onClick={posLookup.refresh}>Refresh subscriptions</button>
              </div>}
              </fieldset>
            </section>
            <fieldset disabled={!typeChosen || contractLocked} className="grid min-w-0 gap-5 disabled:opacity-60">
            <div className="quotation-step-workspace">
              <nav className="quotation-step-nav" aria-label="Quotation steps"><ol>{quotationSteps.map((label, index) => <li key={label}><button type="button" aria-current={step === index ? 'step' : undefined} onClick={() => selectStep(index)} className={step === index ? 'is-active' : step > index ? 'is-complete' : ''}><span className="quotation-step-number">{index + 1}</span><span>{label}</span></button></li>)}</ol></nav>
              <div className="quotation-step-content">
            <section className="quotation-step" data-quotation-step="0" hidden={step !== 0} aria-labelledby="project-details">
            <h3 id="project-details" tabIndex={-1} className="scroll-mt-6 text-lg font-bold">Project Details</h3>
            {document.quoteType === 'subscription' && <p className="text-sm text-slate-600">This subscription includes a one-time setup fee plus recurring plan charges. Subscription billing starts after the official system go-live date. Enter the setup price once and the subscription price per billing period.</p>}
            <label className="grid gap-2 text-sm font-bold text-slate-700">Project / quotation title
              <input className={fieldClass} value={document.title} required maxLength={180} onChange={(e) => update('title', e.target.value)} placeholder="Website design and development" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-bold text-slate-700">Client / company name
                <input className={fieldClass} required readOnly={linkedPos || Boolean(document.existingClientId)} maxLength={180} value={document.clientName} onChange={(e) => update('clientName', e.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Client email
                <input className={fieldClass} type="email" readOnly={linkedPos || Boolean(document.existingClientId)} maxLength={180} value={document.clientEmail} onChange={(e) => update('clientEmail', e.target.value)} />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-bold text-slate-700">Client address
              <textarea className={fieldClass} rows={2} maxLength={1000} required={document.quoteType === 'pos' && document.clientFlow !== 'quotation_only'} value={document.clientAddress} onChange={(e) => update('clientAddress', e.target.value)} />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="grid gap-2 text-sm font-bold text-slate-700">Issue date
                <input className={fieldClass} type="date" required value={document.issuedOn} onChange={(e) => update('issuedOn', e.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Valid until
                <input className={fieldClass} type="date" required min={document.issuedOn} value={document.validUntil} onChange={(e) => update('validUntil', e.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Currency
                <select className={fieldClass} value={document.currency} onChange={(e) => update('currency', e.target.value)}><option value="PHP">PHP — Philippine Peso</option><option value="USD">USD — US Dollar</option></select>
              </label>
            </div>
            </section>
            <section className="quotation-step" data-quotation-step="1" hidden={step !== 1} aria-labelledby="quotation-scope">
              <h3 id="quotation-scope" tabIndex={-1} className="text-xl font-bold">Scope &amp; Features</h3>
              <p className="text-sm text-slate-500">Define the features and deliverables included in this quotation.</p>
              <DevelopmentEditor scopeOnly document={document} total={totals.total} onChange={changes => { setDocument(current => ({ ...current, ...changes })); setDirty(true); setNotice(null); }} fieldClass={fieldClass} buttonClass={secondaryClass} />
            </section>
            <section className="quotation-step" data-quotation-step="2" hidden={step !== 2} aria-labelledby="pricing-step-title">
              <h3 id="pricing-step-title" tabIndex={-1} className="text-xl font-bold">Pricing &amp; Billing</h3>
            {monthlyPricing && <section className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4" aria-label="Monthly subscription configuration">
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-bold text-slate-700">
                  {hasCurrentSubscription ? 'Current monthly subscription' : 'Monthly subscription'} ({document.currency})
                  <input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required
                    readOnly={document.posPurpose === 'upgrade'} value={monthlyPrice}
                    onChange={event => updateMonthlySubscription({ currentAmount: event.target.value })} />
                </label>
                <div className="grid gap-2">
                  <label className="grid gap-2 text-sm font-bold text-slate-700">
                    Additional monthly subscription ({document.currency})
                    <input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required
                      aria-describedby="additional-monthly-help" value={additionalMonthlyPrice}
                      onChange={event => updateMonthlySubscription({ additionalAmount: event.target.value })} />
                  </label>
                  <p id="additional-monthly-help" className="text-xs text-slate-500">Extra recurring charges for features or services. Enter 0 if there are none.</p>
                </div>
              </div>
              {Number(document.taxRate) > 0 && <p className="text-xs text-slate-500">Enter both amounts before tax.</p>}
              <label className="grid gap-2 text-sm font-bold text-slate-700">
                Additional monthly subscription description (optional)
                <input className={fieldClass} maxLength={180} value={additionalMonthlyDescription} placeholder="e.g. Additional user accounts"
                  onChange={event => updateMonthlySubscription({ additionalDescription: event.target.value })} />
              </label>
              <MonthlySubscriptionSummary document={document} className="rounded-lg border border-slate-200 bg-white p-4 text-sm leading-7 text-slate-700" />
            </section>}
            {subscriptionPricing && !monthlyPricing && document.posPurpose !== 'customization' &&
              <div className="grid gap-4 sm:grid-cols-2">
                {(recurringItems.length ? recurringItems : [{ item: { unitPrice: 0 }, index: -1 }]).map(({ item, index }, position) => {
                  const periodLabel = document.billingPeriod === 'yearly' ? 'Yearly' : 'Monthly';
                  return <label className="grid gap-2 text-sm font-bold text-slate-700" key={index}>
                    {periodLabel} subscription fee{recurringItems.length > 1 ? ` ${position + 1}` : ''} ({document.currency})
                    <input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required
                      value={item.unitPrice} onChange={event => {
                        const unitPrice = event.target.value;
                        if (index >= 0) updateItem(index, 'unitPrice', unitPrice);
                        else update('items', [...document.items, { description: recurringFeeLabel(document), chargeType: 'recurring', quantity: 1, unitPrice }]);
                      }} />
                  </label>;
                })}
              </div>}
              {customDevelopment && <DevelopmentEditor showScope={false} document={document} total={totals.total} onChange={changes => { setDocument(current => ({ ...current, ...changes })); setDirty(true); setNotice(null); }} fieldClass={fieldClass} buttonClass={secondaryClass} />}
            {featureChargeRows.length > 0 && <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm text-slate-700">
                <caption className="border-b border-slate-200 bg-white px-4 py-3 text-left font-bold text-slate-900">One-time feature charges</caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-semibold">Charge</th>
                    <th scope="col" className="px-4 py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {featureChargeRows.map(feature => <tr key={feature.id}>
                    <th scope="row" className="break-words px-4 py-3 font-medium">{feature.status === 'optional' ? `Agreed add-on: ${feature.title}` : feature.category}</th>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{money(feature.amount)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
            {!customDevelopment && !subscriptionPricing && <div id="quotation-pricing" className="grid scroll-mt-6 gap-3">
              {document.items.map((item, index) => (
                <div className="grid min-w-0 gap-3 rounded-lg border border-slate-200 bg-slate-50/50 p-4" key={index}>
                  <label className="grid gap-2 text-sm font-bold text-slate-700">Item {index + 1} charge type<select className={fieldClass} disabled={Boolean(document.monthlySubscription && item.subscriptionRole)} value={item.chargeType || 'one_time'} onChange={(event) => updateItem(index, 'chargeType', event.target.value)}><option value="one_time">One-time charge</option>{(!isDevelopment(document) || item.chargeType === 'milestone') && <option value="milestone" disabled={isDevelopment(document)}>Milestone payment</option>}<option value="setup">Setup fee</option><option value="addon">Additional feature — one-time</option><option value="hardware">Hardware — one-time</option>{document.quoteType && document.quoteType !== 'project' && document.posPurpose !== 'customization' && <option value="recurring" disabled={Boolean(document.monthlySubscription)}>{recurringFeeLabel(document)} — {document.billingPeriod || 'monthly'}</option>}</select></label>
                  <div className="grid gap-3">
                    {(item.scope || []).map((group, groupIndex) => (
                      <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3" key={groupIndex}>
                        <label className="grid gap-2 text-sm font-bold text-slate-700">Item {index + 1} scope {groupIndex + 1} heading
                          <input className={fieldClass} maxLength={300} required value={group.title} onChange={(e) => updateItem(index, 'scope', item.scope.map((entry, i) => i === groupIndex ? { ...entry, title: e.target.value } : entry))} placeholder="Customer Website Pages" />
                        </label>
                        <label className="grid gap-2 text-sm font-bold text-slate-700">Item {index + 1} scope {groupIndex + 1} details
                          <textarea className={fieldClass} maxLength={5000} rows={3} value={group.details} onChange={(e) => updateItem(index, 'scope', item.scope.map((entry, i) => i === groupIndex ? { ...entry, details: e.target.value } : entry))} placeholder="Home page, About us, Contact us, Shop, Shopping Cart..." />
                        </label>
                        <button className="justify-self-start text-xs font-bold text-rose-700" type="button" onClick={() => updateItem(index, 'scope', item.scope.filter((_, i) => i !== groupIndex))}>Remove scope {groupIndex + 1}</button>
                      </div>
                    ))}
                    <button className={`${secondaryClass} justify-self-start`} type="button" disabled={(item.scope || []).length >= 30} onClick={() => updateItem(index, 'scope', [...(item.scope || []), { title: '', details: '' }])}>+ Add Scope Section</button>
                  </div>
                  <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                    <label className="grid gap-2 text-sm font-bold text-slate-700">Quantity
                      <input className={fieldClass} type="number" min="0.001" max="100000" step="0.001" required readOnly={Boolean(document.monthlySubscription && item.subscriptionRole)} value={item.quantity} onChange={(e) => updateItem(index, 'quantity', e.target.value)} />
                    </label>
                    <label className="grid gap-2 text-sm font-bold text-slate-700">Unit price
                      <input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required readOnly={Boolean(document.monthlySubscription && item.subscriptionRole)} value={item.unitPrice} onChange={(e) => updateItem(index, 'unitPrice', e.target.value)} />
                    </label>
                    <p className="py-3 text-sm font-bold text-slate-800">{money(totals.amounts[index])}{item.chargeType === 'recurring' ? document.billingPeriod === 'yearly' ? ' / year' : ' / month' : ''}</p>
                    <button className="py-3 text-sm font-bold text-rose-700 disabled:opacity-40" type="button" disabled={document.items.length === 1 || Boolean(document.monthlySubscription && item.subscriptionRole)} onClick={() => update('items', document.items.filter((_, i) => i !== index))} aria-label={`Remove item ${index + 1}`}>Remove</button>
                  </div>
                </div>
              ))}
              <button className={`${secondaryClass} justify-self-start`} type="button" disabled={document.items.length >= 100} onClick={() => update('items', [...document.items, { description: '', quantity: 1, unitPrice: 0 }])}>+ Add Item</button>
              {document.quoteType && document.quoteType !== 'project' && <div className="flex flex-wrap gap-2">{[['setup', '+ Add Setup Fee'], ['addon', '+ Add Feature'], ['hardware', '+ Add Hardware'], ['recurring', document.quoteType === 'hybrid' ? '+ Add Monthly Maintenance' : '+ Add Subscription']].filter(([type]) => document.posPurpose !== 'customization' || type !== 'recurring').map(([chargeType, label]) => <button key={chargeType} className={secondaryClass} type="button" disabled={document.items.length >= 100} onClick={() => update('items', [...document.items, { description: '', quantity: 1, unitPrice: 0, chargeType }])}>{label}</button>)}</div>}
            </div>}
            {document.items.some(item => item.chargeType === 'hardware') && <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label className="grid gap-2 text-sm font-bold text-slate-700">Hardware procurement and payment terms<textarea className={fieldClass} rows={6} maxLength={2000} value={document.contractDetails?.hardwareTerms || ''} onChange={event => update('contractDetails', { ...document.contractDetails, hardwareTerms: event.target.value })} /></label>
              <p className="mt-2 text-xs text-slate-500">Review these terms before sharing. They appear in the quotation and contract; uploaded PDF contracts include them alongside the PDF and on the signed acceptance page.</p>
              <button type="button" className={`${secondaryClass} mt-2`} onClick={() => update('contractDetails', { ...document.contractDetails, hardwareTerms: defaultHardwareTerms })}>Use standard hardware terms</button>
            </div>}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-bold text-slate-700">{totals.hasRecurring ? 'One-time discount' : 'Discount'} ({document.currency})
                <input className={fieldClass} type="number" min="0" max={totals.subtotal} step="0.01" required value={document.discount} onChange={(e) => update('discount', e.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Tax rate (%)
                <input className={fieldClass} type="number" min="0" max="100" step="0.01" required value={document.taxRate} onChange={(e) => update('taxRate', e.target.value)} />
              </label>
            </div>
            <p className="text-xs text-slate-500">Tax is calculated after the discount. The default tax rate is 0%.{totals.hasRecurring ? ' Discounts apply to one-time charges only. Recurring fees are shown separately for each billing period.' : ''}</p>
            <label className="grid gap-2 text-sm font-bold text-slate-700">Project timeline
              <input className={fieldClass} required pattern={String.raw`.*\S.*`} maxLength={180} value={document.timeline || ''} onChange={(e) => update('timeline', e.target.value)} placeholder="10–12 weeks" />
            </label>
            </section>
            <section className="quotation-step" data-quotation-step="3" hidden={step !== 3} aria-labelledby="terms-step-title">
              <h3 id="terms-step-title" tabIndex={-1} className="text-xl font-bold">Terms &amp; Contract</h3>
            <label className="grid gap-2 text-sm font-bold text-slate-700">Notes / payment terms
              <textarea className={fieldClass} rows={4} maxLength={10000} value={document.notes} onChange={(e) => update('notes', e.target.value)} placeholder="Scope, delivery schedule, payment terms, and exclusions" />
            </label>
            <section id="quotation-contract" className="grid scroll-mt-6 gap-3 rounded-lg border border-slate-200 p-4" aria-label="Business model terms">
              <h3 className="text-lg font-bold">Ownership, Support &amp; Contract Terms</h3>
              {!document.businessTerms ? <><p className="text-sm text-slate-600">This saved quotation retains its existing agreement. Add business model terms only when revising the agreement for this client.</p><button type="button" className={secondaryClass} onClick={() => update('businessTerms', defaultBusinessTerms(document.quoteType || 'project'))}>Add business model terms</button></> : <>
                <p className="text-sm text-slate-600">Ownership, payment structure and recurring billing rules follow the selected business model automatically. They appear in the quotation preview and contract, including uploaded PDF appendices. Support and warranty details can be adjusted for this client.</p>
                {Object.entries(termLabels).map(([key, label]) => <label key={key} className="grid gap-2 text-sm font-bold text-slate-700">{label}<textarea className={fieldClass} rows={3} required readOnly={automaticTermKeys.includes(key)} maxLength={2000} value={document.businessTerms[key]} onChange={event => update('businessTerms', { ...document.businessTerms, [key]: event.target.value })} /></label>)}
                <button type="button" className={`${secondaryClass} justify-self-start`} onClick={() => update('businessTerms', defaultBusinessTerms(document.quoteType || 'project'))}>Restore model terms</button>
              </>}
              {totals.hasRecurring && <label className="grid gap-2 text-sm font-bold text-slate-700">Billing commencement<textarea className={fieldClass} rows={2} required maxLength={500} readOnly={Boolean(document.monthlySubscription)} value={document.contractDetails?.billingCommencement || ''} onChange={event => update('contractDetails', { ...document.contractDetails, billingCommencement: event.target.value })} /></label>}
              <label className="grid gap-2 text-sm font-bold text-slate-700">Payment terms<textarea className={fieldClass} rows={3} maxLength={2000} value={document.contractDetails?.paymentTerms || ''} onChange={event => update('contractDetails', { ...document.contractDetails, paymentTerms: event.target.value })} placeholder="Enter the agreed payment due dates and conditions" /></label>
            </section>
            <section className="grid gap-3 rounded-lg border border-slate-200 p-4" aria-label="Client response flow">
              <h3 className="text-lg font-bold">Client response options</h3>
              <label className="grid gap-2 text-sm font-bold text-slate-700">After the client accepts
                <select className={fieldClass} value={document.clientFlow || 'full'} onChange={(event) => update('clientFlow', event.target.value)}>
                  <option value="full">Offer contract signing and payment</option>
                  <option value="quotation_only">Quotation only — send contract and payment details later</option>
                </select>
              </label>
              <p className="text-sm text-slate-600">{document.clientFlow === 'quotation_only' ? 'Clients can accept, request a requote, or decide later. After acceptance, the page and confirmation email explain that the contract, payment details, and terms will follow in another email. Send that follow-up separately when ready.' : 'Clients can accept, request a requote, or decide later. After accepting, they can sign the contract now or later, then view the payment instructions.'}</p>
            </section>
            {document.clientFlow !== 'quotation_only' && <>
            <section className="grid gap-3 rounded-lg border border-slate-200 p-4" aria-label="Payment configuration">
              <h3 className="text-lg font-bold">Payment after signing</h3>
              <p className="text-sm text-slate-600">Set these details before sharing. Clients see this payment step after signing the contract.</p>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Initial payment (%)<input className={fieldClass} type="number" min="0" max="100" step="0.01" readOnly={isDevelopment(document)} value={document.initialPaymentPercent ?? ''} onChange={(event) => update('initialPaymentPercent', event.target.value)} placeholder="Follow the signed payment terms" />{isDevelopment(document) && <span className="text-xs font-normal text-slate-500">Set by the upfront milestone above.</span>}</label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Bank / payment instructions<textarea className={fieldClass} rows={4} maxLength={5000} value={document.paymentInstructions || ''} onChange={(event) => update('paymentInstructions', event.target.value)} placeholder="Bank or wallet name, account name, account number, and how to submit proof of payment" /></label>
              <p className="text-xs text-slate-500">Leave instructions blank to direct the client to billing@zerooneitinc.com. The initial amount uses one-time charges only. Match the percentage to the contract’s payment terms.</p>
            </section>
            <section className="grid gap-3 rounded-lg border border-slate-200 p-4" aria-label="Contract configuration">
              <h3 className="text-lg font-bold">Client agreement &amp; e-signature</h3>
              <p className="text-sm text-slate-600">Choosing a quotation type automatically loads its saved contract from Contracts. You can adjust the terms for this client. Saving keeps this version with the quotation.</p>
              <label className="grid gap-2 text-sm font-bold text-slate-700">Contract source<select className={fieldClass} value={document.contractSource || 'default'} onChange={(event) => changeContractSource(event.target.value)}><option value="default">Default Contract</option><option value="pdf" disabled={!document.contractPdf && !defaultContracts[document.quoteType || 'project']?.pdf}>Uploaded PDF</option></select></label>
              {document.contractSource === 'pdf' && document.contractPdf ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="break-words font-bold">{document.contractPdf.fileName}</p><p className="mt-1 text-sm text-slate-500">{document.contractPdf.pageCount} pages · This PDF version will be kept with the quotation.</p><button type="button" className={`${secondaryClass} mt-3`} disabled={needsSavedContractPdf && (!selected || dirty)} onClick={() => setPdfPreview(true)}>Preview PDF Contract</button>{needsSavedContractPdf && (!selected || dirty) && <p className="mt-2 text-xs text-slate-500">Save the quotation to preview the PDF with its client details and agreed terms.</p>}<a className="ml-3 text-sm font-bold text-[#514568] underline" href="/admin/contracts" target="_blank" rel="noreferrer">Manage contracts</a></div> : <>
              {document.contractText && document.contractText === defaultContractTexts[document.quoteType || 'project'] && <p className="text-sm font-bold text-emerald-800">Saved {document.quoteType === 'sync_court' ? 'Sync Court subscription' : document.quoteType === 'subscription' ? 'subscription' : document.quoteType === 'pos' ? 'POS' : 'one-time payment'} contract loaded.</p>}
              <label className="grid gap-2 text-sm font-bold text-slate-700">Contract terms (optional override)
                <textarea className={fieldClass} rows={6} maxLength={30000} required={Boolean(document.quoteType && document.quoteType !== 'project' && !defaultContractTexts[document.quoteType] && !document.contractText?.trim())} value={document.contractText || ''} onChange={(e) => update('contractText', e.target.value)} placeholder="Leave blank to use the matching template, or enter this client's agreement" />
              </label>
              <a className="text-sm font-bold text-[#514568] underline" href="/admin/contracts" target="_blank" rel="noreferrer">Manage contract templates</a>
              <button className={`${secondaryClass} justify-self-start`} type="button" onClick={() => setRevision((value) => value + 1)}>Refresh contract templates</button>
              {defaultContractTexts[document.quoteType || 'project'] && <button className={`${secondaryClass} justify-self-start`} type="button" onClick={() => update('contractText', defaultContractTexts[document.quoteType || 'project'])}>Use current contract template</button>}
              <details className="text-sm"><summary className="cursor-pointer font-bold text-[#514568]">Preview agreement terms</summary><div className="mt-3 max-h-80 overflow-y-auto leading-6"><ContractRichText format={document.contractStyle || (document.contractText === defaultContractTexts[document.quoteType || 'project'] ? defaultContractFormats[document.quoteType || 'project'] : undefined)} text={developmentContractText(document.contractText?.trim() || selected?.contractText || defaultContractTexts[document.quoteType || 'project'] || ((!document.quoteType || document.quoteType === 'project') ? defaultContractText : 'Create terms in Contracts or enter them above before saving.'), { ...document, total: totals.total })} /></div></details></>}

              {document.quoteType === 'pos' && <label className="grid gap-2 text-sm font-bold text-slate-700">Agreement effective date rule<select className={fieldClass} value={document.contractDetails?.agreementDateRule || 'fixed'} onChange={event => update('contractDetails', { ...document.contractDetails, agreementDateRule: event.target.value, agreementDate: event.target.value === 'signing' ? '' : document.contractDetails?.agreementDate || document.issuedOn })}><option value="signing">Effective upon electronic signing</option><option value="fixed">Use an agreed calendar date</option></select><span className="text-xs font-normal text-slate-500">The client reviews this condition before accepting. When signing is the agreed trigger, the actual date is recorded from the client's signing timestamp.</span></label>}
              <details className="text-sm"><summary className="cursor-pointer font-bold text-[#514568]">Contract &amp; payment agreement details</summary><p className="mt-3 text-xs text-slate-500">Complete the agreed details for this client. Blank fields stay blank in the PDF; example prices and payment conditions are not filled automatically.</p><div className="mt-4 grid gap-4 sm:grid-cols-2">{[
                ['agreementDate', 'Agreement date'], ['authorizedRepresentative', 'Client authorized representative'], ['clientPosition', 'Client representative position'], ['providerRepresentative', 'Zero One authorized representative'], ['providerPosition', 'Zero One representative position'], ['branches', 'Branches / terminals'], ['effectiveDate', document.quoteType === 'hybrid' ? 'Maintenance effective date' : 'Subscription effective date'], ['minimumPeriod', document.quoteType === 'hybrid' ? 'Minimum maintenance period' : 'Minimum subscription period'], ['billingCommencement', document.quoteType === 'hybrid' ? 'Maintenance payment commencement' : 'Subscription payment commencement'], ['initialBillingTerms', 'Initial billing arrangements'], ['paymentTerms', 'Payment due date / terms'], ['gracePeriod', 'Payment grace period'], ['terminationTerms', 'Early termination fee / formula']
              ].filter(([key]) => !(key === 'agreementDate' && document.quoteType === 'pos' && document.contractDetails?.agreementDateRule === 'signing')).map(([key, label]) => <label key={key} className="grid gap-2 font-bold text-slate-700">{label}<textarea className={fieldClass} rows={key === 'paymentTerms' || key === 'terminationTerms' ? 3 : 2} readOnly={key === 'billingCommencement' && Boolean(document.monthlySubscription)} maxLength={key === 'paymentTerms' || key === 'terminationTerms' ? 2000 : 500} value={document.contractDetails?.[key] || (key === 'agreementDate' && document.quoteType === 'pos' ? document.issuedOn : '')} onChange={(event) => update('contractDetails', { ...document.contractDetails, [key]: event.target.value })} /></label>)}</div></details>
            </section>
            </>}
            </section>
            <section className="quotation-step" data-quotation-step="4" hidden={step !== 4} aria-labelledby="review-step-title">
              <h3 id="review-step-title" tabIndex={-1} className="text-xl font-bold">Review &amp; Generate</h3>
              <p className="text-sm text-slate-500">Review the totals and quotation preview, then save, generate a client link or download a PDF.</p>
            <div id="quotation-review" className="scroll-mt-6 rounded-lg bg-slate-50 p-4 text-sm">
              <div className="flex justify-between gap-3"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
              <div className="mt-2 flex justify-between gap-3"><span>Discount</span><span>−{money(Number(document.discount) || 0)}</span></div>
              <div className="mt-2 flex justify-between gap-3"><span>Tax ({document.taxRate || 0}%)</span><span>{money(totals.tax)}</span></div>
              <div className="mt-4 flex justify-between gap-3 border-t border-slate-200 pt-4 text-lg font-bold"><span>{totals.hasRecurring ? 'One-time charges' : 'Total'}</span><output aria-label="Quotation total">{money(totals.total)}</output></div>
              {totals.hasRecurring && <><div className="mt-3 flex justify-between gap-3 text-lg font-bold"><span>{recurringFeeLabel(document)}</span><output aria-label="Recurring total">{money(totals.recurringTotal)} / {document.billingPeriod === 'yearly' ? 'year' : 'month'}</output></div><p className="mt-2 text-xs text-slate-500">One-time and recurring charges are separate. Recurring subtotal: {money(totals.recurringSubtotal)}; tax: {money(totals.recurringTax)}.</p>{document.contractDetails?.billingCommencement && <p className="mt-2 text-sm font-bold text-[#514568]">{recurringFeeLabel(document)} billing starts: {document.contractDetails.billingCommencement}</p>}</>}
            </div>
            </section>
            </div>
            </div>
            <div className="quotation-step-footer"><button type="button" className={secondaryClass} disabled={step === 0} onClick={() => selectStep(step - 1)}>← Back</button><span aria-live="polite">Step {step + 1} of {quotationSteps.length}</span>{step < 4 ? <button type="button" className={primaryClass} onClick={() => selectStep(step + 1, true)}>Next: {quotationSteps[step + 1]} →</button> : <span />}</div>
            </fieldset>
            <div className="quotation-review-actions grid gap-5" data-quotation-step="4" hidden={step !== 4}>
            <div className="flex flex-wrap gap-3">
              <button className={primaryClass} type="submit" disabled={!typeChosen || contractLocked}>{saving ? 'Saving...' : selected ? 'Save Changes' : 'Save Quotation'}</button>
              <button className={secondaryClass} type="button" disabled={!selected || dirty} onClick={printQuotation}>Print / Save PDF</button>
              <button className={secondaryClass} type="button" disabled={!selected || dirty || document.clientFlow === 'quotation_only'} onClick={async () => { try { await printContract({ ...selected.document, contractText: selected.contractText }, selected.reference, selected.clientResponse?.current ? selected.clientResponse.signature : null, { adminToken: token, quotationId: selected.id }); } catch (error) { setNotice({ error: true, message: error.message }); } }}>Contract / Save PDF</button>
            </div>
            {(!selected || dirty) && <p className="text-xs text-slate-500">Save the quotation before printing to include its reference number.</p>}
            {selected?.clientResponse && <section className="rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Client response">
              <h3 className="text-lg font-bold">{selected.clientResponse.action === 'accept' ? 'Accepted by client' : 'Requote requested'}</h3>
              {!selected.clientResponse.current && <p className="mt-2 text-sm font-bold text-amber-800">This response applies to an earlier version. The updated quotation needs a new response.</p>}
              <p className="mt-2 text-sm text-slate-700">{selected.clientResponse.name} · {selected.clientResponse.email}</p>
              <p className="mt-1 text-xs text-slate-500">{new Date(selected.clientResponse.respondedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Manila)</p>
              {selected.clientResponse.note && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{selected.clientResponse.note}</p>}
              {selected.clientResponse.action === 'accept' && <p className="mt-3 text-sm font-bold">{selected.clientResponse.signedAt ? 'Contract signed' : selected.clientResponse.signaturePending ? 'Contract pending signature' : 'Quotation only — send the contract, payment details, and terms separately.'}</p>}
              <SignedAgreement signature={selected.clientResponse.signature} document={selected.clientResponse.current ? selected.document : undefined} reference={selected.reference} token={token} quotationId={selected.id} />
            </section>}
            {selected && <QuotationPaymentProofs token={token} document={selected.document} quotationId={selected.id} updatedAt={selected.updatedAt} />}
            {selected && <QuotationHistory token={token} quotationId={selected.id} updatedAt={selected.updatedAt} reference={selected.reference} />}
            <section className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Client sharing">
              <h3 className="text-lg font-bold">Client link</h3>
              <p className="text-sm text-slate-600">Clients can view and print without signing in. Access ends after {document.validUntil || 'the validity date'} at 11:59 PM Manila time. Save validity changes to update the link expiry.</p>
              {selected?.clientResponse?.action === 'requote' && !selected.sharePath && <p className="text-sm font-bold text-amber-800">{selected.clientResponse.current ? 'The previous link is inactive following the requote request. Edit and save the quotation before generating a new client link.' : 'The revised quotation needs a new client link. Generate it below and share it with the client.'}</p>}
              {selected?.sharePath ? <>
                <label className="grid gap-2 text-sm font-bold text-slate-700">Shareable quotation link
                  <input className={fieldClass} readOnly value={`${window.location.origin}${selected.sharePath}`} onFocus={(event) => event.target.select()} />
                </label>
                <div className="flex flex-wrap gap-3">
                  <button className={secondaryClass} type="button" onClick={copyShareLink} disabled={dirty}>Copy Link</button>
                  <a className={secondaryClass} href={selected.sharePath} target="_blank" rel="noreferrer">View Client Page</a>
                  <button className="text-sm font-bold text-rose-700" type="button" onClick={() => changeSharing(true)}>Revoke Link</button>
                </div>
                {selected.expiresAt && Date.now() >= Date.parse(selected.expiresAt) && <p className="text-sm text-amber-800">This link has expired. Change and save the validity date to extend access.</p>}
              </> : <button className={`${secondaryClass} justify-self-start`} type="button" disabled={!selected || dirty || sharing || (selected.clientResponse?.action === 'requote' && selected.clientResponse.current)} onClick={() => changeSharing()}>{sharing ? 'Generating...' : 'Generate Client Link'}</button>}
              {(!selected || dirty) && <p className="text-xs text-slate-500">Save the quotation before creating or copying its client link.</p>}
              {window.location.hostname === 'localhost' && <p className="text-xs text-slate-500">Local preview: clients outside this computer can use links once the website and API are hosted online.</p>}
            </section>
            </div>
          </fieldset>
          {notice && <p className={`mt-4 rounded-lg p-3 text-sm ${notice.error ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`} role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
        </form>

        <aside className="quotation-wizard-sidebar min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Saved quotations">
          <section className="mb-6 grid gap-3 rounded-xl border border-[#ded7e8] bg-[#f4f1f7] p-4" aria-label="Quotation summary">
            <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">Quotation Summary</h2><span className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-[#70518f]">{dirty ? 'Unsaved' : selected ? 'Saved' : 'Draft'}</span></div>
            <dl className="quotation-model-facts"><div><dt>Type</dt><dd>{document.quoteType === 'hybrid' ? 'Hybrid Solutions' : document.quoteType === 'subscription' ? 'Custom Subscription Systems' : (!document.quoteType || document.quoteType === 'project') ? 'Custom Development' : 'Subscription-Based'}</dd></div>{['subscription', 'pos', 'sync_court'].includes(document.quoteType) && <div><dt>Solution</dt><dd>{modelLabels[document.quoteType]}</dd></div>}<div><dt>Ownership</dt><dd>{['project', 'hybrid'].includes(document.quoteType || 'project') ? 'Client' : 'ZeroOne (Software)'}</dd></div><div><dt>Billing</dt><dd>{totals.hasRecurring ? document.billingPeriod === 'yearly' ? 'Yearly' : 'Monthly' : 'One-time'}</dd></div></dl>
            <p className="text-sm font-bold text-[#514568]">{modelLabels[document.quoteType || 'project']}</p>
            <dl className="grid gap-3 text-sm"><div><dt className="text-slate-500">One-time charges</dt><dd className="font-bold">{money(totals.total)}</dd></div>{totals.hasRecurring && <div><dt className="text-slate-500">{recurringFeeLabel(document)}</dt><dd className="font-bold">{money(totals.recurringTotal)} / {document.billingPeriod === 'yearly' ? 'year' : 'month'}</dd></div>}</dl>
            {totals.hasRecurring && <p className="text-xs leading-5">Billing: {document.contractDetails?.billingCommencement}</p>}
            {document.contractDetails?.paymentTerms && <p className="text-xs leading-5">Payment terms: {document.contractDetails.paymentTerms}</p>}
            {document.businessTerms && <p className="border-t border-[#ded7e8] pt-3 text-xs leading-5">{document.businessTerms.support}</p>}
          </section>
          <section className="quotation-how-it-works" aria-label="How this works"><h2>How this works</h2><ul>{[document.businessTerms?.ownership, document.businessTerms?.paymentStructure, document.businessTerms?.support, document.businessTerms?.recurringTerms].filter(Boolean).map(text => <li key={text}><span aria-hidden="true">✓</span>{text}</li>)}</ul></section>
          <section className="quotation-next-steps"><h2>Next Steps</h2>{quotationSteps.slice(1).map((label, index) => <button key={label} type="button" disabled={!typeChosen} onClick={() => selectStep(index + 1)}><span>{index + 1}</span>{label}</button>)}</section>
          <details className="quotation-recent"><summary>Recent saved quotations</summary>
          <h2 className="text-lg font-bold">Saved quotations</h2>
          <p className="mt-1 text-xs text-slate-500">Your 10 most recent quotations.</p>
          {loading ? <p className="mt-4 text-sm text-slate-500" role="status">Loading quotations...</p> : listError ? <div className="mt-4 text-sm text-rose-700" role="alert">{listError}<button className="mt-2 block underline" type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : !rows.length ? <p className="mt-4 text-sm text-slate-500">No quotations yet. Create your first quotation using the form.</p> : <div className="mt-4 grid gap-3">{rows.map((row) => (
            <button type="button" key={row.id} disabled={saving || sharing || opening} onClick={() => openQuotation(row)} className={`min-w-0 rounded-lg border p-3 text-left ${selected?.id === row.id ? 'border-[#b9adc7] bg-[#f4f1f7]' : 'border-slate-200 hover:bg-slate-50'}`}>
              <span className="block text-xs font-bold text-[#514568]">{row.reference}</span>
              <span className="mt-1 block break-words text-sm font-bold">{row.document.title}</span>
              <span className="mt-1 block break-words text-xs text-slate-500">{row.document.clientName}</span>
              <span className="mt-2 block text-sm font-bold">{new Intl.NumberFormat('en-PH', { style: 'currency', currency: row.document.currency }).format(row.document.total)}</span>
              {row.document.hasRecurring && <span className="mt-1 block text-xs text-slate-500">+ {new Intl.NumberFormat('en-PH', { style: 'currency', currency: row.document.currency }).format(row.document.recurringTotal)} / {row.document.billingPeriod === 'yearly' ? 'year' : 'month'}</span>}
            </button>
          ))}</div>}
          <button className="mt-5 inline-block text-sm font-bold text-[#514568] underline underline-offset-4" type="button" disabled={saving || sharing || opening} onClick={() => changeWorkspaceTab('list')}>View all quotations →</button>
          </details>
        </aside>
      </div>

      <div className="quotation-preview-step" hidden={step !== 4}><QuotationDocument document={document} reference={selected?.reference} /></div>
      </div> : <div className="quotation-controls" role="tabpanel" id="quotation-panel-list" aria-labelledby="quotation-tab-list"><QuotationListPanel token={token} responseCounts={responseCounts} embedded onDeleted={(row) => {
        setRevision((value) => value + 1);
        if (selected?.id === row.id) { setSelected(null); setDocument(newDraft()); setExistingClientMode(false); setDirty(false); }
      }} /></div>}
      <ConfirmModal isOpen={Boolean(regeneratePrompt)} title="Generate a new client link?" message="The revised quotation is saved. The previous link is inactive. Generate a new link to share the updated quotation with the client." confirmLabel="Generate New Link" cancelLabel="Later" onCancel={() => setRegeneratePrompt(false)} onConfirm={() => { const { quotation, keepFormClear } = regeneratePrompt; setRegeneratePrompt(false); changeSharing(false, quotation, keepFormClear); }} />
      {reviewId && <QuotationReviewDialog quotationId={reviewId} token={token} onClose={() => { setReviewId(null); if (quotationId) window.history.replaceState({}, '', '/admin/quotations'); }} onTransferred={() => { setRevision(value => value + 1); setNotice({ message: 'Client approved and transferred to Client Records.' }); }} />}
      {savedLink?.sharePath && <QuotationLinkDialog quotation={savedLink} onClose={() => setSavedLink(null)} />}
      {pdfPreview && document.contractPdf && <dialog ref={pdfDialog} aria-label="Quotation PDF contract preview" className="fixed inset-0 m-auto w-[94vw] max-w-5xl rounded-xl border border-slate-200 bg-white p-4 shadow-2xl backdrop:bg-slate-950/60" onCancel={(event) => { event.preventDefault(); setPdfPreview(false); }}><div className="mb-3 flex items-center justify-between gap-3"><h2 className="truncate font-bold">{document.contractPdf.fileName}</h2><button type="button" className={secondaryClass} onClick={() => setPdfPreview(false)}>Close Preview</button></div><PdfContractView token={token} url={needsSavedContractPdf && selected ? `${getApiBaseUrl()}/api/admin/contracts/quotations/${selected.id}/pdf` : `${getApiBaseUrl()}/api/admin/contracts/files/${document.contractPdf.id}`} className="h-[75dvh] w-full rounded border border-slate-200" /></dialog>}
    </div>
  );
}
