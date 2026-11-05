/**
 * Basic email format regex validation.
 */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validates user login input.
 *
 * @param {object} body - Request payload containing email and password
 * @returns {{ isValid: boolean, errors: Array<{ field: string, message: string }> }}
 */
const validateLoginInput = (body) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const { email, password } = body;

  if (!email || typeof email !== 'string' || !email.trim()) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else if (!EMAIL_REGEX.test(email.trim())) {
    errors.push({ field: 'email', message: 'Please provide a valid email address' });
  }

  if (!password || typeof password !== 'string' || !password.trim()) {
    errors.push({ field: 'password', message: 'Password is required' });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates community creation input.
 *
 * @param {object} body - Request payload containing community data
 * @returns {{ isValid: boolean, errors: Array<{ field: string, message: string }> }}
 */
const validateCommunityInput = (body) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const { name, description } = body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    errors.push({ field: 'name', message: 'Community name is required' });
  } else if (name.trim().length < 2) {
    errors.push({ field: 'name', message: 'Community name must be at least 2 characters long' });
  }

  if (!description || typeof description !== 'string' || !description.trim()) {
    errors.push({ field: 'description', message: 'Community description is required' });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates event creation input.
 *
 * @param {object} body - Request payload containing event fields
 * @returns {{ isValid: boolean, errors: Array<{ field: string, message: string }> }}
 */
const validateEventInput = (body) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const {
    title,
    description,
    category,
    venue,
    startTime,
    endTime,
    capacity,
    registrationDeadline,
    participationType,
    minTeamSize,
    maxTeamSize
  } = body;

  if (!title || typeof title !== 'string' || !title.trim()) {
    errors.push({ field: 'title', message: 'Event title is required' });
  }

  if (!description || typeof description !== 'string' || !description.trim()) {
    errors.push({ field: 'description', message: 'Event description is required' });
  }

  if (!category || typeof category !== 'string' || !category.trim()) {
    errors.push({ field: 'category', message: 'Event category is required' });
  }

  if (!venue || typeof venue !== 'string' || !venue.trim()) {
    errors.push({ field: 'venue', message: 'Event venue is required' });
  }

  // Date validations against current server time
  const now = new Date();
  // 60-second grace buffer to account for slight clock variance / network latency
  const nowBuffer = new Date(now.getTime() - 60 * 1000);

  let parsedStart, parsedEnd, parsedDeadline;

  if (!startTime) {
    errors.push({ field: 'startTime', message: 'Start time is required' });
  } else {
    parsedStart = new Date(startTime);
    if (isNaN(parsedStart.getTime())) {
      errors.push({ field: 'startTime', message: 'Start time must be a valid ISO date/time' });
    } else if (parsedStart < nowBuffer) {
      errors.push({ field: 'startTime', message: 'startTime cannot be in the past' });
    }
  }

  if (!endTime) {
    errors.push({ field: 'endTime', message: 'End time is required' });
  } else {
    parsedEnd = new Date(endTime);
    if (isNaN(parsedEnd.getTime())) {
      errors.push({ field: 'endTime', message: 'End time must be a valid ISO date/time' });
    }
  }

  if (parsedStart && parsedEnd && !isNaN(parsedStart.getTime()) && !isNaN(parsedEnd.getTime())) {
    if (parsedEnd.getTime() <= parsedStart.getTime()) {
      errors.push({ field: 'endTime', message: 'endTime must be after startTime' });
    }
  }

  // Capacity validation
  if (capacity === undefined || capacity === null || capacity === '') {
    errors.push({ field: 'capacity', message: 'Capacity is required' });
  } else {
    const numCapacity = Number(capacity);
    if (!Number.isInteger(numCapacity) || numCapacity <= 0) {
      errors.push({ field: 'capacity', message: 'Capacity must be a positive integer greater than 0' });
    }
  }

  // Registration deadline validation
  if (!registrationDeadline) {
    errors.push({ field: 'registrationDeadline', message: 'Registration deadline is required' });
  } else {
    parsedDeadline = new Date(registrationDeadline);
    if (isNaN(parsedDeadline.getTime())) {
      errors.push({ field: 'registrationDeadline', message: 'Registration deadline must be a valid ISO date/time' });
    } else {
      if (parsedDeadline < nowBuffer) {
        errors.push({ field: 'registrationDeadline', message: 'registrationDeadline cannot be in the past' });
      }
      if (parsedStart && !isNaN(parsedStart.getTime())) {
        if (parsedDeadline.getTime() > parsedStart.getTime()) {
          errors.push({ field: 'registrationDeadline', message: 'registrationDeadline must be before or equal to startTime' });
        }
      }
    }
  }

  // Participation Type & Team Size Validation
  const validParticipationTypes = ['INDIVIDUAL', 'TEAM', 'BOTH'];
  const effectiveParticipationType = participationType || 'INDIVIDUAL';

  if (!validParticipationTypes.includes(effectiveParticipationType)) {
    errors.push({
      field: 'participationType',
      message: `Invalid participationType. Must be one of: ${validParticipationTypes.join(', ')}`
    });
  } else {
    let effectiveMin = minTeamSize !== undefined ? Number(minTeamSize) : 1;
    let effectiveMax = maxTeamSize !== undefined ? Number(maxTeamSize) : 1;

    if (participationType === 'TEAM' && minTeamSize === undefined) effectiveMin = 2;
    if (participationType === 'TEAM' && maxTeamSize === undefined) effectiveMax = 2;
    if (participationType === 'BOTH' && maxTeamSize === undefined) effectiveMax = 2;

    if (minTeamSize !== undefined && (!Number.isInteger(Number(minTeamSize)) || Number(minTeamSize) < 1)) {
      errors.push({ field: 'minTeamSize', message: 'minTeamSize must be a positive integer greater than 0' });
    }
    if (maxTeamSize !== undefined && (!Number.isInteger(Number(maxTeamSize)) || Number(maxTeamSize) < 1)) {
      errors.push({ field: 'maxTeamSize', message: 'maxTeamSize must be a positive integer greater than 0' });
    }

    if (Number.isInteger(effectiveMin) && Number.isInteger(effectiveMax)) {
      if (effectiveParticipationType === 'INDIVIDUAL') {
        if (effectiveMin !== 1 || effectiveMax !== 1) {
          errors.push({
            field: 'participationType',
            message: 'For INDIVIDUAL events, minTeamSize and maxTeamSize must both be 1'
          });
        }
      } else if (effectiveParticipationType === 'TEAM') {
        if (effectiveMin < 2) {
          errors.push({
            field: 'minTeamSize',
            message: 'For TEAM events, minTeamSize must be at least 2'
          });
        }
        if (effectiveMax < effectiveMin) {
          errors.push({
            field: 'maxTeamSize',
            message: 'maxTeamSize must be at least minTeamSize'
          });
        }
      } else if (effectiveParticipationType === 'BOTH') {
        if (effectiveMin < 1) {
          errors.push({
            field: 'minTeamSize',
            message: 'For BOTH events, minTeamSize must be at least 1'
          });
        }
        if (effectiveMax < 2) {
          errors.push({
            field: 'maxTeamSize',
            message: 'For BOTH events, maxTeamSize must be at least 2'
          });
        }
        if (effectiveMax < effectiveMin) {
          errors.push({
            field: 'maxTeamSize',
            message: 'maxTeamSize must be at least minTeamSize'
          });
        }
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates feedback submission payload.
 *
 * @param {object} body - Request body
 * @returns {object} { isValid: boolean, errors: Array }
 */
const validateFeedbackInput = (body = {}) => {
  const errors = [];
  const {
    overallRating,
    organizationRating,
    venueRating,
    contentQualityRating,
    managementRating,
    comments
  } = body;

  // overallRating is required, must be integer 1-5
  if (overallRating === undefined || overallRating === null || overallRating === '') {
    errors.push({ field: 'overallRating', message: 'overallRating is required' });
  } else {
    const num = Number(overallRating);
    if (!Number.isInteger(num) || num < 1 || num > 5) {
      errors.push({ field: 'overallRating', message: 'overallRating must be an integer between 1 and 5' });
    }
  }

  // Optional multi-attribute rating fields (must be integer 1-5 if provided)
  const optionalRatings = [
    { field: 'organizationRating', val: organizationRating },
    { field: 'venueRating', val: venueRating },
    { field: 'contentQualityRating', val: contentQualityRating },
    { field: 'managementRating', val: managementRating }
  ];

  for (const { field, val } of optionalRatings) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isInteger(num) || num < 1 || num > 5) {
        errors.push({ field, message: `${field} must be an integer between 1 and 5` });
      }
    }
  }

  // Optional comments length limit (up to 2000 chars)
  if (comments !== undefined && comments !== null) {
    if (typeof comments !== 'string') {
      errors.push({ field: 'comments', message: 'comments must be a string' });
    } else if (comments.trim().length > 2000) {
      errors.push({ field: 'comments', message: 'comments must not exceed 2000 characters' });
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates team creation payload.
 *
 * @param {object} body - Request body { name, inviteeEmails }
 * @returns {object} { isValid: boolean, errors: Array }
 */
const validateTeamInput = (body = {}) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const { name, inviteeEmails } = body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    errors.push({ field: 'name', message: 'Team name is required' });
  } else if (name.trim().length < 2 || name.trim().length > 50) {
    errors.push({ field: 'name', message: 'Team name must be between 2 and 50 characters long' });
  }

  if (inviteeEmails !== undefined) {
    if (!Array.isArray(inviteeEmails)) {
      errors.push({ field: 'inviteeEmails', message: 'inviteeEmails must be an array of email strings' });
    } else {
      inviteeEmails.forEach((email, idx) => {
        if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
          errors.push({ field: `inviteeEmails[${idx}]`, message: `Invalid email address: ${email}` });
        }
      });
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates forgot password request input.
 *
 * @param {object} body - Request payload containing email
 * @returns {{ isValid: boolean, errors: Array<{ field: string, message: string }> }}
 */
const validateForgotPasswordInput = (body) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const { email } = body;

  if (!email || typeof email !== 'string' || !email.trim()) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else if (!EMAIL_REGEX.test(email.trim())) {
    errors.push({ field: 'email', message: 'Please provide a valid email address' });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

/**
 * Validates reset password request input.
 *
 * @param {object} body - Request payload containing token and newPassword
 * @returns {{ isValid: boolean, errors: Array<{ field: string, message: string }> }}
 */
const validateResetPasswordInput = (body) => {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      isValid: false,
      errors: [{ field: 'body', message: 'Request body must be a JSON object' }]
    };
  }

  const { token, newPassword } = body;

  if (!token || typeof token !== 'string' || !token.trim()) {
    errors.push({ field: 'token', message: 'Reset token is required' });
  } else if (token.trim().length < 16) {
    errors.push({ field: 'token', message: 'Invalid reset token format' });
  }

  if (!newPassword || typeof newPassword !== 'string' || !newPassword.trim()) {
    errors.push({ field: 'newPassword', message: 'New password is required' });
  } else if (newPassword.trim().length < 6) {
    errors.push({ field: 'newPassword', message: 'Password must be at least 6 characters long' });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
};

module.exports = {
  validateLoginInput,
  validateCommunityInput,
  validateEventInput,
  validateFeedbackInput,
  validateTeamInput,
  validateForgotPasswordInput,
  validateResetPasswordInput
};
