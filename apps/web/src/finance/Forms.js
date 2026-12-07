import { createContext, useContext, useEffect, useState } from 'react';
import { defaultPayoutShares } from '../utils/payoutShares.mjs';
import { filterFinanceRecords } from '../utils/financeRecordFilters.mjs';
import Pagination from '../components/Pagination';
import MoneyInput from './MoneyInput';
export const FinanceTableFilters = createContext({search:'',status:''});
const uuid = () => window.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.random() * 16 | 0;
  return (c === 'x' ? r : (r & 3) + 8).toString(16);
});
export function today() {
  return new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Manila'
  });
}
function FieldGate({ active, locked, wide, startRow, children }) {
  if (!active) return children;
  return <fieldset disabled={locked} style={startRow ? { gridColumnStart: 1 } : undefined} className={`${wide ? 'finance-wide ' : ''}min-w-0 ${locked ? 'opacity-50' : ''}`}>{children}</fieldset>;
}
export function RecordForm({
  title,
  fields,
  sections,
  initial = {},
  submit,
  onSubmit,
  children,
  formId,
  externalSubmit = false,
  unlockField = null
}) {
  const [values, setValues] = useState(() => ({
      requestKey: uuid(),
      currency: 'PHP',
      date: today(),
      expenseDate: today(),
      ...initial
    })),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const change = (name, value) => setValues(v => ({
    ...v,
    [name]: value
  }));
  const renderField = f => {
    const Container = f.group ? 'div' : 'label';
    return <FieldGate key={f.name} active={Boolean(unlockField)} startRow={f.startRow} locked={Boolean(unlockField && f.name !== unlockField && !values[unlockField])} wide={['textarea', 'receipt', 'shares', 'mappings', 'lines', 'multiple', 'custom'].includes(f.type)}><Container role={f.group ? "group" : undefined} aria-label={f.group ? f.label : undefined} className={f.group ? "payout-field-group finance-wide" : !unlockField && ['textarea', 'receipt', 'shares', 'mappings', 'lines', 'multiple', 'custom'].includes(f.type) ? 'finance-wide' : ''}>{f.label}{f.render ? f.render(values, change) : f.type === 'money' ? <MoneyInput value={values[f.name] ?? ''} onChange={value => change(f.name, value)} required={f.required !== false} readOnly={f.readOnly} /> : f.type === 'select' ? <select required={f.required !== false} value={values[f.name] ?? ''} onChange={e => change(f.name, e.target.value)}><option value="">Select…</option>{(f.options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : f.type === 'checkbox' ? <input type="checkbox" checked={Boolean(values[f.name])} onChange={e => change(f.name, e.target.checked)} /> : f.type === 'textarea' ? <textarea rows={3} maxLength={2000} required={f.required !== false} value={values[f.name] || ''} onChange={e => change(f.name, e.target.value)} /> : f.type === 'receipt' ? <><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={async e => {
              const file = e.target.files[0];
              if (!file) return;
              setBusy(true);
              setError('');
              try {
                const result = await f.upload(file);
                change(f.name, result.id);
                change('receiptName', result.name);
              } catch (error) {
                setError(error.message);
              } finally {
                setBusy(false);
              }
            }} /><small>{values.receiptName || 'PDF, JPG or PNG · maximum 10 MB'}</small></> : f.type === 'shares' ? <div className="finance-percentages">{[['paul', 'Paul'], ['khalid', 'Khalid'], ['alriza', 'Alriza'], ['reserve', 'Company reserve']].map(([key, label]) => <label key={key}>{label} (%)<input aria-label={`${title} ${label} percentage`} type="number" min="0" max="100" step="0.01" required value={values[f.name]?.[key] ?? defaultPayoutShares[key]} onChange={e => change(f.name, {
                ...defaultPayoutShares,
                ...values[f.name],
                [key]: e.target.value
              })} /></label>)}</div> : f.type === 'multiple' ? <div className="finance-checkboxes">{f.options.map(o => <label key={o.value}><input type="checkbox" checked={(values[f.name] || []).map(String).includes(String(o.value))} onChange={e => change(f.name, e.target.checked ? [...(values[f.name] || []), o.value] : (values[f.name] || []).filter(v => String(v) !== String(o.value)))} />{o.label}</label>)}</div> : f.type === 'mappings' ? <div className="finance-form-grid">{f.keys.map(([key, label]) => <label key={key}>{label}<select value={values[f.name]?.[key] || ''} onChange={e => {
                const mapping = {
                  ...values[f.name]
                };
                if (e.target.value) mapping[key] = e.target.value;else delete mapping[key];
                change(f.name, mapping);
              }}><option value="">Not configured</option>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>)}</div> : f.type === 'lines' ? <div className="finance-journal-lines">{(values.lines || [{
              account_code: '',
              debit: '',
              credit: ''
            }, {
              account_code: '',
              debit: '',
              credit: ''
            }]).map((line, index) => <div key={index}><select aria-label={`Line ${index + 1} account`} required value={line.account_code} onChange={e => {
                const lines = [...(values.lines || [{
                  account_code: '',
                  debit: '',
                  credit: ''
                }, {
                  account_code: '',
                  debit: '',
                  credit: ''
                }])];
                lines[index] = {
                  ...line,
                  account_code: e.target.value
                };
                change('lines', lines);
              }}><option value="">Account</option>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>{['debit', 'credit'].map(side => <input key={side} aria-label={`Line ${index + 1} ${side}`} placeholder={side} type="number" min="0" step="0.01" value={line[side]} onChange={e => {
                const lines = [...(values.lines || [{
                  account_code: '',
                  debit: '',
                  credit: ''
                }, {
                  account_code: '',
                  debit: '',
                  credit: ''
                }])];
                lines[index] = {
                  ...line,
                  [side]: e.target.value || '0'
                };
                change('lines', lines);
              }} />)}</div>)}<button type="button" className="finance-secondary" onClick={() => change('lines', [...(values.lines || [{
              account_code: '',
              debit: '',
              credit: ''
            }, {
              account_code: '',
              debit: '',
              credit: ''
            }]), {
              account_code: '',
              debit: '',
              credit: ''
            }])}>Add journal line</button></div> : <input readOnly={f.readOnly} type={f.type || 'text'} min={f.type === 'number' ? '0' : undefined} step={f.type === 'number' ? '0.01' : undefined} maxLength={180} required={f.required !== false} value={values[f.name] ?? f.default ?? ''} onChange={e => change(f.name, e.target.value)} />}</Container></FieldGate>;
  };

  const saveButton = !externalSubmit && <button className="admin-brand-surface finance-primary" type="submit" disabled={Boolean(unlockField && !values[unlockField])}>{busy ? 'Saving…' : submit || 'Save record'}</button>;
  const message = error && <p role="alert" className="finance-error">{error}</p>;

  return <form id={formId} className="finance-form finance-card" onSubmit={async event => {
    event.preventDefault();
    if(busy || (unlockField && !values[unlockField]))return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(values);
      setValues(v => ({
        ...v,
        requestKey: uuid()
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }}>{title && <h2>{title}</h2>}<fieldset disabled={busy}>{(sections || [{ fields }]).map(section => {
      const visibleFields = section.fields.filter(field => !field.when || field.when(values));
      if (!visibleFields.length) return null;
      const grid = <div key={section.title || "fields"} className={section.columns === 3 ? 'finance-form-grid finance-form-grid-three' : 'finance-form-grid'}>
        {visibleFields.map(renderField)}
      </div>;
      if (!section.title) return grid;
      return <section key={section.title} className="finance-form-section">
        <h3>{section.title}</h3>
        {grid}
      </section>;
    })}{sections ? <>{message}<div className="finance-actions finance-form-footer">{children}{saveButton}</div></> : <>{children}{message}{saveButton}</>}</fieldset></form>;
}
export function Table({
  title,
  rows,
  columns,
  actions,
  emptyMessage = 'No records yet.'
}) {
  const {search,status} = useContext(FinanceTableFilters);
  rows = filterFinanceRecords(rows,search,status);
  const [page, setPage] = useState(1),
    safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / 10)));
  useEffect(() => {setPage(1);},[search,status]);
  return <section className="finance-card finance-table-card">
    <h2>{title}</h2>
    <div className="finance-table-scroll"><table><thead><tr>{columns.map(c => <th key={c.key}>{c.label}</th>)}{actions && <th>Actions</th>}</tr></thead><tbody>{rows.slice((safePage - 1) * 10, safePage * 10).map((row, index) => <tr key={row.id || index}>{columns.map(c => <td key={c.key}>{c.render ? c.render(row) : String(row[c.key] ?? '—')}</td>)}{actions && <td><div className="finance-row-actions">{actions(row)}</div></td>}</tr>)}</tbody></table></div>{!rows.length && <p className="finance-empty">{search || status ? 'No matching records. Change your search or status filter.' : emptyMessage}</p>}{rows.length > 10 && <Pagination currentPage={safePage} onPageChange={setPage} pageSize={10} totalItems={rows.length} itemLabel="records" />}</section>;
}
export function Status({
  value
}) {
  return <span className={`finance-status finance-status-${value}`}>{String(value || 'pending').replaceAll('_', ' ')}</span>;
}
