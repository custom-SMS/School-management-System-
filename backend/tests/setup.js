const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// 1. Paths to environment files
const testEnvPath = path.resolve(__dirname, '../.env.test');
const defaultEnvPath = path.resolve(__dirname, '../.env');

// 2. Read production DATABASE_URL to verify tests never touch it
let defaultDbUrl = '';
if (fs.existsSync(defaultEnvPath)) {
  try {
    const parsed = dotenv.parse(fs.readFileSync(defaultEnvPath));
    defaultDbUrl = parsed.DATABASE_URL || '';
  } catch (err) {
    // Ignore parse error
  }
}

// 3. Load .env.test with override: true
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: true });
} else {
  // If .env.test does not exist, set dummy database URL so tests NEVER fall back to production .env
  process.env.DATABASE_URL = 'postgresql://blocked_no_test_db:blocked@127.0.0.1:5432/sms_test_not_configured';
}

process.env.NODE_ENV = 'test';

// 4. Critical Safety Guard: Abort if DATABASE_URL matches production
const activeDbUrl = process.env.DATABASE_URL || '';
if (activeDbUrl && defaultDbUrl && activeDbUrl === defaultDbUrl) {
  const errorMsg = [
    '',
    '='.repeat(70),
    '🛑 [CRITICAL SAFETY GUARD] TEST EXECUTION BLOCKED',
    '='.repeat(70),
    'DATABASE_URL in test environment matches the primary/production database!',
    'To protect your data, tests are strictly prohibited from running against this database.',
    '',
    'How to set up your test database:',
    '1. Create a separate database (e.g., Neon branch, local Postgres, or Docker)',
    '2. Add its connection string to backend/.env.test:',
    '   DATABASE_URL="postgresql://.../sms_test"',
    '3. Push schema to it: dotenv -e .env.test -- npx prisma db push',
    '='.repeat(70),
    ''
  ].join('\n');

  console.error(errorMsg);
  throw new Error('SAFETY_GUARD: Attempted to run tests against the production database.');
}
