const crypto = require('crypto');
const prisma = require('../config/prisma');
const config = require('../config/env');
const { comparePassword, hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');
const emailService = require('./email.service');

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

  /**
   * Initiates a password reset request.
   * Generates a cryptographic token, persists its SHA-256 hash and expiry, and sends an email.
   * Returns a generic message regardless of account existence to prevent enumeration.
   *
   * @param {string} email - User's email address
   * @returns {Promise<{ message: string }>}
   */
  async forgotPassword(email) {
    const normalizedEmail = email.toLowerCase().trim();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    // If account does not exist or is inactive, return identical generic response
    if (!user || !user.isActive) {
      return {
        message: 'If an account exists with that email, a password reset link has been sent.'
      };
    }

    // Generate cryptographically random 32-byte hex token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
    const resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiry

    // Store only SHA-256 hash and expiry in database
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: hashedToken,
        resetPasswordExpires
      }
    });

    // Build reset URL pointing to frontend application
    const resetUrl = `${config.clientUrl}?resetToken=${rawToken}`;

    try {
      await emailService.sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl
      });
    } catch (err) {
      // Clear token hash on delivery failure to prevent orphaned/unusable tokens
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetPasswordToken: null,
          resetPasswordExpires: null
        }
      }).catch(() => {});
      throw err;
    }

    return {
      message: 'If an account exists with that email, a password reset link has been sent.'
    };
  }

  /**
   * Completes a password reset request using a valid, unexpired token.
   * Hashes the incoming token to match stored record, updates password, and invalidates token.
   *
   * @param {string} token - Raw reset token from request
   * @param {string} newPassword - New plaintext password
   * @returns {Promise<{ message: string }>}
   */
  async resetPassword(token, newPassword) {
    const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const now = new Date();

    // Locate unexpired user record matching the hashed token
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: hashedToken,
        resetPasswordExpires: {
          gt: now
        }
      }
    });

    if (!user) {
      const error = new Error('Password reset token is invalid or has expired.');
      error.code = 'INVALID_OR_EXPIRED_TOKEN';
      error.status = 400;
      throw error;
    }

    if (!user.isActive) {
      const error = new Error('Your account has been deactivated. Please contact the administrator.');
      error.code = 'USER_INACTIVE';
      error.status = 403;
      throw error;
    }

    // Hash the new password with bcrypt
    const passwordHash = await hashPassword(newPassword);

    // Atomically update password and invalidate the reset token to prevent reuse
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null
      }
    });

    return {
      message: 'Password has been reset successfully. You can now log in with your new password.'
    };
  }
}

module.exports = new AuthService();

