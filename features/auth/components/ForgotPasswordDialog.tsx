'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';
import { AlertCircle, CheckCircle2, Info, KeyRound, Mail } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/u;

export type ForgotPasswordOutcome =
  | { kind: 'sent'; message: string; tokenRequired?: boolean }
  | { kind: 'unsupported'; message: string }
  | { kind: 'error'; message: string };

export async function submitForgotPasswordRequest(email: string): Promise<ForgotPasswordOutcome> {
  const normalizedEmail = email.trim();
  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    return {
      kind: 'error',
      message: 'मान्य इमेल ठेगाना लेख्नुहोस्।',
    };
  }

  try {
    const response = await apiClient.post<{
      message?: string;
      tokenRequired?: boolean;
      resetTokenRequired?: boolean;
    }>(endpoints.auth.forgotPassword, { email: normalizedEmail });

    return {
      kind: 'sent',
      message: response?.message?.trim()
        || 'यदि यो इमेल प्रणालीमा दर्ता छ भने पासवर्ड रिसेट निर्देशन पठाइएको छ।',
      tokenRequired: Boolean(response?.tokenRequired ?? response?.resetTokenRequired),
    };
  } catch (error) {
    const status = isApiError(error) ? error.status : undefined;
    const isUnsupported =
      status === 404
      || status === 405
      || status === 501
      || (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message));

    if (isUnsupported) {
      return {
        kind: 'unsupported',
        message:
          'स्वचालित इमेल/OTP पासवर्ड रिसेट सेवा हाल सर्भरमा सक्रिय छैन। पासवर्ड रिसेट गर्न कृपया आफ्नो प्रणाली प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।',
      };
    }

    return {
      kind: 'error',
      message: error instanceof Error && error.message.trim()
        ? error.message
        : 'पासवर्ड रिसेट अनुरोध पठाउन सकिएन। कृपया पुनः प्रयास गर्नुहोस्।',
    };
  }
}

