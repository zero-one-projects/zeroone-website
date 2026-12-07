const projectsPath = /^\/admin\/(?:finance\/)?projects\/?$/;
let sendConfirmation;

export function openProjectBilling(projectId, stageKey, filters) {
  const url = new URL(window.location.href);
  const fromProjects = projectsPath.test(url.pathname);
  if (fromProjects) {
    url.searchParams.set('project', projectId);
    const projectBillingReturn = { projectId, stageKey, filters, scrollY: window.scrollY };
    window.history.replaceState({ ...window.history.state, projectBillingReturn }, '', url);
  }

  const query = new URLSearchParams({ project: projectId, stage: stageKey });
  if (stageKey.startsWith('monthly:')) query.set('period', stageKey.slice(8));
  window.history.pushState(fromProjects ? { projectBillingProjectId: projectId } : {}, '', `/admin/billing?${query}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function projectBillingReturn() {
  if (!projectsPath.test(window.location.pathname)) return null;
  const saved = window.history.state?.projectBillingReturn;
  return saved?.projectId === new URLSearchParams(window.location.search).get('project') ? saved : null;
}

export function returnFromProjectBilling(message) {
  const projectId = window.history.state?.projectBillingProjectId;
  if (!projectId || !/^\/admin\/billing\/?$/.test(window.location.pathname)) return false;
  sendConfirmation = message ? { projectId, message } : undefined;
  window.history.back();
  return true;
}

export function consumeProjectBillingReturn() {
  const saved = projectBillingReturn();
  if (!saved) return null;
  const state = { ...window.history.state };
  delete state.projectBillingReturn;
  window.history.replaceState(state, '');
  const message = sendConfirmation?.projectId === saved.projectId ? sendConfirmation.message : undefined;
  sendConfirmation = undefined;
  return { ...saved, message };
}
