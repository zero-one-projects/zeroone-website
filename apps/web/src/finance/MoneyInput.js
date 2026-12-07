import { useState } from 'react';

function formatAmount(value) {
  if (value === '' || value == null) return '';
  const [whole, fraction = ''] = String(value).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction.padEnd(2, '0')}`;
}

export default function MoneyInput({ value = '', onChange, required = true, readOnly = false }) {
  const [editing, setEditing] = useState(false);
  return <input type="text" inputMode="decimal" autoComplete="off" required={required} readOnly={readOnly} placeholder="0.00"
    value={editing ? value : formatAmount(value)}
    onFocus={() => setEditing(true)}
    onChange={event => {
      let amount = event.target.value.replaceAll(',', '').trim();
      if (!/^\d*(?:\.\d{0,2})?$/.test(amount)) return;
      if (amount.startsWith('.')) amount = '0' + amount;
      amount = amount.replace(/^0+(?=\d)/, '');
      onChange(amount);
    }}
    onBlur={() => {
      setEditing(false);
      if (value !== '' && value != null) {
        const [whole, fraction = ''] = String(value).split('.');
        onChange(`${whole}.${fraction.padEnd(2, '0')}`);
      }
    }} />;
}