export async function submitResetPasswordRequest(input: {
  email: string;
  token: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  const email = input.email.trim();
  const token = input.token.trim();
  const newPassword = input.newPassword;

  if (!EMAIL_PATTERN.test(email)) {
    return { ok: false, message: 'मान्य इमेल ठेगाना लेख्नुहोस्।' };
  }
  if (!token) {
    return { ok: false, message: 'रिसेट टोकन वा OTP कोड लेख्नुहोस्।' };
  }
  if (newPassword.length < 8) {
    return { ok: false, message: 'नयाँ पासवर्ड कम्तीमा ८ वर्णको हुनुपर्छ।' };
  }

  try {
    const response = await apiClient.post<{ message?: string }>(endpoints.auth.resetPassword, {
      email,
      token,
      newPassword,
    });
    return {
      ok: true,
      message: response?.message?.trim() || 'पासवर्ड सफलतापूर्वक परिवर्तन भयो। अब नयाँ पासवर्डले लगइन गर्नुहोस्।',
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message.trim()
        ? error.message
        : 'पासवर्ड परिवर्तन गर्न सकिएन। टोकन जाँच गरी पुनः प्रयास गर्नुहोस्।',
    };
  }
}

export interface ForgotPasswordDialogProps {
  open: boolean;
  initialEmail?: string;
  onOpenChange: (open: boolean) => void;
}

export function ForgotPasswordDialog({
  open,
  initialEmail = '',
  onOpenChange,
}: ForgotPasswordDialogProps) {
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [outcome, setOutcome] = useState<ForgotPasswordOutcome | null>(null);
  const [resetMessage, setResetMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEmail(initialEmail);
    setStep('request');
    setToken('');
    setNewPassword('');
    setConfirmPassword('');
    setOutcome(null);
    setResetMessage(null);
  }, [initialEmail, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setEmail(initialEmail);
      setStep('request');
      setToken('');
      setNewPassword('');
      setConfirmPassword('');
      setOutcome(null);
      setResetMessage(null);
    }
    onOpenChange(nextOpen);
  };

  const handleRequestSubmit = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setOutcome(null);
    try {
      const result = await submitForgotPasswordRequest(email);
      setOutcome(result);
      if (result.kind === 'sent' && result.tokenRequired) {
        setStep('reset');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetSubmit = async () => {
    if (isLoading) return;
    if (newPassword !== confirmPassword) {
      setResetMessage({ ok: false, text: 'नयाँ पासवर्ड र पुष्टि पासवर्ड मिल्नुपर्छ।' });
      return;
    }
    setIsLoading(true);
    setResetMessage(null);
    try {
      const result = await submitResetPasswordRequest({ email, token, newPassword });
      setResetMessage({ ok: result.ok, text: result.message });
    } finally {
      setIsLoading(false);
    }
  };

  const handleEnterKey = (event: KeyboardEvent<HTMLInputElement>, action: () => Promise<void>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void action();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
            पासवर्ड रिसेट गर्नुहोस्
          </DialogTitle>
          <DialogDescription>
            {step === 'request'
              ? 'आफ्नो दर्ता भएको इमेल ठेगाना लेख्नुहोस्। पासवर्ड रिसेट निर्देशन वा टोकन पठाइनेछ।'
              : 'प्राप्त रिसेट टोकन/OTP र नयाँ पासवर्ड प्रविष्ट गर्नुहोस्।'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="forgot-password-email">इमेल ठेगाना</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="forgot-password-email"
                type="email"
                autoComplete="email"
                value={email}
                disabled={isLoading}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setOutcome(null);
                }}
                onKeyDown={(event) => handleEnterKey(event, step === 'request' ? handleRequestSubmit : handleResetSubmit)}
                placeholder="name@example.com"
                className="pl-9"
              />
            </div>
          </div>

          {step === 'reset' ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="forgot-password-token">रिसेट टोकन / OTP</Label>
                <Input
                  id="forgot-password-token"
                  value={token}
                  disabled={isLoading}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="इमेल/SMS मा प्राप्त टोकन"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="forgot-password-new">नयाँ पासवर्ड</Label>
                <Input
                  id="forgot-password-new"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  disabled={isLoading}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="कम्तीमा ८ वर्ण"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="forgot-password-confirm">नयाँ पासवर्ड पुष्टि</Label>
                <Input
                  id="forgot-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  disabled={isLoading}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  onKeyDown={(event) => handleEnterKey(event, handleResetSubmit)}
                  placeholder="पासवर्ड पुनः लेख्नुहोस्"
                />
              </div>
            </>
          ) : null}

          {outcome ? (
            <div
              role={outcome.kind === 'error' ? 'alert' : 'status'}
              className={
                outcome.kind === 'sent'
                  ? 'flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900'
                  : outcome.kind === 'unsupported'
                    ? 'flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900'
                    : 'flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700'
              }
            >
              {outcome.kind === 'sent' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : outcome.kind === 'unsupported' ? (
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{outcome.message}</span>
            </div>
          ) : null}

          {resetMessage ? (
            <div
              role={resetMessage.ok ? 'status' : 'alert'}
              className={
                resetMessage.ok
                  ? 'flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900'
                  : 'flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700'
              }
            >
              {resetMessage.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{resetMessage.text}</span>
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <div>
            {step === 'request' ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep('reset')}
                disabled={isLoading}
                className="text-xs"
              >
                टोकन छ? नयाँ पासवर्ड राख्नुहोस्
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep('request')}
                disabled={isLoading}
                className="text-xs"
              >
                पछाडि जानुहोस्
              </Button>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
              बन्द गर्नुहोस्
            </Button>
            {step === 'request' ? (
              <Button
                type="button"
                onClick={() => void handleRequestSubmit()}
                loading={isLoading}
                disabled={isLoading || !email.trim()}
              >
                रिसेट अनुरोध पठाउनुहोस्
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleResetSubmit()}
                loading={isLoading}
                disabled={isLoading || !email.trim() || !token.trim() || !newPassword}
              >
                पासवर्ड परिवर्तन गर्नुहोस्
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
