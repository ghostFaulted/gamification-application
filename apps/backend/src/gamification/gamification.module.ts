import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DrizzleGamificationRepository, GamificationRepository } from '../db';
import { GamificationService } from './gamification.service';
import { StudentProfileController } from './student-profile.controller';

@Module({
  imports: [AuthModule],
  controllers: [StudentProfileController],
  providers: [
    GamificationService,
    {
      provide: GamificationRepository,
      useClass: DrizzleGamificationRepository,
    },
  ],
})
export class GamificationModule {}
