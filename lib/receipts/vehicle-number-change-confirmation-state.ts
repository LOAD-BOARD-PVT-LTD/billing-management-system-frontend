import { canonicalizeVehicleNumber } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';

export function confirmedVehicleNumberMatches(
  confirmedVehicleNumber: string | null | undefined,
  candidateVehicleNumber: string | null | undefined,
): boolean {
  if (!confirmedVehicleNumber || !candidateVehicleNumber) return false;
  const confirmed = canonicalizeVehicleNumber(confirmedVehicleNumber);
  const candidate = canonicalizeVehicleNumber(candidateVehicleNumber);
  return Boolean(confirmed && candidate && confirmed === candidate);
}
