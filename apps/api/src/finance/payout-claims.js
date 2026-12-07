const D = require('./db');

const sourceKeys = allocation => (D.json(allocation.sources) || []).map(source => source.key);

function activeStageAllocations(allocations) {
  const approved = allocations.filter(allocation => allocation.status === 'approved');
  const claimed = new Set(approved.flatMap(sourceKeys));
  const active = new Set(approved.map(allocation => allocation.id));
  const pending = allocations.filter(allocation => allocation.status === 'for_review')
    .sort((a, b) => a.version - b.version || a.id.localeCompare(b.id));
  for (const allocation of pending) {
    const keys = sourceKeys(allocation);
    if (keys.some(key => claimed.has(key))) continue;
    active.add(allocation.id);
    for (const key of keys) claimed.add(key);
  }
  return allocations.filter(allocation => active.has(allocation.id));
}

async function projectStageAllocations(projectId, tx) {
  return D.rows(`SELECT d.id,d.version,d.status,s.sources FROM finance_distributions d
    JOIN finance_distribution_stages s ON s.distribution_id=d.id
    WHERE d.project_id=:projectId AND d.status IN ('approved','for_review')`, { projectId }, tx);
}

module.exports = { activeStageAllocations, projectStageAllocations, sourceKeys };
