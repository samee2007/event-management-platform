const nodemailer = require('nodemailer');
const config = require('../config/env');

class EmailService {
  constructor() {
    this.transporter = null;
  }

  /**
   * Checks whether the SMTP configuration is fully provided.
   * @returns {boolean} True if SMTP_HOST and SMTP_USER are defined.
   */
  isConfigured() {
    return Boolean(config.smtpHost && config.smtpUser);
  }

  /**
   * Lazily initializes and returns the Nodemailer transport instance.
   * @returns {object} Nodemailer Transporter
   */
  getTransporter() {
    if (!this.transporter && this.isConfigured()) {
      this.transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure, // true for port 465, false for 587 / STARTTLS
        auth: {
          user: config.smtpUser,
          pass: config.smtpPass
        }
      });
    }
    return this.transporter;
  }

  /**
   * Sends a password reset email containing a single-use secure reset link.
   *
   * @param {object} params
   * @param {string} params.to - Recipient email address
   * @param {string} params.name - Recipient user display name
   * @param {string} params.resetUrl - Full password reset URL containing the unhashed token
   * @returns {Promise<{ success: boolean, messageId: string }>}
   */
  async sendPasswordResetEmail({ to, name, resetUrl }) {
    if (!this.isConfigured()) {
      console.warn('[EmailService] SMTP delivery is not configured (SMTP_HOST / SMTP_USER missing). Password reset email could not be dispatched.');
      const err = new Error('Email delivery service is not configured on this server. Please contact the administrator.');
      err.code = 'EMAIL_NOT_CONFIGURED';
      err.status = 503;
      throw err;
    }

    const transporter = this.getTransporter();
    if (!transporter) {
      const err = new Error('Failed to initialize email transport.');
      err.code = 'EMAIL_DELIVERY_FAILED';
      err.status = 503;
      throw err;
    }

    const recipientName = name || 'Student / Member';
    const mailOptions = {
      from: `"College Society Platform" <${config.emailFrom}>`,
      to,
      subject: 'Password Reset Request - Centralized College Society Platform',
      text: `Hello ${recipientName},\n\nYou recently requested to reset your password for the Centralized College Society Event Management Platform.\n\nPlease use the following link to reset your password:\n${resetUrl}\n\nThis link will expire in 1 hour. If you did not request a password reset, please ignore this email; your account remains secure.\n\nBest regards,\nCampus Event Management Team`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
          <div style="margin-bottom: 20px; border-bottom: 2px solid #6366f1; padding-bottom: 12px;">
            <h2 style="color: #1e1b4b; margin: 0; font-size: 20px;">Centralized College Society Platform</h2>
            <p style="color: #64748b; margin: 4px 0 0 0; font-size: 14px;">Password Reset Request</p>
          </div>
          <p style="color: #334155; font-size: 15px; line-height: 1.5;">Hello <strong>${recipientName}</strong>,</p>
          <p style="color: #334155; font-size: 15px; line-height: 1.5;">
            We received a request to reset the password for your account. Click the button below to choose a new password:
          </p>
          <div style="margin: 28px 0; text-align: center;">
            <a href="${resetUrl}" style="background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 15px; display: inline-block;">
              Reset My Password
            </a>
          </div>
          <p style="color: #64748b; font-size: 13px; line-height: 1.5;">
            Or copy and paste this link into your browser:<br />
            <a href="${resetUrl}" style="color: #4f46e5; word-break: break-all;">${resetUrl}</a>
          </p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #94a3b8; font-size: 12px; line-height: 1.4; margin: 0;">
            ⏳ This link is valid for <strong>1 hour</strong> and can only be used once.<br />
            🛡️ If you did not make this request, you can safely ignore this message. Your password will not change.
          </p>
        </div>
      `
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.error(`[EmailService] Failed to send password reset email: ${err.message}`);
      const deliveryErr = new Error('Failed to deliver password reset email. Please try again later.');
      deliveryErr.code = 'EMAIL_DELIVERY_FAILED';
      deliveryErr.status = 503;
      throw deliveryErr;
    }
  }
}

module.exports = new EmailService();
