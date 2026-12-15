import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DrizzleGroupsRepository, GroupsRepository } from '../db';
import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivityCsvParserService } from './activity-csv-parser.service';
import { ActivityTemplatesController } from './activity-templates.controller';
import { CoursesController } from './courses.controller';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { StudentPointsController } from './student-points.controller';

@Module({
  imports: [AuthModule, UsersModule],
  controllers: [
    CoursesController,
    GroupsController,
    StudentPointsController,
    ActivitiesController,
    ActivityTemplatesController,
  ],
  providers: [
    GroupsService,
    ActivityCsvParserService,
    {
      provide: GroupsRepository,
      useClass: DrizzleGroupsRepository,
    },
  ],
  exports: [GroupsService, GroupsRepository],
})
export class GroupsModule {}
