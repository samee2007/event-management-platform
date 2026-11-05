const config = require('../config/env');

/**
 * 404 Route Not Found Middleware.
 * Returns a standardized JSON response for unmatched routes.
 */
function notFoundHandler(req, res) {
  return res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `The requested endpoint ${req.method} ${req.originalUrl} does not exist`
    }
  });
}

/**
 * Centralized Global Express Error-Handling Middleware.
 * Ensures consistent JSON responses, handles malformed JSON from body-parser,
 * standardizes error structures, and protects against leaking stack traces or internal secrets.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  // Handle malformed JSON body errors thrown by express.json() / body-parser
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON_PAYLOAD',
        message: 'Malformed JSON payload provided in request body'
      }
    });
  }

  // Resolve numerical HTTP status code
  const status =
    typeof err.status === 'number' && err.status >= 400 && err.status <= 599
      ? err.status
      : typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode <= 599
      ? err.statusCode
      : 500;

  // Resolve standardized error code
  const code = err.code || (status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST');

  // Sanitize message: never leak stack traces or raw database credentials
  let message;
  if (status >= 500) {
    console.error('Unhandled Server Error:', err);
    message = config.nodeEnv === 'development'
      ? (err.message || 'An unexpected error occurred')
      : 'An unexpected error occurred';
  } else {
    message = err.message || 'Request failed';
  }

  const errorPayload = {
    code,
    message
  };

  if (err.details && (Array.isArray(err.details) || typeof err.details === 'object')) {
    errorPayload.details = err.details;
  }

  return res.status(status).json({
    success: false,
    error: errorPayload
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};

