import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  INVALID_PHONE_NUMBER_ERROR,
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  REQUIRED_PHONE_NUMBER_ERROR,
  isValidPhoneNumber,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Strict 10-digit phone number validation utility', () => {
  test('accepts valid 10-digit phone numbers in English and Nepali digits', () => {
    for (const valid of [
      '9841234567',
      '9701234567',
      '9611234567',
      '0141234567',
      '९८४१२३४५६७',
    ]) {
      assert.equal(isValidPhoneNumber(valid), true, `Expected ${valid} to be valid`);
      assert.equal(validatePhoneNumber(valid), null);
    }
  });

  test('rejects 977/+977 country codes, international E.164 codes, landlines/hotlines not 10 digits, punctuation, letters, wrong lengths, and repeated digits', () => {
    for (const invalid of [
      '',
      '   ',
      'abc',
      '12345',
      '0000000000',
      '1111111111',
      '9999999999',
      '98412345678',
      '984123456',
      '+977-9841234567',
      '+9779841234567',
      '+977 9841234567',
      '009779841234567',
      '977-9841234567',
      '9779841234567',
      '+977-57-520670',
      '+97712345',
      '+14155552671',
      '057-520670',
      '01-4123456',
      '98412-34567',
      '9841 234567',
      '98412abc67',
      '++9779841234567',
      '9841+234567',
    ]) {
      assert.equal(isValidPhoneNumber(invalid), false, `Expected ${invalid} to be invalid`);
    }

    assert.equal(isValidPhoneNumber('16600112345', { allowHotline: true }), false);
    assert.equal(isValidPhoneNumber('18105001234', { allowHotline: true }), false);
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

  test('sanitizePhoneNumberInput strips non-digits, converts Nepali numerals, and caps at 10 digits while typing', () => {
    assert.equal(PHONE_NUMBER_MAX_LENGTH, 10);
    assert.equal(sanitizePhoneNumberInput('96088546203'), '9608854620');
    assert.equal(sanitizePhoneNumberInput('+977-9841234567'), '9779841234');
    assert.equal(sanitizePhoneNumberInput('98abc41-23 45679'), '9841234567');
    assert.equal(sanitizePhoneNumberInput('९८४१२३४५६७८९'), '9841234567');
    assert.equal(sanitizePhoneNumberInput('9841'), '9841');
    assert.equal(sanitizePhoneNumberInput('abc+!@#'), '');
    assert.equal(sanitizePhoneNumberInput(''), '');
  });

  test('all phone input forms enforce live in-field sanitization, 10-digit cap, and immediate inline validation', () => {
    const phoneInputComponents = [
      ['features', 'billing', 'components', 'create-bill', 'VehiclePhoneUpdateDialog.tsx'],
      ['features', 'administration', 'branches', 'components', 'BranchForm.tsx'],
      ['features', 'administration', 'billing-entities', 'components', 'BillingEntityForm.tsx'],
      ['features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx'],
      ['features', 'notifications', 'components', 'SmsProviderSettingsControl.tsx'],
      ['features', 'platform', 'components', 'OrganizationFormDialog.tsx'],
      ['features', 'platform', 'components', 'TenantOnboardingDialog.tsx'],
    ] as const;

    for (const segments of phoneInputComponents) {
      const source = readWorkspaceFile(...segments);
      const fileLabel = segments.join('/');
      assert.ok(source.includes('sanitizePhoneNumberInput('), `${fileLabel} must sanitize phone input while typing`);
      assert.ok(source.includes('PHONE_NUMBER_MAX_LENGTH'), `${fileLabel} must enforce PHONE_NUMBER_MAX_LENGTH`);
      assert.ok(source.includes('validatePhoneNumber('), `${fileLabel} must validate phone number live`);
      assert.ok(source.includes('aria-invalid='), `${fileLabel} must expose aria-invalid while typing`);
    }
  });
});
