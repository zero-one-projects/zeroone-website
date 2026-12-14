import { useCallback } from 'react';
import { ActivityFeed, HistorySection } from '../components/ActivityFeed';

export default function ProjectDeletionHistory({ request, revision }) {
  const loadPage = useCallback(async (page, signal) => {
    const response = await request(`/projects/deletion-history?page=${page}`, null, null, signal);
    const result = await response.json();
    if (!Array.isArray(result.entries)) throw new Error('Unable to load project deletion history.');
    return result;
  }, [request]);

  return <HistorySection title="Project deletion history" defaultOpen>
    {open => <ActivityFeed active={open} revision={revision} loadPage={loadPage}
      activityLabel="Deleted projects" emptyText="No project deletions recorded." />}
  </HistorySection>;
}
