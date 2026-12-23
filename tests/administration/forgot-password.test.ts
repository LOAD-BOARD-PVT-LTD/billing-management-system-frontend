import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { apiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { endpoints } from '@/lib/api/endpoints';
import {
  submitForgotPasswordRequest,
  submitResetPasswordRequest,
} from '@/features/auth/components/ForgotPasswordDialog';
import { LoginFields } from '@/features/auth/components/LoginFields';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('Forgot Password flow (#63)', () => {
  const originalPost = apiClient.post;

  afterEach(() => {
    apiClient.post = originalPost;
  });

  test('LoginFields renders an enabled Forgot password button without aria-disabled="true"', () => {
    const html = renderComponentHtml(
      createElement(LoginFields, {
        formData: { email: 'user@example.com', password: '' },
        errors: {},
        showPassword: false,
        capsLockWarning: false,
        hasValidEmail: true,
        hasValidPassword: false,
        handleInputChange: () => {},
        handleKeyDown: () => {},
        setShowPassword: () => {},
        isSubmitting: false,
      }),
    );

    assertContainsText(html, 'Forgot password?');
    assertExcludesText(html, 'aria-disabled="true"');
  });

  test('submitForgotPasswordRequest validates email, posts to auth/forgot-password, and handles 200 and 404 fallback', async () => {
    const invalid = await submitForgotPasswordRequest('not-an-email');
    assert.equal(invalid.kind, 'error');

    let calledPath = '';
    apiClient.post = async <T>(path: string): Promise<T> => {
      calledPath = path;
      return { message: 'Reset instructions sent', tokenRequired: true } as T;
    };
    const sent = await submitForgotPasswordRequest('user@example.com');
    assert.equal(calledPath, endpoints.auth.forgotPassword);
    assert.equal(sent.kind, 'sent');
    if (sent.kind === 'sent') {
      assert.equal(sent.tokenRequired, true);
    }

    apiClient.post = async () => {
      throw new ApiError('Request failed (404): Not Found', 404);
    };
    const unsupported = await submitForgotPasswordRequest('user@example.com');
    assert.equal(unsupported.kind, 'unsupported');
    assert.ok(unsupported.message.includes('Admin'));
  });

  test('submitResetPasswordRequest posts token and newPassword to auth/reset-password', async () => {
    let postedBody: unknown = null;
    apiClient.post = async <T>(path: string, body?: unknown): Promise<T> => {
      assert.equal(path, endpoints.auth.resetPassword);
      postedBody = body;
      return { message: 'Password updated' } as T;
    };

    const badPass = await submitResetPasswordRequest({
      email: 'user@example.com',
      token: '123456',
      newPassword: 'short',
    });
    assert.equal(badPass.ok, false);

    const okRes = await submitResetPasswordRequest({
      email: 'user@example.com',
      token: '123456',
      newPassword: 'newStrongPassword123',
    });
    assert.equal(okRes.ok, true);
    assert.deepEqual(postedBody, {
      email: 'user@example.com',
      token: '123456',
      newPassword: 'newStrongPassword123',
    });
  });
});
