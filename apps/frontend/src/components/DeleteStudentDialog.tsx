import { useRef, useState } from 'react';
import type { GroupStudentDto } from '@gamification/shared';
import {
  isStudentNotInGroupError,
  removeGroupStudent,
  removeStudentErrorMessage,
} from '../api/groups';
import { Alert, Dialog } from './ui';
import { UserMinusIcon } from './ui/icons';

/** Confirmation before removing one student from a group (SCRUM-121). */
export function DeleteStudentDialog({
  groupId,
  student,
  onCancel,
  onRemoved,
}: {
  groupId: string;
  student: Pick<GroupStudentDto, 'id' | 'login'>;
  onCancel: () => void;
  /** `alreadyRemoved`: the backend answered 404 because the student was no longer in the group. */
  onRemoved: (student: Pick<GroupStudentDto, 'id' | 'login'>, alreadyRemoved?: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setLoading(true);
    try {
      await removeGroupStudent(groupId, student.id);
      onRemoved(student);
    } catch (caught) {
      if (isStudentNotInGroupError(caught)) {
        // The student is already gone from the group, so the removal is effectively done.
        onRemoved(student, true);
        return;
      }
      setError(removeStudentErrorMessage(caught));
      setLoading(false);
      inFlight.current = false;
    }
  }

  return (
    <Dialog
      open
      title="Wypisz studenta"
      icon={<UserMinusIcon />}
      iconTone="danger"
      confirmLabel="Wypisz"
      confirmVariant="danger"
      confirmLoading={loading}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      <p>Wypisać studenta {student.login} z grupy?</p>
      <p>Konto studenta i historia punktów pozostaną zachowane.</p>
      {error && (
        <Alert type="error" className="ui-dialog__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
