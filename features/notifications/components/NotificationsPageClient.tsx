'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MessageSquare, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SmsProviderSettingsControl, SmsTemplatesControl } from '@/features/notifications';
import { bootstrapKeys, settingsKeys, smsKeys } from '@/lib/query/query-keys';

export function NotificationsPageClient() {
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        queryClient.invalidateQueries({ queryKey: smsKeys.all }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 py-2">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">SMS तथा सूचना व्यवस्थापन</h1>
            <p className="mt-1 text-sm text-muted-foreground">SMS प्रदायक सेटिङ्स र टेम्प्लेटहरू व्यवस्थापन गर्नुहोस्।</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          className="self-start gap-2 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          ताजा गर्नुहोस्
        </Button>
      </header>
      <SmsProviderSettingsControl />
      <SmsTemplatesControl />
    </div>
  );
}
