import { useEffect, useRef, useState } from 'react';
import SimpleFinanceWorkspace from '../finance/SimpleFinanceWorkspace';

export default function ClientProjectPayments({ projects = [], token, clientId, canManage, onChanged }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef(null), changed = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    const element = dialog.current, focus = document.activeElement, previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = 'hidden';
    return () => { element.close(); document.body.style.overflow = previousOverflow; if (focus?.isConnected) focus.focus(); };
  }, [open]);
  if (!projects.length || !canManage) return null;
  function close() {
    setOpen(false);
    if (changed.current) { changed.current = false; onChanged?.(); }
  }
  return <>
    <div><button type="button" className="admin-brand-surface rounded-lg px-4 py-2 text-sm font-bold" onClick={() => setOpen(true)}>Manage Project Payments &amp; Billing</button></div>
    {open && <dialog ref={dialog} aria-label="Manage Project Payments & Billing" onCancel={event => { event.preventDefault(); close(); }} className="m-auto max-h-[92vh] w-[96vw] max-w-[1440px] overflow-y-auto rounded-xl bg-white p-4 shadow-xl backdrop:bg-black/40 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-4"><h2 className="text-lg font-bold">Manage Project Payments &amp; Billing</h2><button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold" onClick={close}>Close</button></div>
      <SimpleFinanceWorkspace token={token} section="projects" clientId={clientId} initialProjectId={projects.length === 1 ? projects[0].id : null} embedded onChanged={() => { changed.current = true; }} />
    </dialog>}
  </>;
}
