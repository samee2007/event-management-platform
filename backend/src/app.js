const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const communityRoutes = require('./routes/community.routes');
const eventRoutes = require('./routes/event.routes');
const registrationRoutes = require('./routes/registration.routes');
const attendanceRoutes = require('./routes/attendance.routes');
const certificateRoutes = require('./routes/certificate.routes');
const feedbackRoutes = require('./routes/feedback.routes');
const notificationRoutes = require('./routes/notification.routes');
const teamRoutes = require('./routes/team.routes');

const app = express();

// Middleware
app.use(cors({
  origin: config.clientUrl,
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/health', healthRoutes);
app.use('/api/v1/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/communities', communityRoutes);
app.use('/api/v1/communities', communityRoutes);
app.use('/api/events', attendanceRoutes);
app.use('/api/v1/events', attendanceRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/v1/events', eventRoutes);
app.use('/api/registrations', registrationRoutes);
app.use('/api/v1/registrations', registrationRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/v1/teams', teamRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/v1/certificates', certificateRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/v1/feedback', feedbackRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/v1/notifications', notificationRoutes);

// Root route
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Centralized College Society Event Management Platform Backend API',
    docs: '/api/v1/health'
  });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `The requested endpoint ${req.method} ${req.originalUrl} does not exist`
    }
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(err.status || 500).json({
    success: false,
    error: {
      code: err.code || 'INTERNAL_SERVER_ERROR',
      message: config.nodeEnv === 'development' ? err.message : 'An unexpected error occurred'
    }
  });
});

module.exports = app;
