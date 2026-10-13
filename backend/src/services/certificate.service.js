const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const prisma = require('../config/prisma');
const communityService = require('./community.service');
const { generateCertificatePdf } = require('../utils/pdf.generator');

// Standard UUID format validator
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Service managing Certificate Generation, Retrieval, and Download Verification.
 */
class CertificateService {
  /**
   * Generates a unique, human-readable certificate number with collision check.
   * Format: CERT-YYYY-XXXXXXXX (e.g. CERT-2026-A1B2C3D4)
   *
   * @returns {Promise<string>} Unique certificate number
   */
  async generateUniqueCertificateNumber() {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 5; attempt++) {
      const token = crypto.randomBytes(4).toString('hex').toUpperCase();
      const candidate = `CERT-${year}-${token}`;
      const existing = await prisma.certificate.findUnique({
        where: { certificateNumber: candidate }
      });
      if (!existing) {
        return candidate;
      }
    }
    // High-entropy fallback if multiple collisions occur
    const token = crypto.randomBytes(6).toString('hex').toUpperCase();
    return `CERT-${year}-${Date.now().toString(36).toUpperCase()}-${token}`;
  }

  /**
   * Generates digital participation certificates for eligible attendees of an event.
   *
   * Eligibility Criteria:
   * 1. Student has active registration (status === 'REGISTERED')
   * 2. Student attendance is verified as PRESENT
   * 3. Event is in an appropriate published/completed status
   * 4. Event has isCertificateEnabled === true
   *
   * Idempotent: repeated runs do not duplicate certificates.
   *
   * @param {object} user - Authenticated user context (ADMIN or COMMUNITY_HEAD)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Summary of certificate generation result
   */
  async generateCertificates(user, eventId) {
    // 1. Role-based Access Control Check
    if (!user) {
      const error = new Error('Authentication is required to generate certificates');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'ADMIN' && user.role !== 'COMMUNITY_HEAD') {
      const error = new Error('Access denied: Only Admins and Community Heads can generate certificates');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    // 2. Input Validation (UUID formatting)
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    // 3. Event Existence & Lifecycle Verification
    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      include: {
        community: {
          select: { id: true, name: true }
        }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // 4. Resource Scoping for Community Head
    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (!assignedCommunity || assignedCommunity.id !== event.communityId) {
        const error = new Error('Access denied: You cannot generate certificates for an event belonging to another community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    // Event must be appropriate for certificate issuance (PUBLISHED or COMPLETED)
    if (event.status === 'DRAFT' || event.status === 'PENDING_APPROVAL') {
      const error = new Error(`Cannot generate certificates: Event is in '${event.status}' status and has not been published or concluded`);
      error.code = 'EVENT_NOT_AVAILABLE';
      error.status = 400;
      throw error;
    }

    if (event.status === 'CANCELLED') {
      const error = new Error('Cannot generate certificates: Event has been cancelled');
      error.code = 'EVENT_CANCELLED';
      error.status = 400;
      throw error;
    }

    // Check certificate capability flag on event
    if (!event.isCertificateEnabled) {
      const error = new Error('Certificates are disabled for this event');
      error.code = 'CERTIFICATES_DISABLED';
      error.status = 400;
      throw error;
    }

    // Event must have concluded (status COMPLETED or current time >= endTime)
    const now = new Date();
    const isConcluded = event.status === 'COMPLETED' || (event.endTime && now >= new Date(event.endTime));
    if (!isConcluded) {
      const error = new Error('Cannot generate certificates: Event has not concluded yet. Certificates can only be generated after the event has completed or ended.');
      error.code = 'EVENT_NOT_COMPLETED';
      error.status = 400;
      throw error;
    }

    // 5. Query Registrations, Attendance Records, and Existing Certificates
    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId: cleanEventId },
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true }
        },
        team: true
      }
    });

    const attendances = await prisma.attendance.findMany({
      where: { eventId: cleanEventId }
    });
    const attendanceMap = new Map();
    attendances.forEach((att) => attendanceMap.set(att.userId, att.status));

    const existingCertificates = await prisma.certificate.findMany({
      where: { eventId: cleanEventId },
      include: {
        user: {
          select: { id: true, name: true, email: true }
        }
      }
    });
    const existingCertMap = new Map();
    existingCertificates.forEach((c) => existingCertMap.set(c.userId, c));

    // 6. Evaluate Eligibility
    // A student qualifies if they have an active registration AND attendance === PRESENT
    // If registration is team-linked, the team must be CONFIRMED
    const eligibleRegistrations = [];
    let skippedCount = 0;

    for (const reg of registrations) {
      const isRegistered = reg.status === 'REGISTERED';
      const isPresent = attendanceMap.get(reg.userId) === 'PRESENT';
      const isTeamEligible = !reg.teamId || (reg.team && reg.team.status === 'CONFIRMED');

      if (isRegistered && isPresent && isTeamEligible) {
        eligibleRegistrations.push(reg);
      } else {
        skippedCount++;
      }
    }

    // 7. Generate Certificates for Eligible Attendees
    let newlyGeneratedCount = 0;
    let alreadyExistedCount = 0;
    const finalCertificates = [];

    const baseUploadDir = path.resolve(__dirname, '../../uploads/certificates');
    if (!fs.existsSync(baseUploadDir)) {
      fs.mkdirSync(baseUploadDir, { recursive: true });
    }

    for (const reg of eligibleRegistrations) {
      if (existingCertMap.has(reg.userId)) {
        alreadyExistedCount++;
        finalCertificates.push(existingCertMap.get(reg.userId));
        continue;
      }

      // Generate unique certificate ID
      const certificateNumber = await this.generateUniqueCertificateNumber();
      const fileName = `cert-${certificateNumber}.pdf`;
      const relativeUrl = `uploads/certificates/${fileName}`;
      const absoluteFilePath = path.join(baseUploadDir, fileName);

      // Generate PDF asset on disk
      await generateCertificatePdf({
        studentName: reg.user?.name || 'Student Participant',
        eventTitle: event.title,
        communityName: event.community?.name || 'Collegiate Society',
        eventDate: event.startTime,
        issueDate: new Date(),
        certificateNumber,
        filePath: absoluteFilePath
      });

      // Persist certificate in database
      try {
        const created = await prisma.certificate.create({
          data: {
            eventId: cleanEventId,
            userId: reg.userId,
            certificateNumber,
            certificateUrl: relativeUrl,
            status: 'ISSUED'
          },
          include: {
            user: {
              select: { id: true, name: true, email: true }
            }
          }
        });

        newlyGeneratedCount++;
        finalCertificates.push(created);
      } catch (err) {
        // Safe concurrency catch for composite @@unique([eventId, userId]) or certificateNumber
        if (err.code === 'P2002') {
          alreadyExistedCount++;
          const existing = await prisma.certificate.findUnique({
            where: {
              eventId_userId: {
                eventId: cleanEventId,
                userId: reg.userId
              }
            },
            include: {
              user: {
                select: { id: true, name: true, email: true }
              }
            }
          });
          if (existing) {
            finalCertificates.push(existing);
          }
        } else {
          throw err;
        }
      }
    }

    return {
      eventId: event.id,
      eventTitle: event.title,
      community: event.community,
      totalEligible: eligibleRegistrations.length,
      newlyGenerated: newlyGeneratedCount,
      alreadyExisted: alreadyExistedCount,
      skipped: skippedCount,
      certificates: finalCertificates
    };
  }

  /**
   * Retrieves all certificates issued to the authenticated student ("My Certificates").
   *
   * @param {object} user - Authenticated user context (STUDENT)
   * @returns {Promise<Array<object>>} List of certificates belonging to student
   */
  async getMyCertificates(user) {
    if (!user) {
      const error = new Error('Authentication is required to view certificates');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can access the student certificate repository');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const certificates = await prisma.certificate.findMany({
      where: { userId: user.id },
      orderBy: { issuedAt: 'desc' },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            description: true,
            category: true,
            venue: true,
            startTime: true,
            endTime: true,
            community: {
              select: { id: true, name: true }
            }
          }
        }
      }
    });

    return certificates;
  }

  /**
   * Prepares and authorizes download/viewing of a certificate file.
   * Enforces strict RBAC:
   * - STUDENT: only their own certificate
   * - COMMUNITY_HEAD: only certificates for their assigned community
   * - ADMIN: platform-wide access
   * - ATTENDANCE_COORDINATOR: rejected (no certificate authority)
   *
   * @param {object} user - Authenticated user context
   * @param {string} certificateId - UUID of the certificate
   * @returns {Promise<object>} File metadata and absolute path
   */
  async getCertificateForDownload(user, certificateId) {
    if (!user) {
      const error = new Error('Authentication is required to download certificates');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (!certificateId || typeof certificateId !== 'string' || !UUID_REGEX.test(certificateId.trim())) {
      const error = new Error('Valid certificate ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanCertId = certificateId.trim();

    const certificate = await prisma.certificate.findUnique({
      where: { id: cleanCertId },
      include: {
        event: {
          include: {
            community: {
              select: { id: true, name: true }
            }
          }
        },
        user: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    if (!certificate) {
      const error = new Error('Certificate not found');
      error.code = 'CERTIFICATE_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Role-based Access Control & Ownership Verification
    if (user.role === 'STUDENT') {
      if (certificate.userId !== user.id) {
        const error = new Error('Access denied: You can only access your own certificates');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    } else if (user.role === 'COMMUNITY_HEAD') {
      const assigned = await communityService.getCommunityForHead(user.id);
      if (!assigned || assigned.id !== certificate.event.communityId) {
        const error = new Error('Access denied: You can only access certificates for your assigned community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    } else if (user.role === 'ADMIN') {
      // Platform-wide access granted
    } else {
      const error = new Error('Access denied: You do not have permission to access certificates');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    // Sanitize path to prevent directory traversal
    const sanitizedFileName = path.basename(certificate.certificateUrl);
    const certsDir = path.resolve(__dirname, '../../uploads/certificates');
    const filePath = path.join(certsDir, sanitizedFileName);

    // If PDF file does not exist on disk, regenerate dynamically
    if (!fs.existsSync(filePath)) {
      await generateCertificatePdf({
        studentName: certificate.user?.name || 'Student Participant',
        eventTitle: certificate.event?.title || 'College Event',
        communityName: certificate.event?.community?.name || 'Collegiate Society',
        eventDate: certificate.event?.startTime,
        issueDate: certificate.issuedAt,
        certificateNumber: certificate.certificateNumber,
        filePath
      });
    }

    return {
      certificate,
      filePath,
      filename: `Certificate-${certificate.certificateNumber}.pdf`
    };
  }

  /**
   * Retrieves all certificates issued for an event (Admin & Community Head).
   *
   * @param {object} user - Authenticated user context
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<Array<object>>} List of issued certificates
   */
  async getEventCertificates(user, eventId) {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'COMMUNITY_HEAD')) {
      const error = new Error('Access denied: Only Admins and Community Heads can view event certificates');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    const event = await prisma.event.findUnique({
      where: { id: cleanEventId }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (user.role === 'COMMUNITY_HEAD') {
      const assigned = await communityService.getCommunityForHead(user.id);
      if (!assigned || assigned.id !== event.communityId) {
        const error = new Error('Access denied: You cannot view certificates for an event belonging to another community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    const certificates = await prisma.certificate.findMany({
      where: { eventId: cleanEventId },
      orderBy: { issuedAt: 'desc' },
      include: {
        user: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    return certificates;
  }
}

module.exports = new CertificateService();
