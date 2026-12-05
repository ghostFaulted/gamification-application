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
import type { CourseDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { AuthUserPayload } from '../auth/token.service';
import { GroupsService } from './groups.service';
import { parseCreateCourseBody, parseUpdateCourseBody, parseUuid } from './groups.validation';

function requireUser(req: AuthenticatedRequest): AuthUserPayload {
  if (!req.user) {
    throw new UnauthorizedException('Authentication required');
  }
  return req.user;
}

@Controller('courses')
@Auth('lecturer', 'admin')
export class CoursesController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  listCourses(): Promise<CourseDto[]> {
    return this.groupsService.listCourses();
  }

  @Get(':id')
  getCourse(@Param('id') rawId: string): Promise<CourseDto> {
    const id = parseUuid(rawId, 'id');
    return this.groupsService.getCourse(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createCourse(@Req() req: AuthenticatedRequest): Promise<CourseDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const input = parseCreateCourseBody(req.body);
    return this.groupsService.createCourse(requireUser(req), input);
  }

  @Patch(':id')
  updateCourse(@Req() req: AuthenticatedRequest, @Param('id') rawId: string): Promise<CourseDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const id = parseUuid(rawId, 'id');
    const input = parseUpdateCourseBody(req.body);
    return this.groupsService.updateCourse(id, input);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteCourse(@Req() req: AuthenticatedRequest, @Param('id') rawId: string): Promise<void> {
    const id = parseUuid(rawId, 'id');
    return this.groupsService.deleteCourse(requireUser(req), id);
  }
}
