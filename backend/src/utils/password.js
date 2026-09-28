const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

/**
 * Hashes a plaintext password securely using bcrypt.
 *
 * @param {string} password - Plaintext password to hash
 * @returns {Promise<string>} Salted hash string
 */
const hashPassword = async (password) => {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string');
  }
  return bcrypt.hash(password, SALT_ROUNDS);
};

/**
 * Compares a plaintext password against a stored bcrypt hash.
 *
 * @param {string} password - Plaintext candidate password
 * @param {string} hash - Stored hash to compare against
 * @returns {Promise<boolean>} True if password matches, false otherwise
 */
const comparePassword = async (password, hash) => {
  if (!password || !hash) {
    return false;
  }
  return bcrypt.compare(password, hash);
};

module.exports = {
  hashPassword,
  comparePassword
};
