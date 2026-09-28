const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const app = require('../app');
const prisma = require('../config/prisma');
const config = require('../config/env');
const { hashPassword, comparePassword } = require('../utils/password');
const { signAccessToken, verifyAccessToken } = require('../utils/jwt');
const { validateLoginInput } = require('../utils/validation');

/**
 * PHASE 2: AUTHENTICATION + ROLE-BASED ACCESS CONTROL (RBAC) TEST SUITE
 *
 * Covers all 13 test scenarios specified in Section 19 of Phase 2 requirements:
 *  1. Valid login
 *  2. Invalid password
 *  3. Invalid / nonexistent credentials (preventing user enumeration)
 *  4. Missing Authorization header
 *  5. Invalid JWT token
 *  6. Expired JWT token handling
 *  7. Valid STUDENT access to student test endpoint
 *  8. STUDENT attempting ADMIN endpoint (403 Forbidden)
 *  9. ADMIN accessing ADMIN endpoint (200 OK)
 * 10. COMMUNITY_HEAD accessing COMMUNITY_HEAD endpoint (200 OK)
 * 11. ATTENDANCE_COORDINATOR accessing attendance-coordinator endpoint (200 OK)
 * 12. Inactive user rejection (403 Forbidden)
 * 13. /auth/me safe profile retrieval
 * Plus:
 * 14. Validation edge cases (invalid email, missing password)
 * 15. Health endpoints verification (/api/health and /api/v1/health)
 */

