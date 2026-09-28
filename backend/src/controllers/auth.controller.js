const authService = require('../services/auth.service');
const { validateLoginInput } = require('../utils/validation');

/**
 * Controller for authentication and current-user identity endpoints.
 */
class AuthController {
  /**
   * Handles user login with email and password.
   * POST /api/v1/auth/login
   */
  async login(req, res, next) {
    try {
      // Validate input payload
      const validation = validateLoginInput(req.body);
      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid input data',
            details: validation.errors
          }
        });
      }

      const { email, password } = req.body;
      const result = await authService.login(email, password);

      return res.status(200).json({
        success: true,
        message: 'Login successful',
        data: {
          accessToken: result.accessToken,
          user: result.user
        }
      });
    } catch (err) {
      if (err.code === 'INVALID_CREDENTIALS') {
        return res.status(401).json({
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password'
          }
        });
      }

      if (err.code === 'USER_INACTIVE') {
        return res.status(403).json({
          success: false,
          error: {
            code: 'USER_INACTIVE',
            message: 'Your account has been deactivated. Please contact the administrator.'
          }
        });
      }

      return next(err);
    }
  }

  /**
   * Retrieves current authenticated user profile.
   * GET /api/v1/auth/me
   */
  async getMe(req, res) {
    // req.user is guaranteed to exist and be active by authenticate middleware
    return res.status(200).json({
      success: true,
      data: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    });
  }
}

module.exports = new AuthController();
