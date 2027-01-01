// apps/api/src/modules/project-modules/controllers/project-modules.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiQuery,
} from '@nestjs/swagger';
import { Request } from 'express';
import type { AuthenticatedPrincipal } from '../../auth/jwt.strategy';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { UsersService } from '../../users/users.service';
import { CreateModuleDto } from '../dto/create-module.dto';
import { UpdateModuleDto } from '../dto/update-module.dto';
import { ProjectModulesService } from '../services/project-modules.service';
import { TenantMemberGuard } from '../../memberships/policies/tenant-member.guard';
import { ModuleAccessGuard } from '../policies/module-access.guard';
import { ConfigService } from '@nestjs/config';
import { ListModulesQueryDto } from '../dto/list-modules-query.dto';
import { ArchiveModuleDto } from '../dto/archive-module.dto';
interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('modules')
@ApiBearerAuth()
@Controller('api/v1/tenant/:tenantId/modules')
export class ProjectModulesController {
  constructor(
    private readonly modulesService: ProjectModulesService,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  @ApiOperation({
    summary:
      'List active modules for a workspace, optionally filtered by project',
  })
  @ApiQuery({ name: 'projectId', required: false })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get()
  async list(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
    @Query() query: ListModulesQueryDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);

    const pageSize =
      query.pageSize ?? this.configService.get<number>('PAGE_SIZE', 20);

    return this.modulesService.listActive(
      tenantId,
      user.id,
      query.page ?? 1,
      pageSize,
      query.projectId,
      query.search?.trim() || undefined,
      query.sortBy,
      query.sortDirection,
      query.statuses,
      query.stages,
      query.currentlyWithTypes,
      query.currentlyWithUserIds,
      query.currentlyWithInvitationIds,
      query.searchJournals,
      query.includeShared,
    );
  }

  @ApiOperation({ summary: 'List papers archived by the current owner' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get('archived')
  async listArchived(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.listArchived(tenantId, user.id);
  }

  @ApiOperation({
    summary:
      'List journal and conference names remembered by the current owner',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get('venue-suggestions')
  async listVenueSuggestions(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.listVenueSuggestions(tenantId, user.id);
  }

  @ApiOperation({
    summary: 'List saved collaborators on accessible papers',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get('currently-with-collaborators')
  async listCurrentlyWithCollaborators(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.listCurrentlyWithCollaborators(
      tenantId,
      user.id,
    );
  }
  @ApiOperation({ summary: 'List eligible destination papers for linked work' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Get(':moduleId/archive-destinations')
  async archiveDestinations(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);

    return this.modulesService.archiveDestinations(tenantId, moduleId, user.id);
  }

  @ApiOperation({ summary: 'Count linked work before deleting a paper' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Get(':moduleId/archive-impact')
  async archiveImpact(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);

    return this.modulesService.archiveImpact(tenantId, moduleId, user.id);
  }

  @ApiOperation({
    summary: 'Archive a paper, optionally moving its linked tasks and notes',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Post(':moduleId/archive')
  async archiveWithOptions(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ArchiveModuleDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);

    return this.modulesService.archive(tenantId, moduleId, user.id, dto);
  }

  @ApiOperation({ summary: 'Get a single module' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Get(':moduleId')
  async findOne(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.findOne(tenantId, moduleId, user.id);
  }

  @ApiOperation({
    summary: 'Create a module, optionally associated with a project',
  })
  @ApiResponse({ status: 201 })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Post()
  async create(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateModuleDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.create(tenantId, user.id, dto);
  }

  @ApiOperation({ summary: 'Update a module' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Patch(':moduleId')
  async update(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateModuleDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.update(tenantId, moduleId, user.id, dto);
  }

  @ApiOperation({ summary: 'Archive a module (auto-deleted after 14 days)' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ModuleAccessGuard)
  @Delete(':moduleId')
  async archive(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.archive(tenantId, moduleId, user.id);
  }

  @ApiOperation({ summary: 'Restore an archived paper and its linked content' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Post(':moduleId/restore')
  async restore(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.restore(tenantId, moduleId, user.id);
  }

  @ApiOperation({
    summary: 'Permanently delete an archived paper and its linked content',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Delete(':moduleId/permanent')
  async permanentlyDelete(
    @Param('tenantId') tenantId: string,
    @Param('moduleId') moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.modulesService.permanentlyDelete(tenantId, moduleId, user.id);
  }
}
