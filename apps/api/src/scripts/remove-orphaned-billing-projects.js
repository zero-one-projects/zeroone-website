const { sequelize } = require('../config/database');
const { removePreviouslyOrphanedProjects } = require('../utils/billing-project-deletion');

async function main() {
  if (process.env.NODE_ENV !== 'production' || process.env.WORKSPACE_MODE !== 'live') {
    throw new Error('Run this cleanup during live production deployment.');
  }
  const removed = await removePreviouslyOrphanedProjects();
  console.log(`Removed ${removed} orphaned projects traced to deleted billing statements.`);
}

main().catch(error => {
  console.error('Billing project cleanup stopped:', error.original?.code || error.message);
  process.exitCode = 1;
}).finally(() => sequelize.close());
