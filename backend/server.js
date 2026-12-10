require('dotenv').config();

const express = require('express');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const { checkDatabaseHealth, disconnectDatabase } = require('./config/database');

// Route imports
const authRoutes = require('./routes/auth.routes');
const adminRoutes = require('./routes/admin.routes');
const membershipRoutes = require('./routes/membership.routes');
const districtRoutes = require('./routes/district.routes');
const memberRoutes = require('./routes/member.routes');
const whatsappRoutes = require('./routes/whatsapp.routes');
const newsRoutes = require('./routes/news.routes');
const eventsRoutes = require('./routes/events.routes');
const galleryRoutes = require('./routes/gallery.routes');
const stateAdminRoutes = require('./routes/stateAdmin.routes');
const districtAdminRoutes = require('./routes/districtAdmin.routes');
const officBearerRoutes = require('./routes/officBearer.routes');
const contactRoutes = require('./routes/contact.routes');
const translationRoutes = require('./routes/translation.routes');
const mediaRoutes = require('./routes/media.routes');

const errorHandler = require('./middleware/errorHandler.middleware');

const app = express();
app.set('trust proxy', 1);

// Performance & Compression middleware
app.use(compression({ threshold: 1024, level: 6 }));

// Security middleware & multi-origin CORS allowlist
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.length === 0) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (/^https:\/\/([a-z0-9-]+\.)?tnmssa\.com$/i.test(origin)) return callback(null, true);
      return callback(new Error('Origin not allowed by CORS policy'));
    },
    credentials: true,
    maxAge: 86400,
  })
);

// Serve uploaded media permanently from DB store & legacy local uploads before rate limiting
app.use('/api/media', mediaRoutes);
app.use('/media', mediaRoutes);
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '7d', etag: true }));

// Body parsers with explicit limits
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Guard every API request from remaining pending indefinitely
const REQUEST_TIMEOUT_MS = parseInt(process.env.API_REQUEST_TIMEOUT_MS || '25000', 10) || 25000;
const UPLOAD_TIMEOUT_MS = parseInt(process.env.API_UPLOAD_TIMEOUT_MS || '120000', 10) || 120000;

app.use((req, res, next) => {
  const isUpload =
    (req.headers['content-type'] || '').includes('multipart/form-data') ||
    req.originalUrl.includes('/pdf/');
  const timeoutMs = isUpload ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;

  const timer = setTimeout(() => {
    if (!res.headersSent) {
      console.error(`[Timeout ${timeoutMs}ms] ${req.method} ${req.originalUrl}`);
      res.status(504).json({
        success: false,
        message: 'Request timed out on the server. Please try again.',
      });
    }
  }, timeoutMs);
  if (timer.unref) timer.unref();

  res.on('finish', () => clearTimeout(timer));
  res.on('close', () => clearTimeout(timer));
  next();
});

// Fast lightweight health check (supports ?db=1 for explicit PostgreSQL probe)
app.get('/api/health', async (req, res) => {
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  if (req.query.db === '1') {
    try {
      const dbStatus = await checkDatabaseHealth(5000);
      return res.status(200).json({
        success: true,
        status: 'ok',
        uptime: Math.round(process.uptime()),
        memoryMb: memMb,
        db: dbStatus,
      });
    } catch (err) {
      return res.status(503).json({
        success: false,
        status: 'degraded',
        uptime: Math.round(process.uptime()),
        memoryMb: memMb,
        db: { ok: false, message: 'Database unavailable' },
      });
    }
  }
  return res.status(200).json({
    success: true,
    status: 'ok',
    uptime: Math.round(process.uptime()),
    memoryMb: memMb,
  });
});

// Global rate limiter
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later.' },
});
app.use(globalLimiter);

// Stricter auth rate limiter
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many login attempts, please try again later.' },
});
app.use('/api/auth', authLimiter);
app.use('/api/admin/auth/login', authLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/membership', membershipRoutes);
app.use('/api/districts', districtRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/news', newsRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/state-admins', stateAdminRoutes);
app.use('/api/district-admins', districtAdminRoutes);
app.use('/api/office-bearers', officBearerRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/translations', translationRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Global error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
const server =
  process.env.START_SERVER === 'false'
    ? null
    : app.listen(PORT, () => {
        console.log(`Server running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
      });

// Align Node HTTP keep-alive with Render reverse proxy to avoid intermittent 502s
if (server) {
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

const shutdown = (signal) => {
  console.log(`[Shutdown] Received ${signal}. Closing HTTP server and DB connections...`);
  const forceExitTimer = setTimeout(() => {
    console.error('[Shutdown] Forced exit after timeout');
    process.exit(1);
  }, 8000);
  if (forceExitTimer.unref) forceExitTimer.unref();

  if (!server) {
    disconnectDatabase().finally(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
    return;
  }

  server.close(async () => {
    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    process.exit(0);
  });
};

if (process.env.NODE_ENV !== 'test') {
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[UnhandledRejection]', reason?.message || reason);
  });
}

module.exports = app;
module.exports.server = server;
