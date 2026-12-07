export default function UserPayoutCells({ recipient, shares, editing, busy, field, changeType, changeShare }) {
  const { name, key } = recipient;
  const isShareholder = Object.hasOwn(shares, key);
  return <>
    <td className="px-3 py-4">{editing && key !== 'reserve'
      ? <select className={`${field} min-w-[7.5rem]`} aria-label={`User type for ${name}`} disabled={busy}
        value={isShareholder ? 'shareholder' : 'employee'} onChange={event => changeType(key, event.target.value)}>
        <option value="employee">Employee</option>
        <option value="shareholder">Shareholder</option>
      </select>
      : isShareholder ? 'Shareholder' : 'Employee'}</td>
    <td className="px-3 py-4 whitespace-nowrap">{isShareholder
      ? editing
        ? <input className={field} aria-label={`Payout percentage for ${name}`} disabled={busy}
          type="number" min="0" max="100" step="0.01" required value={shares[key]}
          onChange={event => changeShare(key, event.target.value)} />
        : `${shares[key]}%`
      : '—'}</td>
  </>;
}
