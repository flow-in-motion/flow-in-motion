import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedPrincipal } from '../auth/jwt.strategy';
import { TenantMemberGuard } from '../memberships/policies/tenant-member.guard';
import { UsersService } from '../users/users.service';
import { ReportService } from './report.service';
import { ReportQueryDto } from './report.dto';
interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}
@ApiTags('Progress reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@Controller('api/v1/tenant/:tenantId/progress-report')
export class ReportController {
  constructor(
    private readonly service: ReportService,
    private readonly users: UsersService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async generate(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Req() r: AuthenticatedRequest,
    @Query() q: ReportQueryDto,
  ) {
    const user = await this.users.findByExternalAuthId(r.user.sub);
    return this.service.generate(t, user.id, q);
  }
}
