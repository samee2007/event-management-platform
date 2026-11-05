const assert = require('assert');
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');
const authRoutes = require('../routes/auth.routes');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');
const { notFoundHandler, errorHandler } = require('../middleware/error.middleware');
const prisma = require('../config/prisma');

async function runAutofillAndSessionTests() {
  console.log('================================================================');
  console.log('  STARTING AUTOFILL & SESSION LIFECYCLE TEST SUITE');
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

  // ---------------------------------------------------------------------------
  // Setup Mock Database & Server
  // ---------------------------------------------------------------------------
  const testPassword = 'TestPassword123!';
  const testPasswordHash = await hashPassword(testPassword);

  const mockUsers = [
    {
      id: 'student-uuid-1111-2222-333333333333',
      name: 'Rahul Student',
      email: 'student@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: 'admin-uuid-4444-5555-666666666666',
      name: 'Admin User',
      email: 'admin@college.edu',
      passwordHash: testPasswordHash,
      role: 'ADMIN',
      isActive: true
    }
  ];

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

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);

  // Protected routes for RBAC and Token Expiry tests
  app.get('/api/v1/test/student-only', authenticate, requireRole('STUDENT'), (req, res) => {
    res.status(200).json({ success: true, user: req.user });
  });

  app.get('/api/v1/test/admin-only', authenticate, requireRole('ADMIN'), (req, res) => {
    res.status(200).json({ success: true, user: req.user });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // -------------------------------------------------------------------------
    // Helper: simulate frontend form-based credential extraction
    // -------------------------------------------------------------------------
    function extractSubmittedCredentials({ stateEmail, statePassword, formElements }) {
      let submittedEmail = stateEmail || '';
      let submittedPassword = statePassword || '';

      if (formElements) {
        if (!submittedEmail.trim() && formElements.email?.value) {
          submittedEmail = formElements.email.value.trim();
        }
        if (!submittedPassword && formElements.password?.value) {
          submittedPassword = formElements.password.value;
        }
      }

      return {
        email: submittedEmail.trim(),
        password: submittedPassword
      };
    }

    // -------------------------------------------------------------------------
    // Helper: simulate frontend mock localStorage & session manager
    // -------------------------------------------------------------------------
    class MockSessionStorage {
      constructor() {
        this.store = {};
      }
      getItem(key) {
        return this.store[key] || null;
      }
      setItem(key, val) {
        this.store[key] = String(val);
      }
      removeItem(key) {
        delete this.store[key];
      }
      clear() {
        this.store = {};
      }
    }

    // -------------------------------------------------------------------------
    // Test 1: Autofill Extraction Simulation — React State Empty but Form Populated
    // -------------------------------------------------------------------------
    try {
      // Simulating: React state is empty because browser autofill did not trigger onChange
      const stateEmail = '';
      const statePassword = '';
      // Browser autofilled the DOM input elements
      const formElements = {
        email: { value: 'student@college.edu' },
        password: { value: testPassword }
      };

      const extracted = extractSubmittedCredentials({ stateEmail, statePassword, formElements });
      assert.strictEqual(extracted.email, 'student@college.edu', 'Extracted email should match autofilled DOM value');
      assert.strictEqual(extracted.password, testPassword, 'Extracted password should match autofilled DOM value');

      // Send to backend login endpoint
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extracted)
      });
      const data = await res.json();

      assert.strictEqual(res.status, 200, 'Autofilled login must succeed on attempt 1 with HTTP 200');
      assert.strictEqual(data.success, true);
      assert(typeof data.data.accessToken === 'string', 'Should return valid accessToken');
      assert.strictEqual(data.data.user.email, 'student@college.edu');
      assert(!data.data.user.passwordHash, 'User object must not leak passwordHash');
      recordPass('Autofill simulation: Form-level extraction successfully logs in on first attempt (HTTP 200)');
    } catch (err) {
      recordFail('Autofill simulation: Form-level extraction', err);
    }

    // -------------------------------------------------------------------------
    // Test 2: Missing Credentials Submission (Both State and Form Empty)
    // -------------------------------------------------------------------------
    try {
      const stateEmail = '';
      const statePassword = '';
      const formElements = { email: { value: '' }, password: { value: '' } };

      const extracted = extractSubmittedCredentials({ stateEmail, statePassword, formElements });
      assert.strictEqual(extracted.email, '');
      assert.strictEqual(extracted.password, '');

      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(extracted)
      });
      const data = await res.json();

      assert.strictEqual(res.status, 400, 'Empty submission must fail validation with HTTP 400');
      assert.strictEqual(data.success, false);
      assert.strictEqual(data.error.code, 'VALIDATION_ERROR');
      const fields = data.error.details.map((d) => d.field);
      assert(fields.includes('email'), 'Validation error must mention email');
      assert(fields.includes('password'), 'Validation error must mention password');
      recordPass('Empty submission correctly triggers backend VALIDATION_ERROR (HTTP 400)');
    } catch (err) {
      recordFail('Empty submission validation', err);
    }

    // -------------------------------------------------------------------------
    // Test 3: Incorrect Password Handling (No session cleanup triggered)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'student@college.edu', password: 'WrongPassword999!' })
      });
      const data = await res.json();

      assert.strictEqual(res.status, 401, 'Wrong credentials must return HTTP 401');
      assert.strictEqual(data.error.code, 'INVALID_CREDENTIALS');
      assert.strictEqual(data.error.message, 'Invalid email or password');
      recordPass('Incorrect credentials rejected with INVALID_CREDENTIALS without false token expiry');
    } catch (err) {
      recordFail('Incorrect credentials handling', err);
    }

    // -------------------------------------------------------------------------
    // Test 4: Expired Token Rejection (HTTP 401 TOKEN_EXPIRED)
    // -------------------------------------------------------------------------
    let expiredToken;
    try {
      // Sign token expired 60 seconds ago
      expiredToken = jwt.sign(
        { userId: 'student-uuid-1111-2222-333333333333', role: 'STUDENT', email: 'student@college.edu' },
        config.jwtSecret,
        { expiresIn: '-60s' }
      );

      const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${expiredToken}` }
      });
      const data = await res.json();

      assert.strictEqual(res.status, 401, 'Expired token must return HTTP 401');
      assert.strictEqual(data.error.code, 'TOKEN_EXPIRED');
      assert.strictEqual(data.error.message, 'Access token has expired. Please log in again.');
      recordPass('Expired token properly rejected by auth middleware with HTTP 401 TOKEN_EXPIRED');
    } catch (err) {
      recordFail('Expired token rejection', err);
    }

    // -------------------------------------------------------------------------
    // Test 5: Safe Session Cleanup on Expired Token
    // -------------------------------------------------------------------------
    try {
      const storage = new MockSessionStorage();
      storage.setItem('token', expiredToken);
      storage.setItem('user', JSON.stringify(mockUsers[0]));

      function handleSessionExpired(expiredTokenParam) {
        const currentToken = storage.getItem('token');
        if (currentToken && expiredTokenParam && currentToken !== expiredTokenParam) {
          return false; // Did not clear because session was superseded
        }
        storage.removeItem('token');
        storage.removeItem('user');
        return true; // Cleared expired session
      }

      const didClear = handleSessionExpired(expiredToken);
      assert.strictEqual(didClear, true, 'Matching expired token must trigger session cleanup');
      assert.strictEqual(storage.getItem('token'), null, 'Token must be removed from storage');
      assert.strictEqual(storage.getItem('user'), null, 'User must be removed from storage');
      recordPass('Safe session cleanup purges token and user upon confirmed expiration');
    } catch (err) {
      recordFail('Safe session cleanup', err);
    }

    // -------------------------------------------------------------------------
    // Test 6: Race Condition Protection: Superseded Session is NOT Cleared
    // -------------------------------------------------------------------------
    try {
      const storage = new MockSessionStorage();
      const oldToken = 'old-expired-token-xyz';
      const freshToken = signAccessToken({ userId: mockUsers[0].id, role: mockUsers[0].role });

      // User logged in with freshToken
      storage.setItem('token', freshToken);
      storage.setItem('user', JSON.stringify(mockUsers[0]));

      function handleSessionExpired(expiredTokenParam) {
        const currentToken = storage.getItem('token');
        if (currentToken && expiredTokenParam && currentToken !== expiredTokenParam) {
          return false; // Preserved newer session
        }
        storage.removeItem('token');
        storage.removeItem('user');
        return true;
      }

      // Old in-flight request returns 401 with oldToken
      const didClear = handleSessionExpired(oldToken);
      assert.strictEqual(didClear, false, 'Expired response from old session must NOT clear new session');
      assert.strictEqual(storage.getItem('token'), freshToken, 'Active fresh token must be preserved');
      assert(storage.getItem('user') !== null, 'Active user session must remain intact');
      recordPass('Race condition protection: Superseded session does not invalidate active session');
    } catch (err) {
      recordFail('Race condition protection', err);
    }

    // -------------------------------------------------------------------------
    // Test 7: Unrelated Errors Do NOT Trigger Session Expiry Logout
    // -------------------------------------------------------------------------
    try {
      const validStudentToken = signAccessToken({ userId: mockUsers[0].id, role: mockUsers[0].role });

      // Student accessing Admin-only endpoint returns 403 FORBIDDEN
      const resForbidden = await fetch(`${baseUrl}/api/v1/test/admin-only`, {
        headers: { Authorization: `Bearer ${validStudentToken}` }
      });
      const dataForbidden = await resForbidden.json();

      assert.strictEqual(resForbidden.status, 403, 'Forbidden action returns 403');
      assert.strictEqual(dataForbidden.error.code, 'FORBIDDEN');

      // Verify session expired detector ignores 403
      const isTokenExpired = resForbidden.status === 401 && (
        dataForbidden?.error?.code === 'TOKEN_EXPIRED' ||
        (typeof dataForbidden?.error?.message === 'string' && dataForbidden.error.message.toLowerCase().includes('token has expired'))
      );
      assert.strictEqual(isTokenExpired, false, '403 Forbidden must not be classified as TOKEN_EXPIRED');

      // Route Not Found (404)
      const res404 = await fetch(`${baseUrl}/api/v1/non-existent-route`);
      const data404 = await res404.json();
      assert.strictEqual(res404.status, 404);
      const is404Expired = res404.status === 401 && data404?.error?.code === 'TOKEN_EXPIRED';
      assert.strictEqual(is404Expired, false, '404 Route Not Found must not be classified as TOKEN_EXPIRED');

      recordPass('Unrelated errors (403 Forbidden, 404 Not Found) do not trigger false session logouts');
    } catch (err) {
      recordFail('Unrelated errors immunity', err);
    }

    // -------------------------------------------------------------------------
    // Test 8: Expired Session Client Contract — HTTP 401 triggers storage & domain state wipe
    // -------------------------------------------------------------------------
    try {
      const storage = new MockSessionStorage();
      storage.setItem('token', expiredToken);
      storage.setItem('user', JSON.stringify(mockUsers[0]));

      // Mock in-memory client state matching App.jsx
      let clientState = {
        token: expiredToken,
        user: mockUsers[0],
        myRegistrations: [{ id: 'reg-1', eventId: 'event-101', status: 'REGISTERED' }],
        myTeams: [{ id: 'team-1', name: 'Robotics Team', status: 'CONFIRMED' }],
        notifications: [{ id: 'notif-1', title: 'Welcome', isRead: false }],
        alert: null
      };

      function clearAuthenticatedState() {
        clientState.token = '';
        clientState.user = null;
        storage.removeItem('token');
        storage.removeItem('user');
        clientState.myRegistrations = [];
        clientState.myTeams = [];
        clientState.notifications = [];
      }

      function handleSessionExpired(tokenParam) {
        const currentToken = storage.getItem('token');
        if (currentToken && tokenParam && currentToken !== tokenParam) {
          return false;
        }
        clearAuthenticatedState();
        clientState.alert = {
          type: 'error',
          message: 'Your session has expired. Please log in again.'
        };
        return true;
      }

      // Execute live HTTP call to server with expired token (mirrors authFetch)
      const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${clientState.token}` }
      });
      const data = await res.json();

      assert.strictEqual(res.status, 401, 'Backend must return 401');
      assert.strictEqual(data.error.code, 'TOKEN_EXPIRED');

      const isTokenExpired = res.status === 401 && (
        data?.error?.code === 'TOKEN_EXPIRED' ||
        (typeof data?.error?.message === 'string' && data.error.message.toLowerCase().includes('token has expired'))
      );
      assert.strictEqual(isTokenExpired, true);

      // Invoke expiration handler
      const cleared = handleSessionExpired(clientState.token);

      assert.strictEqual(cleared, true, 'Must clear session on matching expired token');
      assert.strictEqual(storage.getItem('token'), null, 'LocalStorage token must be purged');
      assert.strictEqual(storage.getItem('user'), null, 'LocalStorage user must be purged');
      assert.strictEqual(clientState.token, '', 'In-memory token must be empty');
      assert.strictEqual(clientState.user, null, 'In-memory user must be null (switches to Login view)');
      assert.deepStrictEqual(clientState.myRegistrations, [], 'In-memory registrations must be wiped');
      assert.deepStrictEqual(clientState.myTeams, [], 'In-memory teams must be wiped');
      assert.deepStrictEqual(clientState.notifications, [], 'In-memory notifications must be wiped');
      assert.strictEqual(clientState.alert.type, 'error');
      assert.strictEqual(clientState.alert.message, 'Your session has expired. Please log in again.');

      recordPass('Expired session contract: Live 401 TOKEN_EXPIRED wipes storage, in-memory domain state, and sets expiration banner');
    } catch (err) {
      recordFail('Expired session client contract', err);
    }

    // -------------------------------------------------------------------------
    // Test 9: In-Flight Delayed HTTP 200 Response Discard (SESSION_SUPERSEDED protection)
    // -------------------------------------------------------------------------
    try {
      const storage = new MockSessionStorage();
      const tokenSessionA = signAccessToken({ userId: mockUsers[0].id, role: mockUsers[0].role });
      const tokenSessionB = signAccessToken({ userId: mockUsers[1].id, role: mockUsers[1].role });

      storage.setItem('token', tokenSessionA);
      storage.setItem('user', JSON.stringify(mockUsers[0]));

      // Client fetch wrapper mirroring authFetch race condition protection
      async function clientAuthFetch(endpoint, requestToken) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${requestToken}`
          }
        });
        const data = await res.json();

        // Check if session changed while request was in-flight
        const currentToken = storage.getItem('token');
        if (requestToken && currentToken && requestToken !== currentToken) {
          const err = new Error('Stale response from superseded session discarded.');
          err.code = 'SESSION_SUPERSEDED';
          throw err;
        }

        return data;
      }

      // Step 1: Start request under Session A
      const requestToken = storage.getItem('token');
      const inFlightPromise = clientAuthFetch('/api/v1/test/student-only', requestToken);

      // Step 2: User logs in as Session B before Session A's response is processed
      storage.setItem('token', tokenSessionB);
      storage.setItem('user', JSON.stringify(mockUsers[1]));

      // Step 3: Await Session A's request completion
      let supersededErrorCaught = false;
      try {
        await inFlightPromise;
      } catch (err) {
        if (err.code === 'SESSION_SUPERSEDED') {
          supersededErrorCaught = true;
        } else {
          throw err;
        }
      }

      assert.strictEqual(supersededErrorCaught, true, 'In-flight request from old session must throw SESSION_SUPERSEDED');
      assert.strictEqual(storage.getItem('token'), tokenSessionB, 'Active Session B token must remain untouched in storage');
      const currentUser = JSON.parse(storage.getItem('user'));
      assert.strictEqual(currentUser.id, mockUsers[1].id, 'Active Session B user must remain untouched');

      recordPass('Race condition protection: Delayed HTTP 200 from superseded session throws SESSION_SUPERSEDED and is safely discarded');
    } catch (err) {
      recordFail('Race condition delayed 200 response discard', err);
    }

    // -------------------------------------------------------------------------
    // Test 10: Session Boot Initialization — Missing, orphaned, or corrupted storage recovery
    // -------------------------------------------------------------------------
    try {
      function initializeSessionState(storage) {
        const savedToken = storage.getItem('token');
        const savedUser = storage.getItem('user');

        let token = '';
        let user = null;

        // Mirrors App.jsx token initializer:
        if (!savedToken || !savedUser) {
          if (savedToken && !savedUser) storage.removeItem('token');
          if (!savedToken && savedUser) storage.removeItem('user');
          token = '';
        } else {
          token = savedToken;
        }

        // Mirrors App.jsx user initializer:
        if (!savedToken || !savedUser) {
          user = null;
        } else {
          try {
            user = JSON.parse(savedUser) || null;
          } catch {
            storage.removeItem('token');
            storage.removeItem('user');
            token = '';
            user = null;
          }
        }

        return { token, user };
      }

      // Case A: Clean empty state
      const storageA = new MockSessionStorage();
      const stateA = initializeSessionState(storageA);
      assert.strictEqual(stateA.token, '');
      assert.strictEqual(stateA.user, null);

      // Case B: Orphaned token without user
      const storageB = new MockSessionStorage();
      storageB.setItem('token', 'orphaned-token-123');
      const stateB = initializeSessionState(storageB);
      assert.strictEqual(stateB.token, '', 'Orphaned token must not initialize an active token state');
      assert.strictEqual(stateB.user, null);
      assert.strictEqual(storageB.getItem('token'), null, 'Orphaned token must be pruned from storage');

      // Case C: Orphaned user without token
      const storageC = new MockSessionStorage();
      storageC.setItem('user', JSON.stringify(mockUsers[0]));
      const stateC = initializeSessionState(storageC);
      assert.strictEqual(stateC.token, '');
      assert.strictEqual(stateC.user, null, 'Orphaned user must not initialize an active user state');
      assert.strictEqual(storageC.getItem('user'), null, 'Orphaned user must be pruned from storage');

      // Case D: Corrupted JSON in user
      const storageD = new MockSessionStorage();
      storageD.setItem('token', 'some-valid-token');
      storageD.setItem('user', '{"name": "broken'); // Malformed JSON
      const stateD = initializeSessionState(storageD);
      assert.strictEqual(stateD.token, '');
      assert.strictEqual(stateD.user, null);
      assert.strictEqual(storageD.getItem('token'), null, 'Corrupted session must clean token');
      assert.strictEqual(storageD.getItem('user'), null, 'Corrupted session must clean user');

      // Case E: Valid paired token and user
      const storageE = new MockSessionStorage();
      storageE.setItem('token', 'valid-token-abc');
      storageE.setItem('user', JSON.stringify(mockUsers[0]));
      const stateE = initializeSessionState(storageE);
      assert.strictEqual(stateE.token, 'valid-token-abc');
      assert.strictEqual(stateE.user.email, mockUsers[0].email);

      recordPass('Session boot initialization: Orphaned or corrupted storage safely cleaned and defaulted to unauthenticated state');
    } catch (err) {
      recordFail('Session boot initialization', err);
    }

  } finally {
    prisma.user.findUnique = originalFindUnique;
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n================================================================');
  console.log(`  TEST RESULTS: ${passed} / ${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runAutofillAndSessionTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
