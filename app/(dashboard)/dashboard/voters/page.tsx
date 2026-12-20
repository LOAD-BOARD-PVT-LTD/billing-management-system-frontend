import { VotersNotFoundView } from '@/app/(dashboard)/dashboard/voters/VotersNotFoundView';
import type { ServerSearchParamsRecord } from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VotersNotFoundPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  return <VotersNotFoundView />;
}
