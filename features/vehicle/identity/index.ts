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
  SamePhysicalVehicleDialog,
  type SamePhysicalVehicleDialogProps,
} from './components/SamePhysicalVehicleDialog';
