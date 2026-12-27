import { useState } from 'react';
import type { GroupRankDto } from '@gamification/shared';
import { formatActivityPoints } from '../activities/activityForm';
import { deleteGroupRank, deleteRankErrorMessage } from '../api/ranks';
import { Alert, Dialog } from './ui';
import { AlertCircleIcon } from './ui/icons';

/** Confirms DELETE /api/groups/:id/ranks/:rankId (SCRUM-184). */
export function DeleteRankDialog({
  groupId,
  rank,
  onCancel,
  onDeleted,
}: {
  groupId: string;
  rank: GroupRankDto;
  onCancel: () => void;
  /** currentRanks: the group's reloaded list when the rank was already gone (404), else null. */
  onDeleted: (rank: GroupRankDto, currentRanks: GroupRankDto[] | null) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setError(null);
    setLoading(true);
    try {
      onDeleted(rank, await deleteGroupRank(groupId, rank.id));
    } catch (caught) {
      setError(deleteRankErrorMessage(caught));
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      title="Usuń rangę"
      icon={<AlertCircleIcon />}
      iconTone="danger"
      confirmLabel="Usuń"
      confirmVariant="danger"
      focusCancel
      confirmLoading={loading}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      {/* Names may repeat within a group; the threshold is what identifies the rank. */}
      <p className="ranks__confirm">
        Usunąć rangę „{rank.name}” (od {formatActivityPoints(rank.minPoints)} pkt)? Tej operacji nie
        można cofnąć.
      </p>
      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
