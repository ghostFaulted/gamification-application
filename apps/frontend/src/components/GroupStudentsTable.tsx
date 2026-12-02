import type { GroupStudentDto } from '@gamification/shared';
import { studentPointsTotal } from '../api/groups';
import { formatPoints } from '../points';
import { Button } from './ui';
import './GroupStudentsTable.css';

/** Students of a group: Lp., Login, Punkty, Akcje (SCRUM-93). */
export function GroupStudentsTable({
  students,
  onAward,
}: {
  students: readonly GroupStudentDto[];
  onAward: (student: GroupStudentDto) => void;
}) {
  return (
    <div className="students-table__wrap">
      <table className="students-table">
        <thead>
          <tr>
            <th scope="col" className="students-table__index">
              Lp.
            </th>
            <th scope="col">Login</th>
            <th scope="col" className="students-table__points">
              Punkty
            </th>
            <th scope="col" className="students-table__actions">
              Akcje
            </th>
          </tr>
        </thead>
        <tbody>
          {students.map((student, index) => (
            <tr key={student.id}>
              <td className="students-table__index">{index + 1}</td>
              <td className="students-table__login">{student.login}</td>
              <td className="students-table__points">
                {formatPoints(studentPointsTotal(student))}
              </td>
              <td className="students-table__actions">
                <Button
                  variant="secondary"
                  className="students-table__award"
                  aria-label={`Przyznaj punkty studentowi ${student.login}`}
                  onClick={() => onAward(student)}
                >
                  + Przyznaj
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
