import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DrizzleGamificationRepository, GamificationRepository } from '../db';
import { GroupsModule } from '../groups/groups.module';
import { GamificationService } from './gamification.service';
import { GroupRanksController } from './group-ranks.controller';
import { StudentProfileController } from './student-profile.controller';

@Module({
  imports: [AuthModule, GroupsModule],
  controllers: [StudentProfileController, GroupRanksController],
  providers: [
    GamificationService,
    {
      provide: GamificationRepository,
      useClass: DrizzleGamificationRepository,
    },
  ],
})
export class GamificationModule {}
