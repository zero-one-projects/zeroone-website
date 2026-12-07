const express = require('express'),
  crypto = require('crypto'),
  multer = require('multer');
const {
  requireAuth
} = require('../middleware/auth');
const P = require('./policy'),
  D = require('./db'),
  S = require('./service'),
  V = require('./views');
const {
  id,
  fail,
  rows,
  one,
  run,
  sequelize,
  audit,
  text,
  date
} = D;
const router = express.Router(),
  ownerRouter = express.Router(),
  setupRouter = express.Router();
const wrap = fn => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.name === 'SequelizeUniqueConstraintError' || e.original?.code === 'ER_DUP_ENTRY') return res.status(409).json({
      message: 'This source, reference or request has already been recorded.'
    });
    next(e);
  }
};
router.use(requireAuth, P.finance);
ownerRouter.use(requireAuth, P.workspace);
ownerRouter.use((req,res,next)=>{ if(req.financeActor.owner_key==='khalid' && req.method!=='GET' && /^\/(expenses|receipts)(\/|$)/.test(req.path))return res.status(403).json({message:'Reimbursement tracking is view-only for your account.'});next(); });
for (const r of [router, ownerRouter]) r.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.get('/', wrap(async (req, res) => res.json(await V.finance(req.financeActor, req.query))));
router.use('/workspace', require('./workflow-routes'));
ownerRouter.get('/', wrap(async (req, res) => res.json(await V.workspace(req.financeActor))));
ownerRouter.patch('/profile', wrap(async (req, res) => {
  const name = text(req.body.name, 'display name', 120);
  await sequelize.transaction(async tx => {
    await run('UPDATE users SET name=:name WHERE id=:id', {
      id: req.financeActor.id,
      name
    }, tx);
    await audit(req.financeActor, 'profile.update', 'user', req.financeActor.id, {
      name: req.financeActor.name
    }, {
      name
    }, 'Personal display-name update', tx);
  });
  res.json({
    message: 'Profile saved.'
  });
}));
ownerRouter.post('/expenses/:id/submit', wrap(async (req, res) => res.json(await S.submitExpense(req.financeActor, req.params.id))));
ownerRouter.post('/expenses', wrap(async (req, res) => res.status(201).json(await S.expense(req.financeActor, req.body))));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1
  }
});
ownerRouter.post('/receipts', upload.single('file'), wrap(async (req, res) => {
  const file = req.file;
  if (!file) fail('Choose a PDF, JPG or PNG receipt.');
  const bytes = file.buffer;
  const mime = bytes.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : null;
  if (!mime || mime !== file.mimetype) fail('Choose a valid PDF, JPG or PNG receipt.');
  const record = {
    id: id(),
    owner_id: req.financeActor.id,
    name: file.originalname.replace(/[\x00-\x1f/\\]/g, '_').slice(-180),
    mime,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    data: bytes
  };
  await sequelize.transaction(async tx => {
    await S.insert('finance_files', record, tx);
    await audit(req.financeActor, 'receipt.upload', 'receipt', record.id, null, {
      name: record.name,
      mime,
      sha256: record.sha256,
      size: bytes.length
    }, 'Private financial evidence uploaded', tx);
  });
  res.status(201).json({
    id: record.id,
    name: record.name
  });
}));
ownerRouter.get('/receipts/:id', wrap(async (req, res) => {
  const file = await one('SELECT * FROM finance_files WHERE id=:id', {
    id: req.params.id
  });
  if (!file || req.financeActor.owner_key !== 'alriza' && file.owner_id !== req.financeActor.id) fail('Receipt not found.', 404);
  if (crypto.createHash('sha256').update(file.data).digest('hex') !== file.sha256) fail('Receipt integrity check failed.', 409);
  res.set({
    'Content-Type': file.mime,
    'Content-Disposition': `attachment; filename="${file.name.replace(/["\r\n]/g, '_')}"`,
    'X-Content-Type-Options': 'nosniff'
  }).send(file.data);
}));
ownerRouter.get('/notifications', wrap(async (req, res) => {
  const own = await rows('SELECT * FROM workspace_notifications WHERE user_id=:user ORDER BY created_at DESC LIMIT 50', {
    user: req.financeActor.id
  });
  const notifications = own.map(n => ({
    id: 'w:' + n.id,
    workspace: true,
    heading: n.title,
    note: n.body,
    title: n.title,
    reference: 'My Workspace',
    href: n.target,
    isRead: Boolean(n.read_at),
    respondedAt: n.created_at
  }));
  const count = await one('SELECT COUNT(*) total FROM workspace_notifications WHERE user_id=:user AND read_at IS NULL', {
    user: req.financeActor.id
  });
  let unreadCount = Number(count.total);
  if (req.financeActor.owner_key !== 'khalid') {
    const activity = await require('../utils/quotation-activity').quotationActivity(req.financeActor.id);
    notifications.push(...activity.notifications.map(n => ({
      ...n,
      id: 'q:' + n.id
    })));
    unreadCount += activity.unreadCount;
  }
  notifications.sort((a, b) => new Date(b.respondedAt) - new Date(a.respondedAt));
  res.json({
    notifications: notifications.slice(0, 50),
    unreadCount
  });
}));
ownerRouter.post('/notifications/read-all', wrap(async (req, res) => {
  await run('UPDATE workspace_notifications SET read_at=NOW(3) WHERE user_id=:user AND read_at IS NULL', {
    user: req.financeActor.id
  });
  if (req.financeActor.owner_key !== 'khalid') await require('../utils/quotation-activity').markQuotationActivityRead(req.financeActor.id);
  res.json({
    message: 'Notifications read.'
  });
}));
ownerRouter.post('/notifications/:id/read', wrap(async (req, res) => {
  const key = req.params.id;
  if (key.startsWith('q:')) {
    if (req.financeActor.owner_key === 'khalid') fail('Quotation activity is unavailable.', 403);
    await require('../utils/quotation-activity').markQuotationActivityRead(req.financeActor.id, key.slice(2));
  } else await run('UPDATE workspace_notifications SET read_at=COALESCE(read_at,NOW(3)) WHERE id=:id AND user_id=:user', {
    id: key.replace(/^w:/, ''),
    user: req.financeActor.id
  });
  res.json({
    message: 'Notification read.'
  });
}));
const actions = {
  '/projects': (a, b) => S.createProject(a, b),
  '/projects/:id/update': (a, b, p) => S.updateProject(a, p.id, b),
  '/expenses': (a, b) => S.expense(a, b),
  '/expenses/:id/submit': (a, b, p) => S.submitExpense(a, p.id),
  '/chart/:id/update': (a, b, p) => S.updateChart(a, p.id, b),
  '/expenses/:id/review': (a, b, p) => S.reviewExpense(a, p.id, b),
  '/expenses/:id/deductible': (a, b, p) => S.selectDeductible(a, p.id, b),
  '/projects/:id/calculate': (a, b, p) => S.calculate(a, p.id, b),
  '/distributions/:id/approve': (a, b, p) => S.approveDistribution(a, p.id, b),
  '/accounts': (a, b) => S.account(a, b),
  '/movements': (a, b) => S.cashMovement(a, b),
  '/collections/import': (a, b) => S.importCollection(a, b),
  '/invoice-payments': (a, b) => S.invoicePayment(a, b),
  '/revenue': (a, b) => S.recognizeRevenue(a, b),
  '/payments': (a, b) => S.pay(a, b),
  '/reserve': (a, b) => S.reserve(a, b),
  '/settings': (a, b) => S.saveSettings(a, b),
  '/chart': (a, b) => S.chartAccount(a, b),
  '/sources/post': (a, b) => S.postSource(a, b),
  '/journals': (a, b) => sequelize.transaction(tx => S.journal(a, b, tx)),
  '/journals/:id/post': (a, b, p) => sequelize.transaction(tx => S.postJournal(a, p.id, tx)),
  '/journals/:id/reverse': (a, b, p) => S.reverseJournal(a, p.id, b),
  '/periods': (a, b) => S.period(a, b),
  '/reconciliations': (a, b) => S.reconcile(a, b)
};
for (const [path, action] of Object.entries(actions)) router.post(path, wrap(async (req, res) => {
  const result = await action(req.financeActor, req.body, req.params);
  res.status(201).json({
    ...result,
    message: 'Recorded successfully.'
  });
}));
router.get('/audits', wrap(async (req, res) => res.json({
  audits: await rows('SELECT * FROM finance_audits ORDER BY id DESC LIMIT 500')
})));
router.get('/reports/:name', wrap(async (req, res) => {
  const report = await V.report(req.financeActor, req.params.name, req.query);
  const format = req.query.format;
  if (!format || format === 'json') return res.json(report);
  if (format === 'xlsx') {
    const ExcelJS = require('exceljs'),
      book = new ExcelJS.Workbook();
    book.creator = 'Zero One Information Technology Inc.';
    const sheet = book.addWorksheet(report.title.slice(0, 31));
    const keys = [...new Set(report.records.flatMap(Object.keys))];
    sheet.columns = keys.map(key => ({
      header: key.replaceAll('_', ' '),
      key,
      width: 22
    }));
    const numeric = new Set(['amount', 'debit', 'credit', 'balance', 'total', 'outstanding', 'paid', 'remaining', 'net', 'approved', 'projected', 'recognized', 'collected', 'deductible', 'expenses', 'revenue', 'receipts', 'disbursements', 'allocation', 'earmarked', 'basis', 'contract', 'approved_expenses', 'net_distributable', 'percentage']);
    for (const row of report.records) sheet.addRow(Object.fromEntries(keys.map(k => [k, numeric.has(k) && row[k] != null && /^-?\d+(\.\d+)?$/.test(String(row[k])) ? Number(row[k]) : row[k] instanceof Date ? row[k] : typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]])));
    for (const key of keys.filter(k => numeric.has(k))) sheet.getColumn(key).numFmt = '#,##0.00;[Red](#,##0.00)';
    const notes = book.addWorksheet('Report Information');
    notes.addRows([['Report', report.title], ['From', report.filters.from], ['Through', report.filters.to], ['Currency', report.filters.currency || 'Separate currency rows'],['Search',report.filters.search||''],['Status',report.filters.status||''], ['Source', report.note]]);
    notes.getColumn(1).width = 20;
    notes.getColumn(2).width = 100;
    sheet.views = [{
      state: 'frozen',
      ySplit: 1
    }];
    sheet.getRow(1).font = {
      bold: true,
      color: {
        argb: 'FFFFFFFF'
      }
    };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: {
        argb: 'FF514568'
      }
    };
    if (keys.length) sheet.autoFilter = {
      from: 'A1',
      to: {
        row: 1,
        column: keys.length
      }
    };
    return res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${report.name}.xlsx"`
    }).send(Buffer.from(await book.xlsx.writeBuffer()));
  }
  if (format === 'pdf') {
    const PDF = require('pdfkit'),
      pdf = new PDF({
        size: 'A4',
        layout: 'landscape',
        margin: 36
      });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${report.name}.pdf"`
    });
    pdf.pipe(res);
    pdf.fontSize(17).fillColor('#514568').text('ZeroOne — ' + report.title);
    pdf.moveDown().fontSize(9).fillColor('#333333').text(`${report.filters.from} to ${report.filters.to} · ${report.filters.currency || 'Amounts retain their currency'}${report.filters.search ? ' · Search: '+report.filters.search : ''}${report.filters.status ? ' · Status: '+report.filters.status : ''}`);
    pdf.moveDown().text(report.note);
    for (const row of report.records) {
      pdf.moveDown().fontSize(8).text(Object.entries(row).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : value ?? ''}`).join('   |   '));
    }
    pdf.end();
    return;
  }
  fail('Choose JSON, PDF or XLSX export.');
}));
router.post('/owners/:id/setup-link', wrap(async (req, res) => {
  const owner = await one('SELECT o.user_id FROM owner_profiles o WHERE o.user_id=:id', {
    id: req.params.id
  });
  if (!owner) fail('Owner not found.', 404);
  if (owner.user_id === req.financeActor.id) fail('Use the existing Alriza login; password reset for the current account is not performed here.');
  const token = crypto.randomBytes(32).toString('hex');
  await sequelize.transaction(async tx => {
    await run('UPDATE owner_setup_tokens SET consumed_at=NOW(3) WHERE user_id=:id AND consumed_at IS NULL', {
      id: owner.user_id
    }, tx);
    await S.insert('owner_setup_tokens', {
      id: id(),
      user_id: owner.user_id,
      token_hash: crypto.createHash('sha256').update(token).digest('hex'),
      expires_at: new Date(Date.now() + 86400000)
    }, tx);
    await audit(req.financeActor, 'owner.setup_link', 'user', owner.user_id, null, {
      expiresInHours: 24
    }, 'Issued private single-use password setup link', tx);
  });
  const origin = (process.env.CLIENT_WEB_URL || 'http://localhost:3000').replace(/\/$/, '');
  res.json({
    setupLink: `${origin}/owner-setup#${token}`,
    expiresInHours: 24
  });
}));
setupRouter.post('/', wrap(async (req, res) => {
  const {
    token,
    password
  } = req.body || {};
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof password !== 'string' || password.length < 12 || password.length > 200) fail('Use a valid setup link and a password of 12–200 characters.');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await sequelize.transaction(async tx => {
    const setup = await one('SELECT * FROM owner_setup_tokens WHERE token_hash=:hash FOR UPDATE', {
      hash
    }, tx);
    if (!setup || setup.consumed_at || new Date(setup.expires_at).getTime() < Date.now()) fail('This setup link is invalid or expired.', 410);
    const {
      createPasswordSalt,
      hashPassword
    } = require('../utils/password');
    const salt = createPasswordSalt(),
      passwordHash = await hashPassword(password, salt);
    await run('UPDATE users SET password_salt=:salt,password_hash=:hash,is_active=1 WHERE id=:id', {
      id: setup.user_id,
      salt,
      hash: passwordHash
    }, tx);
    await run('UPDATE owner_setup_tokens SET consumed_at=NOW(3) WHERE id=:id', {
      id: setup.id
    }, tx);
    await audit({
      id: setup.user_id
    }, 'owner.password_setup', 'user', setup.user_id, null, {
      active: true
    }, 'Single-use owner setup completed', tx);
  });
  res.json({
    message: 'Password saved. You can now sign in.'
  });
}));
ownerRouter.use((error, req, res, next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({
    message: 'Receipt is too large. Maximum size is 10 MB.'
  });
  next(error);
});
module.exports = {
  router,
  ownerRouter,
  setupRouter
};
