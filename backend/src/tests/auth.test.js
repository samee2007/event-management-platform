const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const app = require('../app');
const prisma = require('../config/prisma');
const config = require('../config/env');
const { hashPassword, comparePassword } = require('../utils/password');
const { signAccessToken, verifyAccessToken } = require('../utils/jwt');
const { validateLoginInput, validateForgotPasswordInput, validateResetPasswordInput } = require('../utils/validation');
const emailService = require('../services/email.service');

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
 * 11. Coordinator user logs in and accesses student endpoints as STUDENT (200 OK)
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
      name: 'Sam Coordinator',
      email: 'coordinator@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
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

  // Intercept prisma and emailService for predictable test execution
  const originalFindUnique = prisma.user.findUnique;
  const originalFindFirst = prisma.user.findFirst;
  const originalUpdate = prisma.user.update;
  const originalSendEmail = emailService.sendPasswordResetEmail;

  const dispatchedEmails = [];
  emailService.sendPasswordResetEmail = async (params) => {
    dispatchedEmails.push(params);
    return { success: true, messageId: 'test-email-msg-id-123' };
  };

  prisma.user.findUnique = async ({ where }) => {
    if (where.email) {
      return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    }
    if (where.id) {
      return mockUsers.find((u) => u.id === where.id) || null;
    }
    return null;
  };

  prisma.user.findFirst = async ({ where }) => {
    if (where.resetPasswordToken) {
      return mockUsers.find((u) => {
        if (u.resetPasswordToken !== where.resetPasswordToken) return false;
        if (where.resetPasswordExpires?.gt) {
          return u.resetPasswordExpires && u.resetPasswordExpires > where.resetPasswordExpires.gt;
        }
        return true;
      }) || null;
    }
    return null;
  };

  prisma.user.update = async ({ where, data }) => {
    const user = mockUsers.find((u) => u.id === where.id);
    if (!user) throw new Error('User not found');
    Object.assign(user, data);
    return user;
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
  // Scenario 11: Coordinator User Operates as STUDENT on Core Auth
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/test/student`, {
      headers: { Authorization: `Bearer ${coordinatorToken}` }
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'Coordinator user accessing student endpoint must return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.user.role, 'STUDENT');
    recordPass('Scenario 11: Coordinator user logs in and accesses student endpoints as STUDENT');
  } catch (err) {
    recordFail('Scenario 11: Coordinator user as STUDENT access', err);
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

  // ---------------------------------------------------------------------------
  // 4. FORGOT & RESET PASSWORD VERIFICATION SCENARIOS
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Executing Forgot & Reset Password Verification Scenarios ---');

  let studentResetToken = '';

  // Scenario 16: Existing Account Reset Request
  try {
    dispatchedEmails.length = 0;
    const res = await fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@college.edu' })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'Existing account forgot-password must return 200');
    assert.strictEqual(body.success, true);
    assert(body.message, 'Must return a confirmation message');
    assert.strictEqual(body.token, undefined, 'Must NEVER return raw reset token in response');
    assert.strictEqual(body.data, undefined, 'Must NEVER return user or token data in response');

    const studentUser = mockUsers.find((u) => u.email === 'student@college.edu');
    assert(studentUser.resetPasswordToken, 'Stored reset token hash must exist on user');
    assert.strictEqual(studentUser.resetPasswordToken.length, 64, 'Stored token must be a 64-char hex SHA-256 hash');
    assert(studentUser.resetPasswordExpires instanceof Date, 'Token expiry must be a Date');
    assert(studentUser.resetPasswordExpires > new Date(), 'Token expiry must be in the future');

    assert.strictEqual(dispatchedEmails.length, 1, 'Exactly one password reset email must be dispatched');
    assert.strictEqual(dispatchedEmails[0].to, 'student@college.edu');
    assert(dispatchedEmails[0].resetUrl.includes('resetToken='), 'Email must contain resetUrl with resetToken parameter');

    // Extract raw token from resetUrl for subsequent tests
    const resetUrlObj = new URL(dispatchedEmails[0].resetUrl);
    studentResetToken = resetUrlObj.searchParams.get('resetToken');
    assert(studentResetToken && studentResetToken.length === 64, 'Extracted raw token must be 64-char hex string');

    recordPass('Scenario 16: Existing account reset request generates generic response and dispatches email');
  } catch (err) {
    recordFail('Scenario 16: Existing account reset request', err);
  }

  // Scenario 17: Unknown Email Returns Same Generic Response
  try {
    const emailCountBefore = dispatchedEmails.length;
    const res = await fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unknown_ghost_account@college.edu' })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'Non-existent account forgot-password must return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(
      body.message,
      'If an account exists with that email, a password reset link has been sent.',
      'Must return identical generic response to prevent account enumeration'
    );
    assert.strictEqual(dispatchedEmails.length, emailCountBefore, 'No email must be dispatched for non-existent account');
    recordPass('Scenario 17: Unknown email returns identical generic response without dispatching email');
  } catch (err) {
    recordFail('Scenario 17: Unknown email returns same generic response', err);
  }

  // Scenario 18: Reset Password with Invalid Token
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'invalid_token_12345678901234567890123456789012',
        newPassword: 'BrandNewPass123!'
      })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 400, 'Invalid reset token must return HTTP 400');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'INVALID_OR_EXPIRED_TOKEN');
    recordPass('Scenario 18: Invalid reset token rejected with 400 INVALID_OR_EXPIRED_TOKEN');
  } catch (err) {
    recordFail('Scenario 18: Reset password with invalid token', err);
  }

  // Scenario 19: Reset Password with Expired Token
  try {
    const studentUser = mockUsers.find((u) => u.email === 'student@college.edu');
    const originalExpiry = studentUser.resetPasswordExpires;
    studentUser.resetPasswordExpires = new Date(Date.now() - 60000); // 1 minute in the past

    const res = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: studentResetToken,
        newPassword: 'BrandNewPass123!'
      })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 400, 'Expired reset token must return HTTP 400');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'INVALID_OR_EXPIRED_TOKEN');

    // Restore valid expiry for subsequent tests
    studentUser.resetPasswordExpires = originalExpiry;
    recordPass('Scenario 19: Expired reset token rejected with 400 INVALID_OR_EXPIRED_TOKEN');
  } catch (err) {
    recordFail('Scenario 19: Reset password with expired token', err);
  }

  // Scenario 20: Successful Password Update
  const brandNewPassword = 'BrandNewSecurePass456!';
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: studentResetToken,
        newPassword: brandNewPassword
      })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 200, 'Successful password reset must return HTTP 200');
    assert.strictEqual(body.success, true);
    assert(body.message, 'Response must include success message');

    const studentUser = mockUsers.find((u) => u.email === 'student@college.edu');
    assert.strictEqual(studentUser.resetPasswordToken, null, 'Reset token hash must be cleared upon success');
    assert.strictEqual(studentUser.resetPasswordExpires, null, 'Reset token expiry must be cleared upon success');

    const passMatches = await comparePassword(brandNewPassword, studentUser.passwordHash);
    assert.strictEqual(passMatches, true, 'User passwordHash in database must match new password');

    recordPass('Scenario 20: Successful password update changes password and clears reset token');
  } catch (err) {
    recordFail('Scenario 20: Successful password update', err);
  }

  // Scenario 21: Token Invalidation and Single-Use / Reuse Rejection
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: studentResetToken,
        newPassword: 'AnotherPassword789!'
      })
    });
    const body = await res.json();

    assert.strictEqual(res.status, 400, 'Reusing an already-consumed token must return HTTP 400');
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'INVALID_OR_EXPIRED_TOKEN');
    recordPass('Scenario 21: Token invalidation and single-use enforcement rejects reuse');
  } catch (err) {
    recordFail('Scenario 21: Token invalidation and reuse rejection', err);
  }

  // Scenario 22: Login Succeeds with New Password and Fails with Old Password
  try {
    // Old password fails
    const oldLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@college.edu', password: testPassword })
    });
    const oldBody = await oldLoginRes.json();
    assert.strictEqual(oldLoginRes.status, 401, 'Old password must be rejected with 401');
    assert.strictEqual(oldBody.error.code, 'INVALID_CREDENTIALS');

    // New password succeeds
    const newLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@college.edu', password: brandNewPassword })
    });
    const newBody = await newLoginRes.json();
    assert.strictEqual(newLoginRes.status, 200, 'New password must succeed with 200');
    assert.strictEqual(newBody.success, true);
    assert(newBody.data.accessToken, 'Access token must be returned for new credentials');
    recordPass('Scenario 22: Login succeeds with new password and fails with old password');
  } catch (err) {
    recordFail('Scenario 22: Login with new and old password', err);
  }

  // Scenario 23: Input Validation for Forgot and Reset Password
  try {
    // Bad email in forgot password
    const res1 = await fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' })
    });
    const body1 = await res1.json();
    assert.strictEqual(res1.status, 400);
    assert.strictEqual(body1.error.code, 'VALIDATION_ERROR');

    // Short password in reset password
    const res2 = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: '1234567890123456', newPassword: '123' })
    });
    const body2 = await res2.json();
    assert.strictEqual(res2.status, 400);
    assert.strictEqual(body2.error.code, 'VALIDATION_ERROR');

    // Missing token in reset password
    const res3 = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: '', newPassword: 'ValidPassword123!' })
    });
    const body3 = await res3.json();
    assert.strictEqual(res3.status, 400);
    assert.strictEqual(body3.error.code, 'VALIDATION_ERROR');

    recordPass('Scenario 23: Input validation rules enforced on forgot and reset password endpoints');
  } catch (err) {
    recordFail('Scenario 23: Input validation for forgot and reset password', err);
  }

  // ---------------------------------------------------------------------------
  // 5. GLOBAL ERROR HANDLING & SAFE RESPONSE PARSING
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Global Error Handling & Safe Response Parsing ---');

  // Scenario 24: Malformed raw JSON payload returns 400 INVALID_JSON_PAYLOAD without stack trace
  try {
    const rawRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": "broken-json-no-closing-brace'
    });
    const rawBody = await rawRes.json();
    assert.strictEqual(rawRes.status, 400, 'Malformed JSON must return 400');
    assert.strictEqual(rawBody.success, false, 'Must have success: false');
    assert.strictEqual(rawBody.error.code, 'INVALID_JSON_PAYLOAD');
    assert(!rawBody.stack, 'Must not expose stack traces');
    assert(!rawBody.error.stack, 'Must not expose stack traces in error object');
    recordPass('Scenario 24: Malformed JSON payload safely caught by error middleware (400 INVALID_JSON_PAYLOAD)');
  } catch (err) {
    recordFail('Scenario 24: Malformed JSON payload handling', err);
  }

  // Scenario 25: Unmatched endpoint returns standardized 404 ROUTE_NOT_FOUND
  try {
    const notFoundRes = await fetch(`${baseUrl}/api/v1/non-existent-endpoint`, {
      method: 'GET'
    });
    const notFoundBody = await notFoundRes.json();
    assert.strictEqual(notFoundRes.status, 404, 'Non-existent route must return 404');
    assert.strictEqual(notFoundBody.success, false);
    assert.strictEqual(notFoundBody.error.code, 'ROUTE_NOT_FOUND');
    assert(!notFoundBody.stack, 'Must not expose stack traces');
    recordPass('Scenario 25: Unmatched route returns standardized 404 ROUTE_NOT_FOUND');
  } catch (err) {
    recordFail('Scenario 25: Unmatched route handling', err);
  }

  // Scenario 26: Safe response parser simulation handles empty response without JSON syntax error
  try {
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

    const mockEmptyResponse = {
      status: 504,
      ok: false,
      text: async () => ''
    };
    const parsedEmpty = await safeParseJsonResponse(mockEmptyResponse);
    assert.strictEqual(parsedEmpty.data, null);
    assert.strictEqual(parsedEmpty.rawText, '');
    recordPass('Scenario 26: Safe response parser handles empty body without throwing "Unexpected end of JSON input"');
  } catch (err) {
    recordFail('Scenario 26: Safe response parser for empty body', err);
  }

  // Scenario 27: Safe response parser simulation handles HTML / non-JSON and resolves user-friendly error
  try {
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

    function resolveErrorMessage(res, data, defaultMsg = 'Request failed') {
      if (data?.error?.message) return data.error.message;
      if (data?.message) return data.message;
      if (!res) return 'Unable to reach the server. Please check your network connection.';
      if (res.status === 401) return 'Invalid email or password.';
      if (res.status === 403) return 'Access denied. You do not have permission to perform this action.';
      if (res.status === 404) return 'The requested resource or endpoint was not found.';
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        return 'The service is temporarily unavailable or offline. Please try again shortly.';
      }
      if (res.status >= 500) return 'An unexpected server error occurred. Please try again later.';
      return `${defaultMsg} (HTTP ${res.status}).`;
    }

    const mockHtmlResponse = {
      status: 502,
      ok: false,
      text: async () => '<html><body>502 Bad Gateway</body></html>'
    };
    const parsedHtml = await safeParseJsonResponse(mockHtmlResponse);
    assert.strictEqual(parsedHtml.data, null);
    assert(parsedHtml.rawText.includes('502 Bad Gateway'));
    const resolvedMsg = resolveErrorMessage(mockHtmlResponse, parsedHtml.data);
    assert.strictEqual(resolvedMsg, 'The service is temporarily unavailable or offline. Please try again shortly.');
    recordPass('Scenario 27: Safe response parser handles HTML / non-JSON responses and resolves user-friendly message');
  } catch (err) {
    recordFail('Scenario 27: Safe response parser for HTML/non-JSON', err);
  }

  // Cleanup
  prisma.user.findUnique = originalFindUnique;
  prisma.user.findFirst = originalFindFirst;
  prisma.user.update = originalUpdate;
  emailService.sendPasswordResetEmail = originalSendEmail;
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
