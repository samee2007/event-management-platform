const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

/**
 * Generates an official, professionally styled Certificate of Participation PDF.
 *
 * @param {object} params
 * @param {string} params.studentName - Full name of the attendee
 * @param {string} params.eventTitle - Title of the collegiate event
 * @param {string} params.communityName - Issuing society / community name
 * @param {Date|string} params.eventDate - Date the event was held
 * @param {Date|string} [params.issueDate] - Date the certificate was issued
 * @param {string} params.certificateNumber - Unique certificate identification number
 * @param {string} params.filePath - Destination absolute path on disk
 * @returns {Promise<string>} Resolves to filePath on completion
 */
function generateCertificatePdf({
  studentName,
  eventTitle,
  communityName,
  eventDate,
  issueDate = new Date(),
  certificateNumber,
  filePath
}) {
  return new Promise((resolve, reject) => {
    try {
      // Ensure target directory exists
      const targetDir = path.dirname(filePath);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      // Format human-readable dates
      const formattedEventDate = eventDate
        ? new Date(eventDate).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })
        : 'N/A';

      const formattedIssueDate = issueDate
        ? new Date(issueDate).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })
        : new Date().toLocaleDateString('en-US');

      // Create PDF document (A4 Landscape: 841.89 x 595.28 pt)
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 40,
        info: {
          Title: `Certificate - ${eventTitle}`,
          Author: communityName || 'Collegiate Society',
          Subject: `Certificate of Attendance for ${studentName}`,
          Keywords: 'certificate, event, participation, attendance'
        }
      });

      const writeStream = fs.createWriteStream(filePath);
      doc.pipe(writeStream);

      const pageWidth = 841.89;
      const pageHeight = 595.28;

      // -----------------------------------------------------------------------
      // Decorative Borders
      // -----------------------------------------------------------------------
      // Outer primary navy border
      doc
        .lineWidth(4)
        .strokeColor('#1e3a8a')
        .rect(30, 30, pageWidth - 60, pageHeight - 60)
        .stroke();

      // Inner accent gold border
      doc
        .lineWidth(1.5)
        .strokeColor('#d97706')
        .rect(36, 36, pageWidth - 72, pageHeight - 72)
        .stroke();

      // Corner accent embellishments
      const cornerOffset = 45;
      const cornerLength = 20;
      doc.lineWidth(1).strokeColor('#d97706');
      // Top-left corner
      doc.moveTo(cornerOffset, cornerOffset + cornerLength).lineTo(cornerOffset, cornerOffset).lineTo(cornerOffset + cornerLength, cornerOffset).stroke();
      // Top-right corner
      doc.moveTo(pageWidth - cornerOffset - cornerLength, cornerOffset).lineTo(pageWidth - cornerOffset, cornerOffset).lineTo(pageWidth - cornerOffset, cornerOffset + cornerLength).stroke();
      // Bottom-left corner
      doc.moveTo(cornerOffset, pageHeight - cornerOffset - cornerLength).lineTo(cornerOffset, pageHeight - cornerOffset).lineTo(cornerOffset + cornerLength, pageHeight - cornerOffset).stroke();
      // Bottom-right corner
      doc.moveTo(pageWidth - cornerOffset - cornerLength, pageHeight - cornerOffset).lineTo(pageWidth - cornerOffset, pageHeight - cornerOffset).lineTo(pageWidth - cornerOffset, pageHeight - cornerOffset - cornerLength).stroke();

      // -----------------------------------------------------------------------
      // Certificate Header
      // -----------------------------------------------------------------------
      doc.y = 65;

      doc
        .font('Helvetica-Bold')
        .fontSize(11)
        .fillColor('#64748b')
        .text('CENTRALIZED COLLEGE SOCIETY EVENT MANAGEMENT PLATFORM', {
          align: 'center',
          characterSpacing: 2
        });

      doc.moveDown(0.3);

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#94a3b8')
        .text('OFFICIAL VERIFIED ATTENDANCE CREDENTIAL', {
          align: 'center',
          characterSpacing: 1.5
        });

      doc.moveDown(1);

      // Certificate Title
      doc
        .font('Helvetica-Bold')
        .fontSize(28)
        .fillColor('#1e293b')
        .text('CERTIFICATE OF PARTICIPATION', {
          align: 'center',
          characterSpacing: 1
        });

      doc.moveDown(0.8);

      // Subtitle
      doc
        .font('Helvetica')
        .fontSize(13)
        .fillColor('#475569')
        .text('This credential is proudly presented to', {
          align: 'center'
        });

      doc.moveDown(0.8);

      // Student Name (Prominent)
      doc
        .font('Helvetica-Bold')
        .fontSize(24)
        .fillColor('#1d4ed8')
        .text(studentName || 'Student Participant', {
          align: 'center'
        });

      // Underline for student name
      const textWidth = doc.widthOfString(studentName || 'Student Participant');
      const startX = (pageWidth - textWidth) / 2;
      doc
        .lineWidth(1)
        .strokeColor('#cbd5e1')
        .moveTo(Math.max(100, startX - 20), doc.y + 4)
        .lineTo(Math.min(pageWidth - 100, startX + textWidth + 20), doc.y + 4)
        .stroke();

      doc.moveDown(1);

      // Statement of Participation
      doc
        .font('Helvetica')
        .fontSize(12)
        .fillColor('#334155')
        .text(
          'for actively participating in and successfully attending the collegiate society event',
          {
            align: 'center'
          }
        );

      doc.moveDown(0.5);

      // Event Title
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#0f172a')
        .text(`"${eventTitle || 'College Event'}"`, {
          align: 'center'
        });

      doc.moveDown(0.4);

      // Issuing Community
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor('#2563eb')
        .text(`Organized by ${communityName || 'Collegiate Society'}`, {
          align: 'center'
        });

      doc.moveDown(0.3);

      // Event Date & Issue Date
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#64748b')
        .text(`Held on ${formattedEventDate}  •  Issued on ${formattedIssueDate}`, {
          align: 'center'
        });

      // -----------------------------------------------------------------------
      // Certificate Metadata & Signatures Footer
      // -----------------------------------------------------------------------
      const footerY = 475;

      // Left Signature Block
      doc
        .lineWidth(1)
        .strokeColor('#94a3b8')
        .moveTo(90, footerY)
        .lineTo(270, footerY)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#334155')
        .text(communityName ? `${communityName} Lead` : 'Society Coordinator', 90, footerY + 8, {
          width: 180,
          align: 'center'
        });

      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text('Authorized Society Signature', 90, footerY + 22, {
          width: 180,
          align: 'center'
        });

      // Center Unique Verification ID
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#1e3a8a')
        .text(certificateNumber, (pageWidth - 250) / 2, footerY - 5, {
          width: 250,
          align: 'center'
        });

      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text('Unique Certificate ID', (pageWidth - 250) / 2, footerY + 10, {
          width: 250,
          align: 'center'
        });

      // Right Signature Block
      doc
        .lineWidth(1)
        .strokeColor('#94a3b8')
        .moveTo(pageWidth - 270, footerY)
        .lineTo(pageWidth - 90, footerY)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#334155')
        .text('Platform Administrator', pageWidth - 270, footerY + 8, {
          width: 180,
          align: 'center'
        });

      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text('College Event Management Board', pageWidth - 270, footerY + 22, {
          width: 180,
          align: 'center'
        });

      // Finalize PDF
      doc.end();

      writeStream.on('finish', () => {
        resolve(filePath);
      });

      writeStream.on('error', (err) => {
        reject(err);
      });
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  generateCertificatePdf
};
