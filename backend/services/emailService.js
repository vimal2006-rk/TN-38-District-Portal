const fs = require('fs');
const path = require('path');
const { getEmailConfig, isEmailConfigured, getTransporter } = require('../config/emailConfig');
const { loadImageBuffer } = require('./membershipPdf.service');

const LOGO_PATH = path.join(__dirname, '..', '..', 'frontend', 'public', 'logo.jpg');
const MAX_TRACKED_SERIALS = 500;
const notifiedSerials = new Set();
const inflightSerials = new Set();

const escapeHtml = (value) => {
  if (value === null || value === undefined) return '—';
  const str = String(value).trim();
  if (!str) return '—';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const trackNotifiedSerial = (serialNumber) => {
  if (!serialNumber) return;
  if (notifiedSerials.size >= MAX_TRACKED_SERIALS) {
    const oldest = notifiedSerials.values().next().value;
    if (oldest) notifiedSerials.delete(oldest);
  }
  notifiedSerials.add(serialNumber);
};

const buildMembershipEmailHtml = ({
  application,
  payment,
  documents = [],
  settings,
  hasLogo,
  inlineFlags,
}) => {
  const regDate = new Date(application.registrationDate || application.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const dobStr = application.dob
    ? new Date(application.dob).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' })
    : '—';

  const districtDisplay = application.district
    ? `${application.district.nameEn}${application.district.nameTa ? ` (${application.district.nameTa})` : ''}`
    : 'Tamil Nadu';

  const planLabel = payment?.planType === 'HALF_YEARLY' ? 'Half-Yearly Subscription' : 'Annual Subscription';
  const amountStr = `₹${payment?.amount || (payment?.planType === 'HALF_YEARLY' ? 600 : 1200)}`;
  const mobileDisplay = application.alternateMobile
    ? `${application.phone} (Alt: ${application.alternateMobile})`
    : application.phone;
  const addressDisplay = `${application.shopName} — ${application.shopAddress} (Area/RTO: ${application.areaRtoNo})`;

  const detailRows = [
    ['Serial Number', application.serialNumber, true],
    ['Applicant Name', application.applicantName],
    ["Father's Name", application.fatherName],
    ['Date of Birth', dobStr],
    ['Age', `${application.age} Years`],
    ['Mobile Number', mobileDisplay],
    ['Email Address', application.email],
    ['Residential / Shop Address', addressDisplay],
    ['District', districtDisplay],
    [
      'Membership Details',
      `${planLabel} | Fee: ${amountStr} | UPI Ref: ${payment?.upiTransactionId || '—'} | Payment: ${payment?.paymentStatus || 'PAYMENT_SUBMITTED'}`,
    ],
    ['Additional Info', `Blood Group: ${application.bloodGroup || '—'} | Qualification: ${application.educationalQualification || '—'} | Exp: ${application.experience || '—'}`],
    ['Registration Date', regDate],
  ];

  const rowsHtml = detailRows
    .map(
      ([label, val, highlight], idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'};">
        <td style="padding: 11px 14px; border-bottom: 1px solid #E2E8F0; font-size: 13px; font-weight: 700; color: #09246B; width: 36%; vertical-align: top;">
          ${escapeHtml(label)}
        </td>
        <td style="padding: 11px 14px; border-bottom: 1px solid #E2E8F0; font-size: 13px; color: ${highlight ? '#09246B' : '#1E293B'}; font-weight: ${highlight ? '800' : '500'}; vertical-align: top;">
          ${escapeHtml(val)}
        </td>
      </tr>`
    )
    .join('');

  const hasPhoto = Boolean(inlineFlags.photo);
  const hasSig = Boolean(inlineFlags.signature);
  const hasScreenshot = Boolean(inlineFlags.screenshot);

  const docSummaryList = documents.length
    ? documents.map((d) => `${d.docType} (${d.mimeType || 'image'})`).join(', ')
    : 'Applicant Photo';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>New Membership Registration Received – TNMSSA</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F4F7FC; font-family: Arial, Helvetica, sans-serif; color: #1E293B;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color: #F4F7FC; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width: 660px; background-color: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #CBD5E1; box-shadow: 0 4px 18px rgba(9,36,107,0.08);">
          <!-- Top Accent Bar -->
          <tr>
            <td style="height: 6px; background: linear-gradient(90deg, #09246B 0%, #F07818 100%); background-color: #F07818;"></td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="background-color: #09246B; padding: 22px 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  ${
                    hasLogo
                      ? `<td width="64" valign="middle" style="padding-right: 14px;">
                           <img src="cid:tnmssa-logo" alt="TNMSSA" width="54" height="54" style="display: block; border-radius: 50%; border: 2px solid #F07818; object-fit: cover;" />
                         </td>`
                      : ''
                  }
                  <td valign="middle">
                    <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: #FDBA74;">
                      ${escapeHtml(settings?.regNumber || 'Regd : 23/2025')}
                    </div>
                    <div style="font-size: 17px; font-weight: 800; color: #FFFFFF; margin-top: 3px; line-height: 1.3;">
                      ${escapeHtml(settings?.associationNameEn || 'TAMIL NADU MOBILE SALES AND SERVICE ASSOCIATION')}
                    </div>
                    <div style="font-size: 12px; color: #BFDBFE; margin-top: 2px;">
                      Official Membership Registration Notification
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Serial Banner -->
          <tr>
            <td style="background-color: #FFF7ED; border-bottom: 1px solid #FED7AA; padding: 12px 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td style="font-size: 13px; font-weight: 700; color: #9A3412;">
                    Serial No: <span style="color: #09246B;">${escapeHtml(application.serialNumber)}</span>
                  </td>
                  <td align="right" style="font-size: 12px; font-weight: 700; color: #D97706;">
                    PAYMENT: PENDING VERIFICATION
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Greeting -->
          <tr>
            <td style="padding: 24px 24px 12px 24px; font-size: 14px; line-height: 1.6; color: #334155;">
              <p style="margin: 0 0 10px 0; font-weight: 700; color: #09246B;">Hello Administrator,</p>
              <p style="margin: 0;">
                A new member has successfully submitted the membership registration form on the
                <strong>Tamil Nadu Mobile Sales and Service Association</strong> website.
              </p>
            </td>
          </tr>

          <!-- Details Table -->
          <tr>
            <td style="padding: 12px 24px;">
              <div style="font-size: 14px; font-weight: 800; color: #09246B; margin-bottom: 10px; border-left: 4px solid #F07818; padding-left: 10px;">
                New Member Registration Details
              </div>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; border-collapse: collapse;">
                ${rowsHtml}
              </table>
            </td>
          </tr>

          <!-- Uploaded Documents -->
          <tr>
            <td style="padding: 12px 24px 22px 24px;">
              <div style="font-size: 14px; font-weight: 800; color: #09246B; margin-bottom: 10px; border-left: 4px solid #123DAA; padding-left: 10px;">
                Uploaded Documents &amp; Payment Verification
              </div>
              <p style="margin: 0 0 12px 0; font-size: 12px; color: #64748B;">
                Attached files: <strong>${escapeHtml(docSummaryList)}</strong>
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  ${
                    hasPhoto
                      ? `<td align="center" valign="top" style="padding: 8px; border: 1px solid #E2E8F0; border-radius: 8px; background-color: #F8FAFC;">
                           <div style="font-size: 11px; font-weight: 700; color: #09246B; margin-bottom: 6px;">Applicant Photo</div>
                           <img src="cid:applicant-photo" alt="Applicant Photo" width="110" style="display: block; max-width: 110px; max-height: 130px; border-radius: 6px; border: 1px solid #CBD5E1;" />
                         </td>`
                      : ''
                  }
                  ${
                    hasSig
                      ? `<td align="center" valign="top" style="padding: 8px; border: 1px solid #E2E8F0; border-radius: 8px; background-color: #F8FAFC;">
                           <div style="font-size: 11px; font-weight: 700; color: #09246B; margin-bottom: 6px;">Signature</div>
                           <img src="cid:applicant-signature" alt="Signature" width="130" style="display: block; max-width: 130px; max-height: 75px; background: #FFFFFF; border-radius: 6px; border: 1px solid #CBD5E1;" />
                         </td>`
                      : ''
                  }
                  ${
                    hasScreenshot
                      ? `<td align="center" valign="top" style="padding: 8px; border: 1px solid #E2E8F0; border-radius: 8px; background-color: #F8FAFC;">
                           <div style="font-size: 11px; font-weight: 700; color: #16A34A; margin-bottom: 6px;">Payment Screenshot</div>
                           <img src="cid:payment-screenshot" alt="Payment Receipt" width="110" style="display: block; max-width: 110px; max-height: 130px; border-radius: 6px; border: 1px solid #CBD5E1;" />
                         </td>`
                      : ''
                  }
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #09246B; color: #E2E8F0; padding: 18px 24px; text-align: center; font-size: 12px; line-height: 1.6;">
              <div style="font-weight: 700; color: #FFFFFF; font-size: 13px;">
                Tamil Nadu Mobile Sales and Service Association
              </div>
              <div style="color: #FDBA74;">
                234 Meenakshi Bazar, Scott Road, Madurai – 625001.
              </div>
              <div style="margin-top: 8px; font-size: 11px; color: #94A3B8;">
                This is an automatic notification email generated by the TNMSSA Membership Registration System.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const buildMembershipEmailText = ({ application, payment }) => {
  const regDate = new Date(application.registrationDate || application.createdAt).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
  });
  const dobStr = application.dob ? new Date(application.dob).toLocaleDateString('en-IN') : '—';
  const districtName = application.district?.nameEn || 'Tamil Nadu';
  const planLabel = payment?.planType === 'HALF_YEARLY' ? 'Half-Yearly' : 'Annual';

  return [
    'Hello Administrator,',
    '',
    'A new member has successfully submitted the membership registration form on the Tamil Nadu Mobile Sales and Service Association website.',
    '',
    'New Member Registration Details:',
    `Serial Number: ${application.serialNumber}`,
    `Applicant Name: ${application.applicantName}`,
    `Father's Name: ${application.fatherName}`,
    `Date of Birth: ${dobStr}`,
    `Age: ${application.age}`,
    `Mobile Number: ${application.phone}${application.alternateMobile ? ` (Alt: ${application.alternateMobile})` : ''}`,
    `Email Address: ${application.email}`,
    `Residential / Shop Address: ${application.shopName}, ${application.shopAddress} (Area RTO: ${application.areaRtoNo})`,
    `District: ${districtName}`,
    `Membership Details: ${planLabel} | Fee: Rs.${payment?.amount || 1200} | UPI Ref: ${payment?.upiTransactionId || '—'} | Payment Status: ${payment?.paymentStatus || 'PAYMENT_SUBMITTED'}`,
    `Registration Date: ${regDate}`,
    '',
    'Tamil Nadu Mobile Sales and Service Association',
    '234 Meenakshi Bazar, Scott Road, Madurai – 625001.',
    'This is an automatic notification email generated by the TNMSSA Membership Registration System.',
  ].join('\n');
};

/**
 * Sends a secure HTML email notification to the association administrator
 * strictly after a membership registration succeeds in the database.
 */
const sendNewMembershipNotification = async ({ application, payment, documents = [], settings }) => {
  const serialNumber = application?.serialNumber;
  if (!serialNumber) {
    return { sent: false, reason: 'missing_serial' };
  }

  // Prevent duplicate email notifications for the same application serial
  if (notifiedSerials.has(serialNumber) || inflightSerials.has(serialNumber)) {
    return { sent: false, reason: 'duplicate_prevented' };
  }

  if (!isEmailConfigured()) {
    console.warn(`[emailService] SMTP not configured; skipped notification for ${serialNumber}.`);
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const transporter = getTransporter();
  if (!transporter) {
    return { sent: false, reason: 'transporter_unavailable' };
  }

  inflightSerials.add(serialNumber);
  try {
    const cfg = getEmailConfig();
    const attachments = [];
    const inlineFlags = { photo: false, signature: false, screenshot: false };

    let hasLogo = false;
    if (fs.existsSync(LOGO_PATH)) {
      attachments.push({
        filename: 'tnmssa-logo.jpg',
        path: LOGO_PATH,
        cid: 'tnmssa-logo',
      });
      hasLogo = true;
    }

    const docEntries = [
      ['PHOTO', 'photo', 'applicant-photo', `${serialNumber}-photo.jpg`],
      ['SIGNATURE', 'signature', 'applicant-signature', `${serialNumber}-signature.png`],
      ['PAYMENT_SCREENSHOT', 'screenshot', 'payment-screenshot', `${serialNumber}-payment.jpg`],
    ];

    await Promise.all(
      docEntries.map(async ([docType, flagKey, cid, filename]) => {
        const doc = documents.find((d) => d.docType === docType);
        if (!doc?.fileUrl) return;
        const buf = await loadImageBuffer(doc.fileUrl);
        if (buf && buf.length > 0) {
          attachments.push({
            filename,
            content: buf,
            contentType: doc.mimeType || 'image/jpeg',
            cid,
          });
          inlineFlags[flagKey] = true;
        }
      })
    );

    const html = buildMembershipEmailHtml({
      application,
      payment,
      documents,
      settings,
      hasLogo,
      inlineFlags,
    });
    const text = buildMembershipEmailText({ application, payment });

    const info = await transporter.sendMail({
      from: cfg.from,
      to: cfg.adminEmail,
      replyTo: application.email,
      subject: 'New Membership Registration Received – TNMSSA',
      text,
      html,
      attachments,
    });

    trackNotifiedSerial(serialNumber);
    console.log(`[emailService] Sent membership notification for ${serialNumber} (${info.messageId})`);
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[emailService] Failed to send email for ${serialNumber}:`, err.message);
    return { sent: false, reason: 'smtp_error', error: err.message };
  } finally {
    inflightSerials.delete(serialNumber);
  }
};

module.exports = {
  sendNewMembershipNotification,
  buildMembershipEmailHtml,
  buildMembershipEmailText,
  escapeHtml,
};
