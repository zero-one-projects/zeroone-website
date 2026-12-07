import { useEffect, useRef } from 'react';
import ClientInPersonContract from './ClientInPersonContract';

export default function ClientContractUploadDialog({ client, token, onClose, onSaved }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current, focus = document.activeElement;
    element.showModal();
    return () => { element.close(); if (focus?.isConnected) focus.focus(); };
  }, []);
  return <dialog ref={dialog} aria-label={`Upload contract for ${client.clientName}`} onCancel={event => { event.preventDefault(); onClose(); }} className="m-auto w-[min(94vw,42rem)] rounded-xl bg-white p-5 shadow-xl backdrop:bg-black/40">
    <div className="mb-4 flex items-center justify-between gap-4"><h2 className="text-lg font-bold">{client.clientName}</h2><button type="button" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold" onClick={onClose}>Close</button></div>
    <ClientInPersonContract client={client} token={token} onSaved={onSaved} />
  </dialog>;
}
