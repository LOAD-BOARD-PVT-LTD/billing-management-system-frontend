export {
  buildVerifiedDistinctKey,
  canonicalizeVehicleNumber,
  extractTrailingFourDigits,
  findSimilarPhysicalVehicleCandidates,
  levenshteinDistance,
  matchesBlacklistRecord,
  normalizePhoneNumber,
  toAsciiDigits,
  type SimilarPhysicalVehicleCandidate,
} from './utils/vehicle-identity-matcher';

export {
  linkPhysicalVehicleIdentity,
  type LinkPhysicalVehicleInput,
  type LinkPhysicalVehicleResult,
} from './utils/link-physical-vehicle';

export {
  linkVehicleIdentityV2,
  markVehicleDistinctV2,
  type LinkVehicleIdentityV2Input,
  type MarkVehicleDistinctV2Input,
} from './api/vehicle-identity.api';

export {
  SamePhysicalVehicleDialog,
  type SamePhysicalVehicleDialogProps,
} from './components/SamePhysicalVehicleDialog';
