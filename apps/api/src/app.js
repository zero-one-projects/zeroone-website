const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const multer = require('multer');
const morgan = require('morgan');
const path = require('path');

const { appConfig } = require('./config/env');
const aboutContentRoutes = require('./routes/about-content.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const authRoutes = require('./routes/auth.routes');
const chatKnowledgeRoutes = require('./routes/chat-knowledge.routes');
const chatRoutes = require('./routes/chat.routes');
const contactRoutes = require('./routes/contact.routes');
const healthRoutes = require('./routes/health.routes');
const mailConfigRoutes = require('./routes/mail-config.routes');

const quotationRoutes = require('./routes/quotations.routes');

const app = express();

app.set('trust proxy', true);

app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin'
    }
  })
);
app.use(cors());
app.use(express.json({ limit: '512kb' }));
app.get('/api/workspace', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ mode: require('./config/workspace').current().mode });
});
app.get('/api/admin/practice/emails', require('./middleware/auth').requireAuth, require('./finance/policy').finance, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    if (require('./config/workspace').current().mode !== 'practice') return res.status(404).json({ message: 'Practice inbox is not available.' });
    const rows = await require('./finance/db').rows('SELECT id,message,created_at FROM practice_outbox ORDER BY id DESC LIMIT 30');
    res.json({ emails: rows.map(row => ({ ...row, message: require('./finance/db').json(row.message) })) });
  } catch (error) { next(error); }
});
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev', {
  // Client link tokens are credentials; omit their URLs from access logs.
  skip: (req) => req.originalUrl.startsWith('/api/quotations/') || req.originalUrl.startsWith('/api/billing/')
}));
app.use('/api/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.use('/api/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use('/api/about-content', aboutContentRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/auth', authRoutes);
const financeRoutes = require('./finance/routes');
app.use('/api/auth/owner-setup', financeRoutes.setupRouter);
app.use('/api/admin/finance-operations', require('./finance/operations-routes'));
app.use('/api/admin/finance', financeRoutes.router);
app.use('/api/owner', financeRoutes.ownerRouter);
app.use('/api/chat', chatRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/admin/chat-knowledge', chatKnowledgeRoutes);
app.use('/api/admin/mail-config', mailConfigRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/admin/quotations', quotationRoutes);
app.use('/api/admin/quotations', require('./routes/payment-verification.routes'));
app.use('/api/admin/quotation-notifications', require('./routes/quotation-activity.routes'));
app.use('/api/admin/master-data', require('./master-data/routes').router);
app.use('/api/admin/subscription-systems', require('./master-data/routes').catalog);
app.use('/api/admin/clients', require('./routes/client-records.routes'));
app.use('/api/billing', require('./routes/public-billing.routes'));
app.use('/api/admin/billing', require('./routes/billing.routes'));
app.use('/api/admin/contracts', require('./routes/contracts.routes'));
app.use('/api/quotations', require('./routes/public-quotations.routes'));

app.use((req, res) => {
  res.status(404).json({
    message: 'Route not found.'
  });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      message: `Image is too large. Please upload an image up to ${appConfig.teamPhotoUploadMaxMb} MB.`
    });
  }

  const statusCode = err.statusCode || 500;

  return res.status(statusCode).json({
    message: err.message || 'Something went wrong.'
  });
});

module.exports = app;
