const crypto = require('crypto');

const GENERIC_SERVER_ERROR_MESSAGE = 'An unexpected error occurred.';
const GENERIC_CLIENT_ERROR_MESSAGE = 'Request could not be processed.';
const DB_UNAVAILABLE_MESSAGE = 'Service temporarily unavailable. Please try again shortly.';

const PRISMA_ERROR_NAMES = new Set([
  'PrismaClientKnownRequestError',
  'PrismaClientUnknownRequestError',
  'PrismaClientValidationError',
  'PrismaClientInitializationError',
  'PrismaClientRustPanicError',
]);

const RUNTIME_ERROR_NAMES = new Set([
  'TypeError',
  'ReferenceError',
  'RangeError',
  'SyntaxError',
  'EvalError',
  'URIError',
]);

const LEAK_PATTERNS = [
  /Invalid\s+`?prisma\./i,
  /PrismaClient[A-Za-z]*Error/i,
  /\binvocation in\b/i,
  /\bquery graph construction\b/i,
  /\bAssertionError\(/i,
  /\bprisma\.[a-zA-Z0-9_]+\./i,
  /\/opt\/[a-zA-Z0-9_./-]+/i,
  /\/home\/[a-zA-Z0-9_./-]+/i,
  /[A-Za-z]:\\(?:Users|app|src|opt|var|home)\\[^\s"']+/i,
  /(?:\/|\\)(?:backend|src)(?:\/|\\)(?:controllers|routes|middleware|utils|services|prisma)(?:\/|\\)/i,
  /node_modules(?:\/|\\)/i,
  /\.js:\d+:\d+/,
  /\n\s+at\s+\S+\s+\(/,
  /Can't reach database server/i,
  /\b(?:ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)\b/,
  /\bArgument\s+`?[a-zA-Z0-9_]+`?\s+(?:is missing|must not be|expected)/i,
  /\bUnknown argument\s+`?[a-zA-Z0-9_]+`?/i,
];

function generateReferenceId() {
  return `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function containsSensitiveLeak(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  return LEAK_PATTERNS.some((pattern) => pattern.test(value));
}

function isDatabaseUnavailableError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 'P1001' || err.code === 'P1002' || err.code === 'ECONNREFUSED') {
    return true;
  }
  const msg = typeof err.message === 'string' ? err.message : '';
  return msg.includes("Can't reach database");
}

function isPrismaOrInternalError(err) {
  if (!err) return true;
  if (typeof err !== 'object') return containsSensitiveLeak(String(err));

  if (PRISMA_ERROR_NAMES.has(err.name) || Boolean(err.clientVersion)) {
    return true;
  }
  if (typeof err.code === 'string' && /^P\d{4}$/.test(err.code)) {
    return true;
  }
  if (RUNTIME_ERROR_NAMES.has(err.name)) {
    return true;
  }
  if (isDatabaseUnavailableError(err)) {
    return true;
  }
  const msg = typeof err.message === 'string' ? err.message : '';
  return containsSensitiveLeak(msg);
}

/**
 * Send a sanitized HTTP error response while logging the full error server-side.
 * Never exposes Prisma invocation details, source paths, stack traces, or schema info.
 */
function sendSafeError(res, err, options = {}) {
  const {
    status = 500,
    context = '',
    fallbackMessage = status >= 500 ? GENERIC_SERVER_ERROR_MESSAGE : GENERIC_CLIENT_ERROR_MESSAGE,
    allowSafeMessage = false,
  } = options;

  const referenceId = generateReferenceId();
  console.error(`[${referenceId}]${context ? ` [${context}]` : ''}`, err);

  if (isDatabaseUnavailableError(err)) {
    return res.status(503).json({
      message: DB_UNAVAILABLE_MESSAGE,
      referenceId,
    });
  }

  if (
    err?.isOperational === true &&
    typeof err?.message === 'string' &&
    err.message.trim().length > 0 &&
    !isPrismaOrInternalError(err) &&
    !containsSensitiveLeak(err.message)
  ) {
    const opStatus = Number.isInteger(err.statusCode) ? err.statusCode : (Number.isInteger(err.status) ? err.status : 400);
    return res.status(opStatus).json({
      message: err.message,
      referenceId,
    });
  }

  if (
    allowSafeMessage &&
    !isPrismaOrInternalError(err) &&
    typeof err?.message === 'string' &&
    err.message.trim().length > 0 &&
    !containsSensitiveLeak(err.message)
  ) {
    return res.status(status).json({
      message: err.message,
      referenceId,
    });
  }

  const resolvedStatus = status >= 500 ? 500 : status;
  return res.status(resolvedStatus).json({
    message: fallbackMessage,
    referenceId,
  });
}

/**
 * Belt-and-suspenders response sanitizer middleware: scrubs accidental stack traces,
 * source paths, or ORM error payloads on >= 400 JSON responses before sending to client.
 */
function responseSanitizerMiddleware(req, res, next) {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      const hasRawStack = 'stack' in body || (typeof body.details === 'string' && containsSensitiveLeak(body.details));
      const hasLeakyMessage = typeof body.message === 'string' && containsSensitiveLeak(body.message);
      const hasLeakyError = typeof body.error === 'string' && containsSensitiveLeak(body.error);

      if (hasRawStack || hasLeakyMessage || hasLeakyError) {
        const referenceId = body.referenceId || generateReferenceId();
        console.error(`[${referenceId}] Scrubbed sensitive error response on ${req.method} ${req.originalUrl}`, {
          statusCode: res.statusCode,
          originalMessage: body.message || body.error,
        });
        return originalJson({
          message: res.statusCode >= 500 ? GENERIC_SERVER_ERROR_MESSAGE : GENERIC_CLIENT_ERROR_MESSAGE,
          referenceId,
        });
      }
    }
    return originalJson(body);
  };
  next();
}

/**
 * Global Express error-handling middleware (4-arg signature).
 */
function globalErrorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err?.status === 400 && 'body' in err)) {
    return res.status(400).json({ message: 'Invalid JSON request body.' });
  }

  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Request payload is invalid or exceeds the allowed size limit.' });
  }

  return sendSafeError(res, err, {
    status: 500,
    context: `${req.method} ${req.originalUrl}`,
  });
}

module.exports = {
  GENERIC_SERVER_ERROR_MESSAGE,
  GENERIC_CLIENT_ERROR_MESSAGE,
  DB_UNAVAILABLE_MESSAGE,
  generateReferenceId,
  containsSensitiveLeak,
  isDatabaseUnavailableError,
  isPrismaOrInternalError,
  sendSafeError,
  responseSanitizerMiddleware,
  globalErrorHandler,
};
