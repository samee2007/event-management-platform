const express = require('express');
const config = require('../config/env');

const router = express.Router();

/**
 * @route   GET /api/health
 * @desc    Basic backend and service health check
 * @access  Public
 */
router.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'healthy',
    message: 'Centralized College Society Event Management Platform API is running',
    environment: config.nodeEnv,
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
