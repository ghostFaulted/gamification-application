import { useState } from 'react';
import { deleteGroup, deleteGroupErrorMessage } from '../api/groups';
import { Alert, Dialog, Input } from './ui';
import './DeleteGroupDialog.css';

export interface DeleteGroupTarget {
  id: string;
  name: string;
  studentCount: number;
}

const CONFIRM_NAME_ID = 'delete-group-confirm-name';

/**
 * Confirms DELETE /api/groups/:id (SCRUM-129, SCRUM-136). Deleting a group also removes its
 * students' points, so "Usuń" stays disabled until the lecturer types the exact group name.
 * Only the delete button is red; "Anuluj" keeps the neutral secondary style.
 */
export function DeleteGroupDialog({
  group,
  onCancel,
  onDeleted,
}: {
  group: DeleteGroupTarget;
  onCancel: () => void;
  onDeleted: (name: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typedName, setTypedName] = useState('');
  // Exact match, as typed: no trimming and no case folding.
  const nameMatches = typedName === group.name;

  async function confirm() {
    if (!nameMatches || loading) return;
    setError(null);
    setLoading(true);
    try {
      await deleteGroup(group.id);
      onDeleted(group.name);
    } catch (caught) {
      setError(deleteGroupErrorMessage(caught));
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      title="Usuń grupę"
      confirmLabel="Usuń"
      confirmVariant="danger"
      confirmLoading={loading}
      confirmDisabled={!nameMatches}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      <p>
        Usunąć grupę „{group.name}”?
        {group.studentCount > 0
          ? ` Studenci zostaną z niej wypisani (${group.studentCount === 1 ? '1 student' : `${group.studentCount} studentów`}).`
          : ''}{' '}
        Tej operacji nie można cofnąć.
      </p>
      <Input
        id={CONFIRM_NAME_ID}
        className="delete-group__confirm-name"
        label="Wpisz nazwę grupy, aby potwierdzić"
        value={typedName}
        onChange={(event) => setTypedName(event.target.value)}
        autoComplete="off"
        autoFocus
        disabled={loading}
      />
      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
