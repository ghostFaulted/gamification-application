import { Controller, Get, Req, UnauthorizedException } from '@nestjs/common';
import type { StudentGroupPointsDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import { GroupsService } from './groups.service';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('student')
@Auth('student')
export class StudentPointsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get('points')
  listMyPoints(@Req() req: AuthenticatedRequest): Promise<StudentGroupPointsDto[]> {
    return this.groupsService.listStudentPoints(requireUser(req));
  }
}
