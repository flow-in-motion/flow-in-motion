import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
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
import {
  CreateServiceDto,
  CreateEthicsDto,
  UpdateServiceDto,
  UpdateEthicsDto,
  RecordKind,
  ListRecordsDto,
} from './record.dto';
import { RecordsService } from './records.service';
interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}
@ApiTags('Service and Ethics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantMemberGuard)
@Controller('api/v1/tenant/:tenantId/professional-records')
export class RecordsController {
  constructor(
    private readonly service: RecordsService,
    private readonly users: UsersService,
  ) {}
  private async caller(req: AuthenticatedRequest) {
    return (await this.users.findByExternalAuthId(req.user.sub)).id;
  }
  @Get(':kind')
  @Header('Cache-Control', 'no-store')
  async list(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Param('kind', new ParseEnumPipe(RecordKind)) k: RecordKind,
    @Req() r: AuthenticatedRequest,
    @Query() q: ListRecordsDto,
  ) {
    return this.service.list(t, await this.caller(r), k, q);
  }
  @Get(':kind/:id')
  @Header('Cache-Control', 'no-store')
  async detail(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Param('kind', new ParseEnumPipe(RecordKind)) k: RecordKind,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.detail(t, await this.caller(r), k, id);
  }
  @Post('service')
  async createService(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Req() r: AuthenticatedRequest,
    @Body() d: CreateServiceDto,
  ) {
    return this.service.create(t, await this.caller(r), RecordKind.Service, d);
  }
  @Post('ethics')
  async createEthics(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Req() r: AuthenticatedRequest,
    @Body() d: CreateEthicsDto,
  ) {
    return this.service.create(t, await this.caller(r), RecordKind.Ethics, d);
  }
  @Patch('service/:id')
  async updateService(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() r: AuthenticatedRequest,
    @Body() d: UpdateServiceDto,
  ) {
    return this.service.update(
      t,
      await this.caller(r),
      RecordKind.Service,
      id,
      d,
    );
  }
  @Patch('ethics/:id')
  async updateEthics(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() r: AuthenticatedRequest,
    @Body() d: UpdateEthicsDto,
  ) {
    return this.service.update(
      t,
      await this.caller(r),
      RecordKind.Ethics,
      id,
      d,
    );
  }
  @Delete(':kind/:id')
  async remove(
    @Param('tenantId', ParseUUIDPipe) t: string,
    @Param('kind', new ParseEnumPipe(RecordKind)) k: RecordKind,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() r: AuthenticatedRequest,
  ) {
    return this.service.remove(t, await this.caller(r), k, id);
  }
}
