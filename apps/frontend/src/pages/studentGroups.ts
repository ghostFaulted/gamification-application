import type { GroupCatalogItemDto } from '@gamification/shared';

/** Groups on the student catalog page, collected under one course heading. */
export interface CourseCatalogSection {
  courseId: string;
  courseName: string;
  courseCode: string | null;
  groups: GroupCatalogItemDto[];
}

/**
 * Groups catalog rows by course, keeping the API order (course name, then group name).
 */
export function groupCatalogByCourse(items: GroupCatalogItemDto[]): CourseCatalogSection[] {
  const sections: CourseCatalogSection[] = [];
  const indexByCourseId = new Map<string, number>();

  for (const item of items) {
    const existing = indexByCourseId.get(item.courseId);
    if (existing !== undefined) {
      sections[existing].groups.push(item);
      continue;
    }
    indexByCourseId.set(item.courseId, sections.length);
    sections.push({
      courseId: item.courseId,
      courseName: item.courseName,
      courseCode: item.courseCode,
      groups: [item],
    });
  }

  return sections;
}

/** Course heading, e.g. "Programowanie obiektowe (PO)". */
export function courseHeading(section: CourseCatalogSection): string {
  return section.courseCode ? `${section.courseName} (${section.courseCode})` : section.courseName;
}
