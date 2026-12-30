import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  INVALID_HOTLINE_NUMBER_ERROR_EN,
  INVALID_PHONE_NUMBER_ERROR,
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  REQUIRED_PHONE_NUMBER_ERROR,
  isValidPhoneNumber,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { validateBillingEntity } from '@/features/administration/billing-entities/schemas/billing-entity.schema';

describe('Phone and mobile number validation utility', () => {
  test('accepts valid 10-digit mobile numbers starting with 9 in English and Nepali digits, and landlines only with allowHotline', () => {
    for (const valid of [
      '9841234567',
      '9701234567',
      '9611234567',
      '९८४१२३४५६७',
    ]) {
      assert.equal(isValidPhoneNumber(valid), true, `Expected ${valid} to be valid`);
      assert.equal(validatePhoneNumber(valid), null);
    }

    for (const landline of [
      '057-522338',
      '०५७-५२२३३८',
      '057-520670',
      '०५७-५२०६७०',
      '057 522338',
      '057522338',
      '01-5195477',
      '०१-५१९५४७७',
      '01 5195477',
      '015195477',
      '01-4123456',
    ]) {
      assert.equal(isValidPhoneNumber(landline), false, `Expected ${landline} to require allowHotline/allowLandline`);
      assert.equal(isValidPhoneNumber(landline, { allowHotline: true }), true, `Expected ${landline} to be valid with allowHotline`);
      assert.equal(validatePhoneNumber(landline, { allowHotline: true }), null);
    }
  });

  test('rejects non-9 10-digit numbers, landlines by default, 977/+977 country codes, international codes, wrong lengths, and repeated/zero dummy digits', () => {
    for (const invalid of [
      '',
      '   ',
      'abc',
      '12345',
      '0141234567',
      '8841234567',
      '0000000000',
      '1111111111',
      '9999999999',
      '01-0000000',
      '057-000000',
      '057000000',
      '98412345678',
      '984123456',
      '057-52233',
      '01-519547',
      '+977-9841234567',
      '+9779841234567',
      '+977 9841234567',
      '009779841234567',
      '977-9841234567',
      '9779841234567',
      '9779827786640',
      '+977-57-520670',
      '+97712345',
      '+14155552671',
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
    assert.equal(
      validatePhoneNumber('invalid', { allowHotline: true, invalidMessage: INVALID_HOTLINE_NUMBER_ERROR_EN }),
      INVALID_HOTLINE_NUMBER_ERROR_EN,
    );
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

  test('sanitizePhoneNumberInput strips non-digits for mobile by default, preserves area-code hyphen when allowHotline is true, converts Nepali numerals, and preserves >10 digits so invalid pasted numbers fail visibly (FE-30)', () => {
    assert.equal(PHONE_NUMBER_MAX_LENGTH, 10);
    assert.equal(sanitizePhoneNumberInput('96088546203'), '96088546203');
    assert.equal(sanitizePhoneNumberInput('+977-9841234567'), '9779841234567');
    assert.equal(sanitizePhoneNumberInput('98abc41-23 45679'), '98412345679');
    assert.equal(sanitizePhoneNumberInput('९८४१२३४५६७८९'), '984123456789');
    assert.equal(sanitizePhoneNumberInput('057-', { allowHotline: true }), '057-');
    assert.equal(sanitizePhoneNumberInput('057-52233899', { allowHotline: true }), '057-522338');
    assert.equal(sanitizePhoneNumberInput('०५७-५२२३३८', { allowHotline: true }), '057-522338');
    assert.equal(sanitizePhoneNumberInput('01-51954779', { allowHotline: true }), '01-5195477');
    assert.equal(sanitizePhoneNumberInput('057522338', { allowHotline: true }), '057522338');
    assert.equal(sanitizePhoneNumberInput('9841'), '9841');
    assert.equal(sanitizePhoneNumberInput('abc+!@#'), '');
    assert.equal(sanitizePhoneNumberInput(''), '');
  });

  test('all phone input forms enforce live in-field sanitization and immediate inline validation (with BranchForm allowing >10 pasted chars to fail visibly)', () => {
    const phoneInputComponents = [
      ['features', 'billing', 'components', 'create-bill', 'VehiclePhoneUpdateDialog.tsx'],
      ['features', 'administration', 'branches', 'components', 'BranchForm.tsx'],
      ['features', 'administration', 'billing-entities', 'components', 'BillingEntityForm.tsx'],
      ['features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx'],
      ['features', 'notifications', 'components', 'SmsProviderSettingsControl.tsx'],
      ['features', 'platform', 'components', 'OrganizationFormPanel.tsx'],
      ['features', 'platform', 'components', 'TenantOnboardingPage.tsx'],
    ] as const;

    for (const segments of phoneInputComponents) {
      const source = readWorkspaceFile(...segments);
      const fileLabel = segments.join('/');
      assert.ok(source.includes('sanitizePhoneNumberInput('), `${fileLabel} must sanitize phone input while typing`);
      if (fileLabel !== 'features/administration/branches/components/BranchForm.tsx') {
        assert.ok(source.includes('PHONE_NUMBER_MAX_LENGTH'), `${fileLabel} must enforce PHONE_NUMBER_MAX_LENGTH`);
      } else {
        assert.equal(source.includes('maxLength={PHONE_NUMBER_MAX_LENGTH}'), false, `${fileLabel} must not silently truncate pasted >10-digit numbers`);
      }
      assert.ok(source.includes('validatePhoneNumber('), `${fileLabel} must validate phone number live`);
      assert.ok(source.includes('aria-invalid='), `${fileLabel} must expose aria-invalid while typing`);
      assert.equal(source.includes('[0-9]{10}'), false, `${fileLabel} must not block landlines or Nepali numerals with [0-9]{10} pattern`);
    }
  });

  test('BillingEntity validation requires 10-digit mobile starting with 9 for phoneNumber and accepts landline for hotlineNumber', () => {
    const error = validateBillingEntity({
      entity: 'नारायणी यातायात व्यवसायी संघ',
      registrationNumber: '८/०३८.०३९',
      panNumber: '६०११६८०५१',
      contactPerson: 'राम बहादुर',
      email: 'info@narayanisangh.com',
      phoneNumber: '९८४१२३४५६७',
      hotlineNumber: '०५७-५२०६७०',
      website: '',
      address: 'हेटौंडा -४, पारिजातपथ',
      status: 'ACTIVE',
      isDefault: true,
    });
    assert.equal(error, null);
  });
});
