const communityService = require('../services/community.service');
const { validateCommunityInput } = require('../utils/validation');

/**
 * Controller handling community HTTP requests.
 */
class CommunityController {
  /**
   * Creates a new community. Admin only.
   * POST /api/v1/communities
   */
  async createCommunity(req, res, next) {
    try {
      const validation = validateCommunityInput(req.body);
      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid community data',
            details: validation.errors
          }
        });
      }

      const community = await communityService.createCommunity(req.body);

      return res.status(201).json({
        success: true,
        message: 'Community created successfully',
        data: community
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COMMUNITY_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all communities (public / students / admin).
   * GET /api/v1/communities
   */
  async getAllCommunities(req, res, next) {
    try {
      // Filter for active communities only if unauthenticated or non-admin
      const activeOnly = !req.user || req.user.role !== 'ADMIN';
      const communities = await communityService.getAllCommunities(activeOnly);

      return res.status(200).json({
        success: true,
        data: communities
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * Retrieves a single community by ID.
   * GET /api/v1/communities/:id
   */
  async getCommunityById(req, res, next) {
    try {
      const community = await communityService.getCommunityById(req.params.id);

      return res.status(200).json({
        success: true,
        data: community
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COMMUNITY_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves the community assigned to the authenticated Community Head.
   * GET /api/v1/communities/my-community
   */
  async getMyCommunity(req, res, next) {
    try {
      const community = await communityService.getCommunityForHead(req.user.id);

      return res.status(200).json({
        success: true,
        data: community
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'FORBIDDEN',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Assigns a user as Community Head for a community. Admin only.
   * POST /api/v1/communities/:communityId/heads
   */
  async assignHead(req, res, next) {
    try {
      const { communityId } = req.params;
      const { userId } = req.body;

      if (!userId || typeof userId !== 'string') {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'userId is required'
          }
        });
      }

      const assignment = await communityService.assignHeadToCommunity(communityId, userId);

      return res.status(200).json({
        success: true,
        message: 'Community Head assigned successfully',
        data: assignment
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'ASSIGNMENT_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new CommunityController();
