const jwt = require('jsonwebtoken');
const config = require('../config/env');

/**
 * Signs a JWT access token containing minimal identity claims.
 *
 * @param {object} payload - Identity payload containing userId and role
 * @returns {string} Signed JWT access token
 */
const signAccessToken = (payload) => {
  if (!payload || !payload.userId || !payload.role) {
    throw new Error('Payload must contain userId and role');
  }

  // Strictly include only minimal required identity and authorization claims
  const tokenPayload = {
    userId: payload.userId,
    role: payload.role
  };

  return jwt.sign(tokenPayload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn
  });
};

/**
 * Verifies a JWT access token against the configured secret.
 *
 * @param {string} token - JWT token string to verify
 * @returns {object} Decoded payload
 * @throws {jwt.TokenExpiredError|jwt.JsonWebTokenError} If token is expired or invalid
 */
const verifyAccessToken = (token) => {
  if (!token || typeof token !== 'string') {
    throw new Error('Token must be a non-empty string');
  }

  return jwt.verify(token, config.jwtSecret);
};

module.exports = {
  signAccessToken,
  verifyAccessToken
};