async function runTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 2 AUTHENTICATION & RBAC TEST SUITE');
  console.log('================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function recordPass(testName) {
    passedTests++;
    totalTests++;
    console.log(`  [PASS] Test ${totalTests}: ${testName}`);
  }

  function recordFail(testName, error) {
    totalTests++;
    console.error(`  [FAIL] Test ${totalTests}: ${testName}`);
    console.error(error);
  }

  // ---------------------------------------------------------------------------
  // 1. UNIT TESTS: UTILITIES & ENCRYPTION
  // ---------------------------------------------------------------------------
  console.log('--- 1. Utility & Security Validation ---');

  // Password hashing and comparison
  try {
    const rawPass = 'SecureP@ssw0rd!';
    const hashed = await hashPassword(rawPass);
    assert.notStrictEqual(hashed, rawPass, 'Hashed password must not match plaintext');
    assert(hashed.startsWith('$2'), 'Bcrypt hash must start with $2');

    const isValid = await comparePassword(rawPass, hashed);
    assert.strictEqual(isValid, true, 'comparePassword must return true for matching password');

    const isInvalid = await comparePassword('WrongPassword!', hashed);
    assert.strictEqual(isInvalid, false, 'comparePassword must return false for mismatch');
    recordPass('Bcrypt password hashing and secure comparison');
  } catch (err) {
    recordFail('Bcrypt password hashing and secure comparison', err);
  }

  // JWT signing and verification
  try {
    const payload = { userId: '11111111-1111-1111-1111-111111111111', role: 'STUDENT' };
    const token = signAccessToken(payload);
    assert(typeof token === 'string' && token.length > 20, 'Token must be a valid JWT string');

    const decoded = verifyAccessToken(token);
    assert.strictEqual(decoded.userId, payload.userId, 'Decoded userId must match');
    assert.strictEqual(decoded.role, payload.role, 'Decoded role must match');
    assert(!decoded.password, 'Token must not leak sensitive data');
    recordPass('JWT token signing and verification with minimal claims');
  } catch (err) {
    recordFail('JWT token signing and verification with minimal claims', err);
  }

  // Input validation
  try {
    const valid = validateLoginInput({ email: 'test@college.edu', password: 'password123' });
    assert.strictEqual(valid.isValid, true, 'Valid input must pass');

    const missingEmail = validateLoginInput({ password: 'password123' });
    assert.strictEqual(missingEmail.isValid, false, 'Missing email must fail');

    const invalidEmail = validateLoginInput({ email: 'not-an-email', password: 'password123' });
    assert.strictEqual(invalidEmail.isValid, false, 'Invalid email format must fail');

    const missingPassword = validateLoginInput({ email: 'test@college.edu' });
    assert.strictEqual(missingPassword.isValid, false, 'Missing password must fail');
    recordPass('Login input validation utility');
  } catch (err) {
    recordFail('Login input validation utility', err);
  }

  // ---------------------------------------------------------------------------
  // 2. HTTP SERVER SETUP & TEST MOCK DATABASE REPOSITORY
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Setting Up Test HTTP Server & Controlled Accounts ---');

  const testPassword = 'TestPassword123!';
  const testPasswordHash = await hashPassword(testPassword);

  // Controlled test account fixtures
  const mockUsers = [
    {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      name: 'Admin User',
      email: 'admin@college.edu',
      passwordHash: testPasswordHash,
      role: 'ADMIN',
      isActive: true
    },
    {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      name: 'Community Head User',
      email: 'head@college.edu',
      passwordHash: testPasswordHash,
      role: 'COMMUNITY_HEAD',
      isActive: true
    },
    {
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      name: 'Student User',
      email: 'student@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      name: 'Attendance Coordinator User',
      email: 'coordinator@college.edu',
      passwordHash: testPasswordHash,
      role: 'ATTENDANCE_COORDINATOR',
      isActive: true
    },
    {
      id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      name: 'Inactive Student',
      email: 'inactive@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: false
    }
  ];

  // Intercept prisma.user.findUnique for predictable test execution
  const originalFindUnique = prisma.user.findUnique;
  prisma.user.findUnique = async ({ where }) => {
    if (where.email) {
      return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    }
    if (where.id) {
      return mockUsers.find((u) => u.id === where.id) || null;
    }
    return null;
  };

  // Start test server on ephemeral port
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server running at ${baseUrl}\n`);

  console.log('--- 3. Executing Required 13 Verification Scenarios ---');

  let adminToken = '';
  let headToken = '';
  let studentToken = '';
  let coordinatorToken = '';
  let inactiveToken = '';

  // ---------------------------------------------------------------------------
  // Scenario 1: Valid Login
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@college.edu', password: testPassword })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'Valid login should return HTTP 200');
    assert.strictEqual(body.success, true, 'success field should be true');
    assert(body.data.accessToken, 'Response must include accessToken');
    assert.strictEqual(body.data.user.email, 'student@college.edu', 'User email must match');
    assert.strictEqual(body.data.user.role, 'STUDENT', 'User role must be STUDENT');
    assert.strictEqual(body.data.user.password, undefined, 'password must never be returned');
    assert.strictEqual(body.data.user.passwordHash, undefined, 'passwordHash must never be returned');

    studentToken = body.data.accessToken;
    recordPass('Scenario 1: Valid login returns 200, JWT token, and safe user data without credentials');
  } catch (err) {
    recordFail('Scenario 1: Valid login', err);
  }

  // Pre-generate other role tokens for subsequent tests
  try {
    // Admin login
    const resAdmin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@college.edu', password: testPassword })
    });
    const bodyAdmin = await resAdmin.json();
    adminToken = bodyAdmin.data.accessToken;

    // Head login
    const resHead = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'head@college.edu', password: testPassword })
    });
    const bodyHead = await resHead.json();
    headToken = bodyHead.data.accessToken;

    // Coordinator login
    const resCoord = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'coordinator@college.edu', password: testPassword })
    });
    const bodyCoord = await resCoord.json();
    coordinatorToken = bodyCoord.data.accessToken;
  } catch (err) {
    console.error('Error pre-generating role tokens:', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 2: Invalid Password
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@college.edu', password: 'WrongPassword999!' })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 401, 'Invalid password should return HTTP 401');
    assert.strictEqual(body.success, false, 'success should be false');
    assert.strictEqual(body.error.code, 'INVALID_CREDENTIALS', 'error code should be INVALID_CREDENTIALS');
    assert.strictEqual(body.error.message, 'Invalid email or password', 'Generic error message expected');
    recordPass('Scenario 2: Invalid password returns 401 with generic INVALID_CREDENTIALS');
  } catch (err) {
    recordFail('Scenario 2: Invalid password', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 3: Nonexistent Credentials (Identical response to Scenario 2)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent.user@college.edu', password: 'AnyPassword123!' })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 401, 'Nonexistent email should return HTTP 401');
    assert.strictEqual(body.success, false, 'success should be false');
    assert.strictEqual(body.error.code, 'INVALID_CREDENTIALS', 'error code should be INVALID_CREDENTIALS');
    assert.strictEqual(body.error.message, 'Invalid email or password', 'Should prevent email enumeration');
    recordPass('Scenario 3: Nonexistent email returns identical 401 to prevent user enumeration');
  } catch (err) {
    recordFail('Scenario 3: Nonexistent credentials', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 4: Missing Authorization Header
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/me`);
    const body = await res.json();

    assert.strictEqual(res.status, 401, 'Missing auth header must return HTTP 401');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'MISSING_TOKEN');
    recordPass('Scenario 4: Missing Authorization header rejected with 401 MISSING_TOKEN');
  } catch (err) {
    recordFail('Scenario 4: Missing Authorization header', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 5: Invalid JWT
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: 'Bearer this.is.an.invalid.jwt.token' }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 401, 'Invalid token must return HTTP 401');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'INVALID_TOKEN');
    recordPass('Scenario 5: Malformed or invalid JWT token rejected with 401 INVALID_TOKEN');
  } catch (err) {
    recordFail('Scenario 5: Invalid JWT', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 6: Expired JWT
  // ---------------------------------------------------------------------------
  try {
    // Generate an intentionally expired token (-10 seconds)
    const expiredToken = jwt.sign(
      { userId: 'cccccccc-cccc-cccc-cccc-cccccccccccc', role: 'STUDENT' },
      config.jwtSecret,
      { expiresIn: -10 }
    );

    const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 401, 'Expired token must return HTTP 401');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'TOKEN_EXPIRED');
    recordPass('Scenario 6: Expired JWT token properly rejected with 401 TOKEN_EXPIRED');
  } catch (err) {
    recordFail('Scenario 6: Expired JWT', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 7: Valid STUDENT Access
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/student`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'STUDENT token accessing student endpoint must return HTTP 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.user.role, 'STUDENT');
    recordPass('Scenario 7: Valid STUDENT token successfully accesses student test endpoint');
  } catch (err) {
    recordFail('Scenario 7: Valid STUDENT access', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 8: STUDENT Attempting ADMIN Endpoint (RBAC Rejection)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/admin`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 403, 'STUDENT accessing ADMIN endpoint must return HTTP 403');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass('Scenario 8: STUDENT attempting ADMIN endpoint properly rejected with 403 FORBIDDEN');
  } catch (err) {
    recordFail('Scenario 8: STUDENT attempting ADMIN endpoint', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 9: ADMIN Accessing ADMIN Endpoint
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/admin`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'ADMIN accessing admin endpoint must return HTTP 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.user.role, 'ADMIN');
    recordPass('Scenario 9: ADMIN token successfully accesses ADMIN test endpoint');
  } catch (err) {
    recordFail('Scenario 9: ADMIN accessing ADMIN endpoint', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 10: COMMUNITY_HEAD Accessing COMMUNITY_HEAD Endpoint
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/community-head`, {
      headers: { Authorization: `Bearer ${headToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'COMMUNITY_HEAD accessing community-head endpoint must return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.user.role, 'COMMUNITY_HEAD');
    recordPass('Scenario 10: COMMUNITY_HEAD successfully accesses COMMUNITY_HEAD endpoint');
  } catch (err) {
    recordFail('Scenario 10: COMMUNITY_HEAD accessing COMMUNITY_HEAD endpoint', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 11: ATTENDANCE_COORDINATOR Accessing Its Endpoint
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/attendance-coordinator`, {
      headers: { Authorization: `Bearer ${coordinatorToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'ATTENDANCE_COORDINATOR accessing coordinator endpoint must return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.user.role, 'ATTENDANCE_COORDINATOR');
    recordPass('Scenario 11: ATTENDANCE_COORDINATOR successfully accesses coordinator endpoint');
  } catch (err) {
    recordFail('Scenario 11: ATTENDANCE_COORDINATOR accessing its endpoint', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 12: Inactive User Rejection
  // ---------------------------------------------------------------------------
  try {
    // 12a: Attempting login with inactive user
    const resLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'inactive@college.edu', password: testPassword })
    });
    const bodyLogin = await resLogin.json();
    assert.strictEqual(resLogin.status, 403, 'Inactive account login should return 403');
    assert.strictEqual(bodyLogin.error.code, 'USER_INACTIVE');

    // 12b: Token created before deactivation attempting protected endpoint
    const inactiveUserToken = signAccessToken({
      userId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      role: 'STUDENT'
    });
    const resAuth = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${inactiveUserToken}` }
    });
    const bodyAuth = await resAuth.json();
    assert.strictEqual(resAuth.status, 403, 'Inactive account token must be rejected with 403');
    assert.strictEqual(bodyAuth.error.code, 'USER_INACTIVE');

    recordPass('Scenario 12: Inactive accounts rejected during both login and token verification (403)');
  } catch (err) {
    recordFail('Scenario 12: Inactive user rejection', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 13: /auth/me Safe Profile Retrieval
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, '/auth/me should return HTTP 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.id, 'cccccccc-cccc-cccc-cccc-cccccccccccc');
    assert.strictEqual(body.data.email, 'student@college.edu');
    assert.strictEqual(body.data.role, 'STUDENT');
    assert.strictEqual(body.data.password, undefined, 'password must not be in /auth/me');
    assert.strictEqual(body.data.passwordHash, undefined, 'passwordHash must not be in /auth/me');
    recordPass('Scenario 13: /auth/me returns safe authenticated user profile');
  } catch (err) {
    recordFail('Scenario 13: /auth/me', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 14: Validation Errors (400 Bad Request)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bad-email-format', password: '' })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 400, 'Invalid input should return HTTP 400');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    assert(Array.isArray(body.error.details), 'details should contain validation errors');
    recordPass('Scenario 14: Malformed login payload rejected with 400 VALIDATION_ERROR');
  } catch (err) {
    recordFail('Scenario 14: Validation errors', err);
  }

  // ---------------------------------------------------------------------------
  // Scenario 15: Existing Health Endpoints Integrity
  // ---------------------------------------------------------------------------
  try {
    const res1 = await fetch(`${baseUrl}/api/health`);
    const body1 = await res1.json();
    assert.strictEqual(res1.status, 200, '/api/health must return 200');
    assert.strictEqual(body1.success, true);

    const res2 = await fetch(`${baseUrl}/api/v1/health`);
    const body2 = await res2.json();
    assert.strictEqual(res2.status, 200, '/api/v1/health must return 200');
    assert.strictEqual(body2.success, true);
    recordPass('Scenario 15: Existing health check endpoints preserved (/api/health and /api/v1/health)');
  } catch (err) {
    recordFail('Scenario 15: Health check endpoints', err);
  }

  // Cleanup
  prisma.user.findUnique = originalFindUnique;
  await new Promise((resolve) => server.close(resolve));

  console.log('\n================================================================');
  console.log(`  TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test suite failure:', err);
  process.exit(1);
});
