// Global structured error handler with safe Prisma, Multer, and timeout mapping
const mapErrorResponse = (err) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return { status: 400, message: 'Invalid JSON request payload.' };
  }

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return { status: 400, message: 'Uploaded file exceeds the maximum allowed size.' };
  }
  if (err?.code === 'LIMIT_FILE_COUNT' || err?.code === 'LIMIT_UNEXPECTED_FILE') {
    return { status: 400, message: 'Too many files or invalid upload field name.' };
  }

  if (err?.code === 'DB_QUERY_TIMEOUT') {
    return { status: 504, message: 'Database request timed out. Please try again.' };
  }
  if (err?.code === 'P2002') {
    return { status: 409, message: 'A duplicate record with these details already exists.' };
  }
  if (err?.code === 'P2025') {
    return { status: 404, message: 'Requested record was not found.' };
  }
  if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(err?.code)) {
    return { status: 503, message: 'Database temporarily unavailable. Please retry shortly.' };
  }

  const rawStatus = err?.status || err?.statusCode || err?.http_code || 500;
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const isProd = process.env.NODE_ENV === 'production';
  const message =
    status >= 500 && isProd
      ? 'An unexpected server error occurred. Please try again.'
      : err?.message || err?.error?.message || 'Internal Server Error';

  return { status, message };
};

module.exports = (err, req, res, next) => {
  const { status, message } = mapErrorResponse(err);

  console.error(
    JSON.stringify({
      level: 'error',
      status,
      code: err?.code || null,
      method: req.method,
      path: req.originalUrl,
      message: err?.message || message,
      timestamp: new Date().toISOString(),
    })
  );

  if (process.env.NODE_ENV !== 'production' && err?.stack) {
    console.error(err.stack);
  }

  if (res.headersSent) {
    return next(err);
  }

  return res.status(status).json({
    success: false,
    message,
    ...(process.env.NODE_ENV !== 'production' && err?.stack && { stack: err.stack }),
  });
};
