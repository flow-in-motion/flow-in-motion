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
} from '@nestjs/swagger';
import { Request } from 'express';
import type { AuthenticatedPrincipal } from '../../auth/jwt.strategy';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { UsersService } from '../../users/users.service';
import { CreateProjectDto } from '../dto/create-project.dto';
import { ListProjectsDto } from '../dto/list-projects.dto';
import { UpdateProjectDto } from '../dto/update-project.dto';
import { ArchiveProjectDto } from '../dto/archive-project.dto';
import { ProjectsService } from '../services/projects.service';
import { TenantMemberGuard } from '../../memberships/policies/tenant-member.guard';
import { ProjectAccessGuard } from '../policies/project-access.guard';
import { ConfigService } from '@nestjs/config';
import { listPageSize } from '../../../common/pagination';
interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('projects')
@ApiBearerAuth()
@Controller('api/v1/tenant/:tenantId/projects')
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  @ApiOperation({
    summary: 'List active (non-archived) projects for a workspace',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get()
  async list(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
    @Query() query: ListProjectsDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    const pageSize =
      query.pageSize ?? this.configService.get<number>('PAGE_SIZE', 20);
    if (query.sortBy) {
      return this.projectsService.listPage(
        tenantId,
        user.id,
        query.page ?? 1,
        pageSize,
        query.search?.trim() || undefined,
        { ...query, sortBy: query.sortBy },
      );
    }
    return this.projectsService.listActive(
      tenantId,
      user.id,
      query.page ?? 1,
      pageSize === 'all' ? 'all' : listPageSize(pageSize),
      query.search?.trim() || undefined,
    );
  }

  @ApiOperation({ summary: 'List projects archived by the current owner' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Get('archived')
  async listArchived(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.listArchived(tenantId, user.id);
  }

  @ApiOperation({ summary: 'Count content affected by archiving a project' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ProjectAccessGuard)
  @Get(':projectId/archive-impact')
  async archiveImpact(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.archiveImpact(tenantId, projectId, user.id);
  }

  @ApiOperation({ summary: 'Get a single project' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ProjectAccessGuard)
  @Get(':projectId')
  async findOne(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.findOne(tenantId, projectId, user.id);
  }

  @ApiOperation({ summary: 'Create a project' })
  @ApiResponse({ status: 201 })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Post()
  async create(
    @Param('tenantId') tenantId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateProjectDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.create(user.id, tenantId, dto);
  }

  @ApiOperation({ summary: 'Update a project' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ProjectAccessGuard)
  @Patch(':projectId')
  async update(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateProjectDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.update(tenantId, projectId, user.id, dto);
  }

  @ApiOperation({ summary: 'Archive a project (auto-deleted after 14 days)' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ProjectAccessGuard)
  @Delete(':projectId')
  async archive(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.archive(tenantId, projectId, user.id);
  }

  @ApiOperation({
    summary: 'Archive a project and archive or move its contents',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard, ProjectAccessGuard)
  @Post(':projectId/archive')
  async archiveWithOptions(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ArchiveProjectDto,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.archive(tenantId, projectId, user.id, dto);
  }

  @ApiOperation({ summary: 'Restore an archived project and its contents' })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Post(':projectId/restore')
  async restore(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.restore(tenantId, projectId, user.id);
  }

  @ApiOperation({
    summary: 'Permanently delete an archived project and its contents',
  })
  @UseGuards(JwtAuthGuard, TenantMemberGuard)
  @Delete(':projectId/permanent')
  async permanentlyDelete(
    @Param('tenantId') tenantId: string,
    @Param('projectId') projectId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = await this.usersService.findByExternalAuthId(req.user.sub);
    return this.projectsService.permanentlyDelete(tenantId, projectId, user.id);
  }
}
