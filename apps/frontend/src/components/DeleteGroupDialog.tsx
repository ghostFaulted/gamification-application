import { useState } from 'react';
import { deleteGroup, deleteGroupErrorMessage } from '../api/groups';
import { Alert, Dialog, Input } from './ui';
import './DeleteGroupDialog.css';
import { AlertCircleIcon } from './ui/icons';

export interface DeleteGroupTarget {
  id: string;
  name: string;
  studentCount: number;
}

const CONFIRM_NAME_ID = 'delete-group-confirm-name';

/** A single-line <input> drops CR/LF, so such names need a <textarea> to be typed exactly. */
function hasLineBreak(name: string): boolean {
  return /[\r\n]/.test(name);
}

/**
 * A <textarea> reports its value with CR and CRLF turned into LF, so a name stored with CR
 * could never match exactly. Undo that: the first line break typed stands for every stored one.
 */
function restoreLineBreaks(typed: string, name: string): string {
  const stored = /\r\n|\r|\n/.exec(name)?.[0];
  return stored && stored !== '\n' ? typed.replace(/\n/g, stored) : typed;
}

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
  const multiline = hasLineBreak(group.name);
  // Exact match, as typed: no trimming and no case folding.
  const nameMatches =
    (multiline ? restoreLineBreaks(typedName, group.name) : typedName) === group.name;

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
      icon={<AlertCircleIcon />}
      iconTone="danger"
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
      {multiline ? (
        <div className="ui-input delete-group__confirm-name">
          <label className="ui-input__label" htmlFor={CONFIRM_NAME_ID}>
            Wpisz nazwę grupy, aby potwierdzić
          </label>
          <div className="ui-input__field">
            <textarea
              id={CONFIRM_NAME_ID}
              className="ui-input__control delete-group__confirm-textarea"
              rows={Math.min(6, group.name.split(/\r\n|\r|\n/).length + 1)}
              value={typedName}
              onChange={(event) => setTypedName(event.target.value)}
              autoComplete="off"
              autoFocus
              disabled={loading}
            />
          </div>
        </div>
      ) : (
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
      )}
      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
