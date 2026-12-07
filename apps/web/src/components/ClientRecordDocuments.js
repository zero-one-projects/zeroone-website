import { useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { money } from '../finance/WorkflowFields';

const actionClass = 'whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#514568] hover:bg-slate-50 disabled:opacity-40';

export default function ClientRecordDocuments({ projects = [], documents = [], token, onViewAgreement, solutionLabel }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const active = projects.filter(project => project.activeProjectPayment && project.confirmedAgreement);
  const files = new Map(documents.map(file => [file.id, file]));

  async function download(file) {
    setBusy(file.id); setError('');
    try {
      const response = await fetch(getApiBaseUrl() + file.downloadPath, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('Unable to download the client document.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = file.fileName;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(null); }
  }
  return <section aria-label="Active projects" className="grid min-w-0 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="text-lg font-bold">Active projects</h3>
    {active.length ? <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table aria-label="Active projects with confirmed payments and agreements" className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600"><tr>
          <th scope="col" className="px-4 py-3">Project</th>
          <th scope="col" className="px-4 py-3">Solution type</th>
          <th scope="col" className="px-4 py-3">Payment completed</th>
          <th scope="col" className="px-4 py-3 text-right">Amount paid</th>
          <th scope="col" className="px-4 py-3">Agreement</th>
          <th scope="col" className="px-4 py-3 text-right">Actions</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-200 border-t border-slate-200">
          {active.map(project => {
            const agreement = project.confirmedAgreement;
            const file = files.get(agreement.fileId);
            return <tr key={project.id}>
              <th scope="row" className="px-4 py-3 font-semibold">{project.title}</th>
              <td className="px-4 py-3">{solutionLabel(project.group)}</td>
              <td className="px-4 py-3">{project.activeProjectPayment.name}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(project.activeProjectPayment.amount, project.currency)}</td>
              <td className="break-words px-4 py-3">
                {agreement.reference || file?.fileName}
                <p className="text-xs text-slate-600">{agreement.method === 'online' ? 'Contract signed' : agreement.signedOn ? 'Signed in person' : 'Recorded in person'}</p>
              </td>
              <td className="px-4 py-3 text-right">
                {agreement.quotationId ? <button type="button" className={actionClass} onClick={() => onViewAgreement(agreement.quotationId)}>View Agreement</button>
                  : file && <button type="button" className={actionClass} disabled={Boolean(busy)} onClick={() => download(file)}>
                    {busy === file.id ? 'Downloading…' : 'Download PDF'}
                  </button>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>
    </div> : <p className="text-sm text-slate-600">No active projects with a confirmed agreement and a fully paid setup fee or upfront milestone.</p>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
  </section>;
}
