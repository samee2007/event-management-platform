const prisma = require('../config/prisma');
const { comparePassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

class AuthService {
  /**
   * Authenticates a user by email and password, returning an access token and safe profile.
   *
   * @param {string} email - User's email
   * @param {string} password - User's plaintext password
   * @returns {Promise<{ accessToken: string, user: { id: string, name: string, email: string, role: string } }>}
   */
  async login(email, password) {
    const normalizedEmail = email.toLowerCase().trim();

    // Query user by unique email
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    // Check if user exists (use identical error for non-existent email and bad password to prevent user enumeration)
    if (!user) {
      const error = new Error('Invalid email or password');
      error.code = 'INVALID_CREDENTIALS';
      error.status = 401;
      throw error;
    }

    // Check if account is active
    if (!user.isActive) {
      const error = new Error('Your account has been deactivated. Please contact the administrator.');
      error.code = 'USER_INACTIVE';
      error.status = 403;
      throw error;
    }

    // Securely compare password hash
    const isPasswordValid = await comparePassword(password, user.passwordHash);
    if (!isPasswordValid) {
      const error = new Error('Invalid email or password');
      error.code = 'INVALID_CREDENTIALS';
      error.status = 401;
      throw error;
    }

    // Generate JWT access token with minimal identity claims
    const accessToken = signAccessToken({
      userId: user.id,
      role: user.role
    });

    // Return access token and strictly safe user profile (excluding passwordHash)
    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    };
  }
}

module.exports = new AuthService();
