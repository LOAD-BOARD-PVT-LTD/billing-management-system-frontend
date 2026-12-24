import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { describe, test } from 'node:test';
import { PaymentSection } from '@/features/billing/components/create-bill/PaymentSection';
import {
  getFocusedAmountDraft,
  isZeroAmountText,
  parseBillingAmountInput,
} from '@/features/billing/utils/amount-input';
import { renderComponentHtml } from '@/tests/helpers/ui-test-utils';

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

  test('reserves a fixed-height status slot in PaymentSection so outer size stays stable across enabled/disabled states', () => {
    const reason = 'रसीदमा समावेश गर्न कम्तीमा एउटा शुल्क चयन गर्नुहोस् वा Manual शुल्क थप्नुहोस्।';
    const enabledHtml = renderComponentHtml(
      createElement(PaymentSection, {
        total: 1000,
        discount: 0,
        onDiscountChange: () => {},
        onSave: () => {},
        isSaving: false,
        isCheckingDuplicate: false,
        disabledReason: null,
        error: null,
      }),
    );
    const disabledHtml = renderComponentHtml(
      createElement(PaymentSection, {
        total: 0,
        discount: 0,
        onDiscountChange: () => {},
        onSave: () => {},
        isSaving: false,
        isCheckingDuplicate: false,
        disabledReason: reason,
        error: null,
      }),
    );

    assert.ok(enabledHtml.includes('h-5 min-w-0 items-center border-t pt-0.5 text-[11px] leading-4 select-none border-transparent text-transparent'));
    assert.equal(enabledHtml.includes('role="status"'), false);
    assert.ok(enabledHtml.includes('min-w-[142px]'));

    assert.ok(disabledHtml.includes('h-5 min-w-0 items-center border-t pt-0.5 text-[11px] leading-4 border-border text-amber-800'));
    assert.ok(disabledHtml.includes('role="status"'));
    assert.ok(disabledHtml.includes('min-w-0 truncate'));
    assert.ok(disabledHtml.includes(`title="सेभ गर्दा यी कुरा सच्याउनुहोस्: ${reason}"`));
    assert.ok(disabledHtml.includes('min-w-[142px]'));
  });
});
