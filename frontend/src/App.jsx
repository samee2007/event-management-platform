import React, { useState, useEffect } from 'react';

// API Base URL
const API_BASE = '/api/v1';

/**
 * Generates a standard Google Calendar Web Intent URL from event data.
 * Formats dates in UTC (YYYYMMDDTHHmmssZ) and URL-encodes all parameters.
 */
function getGoogleCalendarUrl(event) {
  if (!event || !event.startTime) return '#';
  try {
    const startDate = new Date(event.startTime);
    if (isNaN(startDate.getTime())) return '#';
    let endDate = event.endTime ? new Date(event.endTime) : null;
    if (!endDate || isNaN(endDate.getTime()) || endDate <= startDate) {
      endDate = new Date(startDate.getTime() + 60 * 60 * 1000); // 1-hour fallback
    }
    const formatGCalDate = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const dates = `${formatGCalDate(startDate)}/${formatGCalDate(endDate)}`;
    const title = event.title || 'Campus Event';
    const details = [
      event.description || '',
      event.community?.name ? `Organized by: ${event.community.name}` : '',
      event.category ? `Category: ${event.category}` : ''
    ].filter(Boolean).join('\n\n');
    const location = event.venue || '';

    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${dates}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(location)}`;
  } catch {
    return '#';
  }
}

/**
 * Safely parses response body as JSON without throwing SyntaxError on empty,
 * malformed, or non-JSON (e.g. HTML or gateway error) payloads.
 *
 * @param {Response} res - Native Fetch Response object
 * @returns {Promise<{ data: object|null, rawText: string }>}
 */
async function safeParseJsonResponse(res) {
  if (!res) {
    return { data: null, rawText: '' };
  }
  try {
    const rawText = await res.text();
    if (!rawText || !rawText.trim()) {
      return { data: null, rawText: '' };
    }
    try {
      const data = JSON.parse(rawText);
      return { data, rawText };
    } catch {
      return { data: null, rawText };
    }
  } catch {
    return { data: null, rawText: '' };
  }
}

/**
 * Resolves a human-readable, user-friendly error message from an unsuccessful HTTP response.
 *
 * @param {Response|null} res - Fetch Response object
 * @param {object|null} data - Parsed response JSON (if available)
 * @param {string} defaultMessage - Action-specific fallback message
 * @returns {string} User-facing error message
 */
function resolveErrorMessage(res, data, defaultMessage = 'Request failed') {
  if (data?.error?.message) {
    return data.error.message;
  }
  if (data?.message) {
    return data.message;
  }
  if (!res) {
    return 'Unable to reach the server. Please check your network connection or ensure the backend is running.';
  }
  if (res.status === 401) {
    return 'Invalid email or password.';
  }
  if (res.status === 403) {
    return 'Access denied. You do not have permission to perform this action.';
  }
  if (res.status === 404) {
    return 'The requested resource or endpoint was not found.';
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return 'The service is temporarily unavailable or offline. Please try again shortly.';
  }
  if (res.status >= 500) {
    return 'An unexpected server error occurred. Please try again later.';
  }
  return `${defaultMessage} (HTTP ${res.status}).`;
}

export default function App() {
  const [token, setToken] = useState(() => {
    const savedToken = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    if (!savedToken || !savedUser) {
      if (savedToken && !savedUser) localStorage.removeItem('token');
      if (!savedToken && savedUser) localStorage.removeItem('user');
      return '';
    }
    return savedToken;
  });
  const [user, setUser] = useState(() => {
    const savedToken = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    if (!savedToken || !savedUser) return null;
    try {
      return JSON.parse(savedUser) || null;
    } catch {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      return null;
    }
  });

  // Login form state
  const [loginRoleTab, setLoginRoleTab] = useState('STUDENT'); // STUDENT | COMMUNITY_HEAD | ADMIN
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Auth view mode: 'LOGIN' | 'FORGOT_PASSWORD' | 'RESET_PASSWORD'
  const [authView, setAuthView] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('resetToken') || params.get('token') ? 'RESET_PASSWORD' : 'LOGIN';
    } catch {
      return 'LOGIN';
    }
  });

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccessMessage, setForgotSuccessMessage] = useState('');

  // Reset password state
  const [resetToken, setResetToken] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('resetToken') || params.get('token') || '';
    } catch {
      return '';
    }
  });
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState('');

  // Common UI message state
  const [alert, setAlert] = useState(null); // { type: 'success' | 'error', message: string }

  // Community Head state
  const [myCommunity, setMyCommunity] = useState(null);
  const [communityEvents, setCommunityEvents] = useState([]);
  const [isCreatingEvent, setIsCreatingEvent] = useState(false);
  const [editingEventId, setEditingEventId] = useState(null);
  const [newEvent, setNewEvent] = useState({
    title: '',
    description: '',
    category: 'Technical',
    venue: '',
    startTime: '',
    endTime: '',
    capacity: 100,
    registrationDeadline: '',
    eligibility: 'Open to all students',
    isCertificateEnabled: true,
    participationType: 'INDIVIDUAL',
    minTeamSize: 1,
    maxTeamSize: 1
  });

  // Admin state
  const [pendingEvents, setPendingEvents] = useState([]);
  const [adminPublishedEvents, setAdminPublishedEvents] = useState([]);
  const [allCommunities, setAllCommunities] = useState([]);
  const [newCommunity, setNewCommunity] = useState({ name: '', description: '' });
  const [assignHeadData, setAssignHeadData] = useState({ communityId: '', userId: '' });

  // Coordinated events for student coordinators
  const [coordinatedEvents, setCoordinatedEvents] = useState([]);

  // Student state
  const [publishedEvents, setPublishedEvents] = useState([]);
  const [studentCommunities, setStudentCommunities] = useState([]);
  const [studentTab, setStudentTab] = useState('DISCOVER'); // 'DISCOVER' | 'MY_EVENTS' | 'MY_TEAMS' | 'MY_CERTIFICATES'
  const [myRegistrations, setMyRegistrations] = useState([]);
  const [selectedEventForDetail, setSelectedEventForDetail] = useState(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [cancelLoadingEventId, setCancelLoadingEventId] = useState(null);

  // Student team registration state
  const [myTeams, setMyTeams] = useState([]);
  const [myInvitations, setMyInvitations] = useState([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [teamModal, setTeamModal] = useState(null); // { mode: 'CREATE' | 'JOIN' | 'INVITE', event?: object, team?: object }
  const [teamFormData, setTeamFormData] = useState({ name: '', emails: '', joinCode: '' });
  const [teamActionLoading, setTeamActionLoading] = useState(false);

  // Event teams modal for Community Head / Admin
  const [eventTeamsModal, setEventTeamsModal] = useState(null); // { event: object, teams: [] }
  const [eventTeamsLoading, setEventTeamsLoading] = useState(false);
  const [grantingExceptionTeamId, setGrantingExceptionTeamId] = useState(null);
  const [exceptionNotesInput, setExceptionNotesInput] = useState('');

  // Roster & Attendance modal state (Community Head, Admin & Attendance Coordinator)
  const [rosterModalData, setRosterModalData] = useState(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [markingStudentId, setMarkingStudentId] = useState(null);

  // Certificate state
  const [myCertificates, setMyCertificates] = useState([]);
  const [certificatesLoading, setCertificatesLoading] = useState(false);
  const [certGenSummary, setCertGenSummary] = useState(null);
  const [generatingCertEventId, setGeneratingCertEventId] = useState(null);

  // Feedback state
  const [myFeedbacks, setMyFeedbacks] = useState([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackModalData, setFeedbackModalData] = useState(null);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackSummaryModalData, setFeedbackSummaryModalData] = useState(null);
  const [feedbackSummaryLoading, setFeedbackSummaryLoading] = useState(false);
  const [feedbackViewModalData, setFeedbackViewModalData] = useState(null);

  // Notification state
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  // Clear alert after 5 seconds
  useEffect(() => {
    if (alert) {
      const timer = setTimeout(() => setAlert(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [alert]);

  // Clear authenticated user session and all in-memory domain state
  const clearAuthenticatedState = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');

    // Invalidate and clear all in-memory domain state to prevent state leakage between sessions
    setMyRegistrations([]);
    setMyTeams([]);
    setMyInvitations([]);
    setMyCertificates([]);
    setMyFeedbacks([]);
    setNotifications([]);
    setShowNotifications(false);
    setCoordinatedEvents([]);
    setPublishedEvents([]);
    setStudentCommunities([]);
    setSelectedEventForDetail(null);
    setTeamModal(null);
    setPendingEvents([]);
    setAdminPublishedEvents([]);
    setAllCommunities([]);
    setMyCommunity(null);
    setCommunityEvents([]);
    setEventTeamsModal(null);
    setRosterModalData(null);
    setFeedbackModalData(null);
    setFeedbackSummaryModalData(null);
    setFeedbackViewModalData(null);
  };

  // Safe handler when token expiration is confirmed by the backend
  const handleSessionExpired = (expiredToken) => {
    // Check if the current session token still matches the token that expired.
    // If a newer session has already started, do not overwrite or clear it.
    const currentToken = localStorage.getItem('token');
    if (currentToken && expiredToken && currentToken !== expiredToken) {
      return;
    }

    clearAuthenticatedState();
    setAlert({
      type: 'error',
      message: 'Your session has expired. Please log in again.'
    });
  };

  // Auth fetch helper
  const authFetch = async (endpoint, options = {}) => {
    const requestToken = token;
    const headers = {
      'Content-Type': 'application/json',
      ...(requestToken ? { Authorization: `Bearer ${requestToken}` } : {}),
      ...(options.headers || {})
    };

    let res;
    try {
      res = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers
      });
    } catch (netErr) {
      const err = new Error('Unable to connect to the server. Please check your network connection or ensure the backend is running.');
      err.code = 'NETWORK_ERROR';
      throw err;
    }

    const { data } = await safeParseJsonResponse(res);
    if (!res.ok) {
      // Safely detect token expiration vs unrelated errors (e.g., 403, 404, 500, network issues)
      const isTokenExpired = res.status === 401 && (
        data?.error?.code === 'TOKEN_EXPIRED' ||
        (typeof data?.error?.message === 'string' && data.error.message.toLowerCase().includes('token has expired'))
      );

      if (isTokenExpired) {
        handleSessionExpired(requestToken);
      }

      const errorMsg = resolveErrorMessage(res, data, `Request failed with status ${res.status}`);
      const err = new Error(errorMsg);
      err.code = data?.error?.code || `HTTP_${res.status}`;
      err.status = res.status;
      err.data = data;
      throw err;
    }

    // Protect against race conditions:
    // If the active session token changed while this request was in flight, discard the stale response
    const currentToken = localStorage.getItem('token');
    if (requestToken && currentToken && requestToken !== currentToken) {
      const err = new Error('Stale response from superseded session discarded.');
      err.code = 'SESSION_SUPERSEDED';
      throw err;
    }

    return data || {};
  };

  // Sync token & user to localStorage
  const handleLoginSuccess = (newToken, newUser) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem('token', newToken);
    localStorage.setItem('user', JSON.stringify(newUser));
    setAlert({ type: 'success', message: `Welcome back, ${newUser.name}!` });
  };

  const handleLogout = () => {
    clearAuthenticatedState();
    setAlert({ type: 'success', message: 'Logged out successfully.' });
  };

  // Login handler
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setAlert(null);

    // Read form values directly to support browser autofill where React onChange hasn't fired yet
    let submittedEmail = email;
    let submittedPassword = password;

    const form = e.currentTarget;
    if (form) {
      try {
        const formData = new FormData(form);
        const formEmail = formData.get('email');
        const formPassword = formData.get('password');
        if (typeof formEmail === 'string' && formEmail.trim()) {
          submittedEmail = formEmail.trim();
        }
        if (typeof formPassword === 'string' && formPassword) {
          submittedPassword = formPassword;
        }
      } catch {
        // Fallback if FormData is unsupported in the current environment
      }

      // Secondary DOM property fallback (elements or querySelector)
      if (!submittedEmail || !submittedEmail.trim()) {
        const emailEl = form.elements?.email || form.querySelector?.('#emailInput');
        if (emailEl?.value?.trim()) {
          submittedEmail = emailEl.value.trim();
        }
      }
      if (!submittedPassword) {
        const pwdEl = form.elements?.password || form.querySelector?.('#passwordInput');
        if (pwdEl?.value) {
          submittedPassword = pwdEl.value;
        }
      }
    }

    // Synchronize React state if values came from DOM autofill
    if (submittedEmail && submittedEmail !== email) {
      setEmail(submittedEmail);
    }
    if (submittedPassword && submittedPassword !== password) {
      setPassword(submittedPassword);
    }

    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: submittedEmail, password: submittedPassword })
        });
      } catch (netErr) {
        throw new Error('Unable to connect to the server. Please check your network connection or ensure the backend is running.');
      }

      const { data } = await safeParseJsonResponse(res);

      if (!res.ok) {
        const errorMsg = resolveErrorMessage(res, data, 'Login failed');
        throw new Error(errorMsg);
      }

      if (!data || !data.data?.accessToken || !data.data?.user) {
        throw new Error('Unexpected response format received from authentication server.');
      }

      handleLoginSuccess(data.data.accessToken, data.data.user);
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setLoginLoading(false);
    }
  };

  // Watch URL query parameter for password reset token
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tokenFromUrl = params.get('resetToken') || params.get('token');
      if (tokenFromUrl && !user) {
        setResetToken(tokenFromUrl);
        setAuthView('RESET_PASSWORD');
      }
    } catch {
      // ignore
    }
  }, [user]);

  // Forgot Password handler
  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setForgotLoading(true);
    setAlert(null);
    setForgotSuccessMessage('');
    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: forgotEmail.trim() })
        });
      } catch (netErr) {
        throw new Error('Unable to connect to the server. Please check your network connection or ensure the backend is running.');
      }

      const { data } = await safeParseJsonResponse(res);

      if (!res.ok) {
        const errorMsg = resolveErrorMessage(res, data, 'Failed to submit password reset request');
        throw new Error(errorMsg);
      }

      const successMsg = data?.message || 'If an account exists with that email, a password reset link has been sent.';
      setForgotSuccessMessage(successMsg);
      setAlert({ type: 'success', message: successMsg });
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setForgotLoading(false);
    }
  };

  // Reset Password handler
  const handleResetPassword = async (e) => {
    e.preventDefault();
    setAlert(null);
    setResetSuccessMessage('');

    if (!resetToken.trim()) {
      setAlert({ type: 'error', message: 'A valid password reset token is required.' });
      return;
    }

    if (resetNewPassword.length < 6) {
      setAlert({ type: 'error', message: 'New password must be at least 6 characters long.' });
      return;
    }

    if (resetNewPassword !== resetConfirmPassword) {
      setAlert({ type: 'error', message: 'New password and confirmation do not match.' });
      return;
    }

    setResetLoading(true);
    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: resetToken.trim(),
            newPassword: resetNewPassword
          })
        });
      } catch (netErr) {
        throw new Error('Unable to connect to the server. Please check your network connection or ensure the backend is running.');
      }

      const { data } = await safeParseJsonResponse(res);

      if (!res.ok) {
        const errorMsg = resolveErrorMessage(res, data, 'Password reset failed');
        throw new Error(errorMsg);
      }

      const successMsg = data?.message || 'Password has been reset successfully. You can now log in with your new password.';
      setResetSuccessMessage(successMsg);
      setAlert({ type: 'success', message: successMsg });

      // Cleanly remove resetToken from browser URL
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('resetToken');
        url.searchParams.delete('token');
        window.history.replaceState({}, document.title, url.pathname + (url.search ? url.search : ''));
      } catch {
        // ignore
      }

      // Clear password fields and switch back to login view
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetToken('');
      setAuthView('LOGIN');
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setResetLoading(false);
    }
  };

  // Quick 1-click test credentials helper
  const quickFillCredentials = (role) => {
    if (role === 'ADMIN') {
      setEmail('admin@college.edu');
      setPassword('DevPass123!');
      setLoginRoleTab('ADMIN');
    } else if (role === 'COMMUNITY_HEAD') {
      setEmail('head.coding@college.edu');
      setPassword('DevPass123!');
      setLoginRoleTab('COMMUNITY_HEAD');
    } else if (role === 'ATTENDANCE_COORDINATOR' || role === 'COORDINATOR') {
      setEmail('coordinator@college.edu');
      setPassword('DevPass123!');
      setLoginRoleTab('STUDENT');
    } else {
      setEmail('student@college.edu');
      setPassword('DevPass123!');
      setLoginRoleTab('STUDENT');
    }
  };

  // Load role-specific data
  useEffect(() => {
    if (!token || !user) return;

    if (user.role === 'COMMUNITY_HEAD') {
      loadCommunityHeadData();
    } else if (user.role === 'ADMIN') {
      loadAdminData();
    } else if (user.role === 'STUDENT') {
      loadStudentData();
    }
  }, [token, user]);

  // Coordinated Events Data Loader (for students with active coordinator assignments)
  const loadCoordinatedEvents = async () => {
    try {
      const res = await authFetch('/events/my-coordinated-events');
      setCoordinatedEvents(res.data || []);
    } catch (err) {
      if (err.code === 'SESSION_SUPERSEDED' || err.code === 'TOKEN_EXPIRED') return;
      console.error('Coordinated events load error:', err.message);
      setCoordinatedEvents([]);
    }
  };

  // Community Head Data Loader
  const loadCommunityHeadData = async () => {
    try {
      const commRes = await authFetch('/communities/my-community');
      setMyCommunity(commRes.data);

      const eventsRes = await authFetch('/events/my-community');
      setCommunityEvents(eventsRes.data);
    } catch (err) {
      if (err.code === 'SESSION_SUPERSEDED' || err.code === 'TOKEN_EXPIRED') return;
      setAlert({ type: 'error', message: `Head Data Error: ${err.message}` });
    }
  };

  // Admin Data Loader
  const loadAdminData = async () => {
    try {
      const pendingRes = await authFetch('/events/pending-approval');
      setPendingEvents(pendingRes.data);

      const commRes = await authFetch('/communities');
      setAllCommunities(commRes.data);

      const publishedRes = await authFetch('/events/published');
      setAdminPublishedEvents(publishedRes.data);
    } catch (err) {
      if (err.code === 'SESSION_SUPERSEDED' || err.code === 'TOKEN_EXPIRED') return;
      setAlert({ type: 'error', message: `Admin Data Error: ${err.message}` });
    }
  };

  // Student Data Loader
  const loadStudentData = async () => {
    try {
      const eventsRes = await authFetch('/events/published');
      setPublishedEvents(eventsRes.data);

      const regsRes = await authFetch('/registrations/my-registrations');
      setMyRegistrations(regsRes.data);

      const commRes = await authFetch('/communities');
      setStudentCommunities(commRes.data);

      loadCoordinatedEvents();
      loadStudentCertificates();
      loadStudentFeedback();
      loadNotifications();
      loadStudentTeamsAndInvitations();
    } catch (err) {
      if (err.code === 'SESSION_SUPERSEDED' || err.code === 'TOKEN_EXPIRED') return;
      setAlert({ type: 'error', message: `Student Data Error: ${err.message}` });
    }
  };

  // Load Student Teams & Invitations
  const loadStudentTeamsAndInvitations = async () => {
    if (!token) return;
    setTeamsLoading(true);
    try {
      const [teamsRes, invRes] = await Promise.all([
        authFetch('/teams/my-teams'),
        authFetch('/teams/my-invitations')
      ]);
      setMyTeams(teamsRes.data || []);
      setMyInvitations(invRes.data || []);
    } catch (err) {
      console.error('Teams/Invitations load error:', err.message);
    } finally {
      setTeamsLoading(false);
    }
  };

  // Student Notification Loader
  const loadNotifications = async () => {
    if (!token) return;
    setNotificationsLoading(true);
    try {
      const res = await authFetch('/notifications');
      setNotifications(res.data || []);
    } catch (err) {
      console.error('Notifications loading error:', err);
    } finally {
      setNotificationsLoading(false);
    }
  };

  // Mark single notification as read
  const handleMarkNotificationRead = async (notificationId) => {
    try {
      await authFetch(`/notifications/${notificationId}/read`, {
        method: 'PATCH'
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
      );
    } catch (err) {
      setAlert({ type: 'error', message: `Failed to mark notification as read: ${err.message}` });
    }
  };

  // Mark all notifications as read
  const handleMarkAllNotificationsRead = async () => {
    try {
      await authFetch('/notifications/read-all', {
        method: 'PATCH'
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      setAlert({ type: 'error', message: `Failed to mark all as read: ${err.message}` });
    }
  };

  // Student Certificate Loader
  const loadStudentCertificates = async () => {
    setCertificatesLoading(true);
    try {
      const certRes = await authFetch('/certificates/my-certificates');
      setMyCertificates(certRes.data || []);
    } catch (err) {
      if (err.code === 'SESSION_SUPERSEDED' || err.code === 'TOKEN_EXPIRED') return;
      setAlert({ type: 'error', message: `Certificates Error: ${err.message}` });
    } finally {
      setCertificatesLoading(false);
    }
  };

  // Student Feedback Loader
  const loadStudentFeedback = async () => {
    setFeedbackLoading(true);
    try {
      const fbRes = await authFetch('/feedback/my-feedback');
      setMyFeedbacks(fbRes.data || []);
    } catch (err) {
      console.error('Feedback loading error:', err);
    } finally {
      setFeedbackLoading(false);
    }
  };

  // Open Feedback Modal
  const handleOpenFeedbackModal = (reg) => {
    setFeedbackModalData({
      eventId: reg.eventId,
      eventTitle: reg.event?.title || 'Society Event',
      overallRating: 5,
      organizationRating: 5,
      venueRating: 5,
      contentQualityRating: 5,
      managementRating: 5,
      comments: ''
    });
  };

  // Submit Feedback
  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!feedbackModalData) return;
    setFeedbackSubmitting(true);
    setAlert(null);
    try {
      await authFetch(`/events/${feedbackModalData.eventId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          overallRating: Number(feedbackModalData.overallRating),
          organizationRating: Number(feedbackModalData.organizationRating),
          venueRating: Number(feedbackModalData.venueRating),
          contentQualityRating: Number(feedbackModalData.contentQualityRating),
          managementRating: Number(feedbackModalData.managementRating),
          comments: feedbackModalData.comments
        })
      });
      setAlert({
        type: 'success',
        message: '🎉 Feedback submitted successfully! Thank you for rating this event.'
      });
      setFeedbackModalData(null);
      await loadStudentFeedback();
    } catch (err) {
      setAlert({ type: 'error', message: `Feedback Submission Error: ${err.message}` });
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  // View Aggregate Feedback Summary (Admin & Community Head)
  const handleViewFeedbackSummary = async (eventId, eventTitle) => {
    setFeedbackSummaryLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${eventId}/feedback/summary`);
      setFeedbackSummaryModalData({
        ...res.data,
        eventTitle: eventTitle || res.data.eventTitle
      });
    } catch (err) {
      setAlert({ type: 'error', message: `Feedback Summary Error: ${err.message}` });
    } finally {
      setFeedbackSummaryLoading(false);
    }
  };

  // Generate Certificates (Admin & Community Head)
  const handleGenerateCertificates = async (eventId) => {
    setGeneratingCertEventId(eventId);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${eventId}/certificates/generate`, {
        method: 'POST'
      });
      setCertGenSummary(res.data);
      setAlert({
        type: 'success',
        message: `Certificates processed: ${res.data.newlyGenerated} newly issued, ${res.data.alreadyExisted} already existed (${res.data.totalEligible} eligible).`
      });
      // If roster modal is currently open, refresh roster
      if (rosterModalData && rosterModalData.eventId === eventId) {
        handleViewRoster(eventId);
      }
    } catch (err) {
      setAlert({ type: 'error', message: `Certificate Generation Error: ${err.message}` });
    } finally {
      setGeneratingCertEventId(null);
    }
  };

  // Download / View Certificate
  const handleDownloadCertificate = async (certificateId, certNumber, disposition = 'attachment') => {
    try {
      let res;
      try {
        res = await fetch(`${API_BASE}/certificates/${certificateId}/download?disposition=${disposition}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
      } catch (netErr) {
        throw new Error('Unable to connect to the server. Please check your network connection or ensure the backend is running.');
      }

      if (!res.ok) {
        const { data } = await safeParseJsonResponse(res);
        if (res.status === 401 && (data?.error?.code === 'TOKEN_EXPIRED' || (typeof data?.error?.message === 'string' && data.error.message.toLowerCase().includes('token has expired')))) {
          handleSessionExpired(token);
          return;
        }
        throw new Error(data?.error?.message || resolveErrorMessage(res, data, 'Certificate download failed'));
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      if (disposition === 'inline') {
        window.open(url, '_blank');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `Certificate-${certNumber || certificateId}.pdf`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      }
    } catch (err) {
      setAlert({ type: 'error', message: `Certificate Download Error: ${err.message}` });
    }
  };

  // Student: Register for an event
  const handleRegister = async (eventId) => {
    setRegisterLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${eventId}/register`, { method: 'POST' });
      setAlert({ type: 'success', message: `🎉 ${res.message || 'Successfully registered for event!'}` });
      await loadStudentData();
      if (selectedEventForDetail && selectedEventForDetail.id === eventId) {
        setSelectedEventForDetail(null);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setRegisterLoading(false);
    }
  };

  // Student: Cancel active registration
  const handleCancelRegistration = async (eventId) => {
    if (!eventId || cancelLoadingEventId) return;
    if (!window.confirm('Are you sure you want to cancel your registration? Your seat will be released.')) {
      return;
    }
    setAlert(null);
    setCancelLoadingEventId(eventId);
    try {
      const res = await authFetch(`/events/${eventId}/cancel`, { method: 'POST' });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Registration cancelled successfully.'}` });
      await loadStudentData();
      if (selectedEventForDetail && selectedEventForDetail.id === eventId) {
        setSelectedEventForDetail(null);
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setCancelLoadingEventId(null);
    }
  };

  // Roster & Attendance Viewer (Community Head, Admin & Attendance Coordinator)
  const handleViewRoster = async (eventId) => {
    setRosterLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${eventId}/roster`);
      setRosterModalData(res.data);
    } catch (err) {
      setAlert({ type: 'error', message: `Roster Error: ${err.message}` });
    } finally {
      setRosterLoading(false);
    }
  };

  // Mark Student Attendance Present
  const handleMarkAttendance = async (eventId, studentId) => {
    setMarkingStudentId(studentId);
    try {
      const res = await authFetch(`/events/${eventId}/attendance/verify`, {
        method: 'POST',
        body: JSON.stringify({ studentId })
      });
      setAlert({ type: 'success', message: res.message || 'Attendance marked PRESENT successfully!' });
      await handleViewRoster(eventId);
      if (user?.role === 'STUDENT') {
        loadCoordinatedEvents();
      }
    } catch (err) {
      if (err.code === 'TEAM_NOT_CONFIRMED' || err.message?.includes('CONFIRMED teams') || err.message?.includes('TEAM_NOT_CONFIRMED')) {
        setAlert({
          type: 'error',
          message: 'Team is still forming. Attendance check-in is unavailable until the team is confirmed.'
        });
      } else {
        setAlert({ type: 'error', message: `Attendance Marking Error: ${err.message}` });
      }
    } finally {
      setMarkingStudentId(null);
    }
  };

  // Student: Create Team
  const handleCreateTeamSubmit = async (e) => {
    e.preventDefault();
    if (!teamModal || !teamModal.event) return;
    const teamName = teamFormData.name.trim();
    if (!teamName) {
      setAlert({ type: 'error', message: 'Team name is required.' });
      return;
    }

    const emailList = teamFormData.emails
      .split(/[\s,]+/)
      .map((em) => em.trim().toLowerCase())
      .filter(Boolean);

    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${teamModal.event.id}/teams`, {
        method: 'POST',
        body: JSON.stringify({
          name: teamName,
          emails: emailList
        })
      });
      setAlert({ type: 'success', message: `🎉 ${res.message || 'Team created successfully!'}` });
      setTeamModal(null);
      setTeamFormData({ name: '', emails: '', joinCode: '' });
      await loadStudentData();
      setStudentTab('MY_TEAMS');
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Join Team by Code
  const handleJoinByCodeSubmit = async (e) => {
    e.preventDefault();
    const code = teamFormData.joinCode.trim().toUpperCase();
    if (!code || code.length !== 6) {
      setAlert({ type: 'error', message: 'Please enter a valid 6-character team join code.' });
      return;
    }

    const existingMyTeam = myTeams.find(
      (t) => t.code && t.code.trim().toUpperCase() === code
    );
    if (existingMyTeam) {
      const isLeader = existingMyTeam.leaderId === user?.id || existingMyTeam.members?.some((m) => m.userId === user?.id && m.role === 'LEADER');
      setAlert({
        type: 'error',
        message: isLeader
          ? 'You are the leader of this team and cannot join your own team again.'
          : 'You are already an active member of this team.'
      });
      return;
    }

    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch('/teams/join', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      setAlert({ type: 'success', message: `🎉 ${res.message || 'Successfully joined team!'}` });
      setTeamModal(null);
      setTeamFormData({ name: '', emails: '', joinCode: '' });
      await loadStudentData();
      setStudentTab('MY_TEAMS');
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Invite Additional Teammates
  const handleInviteTeammatesSubmit = async (e) => {
    e.preventDefault();
    if (!teamModal || !teamModal.team) return;
    const emailList = teamFormData.emails
      .split(/[\s,]+/)
      .map((em) => em.trim().toLowerCase())
      .filter(Boolean);

    if (emailList.length === 0) {
      setAlert({ type: 'error', message: 'Please enter at least one student email to invite.' });
      return;
    }

    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamModal.team.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ emails: emailList })
      });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Invitations sent successfully!'}` });
      setTeamModal(null);
      setTeamFormData({ name: '', emails: '', joinCode: '' });
      await loadStudentData();
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Accept Invitation
  const handleAcceptInvitation = async (teamId) => {
    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamId}/accept`, { method: 'POST' });
      setAlert({ type: 'success', message: `🎉 ${res.message || 'Accepted team invitation!'}` });
      await loadStudentData();
    } catch (err) {
      // Fix C: display meaningful error (e.g. team full) and keep invitation state accurate
      setAlert({ type: 'error', message: err.message });
      await loadStudentTeamsAndInvitations();
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Decline Invitation
  const handleDeclineInvitation = async (teamId) => {
    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamId}/decline`, { method: 'POST' });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Declined team invitation.'}` });
      await loadStudentData();
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Withdraw from Team
  const handleWithdrawFromTeam = async (teamId) => {
    if (!window.confirm('Are you sure you want to withdraw from this team? Your reserved seat will be released.')) {
      return;
    }
    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamId}/withdraw`, { method: 'POST' });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Withdrawn from team successfully.'}` });
      if (teamModal) setTeamModal(null);
      await loadStudentData();
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Student: Disband Team (Leader only)
  const handleDisbandTeam = async (teamId) => {
    if (!window.confirm('Are you sure you want to disband this team? All memberships and registrations will be cancelled.')) {
      return;
    }
    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamId}/disband`, { method: 'POST' });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Team disbanded successfully.'}` });
      if (teamModal) setTeamModal(null);
      await loadStudentData();
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Society Head / Admin: View Event Teams
  const handleViewEventTeams = async (event) => {
    setEventTeamsLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/events/${event.id}/teams`);
      setEventTeamsModal({ event, teams: res.data || [] });
    } catch (err) {
      setAlert({ type: 'error', message: `Failed to load teams: ${err.message}` });
    } finally {
      setEventTeamsLoading(false);
    }
  };

  // Society Head / Admin: Grant Incomplete-Team Exception
  const handleGrantTeamException = async (teamId) => {
    if (!grantingExceptionTeamId) return;
    setTeamActionLoading(true);
    setAlert(null);
    try {
      const res = await authFetch(`/teams/${teamId}/exception`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: exceptionNotesInput.trim() || undefined })
      });
      setAlert({ type: 'success', message: `✓ ${res.message || 'Incomplete-team exception granted successfully!'}` });
      setGrantingExceptionTeamId(null);
      setExceptionNotesInput('');
      if (eventTeamsModal?.event) {
        const refreshed = await authFetch(`/events/${eventTeamsModal.event.id}/teams`);
        setEventTeamsModal((prev) => ({ ...prev, teams: refreshed.data || [] }));
      }
    } catch (err) {
      setAlert({ type: 'error', message: `Exception Error: ${err.message}` });
    } finally {
      setTeamActionLoading(false);
    }
  };

  // Date formatting helpers for datetime-local input
  const formatForDateTimeInput = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    const year = d.getFullYear();
    const month = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hours = pad(d.getHours());
    const minutes = pad(d.getMinutes());
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const getCurrentDateTimeLocal = () => {
    return formatForDateTimeInput(new Date());
  };

  // Community Head: Start Editing Existing Event (Draft or Published)
  const handleStartEdit = (evt) => {
    if (myCommunity && evt.communityId && evt.communityId !== myCommunity.id) {
      setAlert({ type: 'error', message: 'You cannot edit events for another community.' });
      return;
    }
    if (evt.status !== 'DRAFT' && evt.status !== 'PUBLISHED') {
      setAlert({ type: 'error', message: `Events in status ${evt.status} cannot be edited.` });
      return;
    }

    setEditingEventId(evt.id);
    setNewEvent({
      title: evt.title || '',
      description: evt.description || '',
      category: evt.category || 'Technical',
      venue: evt.venue || '',
      startTime: formatForDateTimeInput(evt.startTime),
      endTime: formatForDateTimeInput(evt.endTime),
      capacity: evt.capacity || 100,
      registrationDeadline: formatForDateTimeInput(evt.registrationDeadline),
      eligibility: evt.eligibility || 'Open to all students',
      isCertificateEnabled: evt.isCertificateEnabled !== undefined ? evt.isCertificateEnabled : true,
      participationType: evt.participationType || 'INDIVIDUAL',
      minTeamSize: evt.minTeamSize || 1,
      maxTeamSize: evt.maxTeamSize || 1
    });
    setIsCreatingEvent(true);
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };

  // Community Head: Cancel Edit
  const handleCancelEdit = () => {
    setIsCreatingEvent(false);
    setEditingEventId(null);
    setNewEvent({
      title: '',
      description: '',
      category: 'Technical',
      venue: '',
      startTime: '',
      endTime: '',
      capacity: 100,
      registrationDeadline: '',
      eligibility: 'Open to all students',
      isCertificateEnabled: true,
      participationType: 'INDIVIDUAL',
      minTeamSize: 1,
      maxTeamSize: 1
    });
  };

  // Community Head: Save Event (Create new, Update draft, or Update published)
  const handleSaveEvent = async (e) => {
    e.preventDefault();
    setAlert(null);

    // Required fields check
    if (!newEvent.title || !newEvent.title.trim()) {
      setAlert({ type: 'error', message: 'Event title is required.' });
      return;
    }
    if (!newEvent.venue || !newEvent.venue.trim()) {
      setAlert({ type: 'error', message: 'Event venue is required.' });
      return;
    }
    if (!newEvent.description || !newEvent.description.trim()) {
      setAlert({ type: 'error', message: 'Event description is required.' });
      return;
    }

    const numCapacity = Number(newEvent.capacity);
    if (!Number.isInteger(numCapacity) || numCapacity <= 0) {
      setAlert({ type: 'error', message: 'Event capacity must be a positive integer.' });
      return;
    }

    // Team size validation for TEAM and BOTH
    let normalizedMinTeam = 1;
    let normalizedMaxTeam = 1;
    const pType = newEvent.participationType || 'INDIVIDUAL';
    if (pType === 'TEAM' || pType === 'BOTH') {
      const minVal = Number(newEvent.minTeamSize);
      const maxVal = Number(newEvent.maxTeamSize);
      if (!Number.isInteger(minVal) || minVal < 2) {
        setAlert({ type: 'error', message: 'Minimum team size must be an integer of at least 2 for team-enabled events.' });
        return;
      }
      if (!Number.isInteger(maxVal) || maxVal < minVal) {
        setAlert({ type: 'error', message: 'Maximum team size must be an integer greater than or equal to minimum team size.' });
        return;
      }
      normalizedMinTeam = minVal;
      normalizedMaxTeam = maxVal;
    }

    // Frontend date validation
    const now = new Date();
    const startDate = new Date(newEvent.startTime);
    const endDate = new Date(newEvent.endTime);
    const deadlineDate = new Date(newEvent.registrationDeadline);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || isNaN(deadlineDate.getTime())) {
      setAlert({ type: 'error', message: 'Please provide valid start time, end time, and registration deadline.' });
      return;
    }

    if (startDate < now) {
      setAlert({ type: 'error', message: 'Event start time cannot be in the past.' });
      return;
    }

    if (endDate <= startDate) {
      setAlert({ type: 'error', message: 'Event end time must be strictly after start time.' });
      return;
    }

    if (deadlineDate < now) {
      setAlert({ type: 'error', message: 'Registration deadline cannot be in the past.' });
      return;
    }

    if (deadlineDate > startDate) {
      setAlert({ type: 'error', message: 'Registration deadline cannot be after event start time.' });
      return;
    }

    const eventPayload = {
      ...newEvent,
      participationType: pType,
      minTeamSize: normalizedMinTeam,
      maxTeamSize: normalizedMaxTeam
    };

    try {
      if (editingEventId) {
        const targetEvent = communityEvents.find((evt) => evt.id === editingEventId);
        const wasPublished = targetEvent?.status === 'PUBLISHED';

        await authFetch(`/events/${editingEventId}`, {
          method: 'PATCH',
          body: JSON.stringify(eventPayload)
        });

        if (wasPublished) {
          setAlert({ type: 'success', message: 'Event changes submitted for admin approval.' });
        } else {
          setAlert({ type: 'success', message: 'Event draft updated successfully!' });
        }
      } else {
        await authFetch('/events', {
          method: 'POST',
          body: JSON.stringify(eventPayload)
        });
        setAlert({ type: 'success', message: 'Event draft created successfully!' });
      }
      setIsCreatingEvent(false);
      setEditingEventId(null);
      setNewEvent({
        title: '',
        description: '',
        category: 'Technical',
        venue: '',
        startTime: '',
        endTime: '',
        capacity: 100,
        registrationDeadline: '',
        eligibility: 'Open to all students',
        isCertificateEnabled: true,
        participationType: 'INDIVIDUAL',
        minTeamSize: 1,
        maxTeamSize: 1
      });
      loadCommunityHeadData();
    } catch (err) {
      if (err.code === 'CAPACITY_TOO_LOW' || err.message?.includes('CAPACITY_TOO_LOW') || err.message?.includes('active confirmed registration')) {
        setAlert({
          type: 'error',
          message: 'Capacity cannot be lower than the number of currently registered students.'
        });
      } else {
        setAlert({ type: 'error', message: `Event Save Failed: ${err.message}` });
      }
    }
  };

  // Community Head: Submit Draft for Approval
  const handleSubmitForApproval = async (eventId) => {
    try {
      await authFetch(`/events/${eventId}/submit`, { method: 'POST' });
      setAlert({ type: 'success', message: 'Event submitted for Admin approval!' });
      loadCommunityHeadData();
    } catch (err) {
      setAlert({ type: 'error', message: `Submission Failed: ${err.message}` });
    }
  };

  // Admin: Approve Event
  const handleApproveEvent = async (eventId) => {
    try {
      await authFetch(`/events/${eventId}/approve`, { method: 'POST' });
      setAlert({ type: 'success', message: 'Event approved and published to student portal!' });
      loadAdminData();
    } catch (err) {
      setAlert({ type: 'error', message: `Approval Failed: ${err.message}` });
    }
  };

  // Admin: Reject Event
  const handleRejectEvent = async (eventId) => {
    try {
      await authFetch(`/events/${eventId}/reject`, { method: 'POST' });
      setAlert({ type: 'success', message: 'Event returned to draft status.' });
      loadAdminData();
    } catch (err) {
      setAlert({ type: 'error', message: `Rejection Failed: ${err.message}` });
    }
  };

  // Admin: Create Community
  const handleCreateCommunity = async (e) => {
    e.preventDefault();
    try {
      await authFetch('/communities', {
        method: 'POST',
        body: JSON.stringify(newCommunity)
      });
      setAlert({ type: 'success', message: `Community '${newCommunity.name}' created!` });
      setNewCommunity({ name: '', description: '' });
      loadAdminData();
    } catch (err) {
      setAlert({ type: 'error', message: `Community Creation Failed: ${err.message}` });
    }
  };

  return (
    <div>
      {/* Top Application Header */}
      <header className="app-header">
        <div className="brand-container">
          <span className="brand-badge">🏛️ CAMPUS CONNECT</span>
          <span className="brand-title">College Society Event Platform</span>
        </div>

        {user && (
          <div className="user-nav">
            {/* Student In-App Notification Bell */}
            {user.role === 'STUDENT' && (
              <div className="notifications-wrapper" style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm notif-bell-btn"
                  onClick={() => setShowNotifications((prev) => !prev)}
                  title="View notifications"
                  aria-label="View notifications"
                >
                  <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>🔔</span>
                  {notifications.filter((n) => !n.isRead).length > 0 && (
                    <span className="notif-badge">
                      {notifications.filter((n) => !n.isRead).length}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div className="notifications-popover">
                    <div className="notif-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.925rem' }}>Notifications</strong>
                        {notifications.filter((n) => !n.isRead).length > 0 && (
                          <span className="notif-badge-pill">
                            {notifications.filter((n) => !n.isRead).length} new
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        {notifications.some((n) => !n.isRead) && (
                          <button
                            type="button"
                            className="notif-action-btn"
                            onClick={handleMarkAllNotificationsRead}
                            title="Mark all as read"
                          >
                            Mark all read
                          </button>
                        )}
                        <button
                          type="button"
                          className="notif-close-btn"
                          onClick={() => setShowNotifications(false)}
                          aria-label="Close"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <div className="notif-body">
                      {notificationsLoading ? (
                        <div className="notif-empty">Loading notifications...</div>
                      ) : notifications.length === 0 ? (
                        <div className="notif-empty">No notifications yet.</div>
                      ) : (
                        notifications.map((notif) => (
                          <div
                            key={notif.id}
                            className={`notif-item ${notif.isRead ? 'read' : 'unread'}`}
                          >
                            <div className="notif-item-top">
                              <span className="notif-type-tag">{notif.type ? notif.type.replace('_', ' ') : 'NOTIFICATION'}</span>
                              <span className="notif-time">
                                {new Date(notif.createdAt).toLocaleDateString([], {
                                  month: 'short',
                                  day: 'numeric'
                                })}
                              </span>
                            </div>
                            <div className="notif-item-title">{notif.title}</div>
                            <div className="notif-item-msg">{notif.message}</div>
                            {!notif.isRead && (
                              <div className="notif-item-actions">
                                <button
                                  type="button"
                                  className="notif-mark-btn"
                                  onClick={() => handleMarkNotificationRead(notif.id)}
                                >
                                  Mark as read
                                </button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="user-badge">
              <span style={{ fontWeight: 600 }}>{user.name}</span>
              <span className={`role-pill ${user.role.toLowerCase()}`}>{user.role}</span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={handleLogout}>
              Logout
            </button>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="main-container">
        {alert && (
          <div className={`alert ${alert.type === 'success' ? 'alert-success' : 'alert-error'}`}>
            <span style={{ fontSize: '1.1rem' }}>{alert.type === 'success' ? '✓' : '⚠'}</span>
            <span>{alert.message}</span>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 1: AUTHENTICATION / LOGIN PORTAL                         */}
        {/* ------------------------------------------------------------- */}
        {!user ? (
          <div style={{ maxWidth: '520px', margin: '2.5rem auto' }}>
            <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
              <div style={{ display: 'inline-flex', padding: '0.85rem', background: '#eef2ff', borderRadius: '16px', color: '#4f46e5', fontSize: '2rem', marginBottom: '0.75rem', boxShadow: 'var(--shadow-xs)' }}>
                🏛️
              </div>
              <h1 style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--color-text-main)', letterSpacing: '-0.025em', marginBottom: '0.35rem' }}>
                Collegiate Event Platform
              </h1>
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.95rem', maxWidth: '420px', margin: '0 auto', lineHeight: 1.5 }}>
                Centralized gateway for college societies, event discovery, team registration, and verified attendance.
              </p>
            </div>

            {authView === 'LOGIN' && (
              <div className="card" style={{ padding: '2rem', boxShadow: 'var(--shadow-md)' }}>
                <div className="card-header" style={{ marginBottom: '1.25rem', borderBottom: '1px solid var(--color-border)', paddingBottom: '0.85rem' }}>
                  <div>
                    <h2 className="card-title" style={{ fontSize: '1.25rem' }}>Sign In to Your Account</h2>
                    <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Choose your assigned portal to continue</span>
                  </div>
                </div>

                {/* Role-Specific Portal Tabs */}
                <div className="login-tabs">
                  <button
                    type="button"
                    className={`login-tab ${loginRoleTab === 'STUDENT' ? 'active' : ''}`}
                    onClick={() => quickFillCredentials('STUDENT')}
                  >
                    🎓 Student
                  </button>
                  <button
                    type="button"
                    className={`login-tab ${loginRoleTab === 'COMMUNITY_HEAD' ? 'active' : ''}`}
                    onClick={() => quickFillCredentials('COMMUNITY_HEAD')}
                  >
                    🏛️ Society Head
                  </button>
                  <button
                    type="button"
                    className={`login-tab ${loginRoleTab === 'ADMIN' ? 'active' : ''}`}
                    onClick={() => quickFillCredentials('ADMIN')}
                  >
                    🛡️ Admin
                  </button>
                </div>

                {/* Review MVP 1-Click Fill Helper */}
                <div style={{ background: '#f8fafc', padding: '0.85rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', border: '1px solid var(--color-border)' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.785rem', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.45rem' }}>
                    Demo Accounts (1-Click Fill):
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('STUDENT')}>
                      Student (Rahul)
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('COMMUNITY_HEAD')}>
                      Head (Coding)
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('ADMIN')}>
                      Admin
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('COORDINATOR')}>
                      Coordinator (Student)
                    </button>
                  </div>
                </div>

                <form onSubmit={handleLogin}>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emailInput">Institutional Email Address</label>
                    <input
                      id="emailInput"
                      name="email"
                      type="email"
                      autoComplete="email"
                      className="form-input"
                      placeholder="student@college.edu"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="form-label" htmlFor="passwordInput" style={{ marginBottom: 0 }}>Account Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('FORGOT_PASSWORD');
                          const emailInput = document.getElementById('emailInput');
                          const effectiveForgotEmail = email.trim() || emailInput?.value?.trim() || '';
                          setForgotEmail(effectiveForgotEmail);
                          setAlert(null);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: '0.825rem',
                          color: 'var(--color-primary)',
                          fontWeight: 600,
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <input
                      id="passwordInput"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      className="form-input"
                      placeholder="••••••••"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      style={{ marginTop: '0.4rem' }}
                    />
                  </div>

                  <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={loginLoading}>
                    {loginLoading ? 'Authenticating...' : `Enter ${loginRoleTab === 'COMMUNITY_HEAD' ? 'Society Head' : loginRoleTab === 'ADMIN' ? 'Admin' : 'Student'} Portal →`}
                  </button>
                </form>
              </div>
            )}

            {authView === 'FORGOT_PASSWORD' && (
              <div className="card" style={{ padding: '2rem', boxShadow: 'var(--shadow-md)' }}>
                <div className="card-header" style={{ marginBottom: '1.25rem', borderBottom: '1px solid var(--color-border)', paddingBottom: '0.85rem' }}>
                  <div>
                    <h2 className="card-title" style={{ fontSize: '1.25rem' }}>Reset Your Password</h2>
                    <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                      Enter your email to receive a secure, single-use password reset link.
                    </span>
                  </div>
                </div>

                {forgotSuccessMessage ? (
                  <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', padding: '1rem', marginBottom: '1.5rem' }}>
                    <div style={{ fontWeight: 600, color: '#047857', marginBottom: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span>✉️</span> Reset Link Dispatched
                    </div>
                    <p style={{ fontSize: '0.85rem', color: '#065f46', margin: 0, lineHeight: 1.5 }}>
                      {forgotSuccessMessage}
                    </p>
                  </div>
                ) : null}

                <form onSubmit={handleForgotPassword}>
                  <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                    <label className="form-label" htmlFor="forgotEmailInput">Institutional Email Address</label>
                    <input
                      id="forgotEmailInput"
                      type="email"
                      className="form-input"
                      placeholder="student@college.edu"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                    />
                    <span style={{ fontSize: '0.785rem', color: 'var(--color-text-muted)', display: 'block', marginTop: '0.35rem' }}>
                      A secure reset token valid for 1 hour will be emailed to eligible accounts.
                    </span>
                  </div>

                  <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={forgotLoading}>
                    {forgotLoading ? 'Sending Request...' : 'Send Password Reset Link →'}
                  </button>

                  <div style={{ marginTop: '1.25rem', textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAuthView('LOGIN');
                        setAlert(null);
                      }}
                    >
                      ← Back to Sign In
                    </button>
                  </div>
                </form>
              </div>
            )}

            {authView === 'RESET_PASSWORD' && (
              <div className="card" style={{ padding: '2rem', boxShadow: 'var(--shadow-md)' }}>
                <div className="card-header" style={{ marginBottom: '1.25rem', borderBottom: '1px solid var(--color-border)', paddingBottom: '0.85rem' }}>
                  <div>
                    <h2 className="card-title" style={{ fontSize: '1.25rem' }}>Choose New Password</h2>
                    <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                      Enter your reset token and your new account password.
                    </span>
                  </div>
                </div>

                <form onSubmit={handleResetPassword}>
                  <div className="form-group" style={{ marginBottom: '1rem' }}>
                    <label className="form-label" htmlFor="resetTokenInput">Verification Reset Token</label>
                    <input
                      id="resetTokenInput"
                      type="text"
                      className="form-input"
                      placeholder="Paste your 64-character reset token"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                    />
                    <span style={{ fontSize: '0.785rem', color: 'var(--color-text-muted)', display: 'block', marginTop: '0.35rem' }}>
                      {resetToken ? '✓ Token detected from URL or input.' : 'Found in the password-reset email sent to your address.'}
                    </span>
                  </div>

                  <div className="form-group" style={{ marginBottom: '1rem' }}>
                    <label className="form-label" htmlFor="resetNewPasswordInput">New Password</label>
                    <input
                      id="resetNewPasswordInput"
                      type="password"
                      className="form-input"
                      placeholder="Minimum 6 characters"
                      required
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                    <label className="form-label" htmlFor="resetConfirmPasswordInput">Confirm New Password</label>
                    <input
                      id="resetConfirmPasswordInput"
                      type="password"
                      className="form-input"
                      placeholder="Re-type new password"
                      required
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                    />
                  </div>

                  <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={resetLoading}>
                    {resetLoading ? 'Resetting Password...' : 'Save New Password & Continue →'}
                  </button>

                  <div style={{ marginTop: '1.25rem', textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAuthView('LOGIN');
                        setAlert(null);
                      }}
                    >
                      ← Back to Sign In
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        ) : null}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 2: COMMUNITY HEAD DASHBOARD                              */}
        {/* ------------------------------------------------------------- */}
        {user && user.role === 'COMMUNITY_HEAD' && (
          <div>
            {/* Assigned Society Hero Banner */}
            <div className="portal-hero portal-hero-head">
              <div className="portal-hero-tag">🏛️ Assigned Society Authority</div>
              <h1 className="portal-hero-title">
                {myCommunity ? myCommunity.name : 'Loading Society...'}
              </h1>
              <p className="portal-hero-desc">
                {myCommunity ? myCommunity.description : 'Manage events, attendee rosters, and team registrations for your collegiate society.'}
              </p>
            </div>

            {/* Society Executive Metrics */}
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Total Events</span>
                  <span className="stat-icon">📋</span>
                </div>
                <div className="stat-value">{communityEvents.length}</div>
                <div className="stat-desc">Society initiatives</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Drafts</span>
                  <span className="stat-icon">✏️</span>
                </div>
                <div className="stat-value">{communityEvents.filter((e) => e.status === 'DRAFT').length}</div>
                <div className="stat-desc">In preparation</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Under Review</span>
                  <span className="stat-icon">⏳</span>
                </div>
                <div className="stat-value">{communityEvents.filter((e) => e.status === 'PENDING_APPROVAL').length}</div>
                <div className="stat-desc">Awaiting Admin decision</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Live Published</span>
                  <span className="stat-icon">🟢</span>
                </div>
                <div className="stat-value">{communityEvents.filter((e) => e.status === 'PUBLISHED').length}</div>
                <div className="stat-desc">Active on Student Portal</div>
              </div>
            </div>

            {/* Event Management Action Bar */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Society Events & Approval Pipeline</h2>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                    Create event drafts and submit them for administrative review and publication.
                  </p>
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    if (isCreatingEvent) {
                      handleCancelEdit();
                    } else {
                      setIsCreatingEvent(true);
                    }
                  }}
                >
                  {isCreatingEvent ? 'Cancel' : '+ Create New Event'}
                </button>
              </div>

              {/* Create/Edit Event Form Drawer */}
              {isCreatingEvent && (
                <form onSubmit={handleSaveEvent} style={{ borderTop: '1px solid var(--color-border)', paddingTop: '1.25rem', marginBottom: '1.5rem' }}>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--color-primary)' }}>
                    {editingEventId
                      ? (communityEvents.find((evt) => evt.id === editingEventId)?.status === 'PUBLISHED'
                          ? '✏️ Edit Published Event'
                          : '✏️ Edit Event Draft')
                      : '+ Create New Event Draft'}
                  </h3>

                  {editingEventId && communityEvents.find((evt) => evt.id === editingEventId)?.status === 'PUBLISHED' && (
                    <div style={{ fontSize: '0.85rem', color: 'var(--color-purple)', backgroundColor: 'var(--color-purple-bg, #f5f3ff)', padding: '0.6rem 0.85rem', borderRadius: '6px', marginBottom: '1rem', border: '1px solid #ddd6fe' }}>
                      ℹ️ Saving changes to an active published event will submit it for Admin approval (transitions to <strong>PENDING_APPROVAL</strong>).
                    </div>
                  )}

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventTitle">Event Title *</label>
                      <input
                        id="eventTitle"
                        className="form-input"
                        placeholder="e.g. Annual Hackathon 2026"
                        required
                        value={newEvent.title}
                        onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventCategory">Category *</label>
                      <select
                        id="eventCategory"
                        className="form-select"
                        value={newEvent.category}
                        onChange={(e) => setNewEvent({ ...newEvent, category: e.target.value })}
                      >
                        <option value="Technical">Technical</option>
                        <option value="Cultural">Cultural</option>
                        <option value="Sports">Sports</option>
                        <option value="Literary">Literary</option>
                        <option value="Workshop">Workshop</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventVenue">Venue *</label>
                      <input
                        id="eventVenue"
                        className="form-input"
                        placeholder="e.g. Main Auditorium / Lab 3"
                        required
                        value={newEvent.venue}
                        onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventCapacity">Capacity (Seats) *</label>
                      <input
                        id="eventCapacity"
                        type="number"
                        min="1"
                        className="form-input"
                        required
                        value={newEvent.capacity}
                        onChange={(e) => setNewEvent({ ...newEvent, capacity: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventParticipationType">Participation Mode *</label>
                      <select
                        id="eventParticipationType"
                        className="form-select"
                        value={newEvent.participationType || 'INDIVIDUAL'}
                        onChange={(e) => {
                          const pType = e.target.value;
                          setNewEvent({
                            ...newEvent,
                            participationType: pType,
                            minTeamSize: pType === 'INDIVIDUAL' ? 1 : Math.max(2, Number(newEvent.minTeamSize) || 2),
                            maxTeamSize: pType === 'INDIVIDUAL' ? 1 : Math.max(2, Number(newEvent.maxTeamSize) || 2)
                          });
                        }}
                      >
                        <option value="INDIVIDUAL">Individual Registration Only</option>
                        <option value="TEAM">Team Registration Only</option>
                        <option value="BOTH">Both Individual & Team Registration</option>
                      </select>
                    </div>

                    {(newEvent.participationType === 'TEAM' || newEvent.participationType === 'BOTH') && (
                      <>
                        <div className="form-group">
                          <label className="form-label" htmlFor="eventMinTeamSize">Min Team Size *</label>
                          <input
                            id="eventMinTeamSize"
                            type="number"
                            min="2"
                            className="form-input"
                            required
                            value={newEvent.minTeamSize || 2}
                            onChange={(e) => {
                              const val = Math.max(2, parseInt(e.target.value, 10) || 2);
                              setNewEvent({
                                ...newEvent,
                                minTeamSize: val,
                                maxTeamSize: Math.max(val, Number(newEvent.maxTeamSize) || val)
                              });
                            }}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label" htmlFor="eventMaxTeamSize">Max Team Size *</label>
                          <input
                            id="eventMaxTeamSize"
                            type="number"
                            min={newEvent.minTeamSize || 2}
                            className="form-input"
                            required
                            value={newEvent.maxTeamSize || 2}
                            onChange={(e) => {
                              const minVal = Number(newEvent.minTeamSize) || 2;
                              const val = Math.max(minVal, parseInt(e.target.value, 10) || minVal);
                              setNewEvent({ ...newEvent, maxTeamSize: val });
                            }}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventStartTime">Start Date & Time *</label>
                      <input
                        id="eventStartTime"
                        type="datetime-local"
                        className="form-input"
                        min={getCurrentDateTimeLocal()}
                        required
                        value={newEvent.startTime}
                        onChange={(e) => setNewEvent({ ...newEvent, startTime: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventEndTime">End Date & Time *</label>
                      <input
                        id="eventEndTime"
                        type="datetime-local"
                        className="form-input"
                        min={newEvent.startTime || getCurrentDateTimeLocal()}
                        required
                        value={newEvent.endTime}
                        onChange={(e) => setNewEvent({ ...newEvent, endTime: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventDeadline">Registration Deadline *</label>
                      <input
                        id="eventDeadline"
                        type="datetime-local"
                        className="form-input"
                        min={getCurrentDateTimeLocal()}
                        max={newEvent.startTime || undefined}
                        required
                        value={newEvent.registrationDeadline}
                        onChange={(e) => setNewEvent({ ...newEvent, registrationDeadline: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="eventEligibility">Eligibility</label>
                      <input
                        id="eventEligibility"
                        className="form-input"
                        placeholder="e.g. Open to all students"
                        value={newEvent.eligibility}
                        onChange={(e) => setNewEvent({ ...newEvent, eligibility: e.target.value })}
                      />
                    </div>
                    <div className="form-group" style={{ display: 'flex', alignItems: 'center', marginTop: '1.75rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                        <input
                          id="eventCertificateEnabled"
                          type="checkbox"
                          checked={newEvent.isCertificateEnabled}
                          onChange={(e) => setNewEvent({ ...newEvent, isCertificateEnabled: e.target.checked })}
                        />
                        <span>Enable Digital Certificates (📜)</span>
                      </label>
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="eventDescription">Description *</label>
                    <textarea
                      id="eventDescription"
                      rows="3"
                      className="form-textarea"
                      placeholder="Comprehensive details regarding event objectives, rules, and schedule..."
                      required
                      value={newEvent.description}
                      onChange={(e) => setNewEvent({ ...newEvent, description: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button type="submit" className="btn btn-success">
                      {editingEventId ? 'Save Changes' : 'Save as DRAFT'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={handleCancelEdit}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Event Table */}
              {communityEvents.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>
                  No events created for this society yet. Click "+ Create New Event" above to create a draft.
                </div>
              ) : (
                <div className="event-grid">
                  {communityEvents.map((evt) => (
                    <div key={evt.id} className="event-card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                            {evt.category}
                          </span>
                          <span className={`status-pill ${evt.status.toLowerCase()}`}>
                            {evt.status.replace('_', ' ')}
                          </span>
                        </div>

                        <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--color-text-main)' }}>{evt.title}</h3>
                        <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', marginBottom: '0.85rem', lineHeight: 1.5 }}>
                          {evt.description}
                        </p>

                        <div className="meta-row">
                          <span className="meta-item">📍 {evt.venue}</span>
                          <span className="meta-item">👥 Capacity: {evt.capacity}</span>
                          <span className="meta-item">📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                        </div>
                      </div>

                      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.5rem' }}>
                        {evt.status === 'DRAFT' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ flex: 1 }}
                              onClick={() => handleStartEdit(evt)}
                            >
                              ✏️ Edit
                            </button>
                            <button
                              className="btn btn-primary btn-sm"
                              style={{ flex: 2 }}
                              onClick={() => handleSubmitForApproval(evt.id)}
                            >
                              Submit for Approval →
                            </button>
                          </div>
                        )}
                        {evt.status === 'PENDING_APPROVAL' && (
                          <div style={{ fontSize: '0.8rem', color: 'var(--color-purple)', textAlign: 'center', fontWeight: 500, padding: '0.35rem 0' }}>
                            ⏳ Awaiting Admin Review
                          </div>
                        )}
                        {evt.status === 'PUBLISHED' && (
                          <div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--color-success)', textAlign: 'center', fontWeight: 600, padding: '0.35rem 0' }}>
                              ✓ Published / Live on Student Portal
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ flex: 1 }}
                                onClick={() => handleStartEdit(evt)}
                              >
                                ✏️ Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ flex: 1 }}
                                onClick={() => handleViewRoster(evt.id)}
                              >
                                👥 Attendee Roster
                              </button>
                              {evt.isCertificateEnabled && (
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  style={{ flex: 1 }}
                                  disabled={generatingCertEventId === evt.id}
                                  onClick={() => handleGenerateCertificates(evt.id)}
                                >
                                  {generatingCertEventId === evt.id ? 'Generating...' : '📜 Certificates'}
                                </button>
                              )}
                              {(evt.participationType === 'TEAM' || evt.participationType === 'BOTH') && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ flex: 1 }}
                                  onClick={() => handleViewEventTeams(evt)}
                                  title="View registered teams and manage rosters"
                                >
                                  🛡️ Teams
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ flex: 1 }}
                                disabled={feedbackSummaryLoading}
                                onClick={() => handleViewFeedbackSummary(evt.id, evt.title)}
                                title="View Aggregate Student Feedback"
                              >
                                ⭐ Feedback
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 3: ADMIN DASHBOARD                                       */}
        {/* ------------------------------------------------------------- */}
        {user && user.role === 'ADMIN' && (
          <div>
            {/* Platform Admin Hero Banner */}
            <div className="portal-hero portal-hero-admin">
              <div className="portal-hero-tag">🛡️ Central Administration Authority</div>
              <h1 className="portal-hero-title">Platform Administrative Console</h1>
              <p className="portal-hero-desc">
                Institutional oversight of collegiate societies, event approval pipelines, attendee verification rosters, and official digital credentials.
              </p>
            </div>

            {/* Platform Overview KPIs */}
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Awaiting Approval</span>
                  <span className="stat-icon">⏳</span>
                </div>
                <div className="stat-value" style={{ color: pendingEvents.length > 0 ? '#7c3aed' : 'inherit' }}>
                  {pendingEvents.length}
                </div>
                <div className="stat-desc">Submitted event drafts</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Live Published</span>
                  <span className="stat-icon">🟢</span>
                </div>
                <div className="stat-value">{adminPublishedEvents.length}</div>
                <div className="stat-desc">Active campus events</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Registered Societies</span>
                  <span className="stat-icon">🏛️</span>
                </div>
                <div className="stat-value">{allCommunities.length}</div>
                <div className="stat-desc">Collegiate society bodies</div>
              </div>
              <div className="stat-card">
                <div className="stat-header">
                  <span className="stat-label">Total Event Capacity</span>
                  <span className="stat-icon">👥</span>
                </div>
                <div className="stat-value">
                  {adminPublishedEvents.reduce((acc, evt) => acc + (evt.capacity || 0), 0)}
                </div>
                <div className="stat-desc">Seats across live events</div>
              </div>
            </div>

            {/* Pending Event Approvals Section */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Pending Event Approvals</h2>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                    Review submitted society event drafts and grant publication authority.
                  </p>
                </div>
                <span className="badge" style={{ background: '#f5f3ff', color: '#7c3aed', padding: '0.25rem 0.75rem', borderRadius: '9999px', fontWeight: 600 }}>
                  {pendingEvents.length} Pending
                </span>
              </div>

              {pendingEvents.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>
                  ✓ Approval queue is clear. No events are currently awaiting review.
                </div>
              ) : (
                <div className="event-grid">
                  {pendingEvents.map((evt) => (
                    <div key={evt.id} className="event-card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                            🏛 {evt.community ? evt.community.name : 'Society Event'}
                          </span>
                          <span className="status-pill pending_approval">PENDING APPROVAL</span>
                        </div>

                        <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--color-text-main)' }}>{evt.title}</h3>
                        <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', marginBottom: '0.85rem', lineHeight: 1.5 }}>
                          {evt.description}
                        </p>

                        <div className="meta-row">
                          <span className="meta-item">📍 {evt.venue}</span>
                          <span className="meta-item">👥 Capacity: {evt.capacity}</span>
                          <span className="meta-item">👤 By: {evt.creator ? evt.creator.name : 'Head'}</span>
                          <span className="meta-item">📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.5rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                        <button
                          className="btn btn-success btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => handleApproveEvent(evt.id)}
                        >
                          ✓ Approve & Publish
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleRejectEvent(evt.id)}
                        >
                          Return to Draft
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Societies Administration Section */}
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Societies & Communities Directory</h2>
              </div>

              {/* Create Community Form */}
              <form onSubmit={handleCreateCommunity} style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem' }}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.75rem' }}>+ Create New Society Entity</div>
                <div className="form-row">
                  <div className="form-group" style={{ margin: 0 }}>
                    <input
                      className="form-input"
                      placeholder="Society Name (e.g. Literary Society)"
                      required
                      value={newCommunity.name}
                      onChange={(e) => setNewCommunity({ ...newCommunity, name: e.target.value })}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <input
                      className="form-input"
                      placeholder="Society Description..."
                      required
                      value={newCommunity.description}
                      onChange={(e) => setNewCommunity({ ...newCommunity, description: e.target.value })}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
                    Create Society
                  </button>
                </div>
              </form>

              {/* Societies List */}
              <div className="event-grid">
                {allCommunities.map((c) => (
                  <div key={c.id} className="card" style={{ padding: '1.25rem', marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h4 style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-text-main)' }}>{c.name}</h4>
                      <span className="status-pill published">ACTIVE</span>
                    </div>
                    <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', margin: '0.5rem 0 0.75rem', lineHeight: 1.5 }}>{c.description}</p>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', background: '#f8fafc', padding: '0.4rem 0.6rem', borderRadius: '6px' }}>
                      <strong style={{ color: '#475569' }}>Assigned Heads:</strong>{' '}
                      {c.communityHeads && c.communityHeads.length > 0
                        ? c.communityHeads.map((h) => h.user.name).join(', ')
                        : 'No head assigned'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Published Events (Check-in & Roster Oversight) */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Live Published Events (Roster & Attendance Oversight)</h2>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                    Access attendee rosters, check capacity, and conduct manual check-in verification.
                  </p>
                </div>
                <span className="status-pill published">
                  {adminPublishedEvents.length} Events Live
                </span>
              </div>

              {adminPublishedEvents.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>
                  No published events currently available.
                </div>
              ) : (
                <div className="event-grid">
                  {adminPublishedEvents.map((evt) => (
                    <div key={evt.id} className="event-card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                            🏛 {evt.community ? evt.community.name : 'Society Event'}
                          </span>
                          <span className="status-pill published">PUBLISHED</span>
                        </div>
                        <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--color-text-main)' }}>{evt.title}</h3>
                        <div className="meta-row">
                          <span className="meta-item">📍 {evt.venue}</span>
                          <span className="meta-item">👥 Capacity: {evt.capacity}</span>
                          <span className="meta-item">📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                        </div>
                      </div>
                      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => handleViewRoster(evt.id)}
                        >
                          📋 View Roster
                        </button>
                        {evt.isCertificateEnabled && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            style={{ flex: 1 }}
                            disabled={generatingCertEventId === evt.id}
                            onClick={() => handleGenerateCertificates(evt.id)}
                          >
                            {generatingCertEventId === evt.id ? 'Generating...' : '📜 Issue Certs'}
                          </button>
                        )}
                        {(evt.participationType === 'TEAM' || evt.participationType === 'BOTH') && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ flex: 1 }}
                            onClick={() => handleViewEventTeams(evt)}
                            title="View registered teams and manage rosters"
                          >
                            🛡️ Teams
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ flex: 1 }}
                          disabled={feedbackSummaryLoading}
                          onClick={() => handleViewFeedbackSummary(evt.id, evt.title)}
                          title="View Aggregate Student Feedback"
                        >
                          ⭐ Feedback
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 4: STUDENT DASHBOARD                                     */}
        {/* ------------------------------------------------------------- */}
        {user && user.role === 'STUDENT' && (
          <div>
            {/* Student Portal Hero Banner */}
            <div className="portal-hero portal-hero-student">
              <div className="portal-hero-tag">🎓 Student Experience Portal</div>
              <h1 className="portal-hero-title">Welcome, {user.name}</h1>
              <p className="portal-hero-desc">
                Discover campus workshops, hackathons, and activities. Form competition teams, track attendance check-ins, and view verified digital credentials.
              </p>
            </div>

            {/* Student Activity Metrics */}
            <div className="stats-grid">
              <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setStudentTab('DISCOVER')}>
                <div className="stat-header">
                  <span className="stat-label">Available Events</span>
                  <span className="stat-icon">📅</span>
                </div>
                <div className="stat-value">{publishedEvents.length}</div>
                <div className="stat-desc">Open for registration</div>
              </div>
              <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setStudentTab('MY_EVENTS')}>
                <div className="stat-header">
                  <span className="stat-label">My Registrations</span>
                  <span className="stat-icon">🎟️</span>
                </div>
                <div className="stat-value">{myRegistrations.filter((r) => r.status === 'REGISTERED').length}</div>
                <div className="stat-desc">Confirmed registrations</div>
              </div>
              <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStudentTab('MY_TEAMS'); loadStudentTeamsAndInvitations(); }}>
                <div className="stat-header">
                  <span className="stat-label">My Teams</span>
                  <span className="stat-icon">👥</span>
                </div>
                <div className="stat-value">{myTeams.length}</div>
                <div className="stat-desc">{myInvitations.length > 0 ? `${myInvitations.length} pending invite(s)` : 'Competition teams'}</div>
              </div>
              <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStudentTab('MY_CERTIFICATES'); loadStudentCertificates(); }}>
                <div className="stat-header">
                  <span className="stat-label">Certificates</span>
                  <span className="stat-icon">📜</span>
                </div>
                <div className="stat-value">{myCertificates.length}</div>
                <div className="stat-desc">Verified credentials awarded</div>
              </div>
            </div>

            {/* Coordinator Workspace (only if assigned) */}
            {coordinatedEvents.length > 0 && (
              <div className="coordinator-workspace">
                <div className="coordinator-workspace-header">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.25rem' }}>
                      <h2 style={{ fontSize: '1.35rem', fontWeight: 700, margin: 0, color: 'white' }}>
                        🎯 Coordinator Workspace
                      </h2>
                      <span className="coordinator-badge">
                        EVENT COORDINATOR
                      </span>
                    </div>
                    <p style={{ margin: 0, opacity: 0.9, fontSize: '0.9rem', color: '#c7d2fe' }}>
                      Manage attendance and attendee information for events assigned to you.
                    </p>
                  </div>
                  <div>
                    <span style={{
                      background: 'rgba(255, 255, 255, 0.15)',
                      color: 'white',
                      padding: '0.35rem 0.75rem',
                      borderRadius: '9999px',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      border: '1px solid rgba(255, 255, 255, 0.25)'
                    }}>
                      {coordinatedEvents.length} Assigned Event{coordinatedEvents.length > 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                <div className="coordinator-workspace-body">
                  <div className="coordinator-grid">
                    {coordinatedEvents.map((evt) => (
                      <div key={evt.id} className="coordinator-card">
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#4f46e5' }}>
                              🏛 {evt.community ? evt.community.name : 'Society Event'}
                            </span>
                            <span className={`status-pill ${evt.status.toLowerCase()}`}>
                              {evt.status}
                            </span>
                          </div>

                          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '0.35rem', color: 'var(--color-text-main)' }}>
                            {evt.title}
                          </h3>
                          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem', lineHeight: 1.4 }}>
                            {evt.description}
                          </p>

                          <div className="meta-row" style={{ marginBottom: '0.5rem' }}>
                            <span className="meta-item">
                              📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                            <span className="meta-item">📍 {evt.venue}</span>
                            <span className="meta-item">
                              👥 {evt.registeredCount !== undefined ? `Registered: ${evt.registeredCount} / ${evt.capacity}` : (evt.activeCount !== undefined ? `Registered: ${evt.activeCount} / ${evt.capacity}` : `Capacity: ${evt.capacity}`)}
                            </span>
                          </div>
                        </div>

                        <div className="coordinator-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleViewRoster(evt.id)}
                          >
                            📋 View Roster
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleViewRoster(evt.id)}
                          >
                            ✓ Manage Attendance
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Navigation Tabs */}
            <div className="tab-nav">
              <button
                className={`tab-nav-btn ${studentTab === 'DISCOVER' ? 'active' : ''}`}
                onClick={() => setStudentTab('DISCOVER')}
              >
                🗓 Discover Events ({publishedEvents.length})
              </button>
              <button
                className={`tab-nav-btn ${studentTab === 'MY_EVENTS' ? 'active' : ''}`}
                onClick={() => setStudentTab('MY_EVENTS')}
              >
                🎟 My Registered Events ({myRegistrations.filter((r) => r.status === 'REGISTERED').length})
              </button>
              <button
                className={`tab-nav-btn ${studentTab === 'MY_TEAMS' ? 'active' : ''}`}
                onClick={() => {
                  setStudentTab('MY_TEAMS');
                  loadStudentTeamsAndInvitations();
                }}
              >
                👥 My Teams & Invitations ({myTeams.length}{myInvitations.length > 0 ? ` · ${myInvitations.length} new` : ''})
              </button>
              <button
                className={`tab-nav-btn ${studentTab === 'MY_CERTIFICATES' ? 'active' : ''}`}
                onClick={() => {
                  setStudentTab('MY_CERTIFICATES');
                  loadStudentCertificates();
                }}
              >
                📜 My Certificates ({myCertificates.length})
              </button>
            </div>

            {/* TAB 1: EVENT DISCOVERY */}
            {studentTab === 'DISCOVER' && (
              <div>
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">Live & Published Events</h2>
                      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                        All collegiate events formally approved and open for registration.
                      </p>
                    </div>
                    <span className="status-pill published">
                      {publishedEvents.length} Events Live
                    </span>
                  </div>

                  {publishedEvents.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                      <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📅</div>
                      <div style={{ fontWeight: 600 }}>No published events currently available.</div>
                      <div style={{ fontSize: '0.85rem' }}>
                        Check back later as societies publish new workshops and competitions.
                      </div>
                    </div>
                  ) : (
                    <div className="event-grid">
                      {publishedEvents.map((evt) => {
                        const isRegistered = myRegistrations.some(
                          (r) => r.eventId === evt.id && r.status === 'REGISTERED'
                        );
                        const isDeadlinePassed = new Date() > new Date(evt.registrationDeadline);
                        const isFull = evt.availableSeats !== undefined ? evt.availableSeats <= 0 : false;

                        return (
                          <div key={evt.id} className="event-card">
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                  🏛 {evt.community ? evt.community.name : 'Collegiate Event'}
                                </span>
                                <span className="status-pill published">PUBLISHED</span>
                              </div>

                              <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--color-text-main)' }}>{evt.title}</h3>
                              <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', marginBottom: '0.85rem', lineHeight: 1.5 }}>
                                {evt.description}
                              </p>

                              <div className="meta-row">
                                <span className="meta-item">📍 {evt.venue}</span>
                                <span className="meta-item">🎯 {evt.category}</span>
                                <span className="meta-item">
                                  📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                </span>
                                <span className="meta-item">
                                  ⏳ Cutoff: {new Date(evt.registrationDeadline).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                                </span>
                                <span className={`participation-pill ${(evt.participationType || 'INDIVIDUAL').toLowerCase()}`}>
                                  {evt.participationType === 'TEAM'
                                    ? `👥 Team Only (${evt.minTeamSize}-${evt.maxTeamSize})`
                                    : evt.participationType === 'BOTH'
                                    ? `👥/👤 Both (${evt.minTeamSize}-${evt.maxTeamSize} or solo)`
                                    : '👤 Individual'}
                                </span>
                              </div>

                              {/* Real-time Seat Availability Badge */}
                              <div style={{ margin: '0.5rem 0', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                {isFull ? (
                                  <span className="seats-badge seats-full">🔴 Event Full (0 seats left)</span>
                                ) : (evt.availableSeats ?? evt.capacity) <= 5 ? (
                                  <span className="seats-badge seats-limited">
                                    🟡 Limited ({evt.availableSeats ?? evt.capacity} seats left)
                                  </span>
                                ) : (
                                  <span className="seats-badge seats-available">
                                    🟢 {evt.availableSeats ?? evt.capacity} / {evt.capacity} seats available
                                  </span>
                                )}

                                {evt.isCertificateEnabled && (
                                  <span className="meta-item" style={{ color: '#059669', fontWeight: 600, fontSize: '0.75rem' }}>
                                    📜 Certificate Eligible
                                  </span>
                                )}
                              </div>
                            </div>

                            <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                style={{ flex: 1 }}
                                onClick={() => setSelectedEventForDetail(evt)}
                              >
                                View Details
                              </button>

                              {isRegistered ? (
                                (() => {
                                  const reg = myRegistrations.find((r) => r.eventId === evt.id && r.status === 'REGISTERED');
                                  const isStarted = new Date() >= new Date(evt.startTime);
                                  const isCompleted = evt.status === 'COMPLETED' || (evt.endTime && new Date() >= new Date(evt.endTime));
                                  const isCancelDisabled = isStarted || isCompleted;
                                  const isThisCancelling = cancelLoadingEventId === evt.id;

                                  return (
                                    <div style={{ display: 'flex', gap: '0.35rem', flex: 1, alignItems: 'center' }}>
                                      {reg?.teamId ? (
                                        <>
                                          <span
                                            style={{
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              fontSize: '0.8rem',
                                              color: 'var(--color-success)',
                                              fontWeight: 600,
                                              padding: '0 0.5rem',
                                              background: '#ecfdf5',
                                              borderRadius: '6px',
                                              flex: 1
                                            }}
                                          >
                                            ✓ Registered via Team
                                          </span>
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-sm"
                                            onClick={() => {
                                              setStudentTab('MY_TEAMS');
                                              loadStudentTeamsAndInvitations();
                                            }}
                                            title="This registration is part of a team roster. Manage or withdraw from the My Teams tab."
                                          >
                                            👥 Manage in My Teams
                                          </button>
                                        </>
                                      ) : (
                                        <>
                                          <span
                                            style={{
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              fontSize: '0.8rem',
                                              color: 'var(--color-success)',
                                              fontWeight: 600,
                                              padding: '0 0.5rem',
                                              background: '#ecfdf5',
                                              borderRadius: '6px',
                                              flex: 1
                                            }}
                                          >
                                            ✓ Registered
                                          </span>
                                          {isCancelDisabled ? (
                                            <span
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                fontSize: '0.75rem',
                                                color: '#64748b',
                                                background: '#f1f5f9',
                                                padding: '0 0.5rem',
                                                borderRadius: '6px',
                                                border: '1px solid #e2e8f0',
                                                fontWeight: 500,
                                                whiteSpace: 'nowrap'
                                              }}
                                              title="Registrations cannot be cancelled after the event has started or concluded."
                                            >
                                              Cancellation Closed
                                            </span>
                                          ) : (
                                            <button
                                              type="button"
                                              className="btn btn-danger btn-sm"
                                              onClick={() => handleCancelRegistration(evt.id)}
                                              disabled={isThisCancelling || Boolean(cancelLoadingEventId)}
                                              title="Cancel Registration"
                                            >
                                              {isThisCancelling ? 'Cancelling...' : 'Cancel'}
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  );
                                })()
                              ) : myTeams.some((t) => t.eventId === evt.id && t.status !== 'CANCELLED') ? (
                                <div style={{ display: 'flex', gap: '0.35rem', flex: 1, alignItems: 'center' }}>
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      fontSize: '0.8rem',
                                      color: '#d97706',
                                      fontWeight: 600,
                                      padding: '0 0.5rem',
                                      background: '#fef3c7',
                                      borderRadius: '6px',
                                      flex: 1
                                    }}
                                  >
                                    👥 In Team ({myTeams.find((t) => t.eventId === evt.id && t.status !== 'CANCELLED')?.status})
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => {
                                      setStudentTab('MY_TEAMS');
                                      loadStudentTeamsAndInvitations();
                                    }}
                                    title="You already belong to a team for this event. Manage in My Teams."
                                  >
                                    👥 Manage Team
                                  </button>
                                </div>
                              ) : isDeadlinePassed ? (
                                <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} disabled>
                                  Deadline Passed
                                </button>
                              ) : isFull ? (
                                <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} disabled>
                                  Event Full
                                </button>
                              ) : evt.participationType === 'TEAM' ? (
                                <div style={{ display: 'flex', gap: '0.35rem', flex: 1 }}>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                      setTeamModal({ mode: 'CREATE', event: evt });
                                      setTeamFormData({ name: '', emails: '', joinCode: '' });
                                    }}
                                  >
                                    👥 Create Team
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                      setTeamModal({ mode: 'JOIN', event: evt });
                                      setTeamFormData({ name: '', emails: '', joinCode: '' });
                                    }}
                                  >
                                    🔑 Join Code
                                  </button>
                                </div>
                              ) : evt.participationType === 'BOTH' ? (
                                <div style={{ display: 'flex', gap: '0.35rem', flex: 1, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    style={{ flex: 1 }}
                                    disabled={registerLoading}
                                    onClick={() => handleRegister(evt.id)}
                                  >
                                    {registerLoading ? 'Registering...' : 'Register Solo'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                      setTeamModal({ mode: 'CREATE', event: evt });
                                      setTeamFormData({ name: '', emails: '', joinCode: '' });
                                    }}
                                  >
                                    👥 Team
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  style={{ flex: 1 }}
                                  disabled={registerLoading}
                                  onClick={() => handleRegister(evt.id)}
                                >
                                  {registerLoading ? 'Registering...' : 'Register Now'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Active Societies Directory */}
                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Active Collegiate Societies</h2>
                  </div>
                  <div className="event-grid">
                    {studentCommunities.map((c) => (
                      <div key={c.id} className="card" style={{ padding: '1.25rem', marginBottom: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                          <h4 style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-text-main)' }}>{c.name}</h4>
                          <span className="status-pill published">ACTIVE</span>
                        </div>
                        <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>{c.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: MY EVENTS / REGISTRATIONS */}
            {studentTab === 'MY_EVENTS' && (
              <div>
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">My Registered Events</h2>
                      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                        All events you have signed up for across collegiate societies.
                      </p>
                    </div>
                    <span className="badge" style={{ background: '#ecfdf5', color: '#059669', padding: '0.25rem 0.75rem', borderRadius: '9999px', fontWeight: 600 }}>
                      {myRegistrations.filter((r) => r.status === 'REGISTERED').length} Active
                    </span>
                  </div>

                  {myRegistrations.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                      <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🎟</div>
                      <div style={{ fontWeight: 600 }}>You haven't registered for any events yet.</div>
                      <div style={{ fontSize: '0.85rem', marginTop: '0.5rem' }}>
                        <button className="btn btn-primary btn-sm" onClick={() => setStudentTab('DISCOVER')}>
                          Browse Published Events →
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {/* Active Upcoming Registrations */}
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem', color: 'var(--color-primary)' }}>
                        📌 Upcoming Active Registrations
                      </h3>

                      {myRegistrations.filter((r) => r.status === 'REGISTERED').length === 0 ? (
                        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '1.5rem' }}>
                          No upcoming active registrations.
                        </p>
                      ) : (
                        <div className="event-grid" style={{ marginBottom: '2rem' }}>
                          {myRegistrations
                            .filter((r) => r.status === 'REGISTERED')
                            .map((reg) => (
                              <div key={reg.id} className="event-card" style={{ borderColor: '#86efac' }}>
                                <div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                      🏛 {reg.event?.community?.name || 'Society Event'}
                                    </span>
                                    <span className="status-pill published">CONFIRMED</span>
                                  </div>

                                  <h4 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                                    {reg.event?.title}
                                  </h4>
                                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
                                    {reg.event?.description}
                                  </p>

                                  <div className="meta-row">
                                    <span className="meta-item">📍 {reg.event?.venue}</span>
                                    <span className="meta-item">
                                      📅 {new Date(reg.event?.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                    </span>
                                    <span className="meta-item">
                                      ⏱ Ends: {new Date(reg.event?.endTime).toLocaleString([], { timeStyle: 'short' })}
                                    </span>
                                    <span className="meta-item" style={{ color: '#059669' }}>
                                      ✓ Registered on {new Date(reg.registeredAt).toLocaleDateString()}
                                    </span>
                                  </div>

                                  {/* Student Real-time Attendance Status */}
                                  <div style={{ marginTop: '0.65rem' }}>
                                    {reg.attendanceStatus === 'PRESENT' ? (
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#059669', background: '#ecfdf5', padding: '0.3rem 0.6rem', borderRadius: '6px', fontWeight: 600, fontSize: '0.825rem', border: '1px solid #a7f3d0' }}>
                                        ✓ Attendance: PRESENT (Verified)
                                      </span>
                                    ) : reg.attendanceStatus === 'ABSENT' ? (
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#dc2626', background: '#fef2f2', padding: '0.3rem 0.6rem', borderRadius: '6px', fontWeight: 600, fontSize: '0.825rem', border: '1px solid #fecaca' }}>
                                        ⚠ Attendance: ABSENT
                                      </span>
                                    ) : (
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#64748b', background: '#f1f5f9', padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.825rem', border: '1px solid #e2e8f0' }}>
                                        ⏳ Attendance: Not Marked (Venue Check-In Required)
                                      </span>
                                    )}
                                  </div>

                                  {/* Student Post-Event Feedback Action */}
                                  <div style={{ marginTop: '0.65rem' }}>
                                    {(() => {
                                      const isCompleted = reg.event?.status === 'COMPLETED' || (reg.event?.endTime && new Date() >= new Date(reg.event.endTime));
                                      const isPresent = reg.attendanceStatus === 'PRESENT';
                                      const existingFeedback = myFeedbacks.find((fb) => fb.eventId === reg.eventId);

                                      if (existingFeedback) {
                                        return (
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '6px', padding: '0.4rem 0.6rem' }}>
                                            <span style={{ fontSize: '0.825rem', fontWeight: 600, color: '#6d28d9' }}>
                                              ✓ Feedback Submitted ({existingFeedback.overallRating}/5 ⭐)
                                            </span>
                                            <button
                                              type="button"
                                              className="btn btn-secondary btn-sm"
                                              onClick={() => setFeedbackViewModalData({ feedback: existingFeedback, eventTitle: reg.event?.title })}
                                            >
                                              View
                                            </button>
                                          </div>
                                        );
                                      }

                                      if (isCompleted && isPresent) {
                                        return (
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '6px', padding: '0.4rem 0.6rem' }}>
                                            <div>
                                              <span style={{ fontSize: '0.825rem', fontWeight: 600, color: '#047857' }}>
                                                Feedback Available
                                              </span>
                                              <div style={{ fontSize: '0.725rem', color: '#065f46' }}>
                                                Event concluded & attendance verified
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              className="btn btn-primary btn-sm"
                                              onClick={() => handleOpenFeedbackModal(reg)}
                                            >
                                              ⭐ Give Feedback
                                            </button>
                                          </div>
                                        );
                                      }

                                      if (isCompleted && !isPresent) {
                                        return (
                                          <div style={{ fontSize: '0.775rem', color: '#64748b', background: '#f8fafc', border: '1px solid var(--color-border)', borderRadius: '6px', padding: '0.35rem 0.6rem' }}>
                                            Feedback not eligible: Verified attendance (PRESENT) required
                                          </div>
                                        );
                                      }

                                      return (
                                        <div style={{ fontSize: '0.775rem', color: '#64748b', background: '#f8fafc', border: '1px solid var(--color-border)', borderRadius: '6px', padding: '0.35rem 0.6rem' }}>
                                          Feedback form opens after event concludes
                                        </div>
                                      );
                                    })()}
                                  </div>
                                </div>

                                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  {!(reg.event?.status === 'COMPLETED' || (reg.event?.endTime && new Date() >= new Date(reg.event.endTime))) ? (
                                    <a
                                      href={getGoogleCalendarUrl(reg.event)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="btn btn-secondary btn-sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', textDecoration: 'none' }}
                                      title="Add this event to your Google Calendar"
                                      onClick={(e) => { if (e.currentTarget.getAttribute('href') === '#') e.preventDefault(); }}
                                    >
                                      📅 Add to Calendar
                                    </a>
                                  ) : null}

                                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                    {(() => {
                                      const isStarted = reg.event?.startTime && new Date() >= new Date(reg.event.startTime);
                                      const isCompleted = reg.event?.status === 'COMPLETED' || (reg.event?.endTime && new Date() >= new Date(reg.event.endTime));
                                      const isCancelDisabled = isStarted || isCompleted;
                                      const isThisCancelling = cancelLoadingEventId === reg.eventId;

                                      if (isCancelDisabled) {
                                        return (
                                          <span
                                            style={{
                                              fontSize: '0.775rem',
                                              color: '#64748b',
                                              background: '#f8fafc',
                                              border: '1px solid var(--color-border)',
                                              borderRadius: '6px',
                                              padding: '0.35rem 0.6rem',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '0.35rem'
                                            }}
                                            title="Registrations cannot be cancelled once an event has started or concluded."
                                          >
                                            🔒 Cancellation Closed (Event Started)
                                          </span>
                                        );
                                      }

                                      if (reg.teamId) {
                                        return (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-sm"
                                            onClick={() => {
                                              setStudentTab('MY_TEAMS');
                                              loadStudentTeamsAndInvitations();
                                            }}
                                            title="This registration is part of a team roster. Manage or withdraw from the My Teams tab."
                                          >
                                            👥 Manage in My Teams
                                          </button>
                                        );
                                      }

                                      return (
                                        <button
                                          type="button"
                                          className="btn btn-danger btn-sm"
                                          disabled={isThisCancelling || Boolean(cancelLoadingEventId)}
                                          onClick={() => handleCancelRegistration(reg.eventId)}
                                        >
                                          {isThisCancelling ? 'Cancelling...' : 'Cancel Registration'}
                                        </button>
                                      );
                                    })()}
                                  </div>
                                </div>
                              </div>
                            ))}
                        </div>
                      )}

                      {/* Cancelled Registrations */}
                      {myRegistrations.some((r) => r.status === 'CANCELLED') && (
                        <div>
                          <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem', color: 'var(--color-text-muted)' }}>
                            Cancelled Registrations
                          </h3>
                          <div className="event-grid">
                            {myRegistrations
                              .filter((r) => r.status === 'CANCELLED')
                              .map((reg) => (
                                <div key={reg.id} className="event-card" style={{ opacity: 0.75, background: '#f8fafc' }}>
                                  <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                                        🏛 {reg.event?.community?.name || 'Society Event'}
                                      </span>
                                      <span className="status-pill cancelled">CANCELLED</span>
                                    </div>
                                    <h4 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                                      {reg.event?.title}
                                    </h4>
                                    <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                                      Cancelled on {reg.cancelledAt ? new Date(reg.cancelledAt).toLocaleDateString() : 'N/A'}
                                    </p>
                                  </div>
                                  <div style={{ marginTop: '0.5rem' }}>
                                    <button
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => handleRegister(reg.eventId)}
                                    >
                                      Re-Register
                                    </button>
                                  </div>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: MY TEAMS & INVITATIONS */}
            {studentTab === 'MY_TEAMS' && (
              <div>
                {/* Header Card */}
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">My Event Teams & Teammate Invitations</h2>
                      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                        Form teams, enter join codes, manage student rosters, and track confirmed status for team events.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setTeamModal({ mode: 'JOIN' });
                          setTeamFormData({ name: '', emails: '', joinCode: '' });
                        }}
                      >
                        🔑 Join Team with Code
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={teamsLoading}
                        onClick={loadStudentTeamsAndInvitations}
                      >
                        {teamsLoading ? 'Refreshing...' : '🔄 Refresh'}
                      </button>
                      <span className="badge" style={{ background: '#ede9fe', color: '#6d28d9', padding: '0.25rem 0.75rem', borderRadius: '9999px', fontWeight: 600 }}>
                        {myTeams.length} Active Teams
                      </span>
                    </div>
                  </div>

                  {/* Section 1: Pending Invitations Banner */}
                  {myInvitations.length > 0 && (
                    <div className="invitation-banner">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                        <div>
                          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1e40af', margin: 0 }}>
                            ✉️ Pending Teammate Invitations ({myInvitations.length})
                          </h3>
                          <p style={{ fontSize: '0.825rem', color: '#3b82f6', margin: '0.2rem 0 0 0' }}>
                            You have been invited to participate in collegiate event teams. Accept to confirm your seat.
                          </p>
                        </div>
                      </div>

                      <div className="invitation-grid">
                        {myInvitations.map((inv) => (
                          <div key={inv.id || inv.teamId} className="invitation-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.35rem' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                🏛 {inv.event?.community?.name || inv.team?.event?.community?.name || 'Collegiate Society'}
                              </span>
                              <span className="team-status-pill forming">INVITATION</span>
                            </div>
                            <h4 style={{ fontSize: '1rem', fontWeight: 700, margin: '0.2rem 0', color: '#1e293b' }}>
                              Team: {inv.team?.name || 'Competition Team'}
                            </h4>
                            <div style={{ fontSize: '0.825rem', color: '#475569', marginBottom: '0.5rem' }}>
                              <strong>Event:</strong> {inv.team?.event?.title || inv.event?.title}
                            </div>
                            <div style={{ fontSize: '0.775rem', color: '#64748b', marginBottom: '0.75rem', background: '#f8fafc', padding: '0.35rem 0.5rem', borderRadius: '4px' }}>
                              👤 <strong>Leader:</strong> {inv.team?.leader?.name || inv.team?.leader?.email || 'Student Leader'}
                              {inv.team?.members && (
                                <span style={{ marginLeft: '0.5rem' }}>
                                  • {inv.team.members.filter((m) => m.status === 'ACCEPTED').length} / {inv.team?.event?.maxTeamSize || '?'} confirmed
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <button
                                type="button"
                                className="btn btn-success btn-sm"
                                style={{ flex: 1 }}
                                disabled={teamActionLoading}
                                onClick={() => handleAcceptInvitation(inv.teamId)}
                              >
                                {teamActionLoading ? 'Processing...' : '✓ Accept'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ flex: 1 }}
                                disabled={teamActionLoading}
                                onClick={() => handleDeclineInvitation(inv.teamId)}
                              >
                                {teamActionLoading ? 'Processing...' : '✕ Decline'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Section 2: Active Teams */}
                  {myTeams.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>👥</div>
                      <div style={{ fontWeight: 600, fontSize: '1.1rem' }}>No Active Teams Yet</div>
                      <div style={{ fontSize: '0.85rem', marginTop: '0.35rem', maxWidth: '450px', margin: '0.35rem auto 1rem' }}>
                        Browse live events to form a new team with classmates, or enter an invite code from your team leader.
                      </div>
                      <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setStudentTab('DISCOVER')}>
                          Browse Team Events →
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setTeamModal({ mode: 'JOIN' });
                            setTeamFormData({ name: '', emails: '', joinCode: '' });
                          }}
                        >
                          🔑 Enter Join Code
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem', color: 'var(--color-primary)' }}>
                        Registered & Active Teams ({myTeams.length})
                      </h3>
                      <div className="team-grid">
                        {myTeams.map((team) => {
                          const acceptedMembers = team.members ? team.members.filter((m) => m.status === 'ACCEPTED') : [];
                          const minSize = team.event?.minTeamSize || team.minTeamSize || 2;
                          const maxSize = team.event?.maxTeamSize || team.maxTeamSize || minSize;
                          const isLeader = team.leaderId === user?.id || team.members?.some((m) => m.userId === user?.id && m.role === 'LEADER');
                          const canAddMembers = acceptedMembers.length < maxSize && team.status !== 'CANCELLED';

                          return (
                            <div key={team.id} className="team-card">
                              <div>
                                <div className="team-card-header">
                                  <div>
                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                      🏛 {team.event?.community?.name || 'Collegiate Society'}
                                    </span>
                                    <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0.2rem 0' }}>
                                      {team.name}
                                    </h3>
                                    <div style={{ fontSize: '0.825rem', color: 'var(--color-text-muted)' }}>
                                      🎯 {team.event?.title}
                                    </div>
                                  </div>
                                  <span className={`team-status-pill ${team.status.toLowerCase()}`}>
                                    {team.status === 'CONFIRMED' ? '✓ CONFIRMED' : team.status === 'FORMING' ? '⏳ FORMING' : team.status}
                                  </span>
                                </div>

                                {/* Exception Banner */}
                                {team.incompleteExceptionGranted && (
                                  <div style={{ background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e', padding: '0.4rem 0.6rem', borderRadius: '6px', fontSize: '0.78rem', marginBottom: '0.75rem' }}>
                                    ⭐ <strong>Special Approval:</strong> Society Head granted an incomplete-team exception.
                                    {team.incompleteExceptionNotes && <span> Note: "{team.incompleteExceptionNotes}"</span>}
                                  </div>
                                )}

                                {/* Team Size & Capacity Progress */}
                                <div style={{ background: '#f8fafc', padding: '0.6rem 0.75rem', borderRadius: '6px', marginBottom: '0.75rem', border: '1px solid var(--color-border)' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                                    <span style={{ fontWeight: 600, color: '#334155' }}>
                                      Members: {acceptedMembers.length} / {maxSize}
                                    </span>
                                    <span style={{ color: '#64748b' }}>
                                      (Required: {minSize}–{maxSize})
                                    </span>
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: team.status === 'CONFIRMED' ? 'var(--color-success)' : '#d97706', fontWeight: 500 }}>
                                    {team.status === 'CONFIRMED'
                                      ? '🟢 Confirmed: Team meets requirements and is ready for check-in.'
                                      : `🟡 Forming: Need ${Math.max(0, minSize - acceptedMembers.length)} more accepted member(s) to reach minimum size.`}
                                  </div>
                                </div>

                                {/* Fix A: Join Code - ONLY rendered when team.code is returned by backend */}
                                {team.code ? (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#eff6ff', border: '1px dashed #93c5fd', padding: '0.45rem 0.65rem', borderRadius: '6px', marginBottom: '0.75rem' }}>
                                    <span style={{ fontSize: '0.75rem', color: '#1e40af', fontWeight: 600 }}>Share Join Code:</span>
                                    <span className="join-code-badge" title="Share this code with teammates">{team.code}</span>
                                  </div>
                                ) : null}

                                {/* Members List */}
                                <div style={{ marginBottom: '0.75rem' }}>
                                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                                    Team Members ({team.members?.length || 0})
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', maxHeight: '180px', overflowY: 'auto' }}>
                                    {team.members?.map((m) => (
                                      <div key={m.id || m.userId} className="team-member-item">
                                        <div>
                                          <span style={{ fontWeight: 600 }}>{m.user?.name || m.user?.email || 'Student'}</span>
                                          {m.role === 'LEADER' && <span style={{ marginLeft: '0.35rem', fontSize: '0.7rem', color: '#4f46e5', fontWeight: 700 }}>👑 Leader</span>}
                                          {m.userId === user?.id && <span style={{ marginLeft: '0.35rem', fontSize: '0.7rem', color: '#059669' }}>(You)</span>}
                                        </div>
                                        <div>
                                          {m.status === 'ACCEPTED' && <span style={{ color: '#16a34a', fontWeight: 600, fontSize: '0.75rem' }}>✓ Accepted</span>}
                                          {m.status === 'INVITED' && <span style={{ color: '#d97706', fontWeight: 600, fontSize: '0.75rem' }}>⏳ Invited</span>}
                                          {m.status === 'DECLINED' && <span style={{ color: '#dc2626', fontWeight: 600, fontSize: '0.75rem' }}>✕ Declined</span>}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>

                              {/* Card Action Controls */}
                              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.5rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                {isLeader && canAddMembers && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                      setTeamModal({ mode: 'INVITE', team });
                                      setTeamFormData({ name: '', emails: '', joinCode: '' });
                                    }}
                                  >
                                    + Invite More
                                  </button>
                                )}

                                {isLeader && team.status === 'FORMING' && (
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    style={{ flex: 1 }}
                                    disabled={teamActionLoading}
                                    onClick={() => handleDisbandTeam(team.id)}
                                  >
                                    Disband Team
                                  </button>
                                )}

                                {!isLeader && team.status === 'FORMING' && (
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    style={{ flex: 1 }}
                                    disabled={teamActionLoading}
                                    onClick={() => handleWithdrawFromTeam(team.id)}
                                  >
                                    Withdraw
                                  </button>
                                )}

                                {team.status === 'CONFIRMED' && (
                                  <span style={{ fontSize: '0.78rem', color: 'var(--color-success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem', width: '100%', justifyContent: 'center' }}>
                                    ✓ Team Confirmed for Event Roster
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: MY CERTIFICATES */}
            {studentTab === 'MY_CERTIFICATES' && (
              <div>
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">My Verified Digital Certificates</h2>
                      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                        Permanent credentials awarded for verified attendance in collegiate society events.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={certificatesLoading}
                        onClick={loadStudentCertificates}
                      >
                        {certificatesLoading ? 'Refreshing...' : '🔄 Refresh'}
                      </button>
                      <span className="badge" style={{ background: '#dbeafe', color: '#1e40af', padding: '0.25rem 0.75rem', borderRadius: '9999px', fontWeight: 600 }}>
                        {myCertificates.length} Issued
                      </span>
                    </div>
                  </div>

                  {myCertificates.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📜</div>
                      <div style={{ fontWeight: 600, fontSize: '1.1rem' }}>No Certificates Earned Yet</div>
                      <div style={{ fontSize: '0.85rem', marginTop: '0.35rem', maxWidth: '450px', margin: '0.35rem auto 1rem' }}>
                        Certificates are automatically generated and awarded after you attend and check in to certificate-enabled events.
                      </div>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setStudentTab('DISCOVER')}>
                        Discover Eligible Events →
                      </button>
                    </div>
                  ) : (
                    <div className="event-grid">
                      {myCertificates.map((cert) => (
                        <div key={cert.id} className="event-card" style={{ border: '1.5px solid #93c5fd', background: 'linear-gradient(to bottom, #ffffff, #f8fafc)' }}>
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                🏛 {cert.event?.community?.name || 'Collegiate Society'}
                              </span>
                              <span className="status-pill published">
                                ✓ {cert.status || 'ISSUED'}
                              </span>
                            </div>

                            <h3 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '0.35rem', color: '#0f172a' }}>
                              {cert.event?.title}
                            </h3>
                            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
                              {cert.event?.description}
                            </p>

                            <div className="meta-row">
                              <span className="meta-item">📍 {cert.event?.venue}</span>
                              <span className="meta-item">
                                📅 Event: {new Date(cert.event?.startTime).toLocaleDateString([], { dateStyle: 'medium' })}
                              </span>
                              <span className="meta-item">
                                🕒 Awarded: {new Date(cert.issuedAt).toLocaleDateString([], { dateStyle: 'medium' })}
                              </span>
                            </div>

                            <div style={{ marginTop: '0.75rem', background: '#f1f5f9', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.8rem', fontFamily: 'monospace', color: '#1e3a8a', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span>🆔 <strong>{cert.certificateNumber}</strong></span>
                              <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Verified Credential</span>
                            </div>
                          </div>

                          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ flex: 1 }}
                              onClick={() => handleDownloadCertificate(cert.id, cert.certificateNumber, 'inline')}
                            >
                              👁️ View PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ flex: 1 }}
                              onClick={() => handleDownloadCertificate(cert.id, cert.certificateNumber, 'attachment')}
                            >
                              📥 Download PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}



        {/* ------------------------------------------------------------- */}
        {/* MODAL 1: EVENT DETAIL VIEW                                    */}
        {/* ------------------------------------------------------------- */}
        {selectedEventForDetail && (
          <div className="modal-backdrop" onClick={() => setSelectedEventForDetail(null)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    {selectedEventForDetail.category} • {selectedEventForDetail.community?.name}
                  </span>
                  <h3 style={{ fontSize: '1.35rem', fontWeight: 700, margin: '0.2rem 0' }}>
                    {selectedEventForDetail.title}
                  </h3>
                </div>
                <button
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => setSelectedEventForDetail(null)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body">
                <div style={{ marginBottom: '1.25rem' }}>
                  <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                    About This Event
                  </h4>
                  <p style={{ fontSize: '0.95rem', lineHeight: 1.6 }}>{selectedEventForDetail.description}</p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: '#f8fafc', padding: '1rem', borderRadius: '8px', marginBottom: '1.25rem' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>📍 VENUE</div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{selectedEventForDetail.venue}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>📅 DATE & TIME</div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
                      {new Date(selectedEventForDetail.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      to {new Date(selectedEventForDetail.endTime).toLocaleString([], { timeStyle: 'short' })}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>⏳ REGISTRATION DEADLINE</div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
                      {new Date(selectedEventForDetail.registrationDeadline).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>👥 CAPACITY & SEATS</div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
                      {selectedEventForDetail.availableSeats ?? selectedEventForDetail.capacity} seats remaining
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      Total Capacity: {selectedEventForDetail.capacity}
                    </div>
                  </div>
                </div>

                {selectedEventForDetail.eligibility && (
                  <div style={{ marginBottom: '1rem', fontSize: '0.9rem' }}>
                    <strong>Eligibility:</strong> {selectedEventForDetail.eligibility}
                  </div>
                )}

                {selectedEventForDetail.isCertificateEnabled && (
                  <div style={{ padding: '0.75rem', background: '#ecfdf5', borderRadius: '6px', color: '#059669', fontSize: '0.85rem', fontWeight: 600 }}>
                    📜 Official Certificate of Attendance provided upon verification.
                  </div>
                )}

                {/* Personal Attendance Status for Registered Student */}
                {(() => {
                  const reg = myRegistrations.find((r) => r.eventId === selectedEventForDetail.id && r.status === 'REGISTERED');
                  if (!reg) return null;
                  return (
                    <div style={{ marginTop: '1rem', padding: '0.75rem', background: '#f8fafc', borderRadius: '6px', border: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-text-main)' }}>Your Attendance Status:</span>
                      {reg.attendanceStatus === 'PRESENT' ? (
                        <span style={{ color: 'var(--color-success)', fontWeight: 600, fontSize: '0.85rem' }}>🟢 PRESENT (Verified)</span>
                      ) : reg.attendanceStatus === 'ABSENT' ? (
                        <span style={{ color: '#dc2626', fontWeight: 600, fontSize: '0.85rem' }}>🔴 ABSENT</span>
                      ) : (
                        <span style={{ color: '#64748b', fontSize: '0.85rem' }}>⏳ Not Marked (Check-in at venue)</span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="modal-footer">
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedEventForDetail(null)}>
                  Close
                </button>
                {!(selectedEventForDetail?.status === 'COMPLETED' || (selectedEventForDetail?.endTime && new Date() >= new Date(selectedEventForDetail.endTime))) ? (
                  <a
                    href={getGoogleCalendarUrl(selectedEventForDetail)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', textDecoration: 'none' }}
                    title="Add event to your Google Calendar"
                    onClick={(e) => { if (e.currentTarget.getAttribute('href') === '#') e.preventDefault(); }}
                  >
                    📅 Add to Google Calendar
                  </a>
                ) : null}

                {myRegistrations.some((r) => r.eventId === selectedEventForDetail.id && r.status === 'REGISTERED') ? (
                  (() => {
                    const reg = myRegistrations.find((r) => r.eventId === selectedEventForDetail.id && r.status === 'REGISTERED');
                    if (reg?.teamId) {
                      return (
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <span style={{ color: 'var(--color-success)', fontWeight: 600, fontSize: '0.85rem' }}>
                            ✓ Registered via Team
                          </span>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setSelectedEventForDetail(null);
                              setStudentTab('MY_TEAMS');
                              loadStudentTeamsAndInvitations();
                            }}
                          >
                            👥 Manage in My Teams
                          </button>
                        </div>
                      );
                    }

                    const isStarted = selectedEventForDetail.startTime && new Date() >= new Date(selectedEventForDetail.startTime);
                    const isCompleted = selectedEventForDetail.status === 'COMPLETED' || (selectedEventForDetail.endTime && new Date() >= new Date(selectedEventForDetail.endTime));
                    const isCancelDisabled = isStarted || isCompleted;
                    const isThisCancelling = cancelLoadingEventId === selectedEventForDetail.id;

                    return (
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <span style={{ color: 'var(--color-success)', fontWeight: 600, fontSize: '0.85rem' }}>
                          ✓ You are registered
                        </span>
                        {isCancelDisabled ? (
                          <span
                            style={{
                              fontSize: '0.775rem',
                              color: '#64748b',
                              background: '#f1f5f9',
                              padding: '0.35rem 0.6rem',
                              borderRadius: '6px',
                              border: '1px solid #e2e8f0',
                              fontWeight: 500
                            }}
                            title="Registrations cannot be cancelled after the event has started or concluded."
                          >
                            Cancellation Closed (Event Started)
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={isThisCancelling || Boolean(cancelLoadingEventId)}
                            onClick={() => handleCancelRegistration(selectedEventForDetail.id)}
                          >
                            {isThisCancelling ? 'Cancelling...' : 'Cancel Registration'}
                          </button>
                        )}
                      </div>
                    );
                  })()
                ) : new Date() > new Date(selectedEventForDetail.registrationDeadline) ? (
                  <button className="btn btn-secondary btn-sm" disabled>
                    Registration Closed
                  </button>
                ) : (selectedEventForDetail.availableSeats !== undefined && selectedEventForDetail.availableSeats <= 0) ? (
                  <button className="btn btn-secondary btn-sm" disabled>
                    Event Full
                  </button>
                ) : myTeams.some((t) => t.eventId === selectedEventForDetail.id && t.status !== 'CANCELLED') ? (
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <span style={{ color: '#d97706', fontWeight: 600, fontSize: '0.85rem' }}>
                      👥 You belong to a team for this event ({myTeams.find((t) => t.eventId === selectedEventForDetail.id && t.status !== 'CANCELLED')?.status})
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSelectedEventForDetail(null);
                        setStudentTab('MY_TEAMS');
                        loadStudentTeamsAndInvitations();
                      }}
                    >
                      Manage in My Teams
                    </button>
                  </div>
                ) : selectedEventForDetail.participationType === 'TEAM' ? (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        const targetEvt = selectedEventForDetail;
                        setSelectedEventForDetail(null);
                        setTeamModal({ mode: 'CREATE', event: targetEvt });
                        setTeamFormData({ name: '', emails: '', joinCode: '' });
                      }}
                    >
                      👥 Create Team
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const targetEvt = selectedEventForDetail;
                        setSelectedEventForDetail(null);
                        setTeamModal({ mode: 'JOIN', event: targetEvt });
                        setTeamFormData({ name: '', emails: '', joinCode: '' });
                      }}
                    >
                      🔑 Join Code
                    </button>
                  </div>
                ) : selectedEventForDetail.participationType === 'BOTH' ? (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={registerLoading}
                      onClick={() => handleRegister(selectedEventForDetail.id)}
                    >
                      {registerLoading ? 'Processing...' : 'Register Solo'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const targetEvt = selectedEventForDetail;
                        setSelectedEventForDetail(null);
                        setTeamModal({ mode: 'CREATE', event: targetEvt });
                        setTeamFormData({ name: '', emails: '', joinCode: '' });
                      }}
                    >
                      👥 Create Team
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const targetEvt = selectedEventForDetail;
                        setSelectedEventForDetail(null);
                        setTeamModal({ mode: 'JOIN', event: targetEvt });
                        setTeamFormData({ name: '', emails: '', joinCode: '' });
                      }}
                    >
                      🔑 Join Code
                    </button>
                  </div>
                ) : (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={registerLoading}
                    onClick={() => handleRegister(selectedEventForDetail.id)}
                  >
                    {registerLoading ? 'Processing...' : 'Register for Event'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 2: EVENT ATTENDEE ROSTER & CHECK-IN                     */}
        {/* ------------------------------------------------------------- */}
        {rosterModalData && (
          <div className="modal-backdrop" onClick={() => setRosterModalData(null)}>
            <div className="modal-content" style={{ maxWidth: '850px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    👥 Official Attendee Roster & Venue Check-In
                  </span>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                    {rosterModalData.eventTitle}
                  </h3>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  {(user.role === 'ADMIN' || user.role === 'COMMUNITY_HEAD') && (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={generatingCertEventId === rosterModalData.eventId}
                      onClick={() => handleGenerateCertificates(rosterModalData.eventId)}
                      title="Issue participation certificates for all verified attendees"
                    >
                      {generatingCertEventId === rosterModalData.eventId ? 'Generating...' : '📜 Issue Certificates'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={rosterLoading}
                    onClick={() => handleViewRoster(rosterModalData.eventId)}
                    title="Reload latest check-in data from server"
                  >
                    {rosterLoading ? 'Refreshing...' : '🔄 Refresh Roster'}
                  </button>
                  <button
                    style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                    onClick={() => setRosterModalData(null)}
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="modal-body">
                {/* Roster & Attendance Stats */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.75rem', background: '#f8fafc', padding: '1rem', borderRadius: '8px', marginBottom: '1.25rem' }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                      {rosterModalData.capacity}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Total Capacity</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#2563eb' }}>
                      {rosterModalData.activeCount}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Confirmed Registrations</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-success)' }}>
                      {rosterModalData.registrations.filter((r) => r.attendanceStatus === 'PRESENT').length}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Verified Present</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#d97706' }}>
                      {rosterModalData.availableSeats}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Seats Remaining</div>
                  </div>
                </div>

                {/* Attendees Check-In Table */}
                {rosterModalData.registrations.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>
                    No students have registered for this event yet.
                  </div>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Student Name</th>
                          <th>Email</th>
                          <th>Team / Mode</th>
                          <th>Registered At</th>
                          <th>Registration</th>
                          <th>Attendance</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rosterModalData.registrations.map((reg, idx) => (
                          <tr key={reg.id}>
                            <td style={{ color: 'var(--color-text-muted)' }}>{idx + 1}</td>
                            <td style={{ fontWeight: 600 }}>{reg.user?.name || 'Student'}</td>
                            <td style={{ color: 'var(--color-text-muted)' }}>{reg.user?.email}</td>
                            <td>
                              {reg.team ? (
                                <div>
                                  <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>👥 {reg.team.name}</span>
                                  <div>
                                    <span className={`team-status-pill ${reg.team.status?.toLowerCase() || 'forming'}`} style={{ fontSize: '0.65rem', padding: '0.1rem 0.45rem' }}>
                                      {reg.team.status || 'FORMING'}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <span style={{ color: '#64748b', fontSize: '0.8rem' }}>👤 Solo</span>
                              )}
                            </td>
                            <td style={{ color: 'var(--color-text-muted)' }}>
                              {new Date(reg.registeredAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </td>
                            <td>
                              <span className={`status-pill ${reg.status.toLowerCase()}`}>
                                {reg.status}
                              </span>
                            </td>
                            <td>
                              {reg.attendanceStatus === 'PRESENT' ? (
                                <span className="status-pill published">✓ PRESENT</span>
                              ) : reg.attendanceStatus === 'ABSENT' ? (
                                <span className="status-pill cancelled">ABSENT</span>
                              ) : (
                                <span style={{ color: '#64748b', fontSize: '0.8rem', fontWeight: 500 }}>⚪ Not Marked</span>
                              )}
                            </td>
                            <td>
                              {reg.status === 'CANCELLED' ? (
                                <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>Registration Cancelled</span>
                              ) : reg.attendanceStatus === 'PRESENT' ? (
                                <span style={{ color: 'var(--color-success)', fontWeight: 600, fontSize: '0.8rem' }}>✓ Verified</span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  disabled={markingStudentId === reg.user?.id}
                                  onClick={() => handleMarkAttendance(rosterModalData.eventId, reg.user?.id)}
                                >
                                  {markingStudentId === reg.user?.id ? 'Marking...' : 'Mark Present'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button className="btn btn-secondary btn-sm" onClick={() => setRosterModalData(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 3: CERTIFICATE GENERATION SUMMARY                       */}
        {/* ------------------------------------------------------------- */}
        {certGenSummary && (
          <div className="modal-backdrop" onClick={() => setCertGenSummary(null)}>
            <div className="modal-content" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    📜 Official Certificate Issuance Summary
                  </span>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                    {certGenSummary.eventTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => setCertGenSummary(null)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem', marginBottom: '1.25rem' }}>
                  <div style={{ background: '#ecfdf5', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid #a7f3d0' }}>
                    <div style={{ fontSize: '1.85rem', fontWeight: 700, color: '#059669' }}>
                      {certGenSummary.newlyGenerated}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#065f46' }}>
                      Newly Generated Certificates
                    </div>
                  </div>
                  <div style={{ background: '#eff6ff', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid #bfdbfe' }}>
                    <div style={{ fontSize: '1.85rem', fontWeight: 700, color: '#1d4ed8' }}>
                      {certGenSummary.alreadyExisted}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e40af' }}>
                      Already Issued (Idempotent)
                    </div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '1.85rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {certGenSummary.totalEligible}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      Total Eligible (Registered + Present)
                    </div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '1.85rem', fontWeight: 700, color: '#64748b' }}>
                      {certGenSummary.skipped}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      Not Eligible (Absent / Cancelled)
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: '0.85rem', color: '#475569', background: '#f1f5f9', padding: '0.75rem', borderRadius: '6px', lineHeight: 1.5 }}>
                  💡 <strong>Idempotency Note:</strong> Generated certificates are permanently preserved in the student digital repository with unique certificate numbers and PDF documents. Repeated executions safely prevent duplicate records.
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setCertGenSummary(null)}>
                  Close Summary
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 4: STUDENT EVENT FEEDBACK SUBMISSION                     */}
        {/* ------------------------------------------------------------- */}
        {feedbackModalData && (
          <div className="modal-backdrop" onClick={() => !feedbackSubmitting && setFeedbackModalData(null)}>
            <div className="modal-content" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
              <form onSubmit={handleSubmitFeedback}>
                <div className="modal-header">
                  <div>
                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                      ⭐ Event Experience Feedback
                    </span>
                    <h3 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                      {feedbackModalData.eventTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                    onClick={() => !feedbackSubmitting && setFeedbackModalData(null)}
                  >
                    ✕
                  </button>
                </div>

                <div className="modal-body">
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '1.25rem' }}>
                    Your evaluation helps collegiate societies maintain quality standards and improve future events. Rate each dimension on a 1–5 scale.
                  </p>

                  {/* Rating Dimension Helper */}
                  {[
                    { key: 'overallRating', label: 'Overall Experience *', desc: 'General satisfaction with the event' },
                    { key: 'organizationRating', label: 'Organization & Logistics', desc: 'Schedule adherence, coordination, and announcements' },
                    { key: 'venueRating', label: 'Venue & Facilities', desc: 'Comfort, seating, audiovisuals, and accessibility' },
                    { key: 'contentQualityRating', label: 'Content Quality & Delivery', desc: 'Relevance, speaker effectiveness, and technical depth' },
                    { key: 'managementRating', label: 'Management & Hospitality', desc: 'Team responsiveness, support, and engagement' }
                  ].map(({ key, label, desc }) => (
                    <div key={key} style={{ marginBottom: '1.1rem', background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                        <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{label}</span>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                          {feedbackModalData[key]} / 5 ⭐
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '0.5rem' }}>
                        {desc}
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        {[1, 2, 3, 4, 5].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setFeedbackModalData({ ...feedbackModalData, [key]: num })}
                            style={{
                              flex: 1,
                              padding: '0.4rem 0',
                              border: num <= feedbackModalData[key] ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                              background: num <= feedbackModalData[key] ? 'var(--color-primary-soft)' : '#ffffff',
                              color: num <= feedbackModalData[key] ? 'var(--color-primary)' : 'var(--color-text-muted)',
                              borderRadius: '6px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontSize: '0.85rem'
                            }}
                          >
                            {num} ★
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  {/* Optional Comments */}
                  <div className="form-group" style={{ marginTop: '1rem', marginBottom: 0 }}>
                    <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Comments & Suggestions (Optional)</span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                        {feedbackModalData.comments ? feedbackModalData.comments.length : 0} / 2000
                      </span>
                    </label>
                    <textarea
                      className="form-input"
                      rows={3}
                      maxLength={2000}
                      placeholder="Share your highlights, takeaways, or recommendations for the society organizing team..."
                      value={feedbackModalData.comments}
                      onChange={(e) => setFeedbackModalData({ ...feedbackModalData, comments: e.target.value })}
                      style={{ resize: 'vertical' }}
                    />
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={feedbackSubmitting}
                    onClick={() => setFeedbackModalData(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={feedbackSubmitting}
                  >
                    {feedbackSubmitting ? 'Submitting Feedback...' : 'Submit Feedback'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 5: STUDENT PERSONAL FEEDBACK DETAILS VIEW               */}
        {/* ------------------------------------------------------------- */}
        {feedbackViewModalData && (
          <div className="modal-backdrop" onClick={() => setFeedbackViewModalData(null)}>
            <div className="modal-content" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-purple)', textTransform: 'uppercase' }}>
                    ✓ My Submitted Evaluation
                  </span>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>
                    {feedbackViewModalData.eventTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => setFeedbackViewModalData(null)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div style={{ background: '#f5f3ff', padding: '0.75rem', borderRadius: '8px', border: '1px solid #ddd6fe', textAlign: 'center' }}>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#7c3aed' }}>
                      {feedbackViewModalData.feedback.overallRating} / 5 ⭐
                    </div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#6d28d9' }}>Overall Experience</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)', textAlign: 'center' }}>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackViewModalData.feedback.organizationRating || '—'} / 5
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Organization</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)', textAlign: 'center' }}>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackViewModalData.feedback.venueRating || '—'} / 5
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Venue & Facilities</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)', textAlign: 'center' }}>
                    <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackViewModalData.feedback.contentQualityRating || '—'} / 5
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Content Quality</div>
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)', marginBottom: '1rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                    {feedbackViewModalData.feedback.managementRating || '—'} / 5
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Management & Hospitality</div>
                </div>

                {feedbackViewModalData.feedback.comments ? (
                  <div style={{ background: '#ffffff', padding: '0.85rem', borderRadius: '8px', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '0.25rem', textTransform: 'uppercase' }}>
                      My Written Comments
                    </div>
                    <p style={{ fontSize: '0.875rem', fontStyle: 'italic', color: 'var(--color-text-main)', margin: 0 }}>
                      "{feedbackViewModalData.feedback.comments}"
                    </p>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', textAlign: 'center', padding: '0.5rem 0' }}>
                    No additional written comments provided.
                  </div>
                )}

                <div style={{ fontSize: '0.75rem', color: '#94a3b8', textAlign: 'right', marginTop: '0.75rem' }}>
                  Submitted on {new Date(feedbackViewModalData.feedback.submittedAt).toLocaleDateString()}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFeedbackViewModalData(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 6: AGGREGATE FEEDBACK SUMMARY (ADMIN & COMMUNITY HEAD)   */}
        {/* ------------------------------------------------------------- */}
        {feedbackSummaryModalData && (
          <div className="modal-backdrop" onClick={() => setFeedbackSummaryModalData(null)}>
            <div className="modal-content" style={{ maxWidth: '700px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    📊 Event Feedback Analytics & Aggregates
                  </span>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                    {feedbackSummaryModalData.eventTitle}
                  </h3>
                  {feedbackSummaryModalData.community?.name && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      🏛 {feedbackSummaryModalData.community.name}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => setFeedbackSummaryModalData(null)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body">
                {/* Stats Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div style={{ background: '#eff6ff', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid #bfdbfe' }}>
                    <div style={{ fontSize: '2rem', fontWeight: 700, color: '#1d4ed8' }}>
                      {feedbackSummaryModalData.responseCount}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e40af' }}>
                      Responses Received
                    </div>
                  </div>
                  <div style={{ background: '#f5f3ff', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid #ddd6fe' }}>
                    <div style={{ fontSize: '2rem', fontWeight: 700, color: '#7c3aed' }}>
                      {feedbackSummaryModalData.averageOverallRating > 0 ? `${feedbackSummaryModalData.averageOverallRating} ★` : '—'}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6d28d9' }}>
                      Average Overall
                    </div>
                  </div>
                  <div style={{ background: '#ecfdf5', padding: '1rem', borderRadius: '8px', textAlign: 'center', border: '1px solid #a7f3d0' }}>
                    <div style={{ fontSize: '2rem', fontWeight: 700, color: '#059669' }}>
                      {feedbackSummaryModalData.averageContentQualityRating > 0 ? `${feedbackSummaryModalData.averageContentQualityRating} ★` : '—'}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#065f46' }}>
                      Content Quality
                    </div>
                  </div>
                </div>

                {/* Sub-Dimensions Breakdown */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', textAlign: 'center', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackSummaryModalData.averageOrganizationRating > 0 ? `${feedbackSummaryModalData.averageOrganizationRating} / 5` : '—'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Organization</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', textAlign: 'center', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackSummaryModalData.averageVenueRating > 0 ? `${feedbackSummaryModalData.averageVenueRating} / 5` : '—'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Venue & Facilities</div>
                  </div>
                  <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', textAlign: 'center', border: '1px solid var(--color-border)' }}>
                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {feedbackSummaryModalData.averageManagementRating > 0 ? `${feedbackSummaryModalData.averageManagementRating} / 5` : '—'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Management</div>
                  </div>
                </div>

                {/* Qualitative Attendee Comments */}
                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}>
                  <h4 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '0.75rem' }}>
                    💬 Attendee Feedback Comments ({feedbackSummaryModalData.comments?.length || 0})
                  </h4>

                  {(!feedbackSummaryModalData.comments || feedbackSummaryModalData.comments.length === 0) ? (
                    <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--color-text-muted)', fontSize: '0.85rem', background: '#f8fafc', borderRadius: '8px' }}>
                      No written comments provided for this event yet.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '250px', overflowY: 'auto' }}>
                      {feedbackSummaryModalData.comments.map((c) => (
                        <div key={c.id} style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--color-border)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#7c3aed' }}>
                              ⭐ Rating: {c.overallRating} / 5
                            </span>
                            <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                              {new Date(c.submittedAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-main)', margin: 0, lineHeight: 1.4 }}>
                            "{c.comments}"
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFeedbackSummaryModalData(null)}>
                  Close Summary
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 7: TEAM ACTIONS (CREATE, JOIN, INVITE)                  */}
        {/* ------------------------------------------------------------- */}
        {teamModal && (
          <div className="modal-backdrop" onClick={() => !teamActionLoading && setTeamModal(null)}>
            <div className="modal-content" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    👥 Collegiate Team Registration
                  </span>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0.2rem 0' }}>
                    {teamModal.mode === 'CREATE' && `Create Team for "${teamModal.event?.title}"`}
                    {teamModal.mode === 'JOIN' && 'Join Team using Join Code'}
                    {teamModal.mode === 'INVITE' && `Invite Teammates to "${teamModal.team?.name}"`}
                  </h3>
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => !teamActionLoading && setTeamModal(null)}
                >
                  ✕
                </button>
              </div>

              {teamModal.mode === 'CREATE' && (
                <form onSubmit={handleCreateTeamSubmit}>
                  <div className="modal-body">
                    <div style={{ fontSize: '0.85rem', color: '#475569', background: '#f8fafc', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem', border: '1px solid var(--color-border)' }}>
                      ℹ️ This event requires <strong>{teamModal.event?.minTeamSize} to {teamModal.event?.maxTeamSize} members</strong>. You will automatically become the Team Leader. An exclusive 6-character Join Code will be generated for your team.
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="teamNameInput">Team Name *</label>
                      <input
                        id="teamNameInput"
                        className="form-input"
                        placeholder="e.g. Code Ninjas, Byte Busters"
                        required
                        value={teamFormData.name}
                        onChange={(e) => setTeamFormData({ ...teamFormData, name: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="teamEmailsInput">Invite Teammates by Email (Optional)</label>
                      <textarea
                        id="teamEmailsInput"
                        rows="3"
                        className="form-textarea"
                        placeholder="Enter registered student college emails (separated by commas or lines)&#10;e.g. rahul@college.edu, priya@college.edu"
                        value={teamFormData.emails}
                        onChange={(e) => setTeamFormData({ ...teamFormData, emails: e.target.value })}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                        Invited students will receive an invitation on their student portal. You can also share the join code later.
                      </span>
                    </div>
                  </div>

                  <div className="modal-footer">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={teamActionLoading} onClick={() => setTeamModal(null)}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={teamActionLoading}>
                      {teamActionLoading ? 'Creating Team...' : 'Create Team & Register'}
                    </button>
                  </div>
                </form>
              )}

              {teamModal.mode === 'JOIN' && (
                <form onSubmit={handleJoinByCodeSubmit}>
                  <div className="modal-body">
                    <div style={{ fontSize: '0.85rem', color: '#475569', background: '#f8fafc', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem', border: '1px solid var(--color-border)' }}>
                      🔑 Enter the 6-character join code provided by your team leader to immediately join their team roster.
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="joinCodeInput">6-Character Team Join Code *</label>
                      <input
                        id="joinCodeInput"
                        className="form-input"
                        placeholder="e.g. K9X2P4"
                        required
                        maxLength={6}
                        style={{ textTransform: 'uppercase', letterSpacing: '0.15em', fontWeight: 700, fontSize: '1.1rem', textAlign: 'center' }}
                        value={teamFormData.joinCode}
                        onChange={(e) => setTeamFormData({ ...teamFormData, joinCode: e.target.value.toUpperCase() })}
                      />
                    </div>
                  </div>

                  <div className="modal-footer">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={teamActionLoading} onClick={() => setTeamModal(null)}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={teamActionLoading}>
                      {teamActionLoading ? 'Joining Team...' : 'Join Team'}
                    </button>
                  </div>
                </form>
              )}

              {teamModal.mode === 'INVITE' && (
                <form onSubmit={handleInviteTeammatesSubmit}>
                  <div className="modal-body">
                    <div style={{ fontSize: '0.85rem', color: '#475569', background: '#f8fafc', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem', border: '1px solid var(--color-border)' }}>
                      ✉️ Enter registered student college emails. Each student will receive an invitation on their portal.
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="inviteEmailsInput">Student College Emails *</label>
                      <textarea
                        id="inviteEmailsInput"
                        rows="3"
                        className="form-textarea"
                        placeholder="e.g. aman@college.edu, simran@college.edu"
                        required
                        value={teamFormData.emails}
                        onChange={(e) => setTeamFormData({ ...teamFormData, emails: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="modal-footer">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={teamActionLoading} onClick={() => setTeamModal(null)}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={teamActionLoading}>
                      {teamActionLoading ? 'Sending Invites...' : 'Send Invitations'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* MODAL 8: EVENT TEAMS OVERSIGHT & EXCEPTION (ADMIN & HEAD)      */}
        {/* ------------------------------------------------------------- */}
        {eventTeamsModal && (
          <div className="modal-backdrop" onClick={() => setEventTeamsModal(null)}>
            <div className="modal-content" style={{ maxWidth: '750px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-primary)', textTransform: 'uppercase' }}>
                    🛡️ Event Team Oversight & Exceptions
                  </span>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                    {eventTeamsModal.event?.title}
                  </h3>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                    Mode: {eventTeamsModal.event?.participationType} • Team Size: {eventTeamsModal.event?.minTeamSize}–{eventTeamsModal.event?.maxTeamSize} members
                  </div>
                </div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--color-text-muted)' }}
                  onClick={() => setEventTeamsModal(null)}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body">
                {eventTeamsLoading ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-text-muted)' }}>
                    Loading event teams...
                  </div>
                ) : eventTeamsModal.teams?.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-text-muted)' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>👥</div>
                    <div style={{ fontWeight: 600 }}>No teams created for this event yet.</div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {eventTeamsModal.teams.map((t) => {
                      const acceptedCount = t.members ? t.members.filter((m) => m.status === 'ACCEPTED').length : 0;
                      const isHeadOrAdmin = user?.role === 'ADMIN' || (user?.role === 'COMMUNITY_HEAD' && eventTeamsModal.event?.communityId === myCommunity?.id);
                      const isGranting = grantingExceptionTeamId === t.id;

                      return (
                        <div key={t.id} style={{ border: '1px solid var(--color-border)', borderRadius: '8px', padding: '1rem', background: '#ffffff' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                            <div>
                              <h4 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>{t.name}</h4>
                              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                Leader: {t.leader?.name || t.leader?.email || 'N/A'} • {acceptedCount} / {eventTeamsModal.event?.maxTeamSize || '?'} confirmed
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                              {/* Fix A: Join Code only displayed if returned by server */}
                              {t.code && (
                                <span className="join-code-badge" style={{ fontSize: '0.8rem' }} title="Join code">
                                  🔑 {t.code}
                                </span>
                              )}
                              <span className={`team-status-pill ${t.status.toLowerCase()}`}>
                                {t.status}
                              </span>
                            </div>
                          </div>

                          {/* Incomplete Exception details */}
                          {t.incompleteExceptionGranted && (
                            <div style={{ background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e', padding: '0.45rem 0.65rem', borderRadius: '6px', fontSize: '0.8rem', marginBottom: '0.5rem' }}>
                              ⭐ <strong>Incomplete-Team Exception Granted:</strong> Authorized to participate with fewer than minimum required members.
                              {t.incompleteExceptionNotes && <span> Notes: "{t.incompleteExceptionNotes}"</span>}
                            </div>
                          )}

                          {/* Member roster */}
                          <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '0.5rem' }}>
                            <strong>Roster:</strong>{' '}
                            {t.members?.map((m) => `${m.user?.name || m.user?.email || 'Student'} (${m.status})`).join(', ') || 'No members'}
                          </div>

                          {/* Exception Granting Control (for FORMING teams) */}
                          {t.status === 'FORMING' && isHeadOrAdmin && !t.incompleteExceptionGranted && (
                            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '0.5rem', marginTop: '0.5rem' }}>
                              {isGranting ? (
                                <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                  <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '0.25rem' }}>
                                    Exception Reason / Notes (Optional):
                                  </label>
                                  <input
                                    type="text"
                                    className="form-input"
                                    style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}
                                    placeholder="e.g. Authorized to compete with 2 members due to late withdrawal"
                                    value={exceptionNotesInput}
                                    onChange={(e) => setExceptionNotesInput(e.target.value)}
                                  />
                                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <button
                                      type="button"
                                      className="btn btn-warning btn-sm"
                                      disabled={teamActionLoading}
                                      onClick={() => handleGrantTeamException(t.id)}
                                    >
                                      {teamActionLoading ? 'Granting...' : 'Confirm Grant Exception'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => {
                                        setGrantingExceptionTeamId(null);
                                        setExceptionNotesInput('');
                                      }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setGrantingExceptionTeamId(t.id)}
                                >
                                  ⭐ Grant Incomplete-Team Exception
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEventTeamsModal(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
