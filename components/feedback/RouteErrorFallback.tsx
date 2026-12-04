'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { reportError } from '@/lib/observability';

export interface RouteErrorFallbackProps {
  error: Error & { digest?: string };
  reset: () => void;
  backHref?: string;
  backLabel?: string;
  title?: string;
  description?: string;
}

export function RouteErrorFallback({
  error,
  reset,
  backHref = '/dashboard',
  backLabel = 'ड्यासबोर्डमा फर्कनुहोस्',
  title = 'केही प्राविधिक समस्या आयो',
  description = 'पृष्ठ लोड गर्ने क्रममा अप्रत्याशित समस्या देखियो। कृपया पुनः प्रयास गर्नुहोस् वा मुख्य पृष्ठमा फर्कनुहोस्।',
}: RouteErrorFallbackProps) {
  useEffect(() => {
    reportError(error, {
      digest: error?.digest,
      boundary: title,
    });
  }, [error, title]);

  return (
    <div className="flex min-h-[55vh] items-center justify-center p-4">
      <Card role="alert" className="w-full max-w-md border-destructive/30 shadow-sm">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <CardTitle className="text-lg font-semibold">{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">{description}</p>
          {error?.digest ? (
            <p className="rounded-md border border-border bg-muted/40 px-3 py-1.5 font-mono text-xs text-muted-foreground">
              Reference ID: {error.digest}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button type="button" size="sm" className="gap-2" onClick={reset}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              पुनः प्रयास गर्नुहोस्
            </Button>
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
