import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityFeed, HistorySection } from '../components/ActivityFeed';

export default function ProjectEditHistory({ projectId, request, token, revision, refreshRevision }) {
  const path = `/projects/${projectId}`;
  const [open, setOpen] = useState(true);
  const heading = useRef(null);
  const lastRevision = useRef(revision);
  const loadPage = useCallback(async (page, signal) => {
    const response = await request(`${path}/history?page=${page}`, null, null, signal);
    const result = await response.json();
    if (!Array.isArray(result.entries)) throw new Error('Unable to load project edit history.');
    return result;
  }, [path, request]);
  useEffect(() => {
    if (lastRevision.current === revision) return;
    lastRevision.current = revision;
    setOpen(true);
    heading.current?.focus();
  }, [revision]);

  return <HistorySection title="Project edit history" headingRef={heading} open={open} onToggle={setOpen}>
    <ActivityFeed active={open} revision={refreshRevision ?? revision} loadPage={loadPage} saveNote={note => request(`${path}/notes`, { note })}
      activityLabel="Project activity" emptyText="No project activity yet."
      token={token} visibilityText="Visible to staff with project Finance access." />
  </HistorySection>;
}
