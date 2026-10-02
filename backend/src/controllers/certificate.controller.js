const fs = require('fs');
const certificateService = require('../services/certificate.service');

/**
 * Controller handling HTTP requests for Certificate Generation, Retrieval, and Downloads.
 */
class CertificateController {
  /**
   * Generates certificates for eligible attendees of an event.
   * POST /api/v1/events/:eventId/certificates/generate
   */
  async generateCertificates(req, res, next) {
    try {
      const { eventId } = req.params;
      const result = await certificateService.generateCertificates(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: `Certificates processed successfully (${result.newlyGenerated} newly generated, ${result.alreadyExisted} already existed)`,
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'CERTIFICATE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all certificates issued to the authenticated student ("My Certificates").
   * GET /api/v1/certificates/my-certificates
   */
  async getMyCertificates(req, res, next) {
    try {
      const certificates = await certificateService.getMyCertificates(req.user);

      return res.status(200).json({
        success: true,
        message: 'Certificates retrieved successfully',
        data: certificates
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'CERTIFICATE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Downloads or views the PDF certificate file.
   * GET /api/v1/certificates/:certificateId/download
   */
  async downloadCertificate(req, res, next) {
    try {
      const { certificateId } = req.params;
      const result = await certificateService.getCertificateForDownload(req.user, certificateId);

      const dispositionType = req.query.disposition === 'inline' ? 'inline' : 'attachment';

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${result.filename}"`);

      const fileStream = fs.createReadStream(result.filePath);
      fileStream.on('error', (streamErr) => {
        if (!res.headersSent) {
          res.status(500).json({
            success: false,
            error: {
              code: 'FILE_STREAM_ERROR',
              message: 'Failed to stream certificate file'
            }
          });
        }
      });
      return fileStream.pipe(res);
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'CERTIFICATE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all certificates issued for a specific event.
   * GET /api/v1/events/:eventId/certificates
   */
  async getEventCertificates(req, res, next) {
    try {
      const { eventId } = req.params;
      const certificates = await certificateService.getEventCertificates(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event certificates retrieved successfully',
        data: certificates
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'CERTIFICATE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new CertificateController();
