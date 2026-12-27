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
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import type { GroupRankDto } from '@gamification/shared';
import { Auth } from '../auth/auth.decorator';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { GroupAccessGuard } from '../groups/group-access.guard';
import { parseUuid } from '../groups/groups.validation';
import { GamificationService } from './gamification.service';
import { parseCreateGroupRankBody, parseUpdateGroupRankBody } from './group-ranks.validation';

@Controller('groups/:id/ranks')
@Auth('lecturer', 'admin')
export class GroupRanksController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get()
  @UseGuards(GroupAccessGuard)
  listRanks(@Param('id') rawId: string): Promise<GroupRankDto[]> {
    const groupId = parseUuid(rawId, 'id');
    return this.gamificationService.listGroupRanks(groupId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(GroupAccessGuard)
  createRank(@Req() req: AuthenticatedRequest, @Param('id') rawId: string): Promise<GroupRankDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const input = parseCreateGroupRankBody(req.body);
    return this.gamificationService.createGroupRank(groupId, input);
  }

  @Patch(':rankId')
  @UseGuards(GroupAccessGuard)
  updateRank(
    @Req() req: AuthenticatedRequest,
    @Param('id') rawId: string,
    @Param('rankId') rawRankId: string,
  ): Promise<GroupRankDto> {
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }
    const groupId = parseUuid(rawId, 'id');
    const rankId = parseUuid(rawRankId, 'rankId');
    const input = parseUpdateGroupRankBody(req.body);
    return this.gamificationService.updateGroupRank(groupId, rankId, input);
  }

  @Delete(':rankId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(GroupAccessGuard)
  deleteRank(@Param('id') rawId: string, @Param('rankId') rawRankId: string): Promise<void> {
    const groupId = parseUuid(rawId, 'id');
    const rankId = parseUuid(rawRankId, 'rankId');
    return this.gamificationService.deleteGroupRank(groupId, rankId);
  }
}
