import ClientBillingSchedule from './ClientBillingSchedule';

function ProjectBilling({ project, schedule, showSchedules, clientId, request, onScheduleSaved }) {
  const { milestones = [], upgradeQuotations = [], monthlyPeriods = [], billingStatements = [] } = project;
  const billedStages = new Set(billingStatements.map(statement => statement.stageKey));
  const charges = [
    ...milestones,
    ...upgradeQuotations,
    ...monthlyPeriods.map(period => ({ ...period, stageKey: 'monthly:' + period.period }))
  ];
  const hasUnbilledCharges = charges.some(charge => !charge.billed && !billedStages.has(charge.stageKey) && Number(charge.amount) > 0);
  const status = !billingStatements.length ? 'Not yet billed' : hasUnbilledCharges ? 'Partially billed' : 'Billed';
  const statusColor = !billingStatements.length ? 'bg-slate-100 text-slate-700'
    : hasUnbilledCharges ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800';
  return (
    <tr className="border-t border-slate-200 align-top">
      <th scope="row" className="w-1/2 px-4 py-4 font-semibold">{project.title}</th>
      <td className="px-4 py-4">
        <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${statusColor}`}>{status}</span>
      </td>
      {showSchedules && <td className="px-4 py-4">
        {schedule ? <ClientBillingSchedule schedule={schedule} clientId={clientId} request={request} onSaved={onScheduleSaved} showLabel={false} />
          : <span className="text-slate-500">—</span>}
      </td>}
    </tr>
  );
}

export default function ClientProjectBillingList({ projects = [], schedules = [], clientId, request, onScheduleSaved }) {
  const eligibleProjects = projects.filter(project => project.projectBillingEligible);
  const schedulesByProject = new Map(schedules.map(schedule => [schedule.projectId, schedule]));
  const showSchedules = eligibleProjects.some(project => schedulesByProject.has(project.id));
  return <section aria-label="Project billing" className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="text-lg font-bold">Project billing</h3>
    {eligibleProjects.length ? <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table aria-label="Projects and billing status" className={`w-full text-left text-sm ${showSchedules ? 'min-w-[36rem]' : ''}`}>
        <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-3">Project</th>
            <th scope="col" className="px-4 py-3">Billing status</th>
            {showSchedules && <th scope="col" className="px-4 py-3">Automatic monthly billing</th>}
          </tr>
        </thead>
        <tbody>
          {eligibleProjects.map(project => <ProjectBilling key={project.id} project={project} showSchedules={showSchedules}
            schedule={schedulesByProject.get(project.id)} clientId={clientId}
            request={request} onScheduleSaved={onScheduleSaved} />)}
        </tbody>
      </table>
    </div> : <p className="text-sm text-slate-600">No projects with fully paid setup or development charges and ZeroOne billing enabled.</p>}
  </section>;
}
