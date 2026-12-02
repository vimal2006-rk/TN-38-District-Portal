const nodemailer = require('nodemailer');

let cachedTransporter = null;
let cachedSignature = '';

const isRealValue = (val) => {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  return (
    Boolean(trimmed) &&
    !trimmed.startsWith('your_') &&
    !trimmed.includes('your_sender_email') &&
    !trimmed.includes('your_google_app_password')
  );
};

const getEmailConfig = () => {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = isRealValue(process.env.SMTP_USER) ? process.env.SMTP_USER.trim() : '';
  const pass = isRealValue(process.env.SMTP_PASS) ? process.env.SMTP_PASS.trim() : '';
  const adminEmail = isRealValue(process.env.ADMIN_EMAIL)
    ? process.env.ADMIN_EMAIL.trim()
    : 'sariff1980007@gmail.com';
  const from = isRealValue(process.env.MAIL_FROM)
    ? process.env.MAIL_FROM.trim()
    : user
    ? `"TNMSSA Membership System" <${user}>`
    : '';

  return { host, port, secure, user, pass, adminEmail, from };
};

const isEmailConfigured = () => {
  const cfg = getEmailConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass && cfg.adminEmail);
};

const getTransporter = () => {
  const cfg = getEmailConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return null;
  }

  const sig = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass.length}`;
  if (!cachedTransporter || sig !== cachedSignature) {
    cachedTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 10000,
    });
    cachedSignature = sig;
  }

  return cachedTransporter;
};

const resetTransporter = () => {
  cachedTransporter = null;
  cachedSignature = '';
};

module.exports = {
  getEmailConfig,
  isEmailConfigured,
  getTransporter,
  resetTransporter,
};
