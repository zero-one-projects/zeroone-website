const express = require('express'),
  S = require('./service');
const payoutSettings = require('./payout-settings');
const {
  requireAuth,
  requireRole,
  roles
} = require('../middleware/auth');
const {
  ownerFor
} = require('../finance/policy');
const router = express.Router(),
  catalog = express.Router();
const auth = [requireAuth, requireRole([roles.ADMIN])];
const wrap = fn => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.name === 'SequelizeUniqueConstraintError' || e.original?.code === 'ER_DUP_ENTRY') return res.status(409).json({
      message: 'That email, owner account, or subscription system already exists.'
    });
    next(e);
  }
};
router.use(...auth);
router.use(async (req, res, next) => {
  try {
    const actor = await ownerFor(req.user.sub);
    if (actor?.owner_key !== 'alriza') return res.status(403).json({
      message: 'Master Data is restricted to Alriza.'
    });
    req.masterActor = actor;
    res.set('Cache-Control', 'no-store');
    next();
  } catch (e) {
    next(e);
  }
});
router.get('/users', wrap(async (req, res) => res.json({
  users: await S.users(),
  payoutSettings: await payoutSettings.get()
})));
router.post('/users', wrap(async (req, res) => res.status(201).json({
  user: await S.saveUser(req.masterActor, req.body || {}),
  message: 'User added. Create a private setup link so they can choose their password.'
})));
router.patch('/users/:id', wrap(async (req, res) => res.json({
  user: await S.saveUser(req.masterActor, req.body || {}, req.params.id),
  message: 'User updated.'
})));
router.post('/users/:id/setup-link', wrap(async (req, res) => res.json(await S.setupLink(req.masterActor, req.params.id))));
router.put('/payout-shares', wrap(async (req, res) => res.json({
  payoutSettings: await payoutSettings.save(req.masterActor, req.body || {}),
  message: 'Payout shares updated.'
})));
router.get('/systems', wrap(async (req, res) => res.json({
  systems: await S.masterSystems()
})));
router.post('/systems', wrap(async (req, res) => res.status(201).json({
  system: await S.saveSystem(req.masterActor, req.body || {}),
  message: 'Subscription system added.'
})));
router.patch('/systems/:id', wrap(async (req, res) => res.json({
  system: await S.saveSystem(req.masterActor, req.body || {}, req.params.id),
  message: 'Subscription system updated.'
})));
catalog.use(...auth);
catalog.get('/', wrap(async (req, res) => {
  if (!req.permissions.sales) return res.status(403).json({
    message: 'Client access required.'
  });
  res.set('Cache-Control', 'no-store').json({
    systems: await S.systems()
  });
}));
module.exports = {
  router,
  catalog
};
