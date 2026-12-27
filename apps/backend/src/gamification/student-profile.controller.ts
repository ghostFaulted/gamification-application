import {
  Controller,
  Get,
  Patch,
  Req,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { StudentProfileDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import { GamificationService } from './gamification.service';
import { parseUpdateStudentProfileBody } from './student-profile.validation';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('student')
@Auth('student')
export class StudentProfileController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get('profile')
  getMyProfile(@Req() req: AuthenticatedRequest): Promise<StudentProfileDto> {
    return this.gamificationService.getStudentProfile(requireUser(req).sub);
  }

  @Patch('profile')
  updateMyProfile(@Req() req: AuthenticatedRequest): Promise<StudentProfileDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const input = parseUpdateStudentProfileBody(req.body);
    return this.gamificationService.updateStudentProfile(requireUser(req).sub, input);
  }
}
