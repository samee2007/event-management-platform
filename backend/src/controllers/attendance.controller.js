const attendanceService = require('../services/attendance.service');

/**
 * Controller handling HTTP requests for Event Attendance Verification and Logs.
 */
class AttendanceController {
  /**
   * Verifies and marks a registered student's attendance.
   * POST /api/v1/events/:eventId/attendance/verify
   */
  async verifyAttendance(req, res, next) {
    try {
      const { eventId } = req.params;
      const studentId = req.body.studentId || req.body.userId;
      const status = req.body.status || 'PRESENT';

      const result = await attendanceService.verifyAttendance(req.user, eventId, studentId, { status });

      return res.status(200).json({
        success: true,
        message: result.message || 'Attendance recorded successfully',
        data: result.attendance,
        isAlreadyMarked: result.isAlreadyMarked
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'ATTENDANCE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves full attendance logs and check-in roster for an event.
   * GET /api/v1/events/:eventId/attendance
   */
  async getEventAttendance(req, res, next) {
    try {
      const { eventId } = req.params;
      const attendanceData = await attendanceService.getEventAttendance(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event attendance retrieved successfully',
        data: attendanceData
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'ATTENDANCE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves the authenticated student's attendance status for an event.
   * GET /api/v1/events/:eventId/attendance/my-status
   */
  async getMyAttendanceStatus(req, res, next) {
    try {
      const { eventId } = req.params;
      const statusData = await attendanceService.getMyAttendanceStatus(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Attendance status retrieved successfully',
        data: statusData
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'ATTENDANCE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new AttendanceController();
