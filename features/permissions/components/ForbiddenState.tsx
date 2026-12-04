'use client';

import Link from 'next/link';
import { ArrowLeft, RefreshCw, ShieldAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export interface ForbiddenStateProps {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  reason?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ForbiddenState({
  title = 'पहुँच अनुमति छैन (Access Denied)',
  description = 'यो पृष्ठ वा कार्य प्रयोग गर्न तपाईंको खातालाई आवश्यक अनुमति प्रदान गरिएको छैन। कृपया व्यवस्थापकसँग सम्पर्क गर्नुहोस्।',
  backHref = '/dashboard',
  backLabel = 'ड्यासबोर्डमा फर्कनुहोस्',
  reason,
  onRetry,
  retryLabel = 'पुनः प्रयास गर्नुहोस्',
}: ForbiddenStateProps) {
  return (
    <div className="flex min-h-[55vh] items-center justify-center p-4">
      <Card role="alert" className="w-full max-w-md border-destructive/30 shadow-sm">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <CardTitle className="text-lg font-semibold">{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">{description}</p>
          {reason ? (
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              {reason}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {onRetry ? (
              <Button type="button" size="sm" className="gap-2" onClick={onRetry}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {retryLabel}
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm" className="gap-2">
              <Link href={backHref}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {backLabel}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
