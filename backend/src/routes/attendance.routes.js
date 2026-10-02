const express = require('express');
const attendanceController = require('../controllers/attendance.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router({ mergeParams: true });

// -----------------------------------------------------------------------------
// Attendance Routes
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/attendance/verify - Verify and mark student attendance
router.post(
  '/:eventId/attendance/verify',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD', 'ATTENDANCE_COORDINATOR'),
  (req, res, next) => attendanceController.verifyAttendance(req, res, next)
);

// GET /api/v1/events/:eventId/attendance/my-status - Student personal attendance verification status
router.get(
  '/:eventId/attendance/my-status',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => attendanceController.getMyAttendanceStatus(req, res, next)
);

// GET /api/v1/events/:eventId/attendance - Event attendance log and check-in roster
router.get(
  '/:eventId/attendance',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD', 'ATTENDANCE_COORDINATOR'),
  (req, res, next) => attendanceController.getEventAttendance(req, res, next)
);

module.exports = router;
