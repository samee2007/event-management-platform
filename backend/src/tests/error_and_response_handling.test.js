const assert = require('assert');
const http = require('http');
const express = require('express');
const { notFoundHandler, errorHandler } = require('../middleware/error.middleware');

async function runTests() {
  console.log('================================================================');
  console.log('  STARTING ERROR MIDDLEWARE & RESPONSE PARSING TEST SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function recordPass(name) {
    passed++;
    total++;
    console.log(`  [PASS] Test ${total}: ${name}`);
  }

  function recordFail(name, err) {
    total++;
    console.error(`  [FAIL] Test ${total}: ${name}`);
    console.error(err);
  }

  // Set up mock Express application using our error middleware
  const app = express();
  app.use(express.json());

  // Test endpoints
  app.get('/api/test/ok', (req, res) => {
    res.status(200).json({ success: true, data: { status: 'healthy' } });
  });

  app.get('/api/test/empty-204', (req, res) => {
    res.status(204).end();
  });

  app.get('/api/test/html-gateway-error', (req, res) => {
    res.status(502).type('html').send('<html><body>502 Bad Gateway</body></html>');
  });

  app.get('/api/test/custom-error', (req, res, next) => {
    const err = new Error('Custom business failure');
    err.status = 422;
    err.code = 'UNPROCESSABLE_ENTITY';
    err.details = [{ field: 'email', message: 'Domain not allowed' }];
    next(err);
  });

  app.get('/api/test/server-crash', (req, res, next) => {
    const err = new Error('Database connection string password leaked!');
    err.status = 500;
    next(err);
  });

  app.post('/api/test/echo', (req, res) => {
    res.status(200).json({ success: true, received: req.body });
  });

  // Attach error middleware
  app.use(notFoundHandler);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Helper function: mirror of frontend safeParseJsonResponse
  async function safeParseJsonResponse(res) {
    if (!res) return { data: null, rawText: '' };
    try {
      const rawText = await res.text();
      if (!rawText || !rawText.trim()) return { data: null, rawText: '' };
      try {
        return { data: JSON.parse(rawText), rawText };
      } catch {
        return { data: null, rawText };
      }
    } catch {
      return { data: null, rawText: '' };
    }
  }

  // Helper function: mirror of frontend resolveErrorMessage
  function resolveErrorMessage(res, data, defaultMsg = 'Request failed') {
    if (data?.error?.message) return data.error.message;
    if (data?.message) return data.message;
    if (!res) return 'Unable to reach the server. Please check your network connection or ensure the backend is running.';
    if (res.status === 401) return 'Invalid email or password.';
    if (res.status === 403) return 'Access denied. You do not have permission to perform this action.';
    if (res.status === 404) return 'The requested resource or endpoint was not found.';
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return 'The service is temporarily unavailable or offline. Please try again shortly.';
    }
    if (res.status >= 500) return 'An unexpected server error occurred. Please try again later.';
    return `${defaultMsg} (HTTP ${res.status}).`;
  }

  // ---------------------------------------------------------------------------
  // Test 1: Valid JSON response
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/ok`);
    assert.strictEqual(res.ok, true);
    const { data } = await safeParseJsonResponse(res);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.data.status, 'healthy');
    recordPass('Valid JSON response parsed properly');
  } catch (err) {
    recordFail('Valid JSON response parsing', err);
  }

  // ---------------------------------------------------------------------------
  // Test 2: Empty body response (204 No Content)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/empty-204`);
    assert.strictEqual(res.status, 204);
    assert.strictEqual(res.ok, true);
    const { data, rawText } = await safeParseJsonResponse(res);
    assert.strictEqual(data, null);
    assert.strictEqual(rawText, '');
    recordPass('Empty 204 response parsed without throwing Unexpected end of JSON');
  } catch (err) {
    recordFail('Empty 204 response parsing', err);
  }

  // ---------------------------------------------------------------------------
  // Test 3: HTML / Gateway error response (502 Bad Gateway)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/html-gateway-error`);
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 502);
    const { data, rawText } = await safeParseJsonResponse(res);
    assert.strictEqual(data, null);
    assert(rawText.includes('502 Bad Gateway'));
    const message = resolveErrorMessage(res, data, 'Operation failed');
    assert.strictEqual(message, 'The service is temporarily unavailable or offline. Please try again shortly.');
    recordPass('HTML 502 Bad Gateway response safely parsed and resolved to user-friendly message');
  } catch (err) {
    recordFail('HTML 502 response parsing', err);
  }

  // ---------------------------------------------------------------------------
  // Test 4: Malformed request body JSON handled by Express error middleware
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"unclosed": "string'
    });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.ok, false);
    const { data } = await safeParseJsonResponse(res);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'INVALID_JSON_PAYLOAD');
    assert.strictEqual(data.error.message, 'Malformed JSON payload provided in request body');
    assert(!data.stack, 'Stack trace must not leak');
    assert(!data.error.stack, 'Stack trace must not leak in error object');
    recordPass('Malformed JSON body caught by middleware and returns 400 INVALID_JSON_PAYLOAD without stack trace');
  } catch (err) {
    recordFail('Malformed JSON body handling', err);
  }

  // ---------------------------------------------------------------------------
  // Test 5: Route not found (404) returns consistent JSON
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/non-existent-route`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.ok, false);
    const { data } = await safeParseJsonResponse(res);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'ROUTE_NOT_FOUND');
    assert(data.error.message.includes('/api/non-existent-route'));
    assert(!data.stack, 'Stack trace must not leak');
    recordPass('404 route returns consistent JSON ROUTE_NOT_FOUND');
  } catch (err) {
    recordFail('404 route handling', err);
  }

  // ---------------------------------------------------------------------------
  // Test 6: Custom error with status code and details preserved
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/custom-error`);
    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.ok, false);
    const { data } = await safeParseJsonResponse(res);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'UNPROCESSABLE_ENTITY');
    assert.strictEqual(data.error.message, 'Custom business failure');
    assert.strictEqual(data.error.details[0].field, 'email');
    recordPass('Custom error maintains status code, error code, and validation details');
  } catch (err) {
    recordFail('Custom error handling', err);
  }

  // ---------------------------------------------------------------------------
  // Test 7: Internal Server Error (500) never leaks stack traces
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/test/server-crash`);
    assert.strictEqual(res.status, 500);
    assert.strictEqual(res.ok, false);
    const { data } = await safeParseJsonResponse(res);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'INTERNAL_SERVER_ERROR');
    assert(!data.stack, 'Root stack must not be exposed');
    assert(!data.error.stack, 'Error stack must not be exposed');
    recordPass('500 server crash returns consistent JSON without stack trace exposure');
  } catch (err) {
    recordFail('500 server crash handling', err);
  }

  // Cleanup
  await new Promise((resolve) => server.close(resolve));

  console.log('\n================================================================');
  console.log(`  TEST RESULTS: ${passed} / ${total} TESTS PASSED`);
  console.log('================================================================');

  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});

