const assert = require('node:assert/strict');
module.exports = async ({ D, actors, api }) => {
  const workspace = require('../config/workspace');
  const previous = workspace.current;
  const previousFetch = global.fetch;
  await D.run('CREATE TABLE IF NOT EXISTS practice_outbox (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,message JSON NOT NULL,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))');
  try {
    workspace.current = () => ({ mode: 'practice', database: D.sequelize.config.database });
    global.fetch = async () => { throw new Error('External network is prohibited during practice email capture'); };
    await require('../utils/quotation-verification-mail').sendGraphMail({ subject: 'Practice code', toRecipients: [{ emailAddress: { address: 'sample@example.test' } }], body: { contentType: 'Text', content: 'Sample verification code: 123456' } });
    global.fetch = previousFetch;
    const inbox = await api(actors.alriza, '/api/admin/practice/emails');
    assert.equal(inbox.status, 200);
    const { emails } = await inbox.json();
    assert.equal(emails[0].message.body.content, 'Sample verification code: 123456');
    assert.equal((await api(actors.paul, '/api/admin/practice/emails')).status, 403);
    workspace.current = () => ({ mode: 'live', database: D.sequelize.config.database });
    assert.equal((await api(actors.alriza, '/api/admin/practice/emails')).status, 404);
    console.log('Practice workspace checks passed: sample email capture without external calls, authenticated private inbox and live-mode isolation.');
  } finally {
    workspace.current = previous;
    global.fetch = previousFetch;
  }
};
