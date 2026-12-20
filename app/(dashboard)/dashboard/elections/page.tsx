import { ElectionsNotFoundView } from '@/app/(dashboard)/dashboard/elections/ElectionsNotFoundView';
import type { ServerSearchParamsRecord } from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function ElectionsNotFoundPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  return <ElectionsNotFoundView />;
}
