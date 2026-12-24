import { ForbiddenState } from '@/features/permissions';
import { isSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import { VehicleInformationPage } from '@/features/vehicle/information';
import {
  getServerSessionContext,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VehicleInformationRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [, session] = await Promise.all([
    searchParams,
    getServerSessionContext(),
  ]);

  if (session && !isSuperAdminRole(session.user.role)) {
    return (
      <ForbiddenState
        backHref="/dashboard"
        reason="सवारी जानकारी मोड्युल SuperAdmin को लागि मात्र उपलब्ध छ।"
      />
    );
  }

  return <VehicleInformationPage />;
}
