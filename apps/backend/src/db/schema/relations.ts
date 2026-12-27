import { relations } from 'drizzle-orm';
import { activityAwards } from './activity-awards.js';
import { activityTemplates } from './activity-templates.js';
import { courses } from './courses.js';
import { groupActivities } from './group-activities.js';
import { groupRanks } from './group-ranks.js';
import { groupStudents } from './group-students.js';
import { groups } from './groups.js';
import { pointTransactions } from './point-transactions.js';
import { studentProfiles } from './student-profiles.js';
import { users } from './users.js';

export const usersRelations = relations(users, ({ one, many }) => ({
  studentProfile: one(studentProfiles),
  createdCourses: many(courses),
  createdActivityTemplates: many(activityTemplates),
  ledGroups: many(groups),
  groupMemberships: many(groupStudents),
  receivedPointTransactions: many(pointTransactions, {
    relationName: 'studentPointTransactions',
  }),
  awardedPointTransactions: many(pointTransactions, {
    relationName: 'awardedByPointTransactions',
  }),
  receivedActivityAwards: many(activityAwards, {
    relationName: 'studentActivityAwards',
  }),
  awardedActivityAwards: many(activityAwards, {
    relationName: 'awardedByActivityAwards',
  }),
}));

export const coursesRelations = relations(courses, ({ one, many }) => ({
  creator: one(users, {
    fields: [courses.createdBy],
    references: [users.id],
  }),
  groups: many(groups),
}));

export const groupsRelations = relations(groups, ({ one, many }) => ({
  course: one(courses, {
    fields: [groups.courseId],
    references: [courses.id],
  }),
  lecturer: one(users, {
    fields: [groups.lecturerId],
    references: [users.id],
  }),
  students: many(groupStudents),
  activities: many(groupActivities),
  pointTransactions: many(pointTransactions),
  ranks: many(groupRanks),
}));

export const groupRanksRelations = relations(groupRanks, ({ one }) => ({
  group: one(groups, {
    fields: [groupRanks.groupId],
    references: [groups.id],
  }),
}));

export const groupStudentsRelations = relations(groupStudents, ({ one }) => ({
  group: one(groups, {
    fields: [groupStudents.groupId],
    references: [groups.id],
  }),
  student: one(users, {
    fields: [groupStudents.studentId],
    references: [users.id],
  }),
}));

export const pointTransactionsRelations = relations(pointTransactions, ({ one }) => ({
  group: one(groups, {
    fields: [pointTransactions.groupId],
    references: [groups.id],
  }),
  student: one(users, {
    fields: [pointTransactions.studentId],
    references: [users.id],
    relationName: 'studentPointTransactions',
  }),
  awardedByUser: one(users, {
    fields: [pointTransactions.awardedBy],
    references: [users.id],
    relationName: 'awardedByPointTransactions',
  }),
}));

export const groupActivitiesRelations = relations(groupActivities, ({ one, many }) => ({
  group: one(groups, {
    fields: [groupActivities.groupId],
    references: [groups.id],
  }),
  awards: many(activityAwards),
}));

export const activityAwardsRelations = relations(activityAwards, ({ one }) => ({
  activity: one(groupActivities, {
    fields: [activityAwards.activityId],
    references: [groupActivities.id],
  }),
  student: one(users, {
    fields: [activityAwards.studentId],
    references: [users.id],
    relationName: 'studentActivityAwards',
  }),
  awardedByUser: one(users, {
    fields: [activityAwards.awardedBy],
    references: [users.id],
    relationName: 'awardedByActivityAwards',
  }),
}));

export const activityTemplatesRelations = relations(activityTemplates, ({ one }) => ({
  creator: one(users, {
    fields: [activityTemplates.createdBy],
    references: [users.id],
  }),
}));

export const studentProfilesRelations = relations(studentProfiles, ({ one }) => ({
  user: one(users, {
    fields: [studentProfiles.userId],
    references: [users.id],
  }),
}));
