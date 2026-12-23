import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  getFocusedAmountDraft,
  isZeroAmountText,
  parseBillingAmountInput,
} from '@/features/billing/utils/amount-input';

describe('Billing amount input UX & UI removals', () => {
  test('treats numeric and formatted zero amounts as clearable on focus', () => {
    assert.equal(isZeroAmountText(0), true);
    assert.equal(isZeroAmountText('0'), true);
    assert.equal(isZeroAmountText('0.00'), true);
    assert.equal(isZeroAmountText(' 0.0 '), true);
    assert.equal(isZeroAmountText('700'), false);
    assert.equal(isZeroAmountText(''), false);

    assert.equal(getFocusedAmountDraft(0), '');
    assert.equal(getFocusedAmountDraft('0'), '');
    assert.equal(getFocusedAmountDraft('0.00'), '');
    assert.equal(getFocusedAmountDraft(700), '700');
    assert.equal(getFocusedAmountDraft('125.50'), '125.50');
  });

  test('parses blank, negative, and valid numeric strings cleanly', () => {
    assert.equal(parseBillingAmountInput(''), 0);
    assert.equal(parseBillingAmountInput('   '), 0);
    assert.equal(parseBillingAmountInput('-5'), 0);
    assert.equal(parseBillingAmountInput('abc'), 0);
    assert.equal(parseBillingAmountInput('250'), 250);
    assert.equal(parseBillingAmountInput('125.50'), 125.5);
  });

  test('removes edit action from blacklist listing and refresh button from billing-new', () => {
    const blacklistTable = fs.readFileSync(
      path.join(process.cwd(), 'features', 'vehicle', 'blacklist', 'components', 'VehicleBlacklistTable.tsx'),
      'utf8',
    );
    const billingNewClient = fs.readFileSync(
      path.join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'billing-new', 'BillingNewClient.tsx'),
      'utf8',
    );

    assert.equal(blacklistTable.includes('Pencil'), false);
    assert.equal(blacklistTable.includes('editAction'), false);
    assert.equal(blacklistTable.includes('onEdit'), false);
    assert.equal(billingNewClient.includes('ताजा गर्नुहोस्'), false);
    assert.equal(billingNewClient.includes('RefreshCw'), false);
  });
});
