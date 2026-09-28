/**
 * SMS Debug Script
 * Usage: node scripts/testSms.js <phone_number>
 * Example: node scripts/testSms.js 0912345678
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const axios = require('axios');

// ─── Config ───────────────────────────────────────────────────────────────────
const TEST_PHONE = process.argv[2] || '0912345678'; // override via CLI arg
const TEST_MESSAGE = 'Test SMS from School Management System. Please ignore.';

// ─── Phone formatter (mirrors smsService.js) ──────────────────────────────────
const formatPhoneNumber = (phone) => {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('251') && digits.length === 12) return digits;
  if ((digits.startsWith('09') || digits.startsWith('07')) && digits.length === 10)
    return '251' + digits.substring(1);
  if ((digits.startsWith('9') || digits.startsWith('7')) && digits.length === 9)
    return '251' + digits;
  return null;
};

// ─── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log('\n==============================');
  console.log('  SMS Debug Script');
  console.log('==============================\n');

  // 1. Check API key
  const apiKey = process.env.SMS_API_KEY?.trim();
  if (!apiKey) {
    console.error('FAIL: SMS_API_KEY is missing from .env');
    process.exit(1);
  }
  console.log(`OK: API Key found: ${apiKey.substring(0, 6)}...${apiKey.slice(-4)}`);

  // 2. Format phone
  const msisdn = formatPhoneNumber(TEST_PHONE);
  if (!msisdn) {
    console.error(`FAIL: Phone number "${TEST_PHONE}" could not be formatted to a valid Ethiopian number.`);
    console.error('   Expected formats: 09xxxxxxxx, 07xxxxxxxx, 2519xxxxxxxx, 9xxxxxxxx');
    process.exit(1);
  }
  console.log(`OK: Phone formatted: ${TEST_PHONE} -> ${msisdn}`);

  // 3. Send SMS
  console.log(`\nSending SMS to ${msisdn}...`);
  console.log(`   Message: "${TEST_MESSAGE}"`);
  console.log(`   Endpoint: https://smsethiopia.com/api/sms/send\n`);

  try {
    const response = await axios.post(
      'https://smsethiopia.com/api/sms/send',
      { msisdn, text: TEST_MESSAGE },
      {
        headers: {
          'KEY': apiKey,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      }
    );

    console.log('API Response:');
    console.log('   Status Code:', response.status);
    console.log('   Body:', JSON.stringify(response.data, null, 2));

    if (response.data?.status === 'success') {
      console.log('\nSUCCESS: SMS sent successfully!');
    } else {
      console.error('\nWARN: API responded but reported a failure. Check the body above.');
    }
  } catch (error) {
    console.error('\nFAIL: Request failed!');
    if (error.response) {
      console.error('   Status Code:', error.response.status);
      console.error('   Response Body:', JSON.stringify(error.response.data, null, 2));
    } else {
      console.error('   Error:', error.message);
    }
    process.exit(1);
  }
})();
