/**
 * Middleware factory to enforce server-side Role-Based Access Control (RBAC).
 *
 * @param {...string|string[]} allowedRoles - One or more roles permitted to access the route
 * @returns {Function} Express middleware function
 */
const requireRole = (...allowedRoles) => {
  // Normalize allowed roles into a flat array of uppercase strings
  const roles = allowedRoles.flat().map((r) => String(r).toUpperCase());

  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication is required before authorization'
        }
      });
    }

    const userRole = String(req.user.role).toUpperCase();

    if (!roles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: `Access denied. Requires one of the following roles: [${roles.join(', ')}]`,
          userRole
        }
      });
    }

    next();
  };
};

module.exports = {
  requireRole
};
