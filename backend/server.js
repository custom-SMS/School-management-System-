require('dotenv').config();
const express = require('express');
const path = require('path');
const prisma = require('./prisma');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./config/swagger');

//const { globalCacheMiddleware } = require('./middleware/globalCacheMiddleware');
const { apiLimiter } = require('./middleware/rateLimiter');
const {
  responseSanitizerMiddleware,
  globalErrorHandler,
  sendSafeError,
} = require('./utils/errorHandler');

const app = express();
const rawTrustProxy = process.env.TRUST_PROXY;
const trustProxy = rawTrustProxy !== undefined && rawTrustProxy !== ''
  ? (/^\d+$/.test(rawTrustProxy.trim()) ? Number(rawTrustProxy.trim()) : rawTrustProxy.trim())
  : 1;
app.set('trust proxy', trustProxy);
const PORT = process.env.PORT || 5000;

// Allowed frontend origins (must be explicit when credentials are enabled — '*' is not allowed)
const sanitizeOrigin = (urlStr) => {
  try {
    return new URL(urlStr.trim()).origin;
  } catch {
    return urlStr.trim().replace(/\/+$/, '');
  }
};

const defaultOrigins = 'http://localhost:5173,http://localhost:5174,http://localhost:3000,http://localhost:4173,https://school-management-system-iota-woad.vercel.app,https://biyyafschool.com,https://www.biyyafschool.com';
const rawOrigins = process.env.FRONTEND_URL ? `${process.env.FRONTEND_URL},${defaultOrigins}` : defaultOrigins;
const allowedOrigins = Array.from(new Set(rawOrigins.split(',').map(sanitizeOrigin)));

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser requests (Postman, mobile apps, server-to-server)
    if (!origin) return callback(null, true);

    const reqOrigin = sanitizeOrigin(origin);
    const isAllowed = allowedOrigins.includes(reqOrigin) || /\.vercel\.app$/.test(new URL(reqOrigin).hostname);

    if (isAllowed) {
      callback(null, true);
    } else {
      callback(new Error(`CORS policy blocked access from origin: ${origin}`));
    }
  },
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());
app.use(responseSanitizerMiddleware);

// Global rate limiter — 100 requests per minute per user (or IP when unauthenticated)
app.use('/api', apiLimiter);


// Swagger API Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});


// Connect to PostgreSQL database via Prisma
prisma.$connect()
  .then(async () => {
    console.log('PostgreSQL database connected via Prisma');
    // Ensure TeacherAssignment.sectionId exists even if Render deploys without running prisma migrate deploy
    if (process.env.NODE_ENV !== 'test' && require.main === module) {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "public"."TeacherAssignment" ADD COLUMN IF NOT EXISTS "sectionId" TEXT;`
        );
        await prisma.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS "TeacherAssignment_sectionId_idx" ON "public"."TeacherAssignment"("sectionId");`
        );
        await prisma.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS "TeacherAssignment_classId_sectionId_subjectId_academicYearId_idx" ON "public"."TeacherAssignment"("classId", "sectionId", "subjectId", "academicYearId");`
        );
        // Backfill legacy HomeRoomTeacher assignments from Section.homeroomTeacherId when sectionId is NULL
        await prisma.$executeRawUnsafe(`
          UPDATE "public"."TeacherAssignment" ta
          SET "sectionId" = s.id
          FROM "public"."Section" s
          WHERE ta."sectionId" IS NULL
            AND ta."assignmentType" = 'HomeRoomTeacher'
            AND s."classId" = ta."classId"
            AND s."homeroomTeacherId" = ta."teacherId"
            AND s."academicYearId" = ta."academicYearId";
        `);
      } catch (schemaErr) {
        console.warn('TeacherAssignment.sectionId startup check skipped:', schemaErr.message);
      }
    }
  })
  .catch(err => {
    console.error('Prisma connection error:', err.message || err);
    if (process.env.NODE_ENV !== 'test' && require.main === module) {
      process.exit(1); // Exit if DB connection fails when running standalone
    }
  });

// Global Redis cache for GET JSON responses (branch + role based)
// Must run after auth/branch middleware for the route to populate req.user + req.branchFilter.
// Route handlers will also attach a cache resource version (req.cacheResourceVersion).
// Temporarily disabled due to prisma import issues
//app.use(globalCacheMiddleware);

// Routes

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/branches', require('./routes/branchRoutes'));
app.use('/api/fees', require('./routes/feeRoutes'));
app.use('/api/classroom', require('./routes/classroomRoutes'));
app.use('/api/assignments', require('./routes/assignmentRoutes'));
app.use('/api/teachers', require('./routes/teacherRoutes'));
app.use('/api/students', require('./routes/studentRoutes'));
app.use('/api/stats', require('./routes/statsRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/academic-years', require('./routes/academicYearRoutes'));
app.use('/api/semesters', require('./routes/semesterRoutes'));
app.use('/api/subjects', require('./routes/subjectRoutes'));
app.use('/api/timetables', require('./routes/timetableRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/report-cards', require('./routes/reportCardRoutes'));
app.use('/api/audit-logs', require('./routes/auditLogRoutes'));
app.use('/api/uploads', require('./routes/uploadRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/employees', require('./routes/employeeRoutes'));
app.use('/api/email', require('./routes/email'));
app.use('/api/settings', require('./routes/settingsRoutes'));
app.use('/api/coursework', require('./routes/courseWorkRoutes'));
app.use('/api', require('./routes/websiteRoutes'));



// Serve uploaded documents statically.
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health check & Neon DB keep-warm endpoint
app.get('/api/health', async (req, res) => {
  try {
    const startTime = Date.now();
    await prisma.academicYear.findFirst({ select: { id: true } });
    const latency = Date.now() - startTime;
    res.status(200).json({
      status: 'ok',
      db: 'connected',
      latencyMs: latency,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return sendSafeError(res, err, {
      status: 503,
      context: 'GET /api/health',
      fallbackMessage: 'Service temporarily unavailable. Please try again shortly.',
    });
  }
});

// Warm endpoint — keeps Neon compute active without heavy queries
app.get('/api/warm', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'warmed', timestamp: new Date().toISOString() });
  } catch (err) {
    return sendSafeError(res, err, {
      status: 500,
      context: 'GET /api/warm',
    });
  }
});

app.get('/', (req, res) => {
  res.send('School Management System API');
});

// Global error handler — must be last middleware.
// Catches any unhandled errors from route handlers and prevents raw Prisma errors
// (which contain DB hostnames, file paths, stack traces) from reaching the client.
app.use(globalErrorHandler);

// Start server only when executed directly (not when required by tests)
if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT} bound to 0.0.0.0`);
  });

  server.on('error', (err) => {
    console.error('Server failed to bind to port:', err);
    process.exit(1);
  });
}

module.exports = app;

