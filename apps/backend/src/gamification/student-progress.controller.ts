import { Controller, Get, Param, Req, UnauthorizedException } from '@nestjs/common';
import type { StudentGroupProgressDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import { parseUuid } from '../groups/groups.validation';
import { GamificationService } from './gamification.service';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('student/groups')
@Auth('student')
export class StudentProgressController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get(':id/progress')
  getMyGroupProgress(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
  ): Promise<StudentGroupProgressDto> {
    const groupId = parseUuid(rawId, 'id');
    return this.gamificationService.getStudentGroupProgress(requireUser(req).sub, groupId);
  }
}
