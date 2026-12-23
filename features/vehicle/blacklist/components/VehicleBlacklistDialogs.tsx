'use client';

import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { VehicleBlacklistDetailDialog } from './VehicleBlacklistDetailDialog';
import { VehicleBlacklistRemoveDialog } from './VehicleBlacklistRemoveDialog';

type VehicleBlacklistDialogsProps = {
  detail: VehicleBlacklistRecord | null;
  removing: VehicleBlacklistRecord | null;
  isSaving: boolean;
  onCloseDetail: () => void;
  onCloseRemove: () => void;
  onConfirmRemove: (record: VehicleBlacklistRecord, reason: string) => Promise<void>;
};

export function VehicleBlacklistDialogs({
  detail,
  removing,
  isSaving,
  onCloseDetail,
  onCloseRemove,
  onConfirmRemove,
}: VehicleBlacklistDialogsProps) {
  return (
    <>
      {detail ? <VehicleBlacklistDetailDialog record={detail} onClose={onCloseDetail} /> : null}
      {removing ? <VehicleBlacklistRemoveDialog key={removing.id} record={removing} isSaving={isSaving} onClose={onCloseRemove} onConfirm={onConfirmRemove} /> : null}
    </>
  );
}
