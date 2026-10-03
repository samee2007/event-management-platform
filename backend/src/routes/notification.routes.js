const express = require('express');
const notificationController = require('../controllers/notification.controller');
const { authenticate } = require('../middleware/auth.middleware');

const router = express.Router();

// GET /api/v1/notifications - List all notifications for authenticated user
router.get('/', authenticate, (req, res, next) => notificationController.getUserNotifications(req, res, next));

// PATCH /api/v1/notifications/read-all - Mark all user notifications as read
// Defined before :id/read to prevent route shadowing
router.patch('/read-all', authenticate, (req, res, next) => notificationController.markAllAsRead(req, res, next));

// PATCH /api/v1/notifications/:id/read - Mark a single notification as read
router.patch('/:id/read', authenticate, (req, res, next) => notificationController.markAsRead(req, res, next));

module.exports = router;
