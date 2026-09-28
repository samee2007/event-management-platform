const { verifyAccessToken } = require('../utils/jwt');
const prisma = require('../config/prisma');

/**
 * Middleware to authenticate requests via Bearer JWT token.
 * Validates token signature, expiration, and resolves fresh user state from PostgreSQL.
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'MISSING_TOKEN',
          message: 'Authorization header is required'
        }
      });
    }

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1].trim()) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'MALFORMED_TOKEN',
          message: 'Authorization header must follow format: Bearer <token>'
        }
      });
    }

    const token = parts[1].trim();

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'Access token has expired. Please log in again.'
          }
        });
      }

      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_TOKEN',
          message: 'Access token is invalid'
        }
      });
    }

    if (!decoded || !decoded.userId) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_TOKEN',
          message: 'Token claims are invalid'
        }
      });
    }

    // Load fresh user state from database to ensure user is active and role is current
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true
      }
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'USER_NOT_FOUND',
          message: 'The account associated with this token no longer exists'
        }
      });
    }

    // Reject inactive/suspended accounts
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'USER_INACTIVE',
          message: 'Your account has been deactivated. Please contact the administrator.'
        }
      });
    }

    // Attach safe user identity to request object
    req.user = user;
    next();
  } catch (err) {
    console.error('Authentication Middleware Error:', err);
    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_AUTH_ERROR',
        message: 'An unexpected error occurred during authentication'
      }
    });
  }
};

/**
 * Optional authentication middleware: if Authorization header is provided,
 * authenticates and populates req.user. If absent, proceeds without error.
 */
const optionalAuthenticate = async (req, res, next) => {
  if (!req.headers.authorization) {
    return next();
  }
  return authenticate(req, res, next);
};

module.exports = {
  authenticate,
  optionalAuthenticate
};
