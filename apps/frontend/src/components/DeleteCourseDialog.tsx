import { useState } from 'react';
import type { CourseDto } from '@gamification/shared';
import { deleteCourse, deleteCourseErrorMessage } from '../api/courses';
import { groupCountAccusative } from '../courses';
import { Alert, Dialog } from './ui';
import './DeleteCourseDialog.css';
import { AlertCircleIcon } from './ui/icons';

export type DeleteCourseTarget = Pick<CourseDto, 'id' | 'name' | 'groupCount'>;

/**
 * Confirms DELETE /api/courses/:id. An admin also deletes the course's groups (with their
 * students and points), so the admin always sees the cascade warning: `groupCount` is only a
 * snapshot of the list and may be stale. A lecturer can delete only an empty course (the API
 * locks the course and answers 409 otherwise), so the lecturer gets no cascade warning.
 */
export function DeleteCourseDialog({
  course,
  cascadeDeletesGroups,
  onCancel,
  onDeleted,
}: {
  course: DeleteCourseTarget;
  /** True for an admin: deleting the course also deletes its groups and their data. */
  cascadeDeletesGroups: boolean;
  onCancel: () => void;
  onDeleted: (course: DeleteCourseTarget) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setError(null);
    setLoading(true);
    try {
      await deleteCourse(course.id);
      onDeleted(course);
    } catch (caught) {
      setError(deleteCourseErrorMessage(caught));
      setLoading(false);
    }
  }

  return (
    <Dialog
      open
      title="Usuń przedmiot"
      icon={<AlertCircleIcon />}
      iconTone="danger"
      confirmLabel="Usuń"
      confirmVariant="danger"
      confirmLoading={loading}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      {cascadeDeletesGroups ? (
        <Alert type="error" role="note">
          {course.groupCount > 0
            ? `Usunięcie przedmiotu „${course.name}” usunie także ${groupCountAccusative(course.groupCount)} wraz ze studentami i punktami. `
            : `Usunięcie przedmiotu „${course.name}” usunie także wszystkie przypisane do niego grupy (jeśli są) wraz ze studentami i punktami. `}
          Tej operacji nie można cofnąć.
        </Alert>
      ) : (
        <p>Usunąć przedmiot „{course.name}”? Tej operacji nie można cofnąć.</p>
      )}
      {error && (
        <Alert type="error" className="ui-dialog__error course-delete__error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
