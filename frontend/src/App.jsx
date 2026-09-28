import React, { useState, useEffect } from 'react';

// API Base URL
const API_BASE = '/api/v1';

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('token') || '');
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user')) || null;
    } catch {
      return null;
    }
  });

  // Login form state
  const [loginRoleTab, setLoginRoleTab] = useState('STUDENT'); // STUDENT | COMMUNITY_HEAD | ADMIN
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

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
    isCertificateEnabled: true
  });

  // Admin state
  const [pendingEvents, setPendingEvents] = useState([]);
  const [allCommunities, setAllCommunities] = useState([]);
  const [newCommunity, setNewCommunity] = useState({ name: '', description: '' });
  const [assignHeadData, setAssignHeadData] = useState({ communityId: '', userId: '' });

  // Student state
  const [publishedEvents, setPublishedEvents] = useState([]);
  const [studentCommunities, setStudentCommunities] = useState([]);

  // Clear alert after 5 seconds
  useEffect(() => {
    if (alert) {
      const timer = setTimeout(() => setAlert(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [alert]);

  // Auth fetch helper
  const authFetch = async (endpoint, options = {}) => {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errorMsg = data?.error?.message || `Request failed with status ${res.status}`;
      throw new Error(errorMsg);
    }
    return data;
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
    setToken('');
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setAlert({ type: 'success', message: 'Logged out successfully.' });
  };

  // Login handler
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setAlert(null);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Login failed');
      }
      handleLoginSuccess(data.data.accessToken, data.data.user);
    } catch (err) {
      setAlert({ type: 'error', message: err.message });
    } finally {
      setLoginLoading(false);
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

  // Community Head Data Loader
  const loadCommunityHeadData = async () => {
    try {
      const commRes = await authFetch('/communities/my-community');
      setMyCommunity(commRes.data);

      const eventsRes = await authFetch('/events/my-community');
      setCommunityEvents(eventsRes.data);
    } catch (err) {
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
    } catch (err) {
      setAlert({ type: 'error', message: `Admin Data Error: ${err.message}` });
    }
  };

  // Student Data Loader
  const loadStudentData = async () => {
    try {
      const eventsRes = await authFetch('/events/published');
      setPublishedEvents(eventsRes.data);

      const commRes = await authFetch('/communities');
      setStudentCommunities(commRes.data);
    } catch (err) {
      setAlert({ type: 'error', message: `Student Data Error: ${err.message}` });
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

  // Community Head: Start Editing Existing Draft
  const handleStartEdit = (evt) => {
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
      isCertificateEnabled: evt.isCertificateEnabled !== undefined ? evt.isCertificateEnabled : true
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
      isCertificateEnabled: true
    });
  };

  // Community Head: Save Event (Create new or Update draft)
  const handleSaveEvent = async (e) => {
    e.preventDefault();
    setAlert(null);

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

    try {
      if (editingEventId) {
        await authFetch(`/events/${editingEventId}`, {
          method: 'PATCH',
          body: JSON.stringify(newEvent)
        });
        setAlert({ type: 'success', message: 'Event draft updated successfully!' });
      } else {
        await authFetch('/events', {
          method: 'POST',
          body: JSON.stringify(newEvent)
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
        isCertificateEnabled: true
      });
      loadCommunityHeadData();
    } catch (err) {
      setAlert({ type: 'error', message: `Event Save Failed: ${err.message}` });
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
          <span className="brand-badge">REVIEW MVP</span>
          <span className="brand-title">College Society Event Management</span>
        </div>

        {user && (
          <div className="user-nav">
            <div className="user-badge">
              <span>{user.name}</span>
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
            <span>{alert.type === 'success' ? '✓' : '⚠'}</span>
            <span>{alert.message}</span>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 1: AUTHENTICATION / LOGIN PORTAL                         */}
        {/* ------------------------------------------------------------- */}
        {!user ? (
          <div style={{ maxWidth: '480px', margin: '3rem auto' }}>
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Select Portal to Sign In</h2>
              </div>

              {/* Role-Specific Portal Tabs */}
              <div className="login-tabs">
                <button
                  type="button"
                  className={`login-tab ${loginRoleTab === 'STUDENT' ? 'active' : ''}`}
                  onClick={() => quickFillCredentials('STUDENT')}
                >
                  Student Portal
                </button>
                <button
                  type="button"
                  className={`login-tab ${loginRoleTab === 'COMMUNITY_HEAD' ? 'active' : ''}`}
                  onClick={() => quickFillCredentials('COMMUNITY_HEAD')}
                >
                  Society Head
                </button>
                <button
                  type="button"
                  className={`login-tab ${loginRoleTab === 'ADMIN' ? 'active' : ''}`}
                  onClick={() => quickFillCredentials('ADMIN')}
                >
                  Admin Portal
                </button>
              </div>

              {/* Review MVP 1-Click Fill Helper */}
              <div style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: '6px', marginBottom: '1.25rem', fontSize: '0.825rem' }}>
                <div style={{ fontWeight: 600, color: '#475569', marginBottom: '0.25rem' }}>Quick Fill Test Accounts:</div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('ADMIN')}>
                    Fill Admin
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('COMMUNITY_HEAD')}>
                    Fill Coding Head
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFillCredentials('STUDENT')}>
                    Fill Student
                  </button>
                </div>
              </div>

              <form onSubmit={handleLogin}>
                <div className="form-group">
                  <label className="form-label" htmlFor="emailInput">Institutional Email</label>
                  <input
                    id="emailInput"
                    type="email"
                    className="form-input"
                    placeholder="user@college.edu"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="passwordInput">Password</label>
                  <input
                    id="passwordInput"
                    type="password"
                    className="form-input"
                    placeholder="••••••••"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loginLoading}>
                  {loginLoading ? 'Authenticating...' : `Enter ${loginRoleTab.replace('_', ' ')} Portal`}
                </button>
              </form>
            </div>
          </div>
        ) : null}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 2: COMMUNITY HEAD DASHBOARD                              */}
        {/* ------------------------------------------------------------- */}
        {user && user.role === 'COMMUNITY_HEAD' && (
          <div>
            {/* Assigned Society Banner */}
            <div className="card" style={{ background: 'linear-gradient(135deg, #1e3a8a, #2563eb)', color: 'white' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.85 }}>
                Assigned Society Authority
              </span>
              <h1 style={{ fontSize: '1.75rem', fontWeight: 700, margin: '0.35rem 0' }}>
                {myCommunity ? myCommunity.name : 'Loading Society...'}
              </h1>
              <p style={{ opacity: 0.9, fontSize: '0.95rem' }}>
                {myCommunity ? myCommunity.description : ''}
              </p>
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
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1rem', color: 'var(--color-primary)' }}>
                    {editingEventId ? '✏️ Edit Event Draft' : '+ Create New Event Draft'}
                  </h3>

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

                        <h3 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.35rem' }}>{evt.title}</h3>
                        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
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
                          <div style={{ fontSize: '0.8rem', color: 'var(--color-success)', textAlign: 'center', fontWeight: 600, padding: '0.35rem 0' }}>
                            ✓ Published / Live on Student Portal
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

                        <h3 style={{ fontSize: '1.15rem', fontWeight: 600, marginBottom: '0.35rem' }}>{evt.title}</h3>
                        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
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
                  <div key={c.id} style={{ border: '1px solid var(--color-border)', padding: '1rem', borderRadius: '8px', background: 'white' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h4 style={{ fontWeight: 600 }}>{c.name}</h4>
                      <span className="status-pill published">ACTIVE</span>
                    </div>
                    <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', margin: '0.5rem 0' }}>{c.description}</p>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      <strong>Assigned Heads:</strong>{' '}
                      {c.communityHeads && c.communityHeads.length > 0
                        ? c.communityHeads.map((h) => h.user.name).join(', ')
                        : 'No head assigned'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* VIEW 4: STUDENT DASHBOARD                                     */}
        {/* ------------------------------------------------------------- */}
        {user && user.role === 'STUDENT' && (
          <div>
            {/* Student Discovery Header */}
            <div className="card" style={{ background: 'linear-gradient(135deg, #0f172a, #1e293b)', color: 'white' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#38bdf8' }}>
                Collegiate Student Portal
              </span>
              <h1 style={{ fontSize: '1.75rem', fontWeight: 700, margin: '0.35rem 0' }}>
                Discover Society Events
              </h1>
              <p style={{ opacity: 0.85, fontSize: '0.95rem' }}>
                Explore approved collegiate workshops, hackathons, and activities.
              </p>
            </div>

            {/* Published Events Listing */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Live & Published Events</h2>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                    Only events formally approved and published by Admin are visible here.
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
                    Draft and pending approval events are hidden from the student view until approved by Admin.
                  </div>
                </div>
              ) : (
                <div className="event-grid">
                  {publishedEvents.map((evt) => (
                    <div key={evt.id} className="event-card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                            🏛 {evt.community ? evt.community.name : 'Collegiate Event'}
                          </span>
                          <span className="status-pill published">PUBLISHED</span>
                        </div>

                        <h3 style={{ fontSize: '1.15rem', fontWeight: 600, marginBottom: '0.35rem' }}>{evt.title}</h3>
                        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
                          {evt.description}
                        </p>

                        <div className="meta-row">
                          <span className="meta-item">📍 {evt.venue}</span>
                          <span className="meta-item">👥 Capacity: {evt.capacity} seats</span>
                          <span className="meta-item">🎯 Category: {evt.category}</span>
                          <span className="meta-item">
                            📅 {new Date(evt.startTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                          <span className="meta-item">
                            ⏳ Register By: {new Date(evt.registrationDeadline).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                          {evt.isCertificateEnabled && (
                            <span className="meta-item" style={{ color: '#059669', fontWeight: 600 }}>
                              📜 Certificate Eligible
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', marginTop: '0.75rem' }}>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ width: '100%' }}
                          disabled
                          title="Registration will be implemented in Phase 4"
                        >
                          Registration Opens in Phase 4
                        </button>
                      </div>
                    </div>
                  ))}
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
                  <div key={c.id} style={{ border: '1px solid var(--color-border)', padding: '1.25rem', borderRadius: '8px', background: 'white' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                      <h4 style={{ fontWeight: 600 }}>{c.name}</h4>
                      <span className="status-pill published">ACTIVE</span>
                    </div>
                    <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>{c.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
