import { useState } from 'react';
import type { CourseDto } from '@gamification/shared';
import { deleteCourse, deleteCourseErrorMessage } from '../api/courses';
import { groupCountAccusative } from '../courses';
import { Alert, Dialog } from './ui';
import './DeleteCourseDialog.css';

export type DeleteCourseTarget = Pick<CourseDto, 'id' | 'name' | 'groupCount'>;

/**
 * Confirms DELETE /api/courses/:id. For a course with groups (only an admin can delete it)
 * it warns that the groups, their students and points are deleted too.
 */
export function DeleteCourseDialog({
  course,
  onCancel,
  onDeleted,
}: {
  course: DeleteCourseTarget;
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
      confirmLabel="Usuń"
      confirmVariant="danger"
      confirmLoading={loading}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      {course.groupCount > 0 ? (
        <Alert type="error" role="note">
          Usunięcie przedmiotu „{course.name}” usunie także{' '}
          {groupCountAccusative(course.groupCount)} wraz ze studentami i punktami. Tej operacji nie
          można cofnąć.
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
