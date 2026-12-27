import { useState } from 'react';
import type { GroupActivityDto } from '@gamification/shared';
import { deleteActivityErrorMessage, deleteGroupActivity } from '../api/activities';
import { awardCountLabel } from '../activities/activityForm';
import { Alert, Dialog } from './ui';
import { AlertCircleIcon } from './ui/icons';

export type DeleteActivityTarget = Pick<GroupActivityDto, 'id' | 'name' | 'awardCount'>;

/**
 * Confirms DELETE /api/groups/:id/activities/:activityId (SCRUM-144). The database deletes the
 * activity's awards together with it (ON DELETE CASCADE), so an activity with awards shows a
 * warning.
 */
export function DeleteActivityDialog({
  groupId,
  activity,
  onCancel,
  onDeleted,
}: {
  groupId: string;
  activity: DeleteActivityTarget;
  onCancel: () => void;
  onDeleted: (activity: DeleteActivityTarget) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setError(null);
    setLoading(true);
    try {
      await deleteGroupActivity(groupId, activity.id);
      onDeleted(activity);
    } catch (caught) {
      setError(deleteActivityErrorMessage(caught));
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      title="Usuń aktywność"
      icon={<AlertCircleIcon />}
      iconTone="danger"
      confirmLabel="Usuń"
      confirmVariant="danger"
      focusCancel
      confirmLoading={loading}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      {activity.awardCount > 0 ? (
        <Alert type="error" role="note">
          Usunięcie aktywności „{activity.name}” usunie także przyznane w niej nagrody (
          {awardCountLabel(activity.awardCount)}). Tej operacji nie można cofnąć.
        </Alert>
      ) : (
        <p>Usunąć aktywność „{activity.name}”? Tej operacji nie można cofnąć.</p>
      )}
      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
