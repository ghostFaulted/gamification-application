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
  UploadedFile,
  UseInterceptors,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {
  ActivityAwardDto,
  ActivityImportReport,
  BulkActivityAwardReport,
  GroupActivityDto,
} from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import { MAX_CSV_SIZE_BYTES, type UploadedCsvFile } from '../users/csv-parser.service';
import { parseActivityImportMapping } from './activity-import.validation';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import {
  parseBulkActivityAwardBody,
  parseCreateActivityBody,
  parseCreateFromTemplateBody,
  parseUpdateActivityAwardBody,
  parseUpdateActivityBody,
} from './activities.validation';
import { GroupAccessGuard } from './group-access.guard';
import { GroupsService } from './groups.service';
import { parseUuid } from './groups.validation';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('groups/:id/activities')
@Auth('lecturer', 'admin')
export class ActivitiesController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  @UseGuards(GroupAccessGuard)
  listActivities(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
  ): Promise<GroupActivityDto[]> {
    const groupId = parseUuid(rawId, 'id');
    return this.groupsService.listGroupActivities(requireUser(req), groupId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(GroupAccessGuard)
  createActivity(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
  ): Promise<GroupActivityDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const input = parseCreateActivityBody(req.body);
    return this.groupsService.createGroupActivity(requireUser(req), groupId, input);
  }

  @Post('from-template')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(GroupAccessGuard)
  createActivityFromTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
  ): Promise<GroupActivityDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const input = parseCreateFromTemplateBody(req.body);
    return this.groupsService.createGroupActivityFromTemplate(requireUser(req), groupId, input);
  }

  @Patch(':activityId')
  @UseGuards(GroupAccessGuard)
  updateActivity(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
  ): Promise<GroupActivityDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    const input = parseUpdateActivityBody(req.body);
    return this.groupsService.updateGroupActivity(requireUser(req), groupId, activityId, input);
  }

  @Delete(':activityId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(GroupAccessGuard)
  deleteActivity(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
  ): Promise<void> {
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    return this.groupsService.deleteGroupActivity(requireUser(req), groupId, activityId);
  }

  @Get(':activityId/awards')
  @UseGuards(GroupAccessGuard)
  listAwards(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
  ): Promise<ActivityAwardDto[]> {
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    return this.groupsService.listActivityAwards(requireUser(req), groupId, activityId);
  }

  @Post(':activityId/awards')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupAccessGuard)
  awardActivity(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
  ): Promise<BulkActivityAwardReport> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    const input = parseBulkActivityAwardBody(req.body);
    return this.groupsService.bulkAwardActivity(requireUser(req), groupId, activityId, input);
  }

  @Post(':activityId/import')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupAccessGuard)
  // Same file limit as the other CSV imports; the three mapping fields are text parts.
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_CSV_SIZE_BYTES, files: 1, fields: 3 } }),
  )
  importActivityResults(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
    @UploadedFile() file: UploadedCsvFile | undefined,
  ): Promise<ActivityImportReport> {
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    const mapping = parseActivityImportMapping(req.body);
    return this.groupsService.importActivityResults(
      requireUser(req),
      groupId,
      activityId,
      file,
      mapping,
    );
  }

  @Patch(':activityId/awards/:studentId')
  @UseGuards(GroupAccessGuard)
  updateAward(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
    @Param('studentId') rawStudentId: string,
  ): Promise<ActivityAwardDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    const studentId = parseUuid(rawStudentId, 'studentId');
    const input = parseUpdateActivityAwardBody(req.body);
    return this.groupsService.updateActivityAward(
      requireUser(req),
      groupId,
      activityId,
      studentId,
      input,
    );
  }

  @Delete(':activityId/awards/:studentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(GroupAccessGuard)
  deleteAward(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('activityId') rawActivityId: string,
    @Param('studentId') rawStudentId: string,
  ): Promise<void> {
    const groupId = parseUuid(rawId, 'id');
    const activityId = parseUuid(rawActivityId, 'activityId');
    const studentId = parseUuid(rawStudentId, 'studentId');
    return this.groupsService.deleteActivityAward(requireUser(req), groupId, activityId, studentId);
  }
}
