const prisma = require('../config/prisma');

/**
 * Service handling community/society business logic and scoping.
 */
class CommunityService {
  /**
   * Creates a new collegiate community / society (Admin only).
   *
   * @param {object} communityData - name, description, themeConfig, isActive
   * @returns {Promise<object>} Created community
   */
  async createCommunity(communityData) {
    const { name, description, themeConfig, isActive = true } = communityData;

    // Check for duplicate community name
    const existing = await prisma.community.findUnique({
      where: { name: name.trim() }
    });

    if (existing) {
      const error = new Error(`A community named '${name.trim()}' already exists`);
      error.code = 'COMMUNITY_EXISTS';
      error.status = 409;
      throw error;
    }

    const community = await prisma.community.create({
      data: {
        name: name.trim(),
        description: description.trim(),
        themeConfig: themeConfig || {},
        isActive: Boolean(isActive)
      }
    });

    return community;
  }

  /**
   * Retrieves all communities.
   *
   * @param {boolean} [activeOnly=false] - Whether to filter for active communities only
   * @returns {Promise<Array<object>>}
   */
  async getAllCommunities(activeOnly = false) {
    const where = activeOnly ? { isActive: true } : {};

    return prisma.community.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        communityHeads: {
          where: { isActive: true },
          select: {
            id: true,
            userId: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        }
      }
    });
  }

  /**
   * Retrieves a single community by ID.
   *
   * @param {string} communityId - Community UUID
   * @returns {Promise<object>}
   */
  async getCommunityById(communityId) {
    const community = await prisma.community.findUnique({
      where: { id: communityId },
      include: {
        communityHeads: {
          where: { isActive: true },
          select: {
            id: true,
            userId: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        }
      }
    });

    if (!community) {
      const error = new Error('Community not found');
      error.code = 'COMMUNITY_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    return community;
  }

  /**
   * Resolves the single community assigned to a given Community Head.
   * Enforces resource-level scoping.
   *
   * @param {string} userId - User ID of the Community Head
   * @returns {Promise<object>} The assigned community
   */
  async getCommunityForHead(userId) {
    const assignment = await prisma.communityHead.findUnique({
      where: { userId },
      include: { community: true }
    });

    if (!assignment || !assignment.isActive || !assignment.community || !assignment.community.isActive) {
      const error = new Error('You are not currently assigned to an active community');
      error.code = 'COMMUNITY_HEAD_NOT_ASSIGNED';
      error.status = 403;
      throw error;
    }

    return assignment.community;
  }

  /**
   * Assigns a user as head of a community (Admin only).
   *
   * @param {string} communityId - Community UUID
   * @param {string} userId - User UUID of the target Community Head
   * @returns {Promise<object>} Updated or created CommunityHead assignment
   */
  async assignHeadToCommunity(communityId, userId) {
    // Verify target community exists
    const community = await prisma.community.findUnique({
      where: { id: communityId }
    });

    if (!community) {
      const error = new Error('Target community does not exist');
      error.code = 'COMMUNITY_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Verify target user exists and has COMMUNITY_HEAD role
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      const error = new Error('Target user does not exist');
      error.code = 'USER_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (user.role !== 'COMMUNITY_HEAD' && user.role !== 'ADMIN') {
      const error = new Error(`User has role '${user.role}', which cannot be assigned as a Community Head`);
      error.code = 'INVALID_ROLE_ASSIGNMENT';
      error.status = 400;
      throw error;
    }

    // Upsert assignment record
    const assignment = await prisma.communityHead.upsert({
      where: { userId },
      update: {
        communityId,
        isActive: true
      },
      create: {
        userId,
        communityId,
        isActive: true
      },
      include: {
        community: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    return assignment;
  }
}

module.exports = new CommunityService();
