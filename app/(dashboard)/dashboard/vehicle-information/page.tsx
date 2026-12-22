import { VehicleInformationPage } from '@/features/vehicle/information';
import type { ServerSearchParamsRecord } from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VehicleInformationRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  return <VehicleInformationPage />;
}
