import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { ActivityTemplateDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import { parseCreateTemplateBody, parseUpdateTemplateBody } from './activities.validation';
import { GroupsService } from './groups.service';
import { parseUuid } from './groups.validation';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('activity-templates')
@Auth('lecturer', 'admin')
export class ActivityTemplatesController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  listTemplates(@Req() req: AuthenticatedRequest): Promise<ActivityTemplateDto[]> {
    return this.groupsService.listActivityTemplates(requireUser(req));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createTemplate(@Req() req: AuthenticatedRequest): Promise<ActivityTemplateDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const input = parseCreateTemplateBody(req.body);
    return this.groupsService.createActivityTemplate(requireUser(req), input);
  }

  @Patch(':id')
  updateTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
  ): Promise<ActivityTemplateDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const id = parseUuid(rawId, 'id');
    const input = parseUpdateTemplateBody(req.body);
    return this.groupsService.updateActivityTemplate(requireUser(req), id, input);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteTemplate(@Req() req: AuthenticatedRequest, @Param('id') rawId: string): Promise<void> {
    const id = parseUuid(rawId, 'id');
    return this.groupsService.deleteActivityTemplate(requireUser(req), id);
  }
}
