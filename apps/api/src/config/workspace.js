const fs = require('node:fs');
const path = require('node:path');
const modeFile = path.resolve(__dirname, '../../workspace.local.json');
let active;
function resolveWorkspace(database, saved = {}) {
  const requested = process.env.WORKSPACE_MODE || saved.mode || 'live';
  if (!['live', 'practice'].includes(requested)) throw new Error('Invalid workspace mode.');
  if (requested === 'practice' && (!saved.liveDatabase || !saved.practiceDatabase)) throw new Error('Initialize the separate practice workspace first.');
  // Explicit test/maintenance schemas must never be redirected by local UI state.
  const matches = database === saved.liveDatabase || database === saved.practiceDatabase;
  if (requested !== 'practice' || !matches) return { mode: 'live', database };
  if (!saved.practiceDatabase || saved.practiceDatabase === saved.liveDatabase) throw new Error('Practice workspace must use a separate database.');
  return { mode: 'practice', database: saved.practiceDatabase };
}
function current() {
  if (active) return active;
  const saved = fs.existsSync(modeFile) ? JSON.parse(fs.readFileSync(modeFile, 'utf8')) : {};
  active = resolveWorkspace(process.env.DB_NAME || 'zeroone', saved);
  return active;
}
module.exports = { current, resolveWorkspace, modeFile };
