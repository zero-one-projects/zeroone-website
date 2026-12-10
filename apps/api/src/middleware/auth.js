const jwt = require('jsonwebtoken');

const roles = {
  SUPERADMIN: 0,
  ADMIN: 1
};

async function requireAuth(req, res, next) {
  const authHeader = req.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

  if (!token) {
    return res.status(401).json({
      message: 'Authentication is required.'
    });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) return next(new Error('Authentication is temporarily unavailable.'));

  let claims;
  try {
    claims = jwt.verify(token, secret);
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }

  try {
    const account = await require('../models').User.findByPk(claims.sub, { attributes: ['id','name','email','role','isActive'], logging: false });
    if (!account?.isActive) return res.status(401).json({ message: 'This account is inactive or unavailable.' });
    const owner = await require('../finance/policy').ownerFor(account.id);
    req.user = { ...claims, sub: account.id, role: account.role, email: account.email, ownerKey: owner?.owner_key || null };
    req.account = account;
    req.permissions = require('../finance/policy').permissions(req.user.ownerKey);
  } catch (error) {
    console.error('Admin account lookup failed.', { name: error.name, code: error.original?.code });
    return next(new Error('Unable to verify your account. Please try again.'));
  }
  return next();
}

function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'You do not have permission to access this resource.'
      });
    }

    let routePath;
    try { routePath = decodeURIComponent((req.originalUrl || '').split('?')[0]).toLowerCase(); }
    catch { return res.status(400).json({ message: 'Invalid request path.' }); }
    if (req.user.ownerKey === 'khalid' && /^\/api\/(admin\/(quotations|contracts|billing|clients|quotation-notifications|mail-config)|analytics\/admin)/.test(routePath)) {
      return res.status(403).json({ message: 'This module is not available to your account. Use My Workspace for assigned projects.' });
    }
    return next();
  };
}

module.exports = {
  requireAuth,
  requireRole,
  roles
};
