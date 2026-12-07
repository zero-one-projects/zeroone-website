import { useId, useState } from 'react';

export default function SearchableProjectSelect({ projects, value, onChange }) {
 const id = useId();
 const [open, setOpen] = useState(false), [query, setQuery] = useState(null), [active, setActive] = useState(0);
 const options = [{ id: '', label: 'All projects' }, ...projects.map(project => ({ id: project.id, label: `${project.clientName} — ${project.title}` }))];
 const selected = options.find(option => option.id === value);
 const matches = options.filter(option => option.label.toLowerCase().includes((query || '').trim().toLowerCase()));
 function choose(option) { onChange(option.id); setOpen(false); setQuery(null); setActive(0); }
 return <div className="finance-project-select"><input role="combobox" aria-label="Project" aria-autocomplete="list" aria-expanded={open} aria-controls={id} aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined} autoComplete="off" placeholder="Search client or project…" value={query ?? selected?.label ?? ''} onFocus={event => { event.target.select(); setOpen(true); setActive(0); }} onClick={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setOpen(true); setActive(0); }} onBlur={() => { setOpen(false); setQuery(null); }} onKeyDown={event => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive(index => Math.max(0, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))); }
  if (event.key === 'Enter' && open) { event.preventDefault(); if (matches[active]) choose(matches[active]); }
  if (event.key === 'Escape') { event.preventDefault(); setOpen(false); setQuery(null); }
 }} />{open && <div className="finance-project-options" id={id} role="listbox" aria-label="Projects">{matches.map((option, index) => <div key={option.id} id={`${id}-${index}`} role="option" aria-selected={value === option.id} className={index === active ? 'is-active' : ''} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(option)}>{option.label}</div>)}{!matches.length && <p role="status">No matching projects.</p>}</div>}</div>;
}
