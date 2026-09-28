const app = require('./app');
const config = require('./config/env');
const prisma = require('./config/prisma');

const server = app.listen(config.port, () => {
  console.log(`==================================================`);
  console.log(`Event Management Platform Backend API`);
  console.log(`Environment: ${config.nodeEnv}`);
  console.log(`Listening on port: ${config.port}`);
  console.log(`Health check: http://localhost:${config.port}/api/health`);
  console.log(`==================================================`);
});

// Graceful Shutdown
const handleShutdown = async (signal) => {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    console.log('HTTP server closed.');
    try {
      await prisma.$disconnect();
      console.log('Database connection pool disconnected.');
    } catch (err) {
      console.error('Error during database disconnect:', err);
    }
    process.exit(0);
  });

  // Force shutdown after timeout
  setTimeout(() => {
    console.error('Forceful shutdown triggered after timeout.');
    process.exit(1);
  }, 10000);
};

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

module.exports = server;
