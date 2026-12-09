import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  INVALID_PHONE_NUMBER_ERROR,
  INVALID_PHONE_NUMBER_ERROR_EN,
  REQUIRED_PHONE_NUMBER_ERROR,
  isValidPhoneNumber,
  validatePhoneNumber,
} from '@/lib/validation/phone';

describe('Modern phone number validation utility', () => {
  test('accepts valid Nepal mobile numbers in English, Nepali digits, and +977 format', () => {
    for (const valid of [
      '9841234567',
      '9701234567',
      '9611234567',
      '९८४१२३४५६७',
      '+977-9841234567',
      '+977 9841234567',
      '009779841234567',
      '977-9841234567',
    ]) {
      assert.equal(isValidPhoneNumber(valid), true, `Expected ${valid} to be valid`);
      assert.equal(validatePhoneNumber(valid), null);
    }
  });

  test('accepts valid Nepal landlines and hotlines when enabled', () => {
    for (const landline of [
      '01-4123456',
      '057-520670',
      '+977-57-520670',
      '+977-1-4123456',
      '०५७-५२०६७०',
    ]) {
      assert.equal(isValidPhoneNumber(landline), true, `Expected landline ${landline} to be valid`);
    }

    assert.equal(isValidPhoneNumber('16600112345'), false);
    assert.equal(isValidPhoneNumber('16600112345', { allowHotline: true }), true);
    assert.equal(isValidPhoneNumber('18105001234', { allowHotline: true }), true);
  });

  test('accepts valid international E.164 numbers', () => {
    for (const intl of ['+14155552671', '+919876543210', '+44 20 7946 0958']) {
      assert.equal(isValidPhoneNumber(intl), true, `Expected international ${intl} to be valid`);
    }
  });

  test('rejects letters, malformed punctuation, wrong lengths, and repeated-digit dummy numbers', () => {
    for (const invalid of [
      '',
      '   ',
      'abc',
      '12345',
      '0000000000',
      '1111111111',
      '9999999999',
      '9123456789',
      '98412345678',
      '+97712345',
      '98412abc67',
      '++9779841234567',
      '9841+234567',
    ]) {
      assert.equal(isValidPhoneNumber(invalid), false, `Expected ${invalid} to be invalid`);
    }
  });

  test('validatePhoneNumber enforces optional vs required modes and custom messages', () => {
    assert.equal(validatePhoneNumber('', { required: false }), null);
    assert.equal(validatePhoneNumber('   ', { required: false }), null);
    assert.equal(validatePhoneNumber('', { required: true }), REQUIRED_PHONE_NUMBER_ERROR);
    assert.equal(validatePhoneNumber('12345'), INVALID_PHONE_NUMBER_ERROR);
    assert.equal(
      validatePhoneNumber('12345', { invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN }),
      INVALID_PHONE_NUMBER_ERROR_EN,
    );
  });
});
