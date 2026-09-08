module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  verbose: true,
  forceExit: true,
  clearMocks: true,
  testTimeout: 30000,
  setupFiles: ['<rootDir>/tests/setup.js'],
};
