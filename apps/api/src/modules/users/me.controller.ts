import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Patch,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import type { AuthenticatedPrincipal } from '../auth/jwt.strategy';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AccountDeletionService } from './account-deletion.service';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

// Supabase's signed authentication methods record when the password was
// checked. A freshly refreshed access token alone is insufficient.
function hasRecentPasswordSignIn(amr: unknown): boolean {
  const now = Math.floor(Date.now() / 1000);
  return (
    Array.isArray(amr) &&
    amr.some(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        'method' in entry &&
        entry.method === 'password' &&
        'timestamp' in entry &&
        typeof entry.timestamp === 'number' &&
        Number.isSafeInteger(entry.timestamp) &&
        entry.timestamp <= now + 30 &&
        entry.timestamp >= now - 300,
    )
  );
}

function profileResponse(user: {
  id: string;
  email: string;
  displayName: string;
  status: string;
  jobTitle: string | null;
  institution: string | null;
  department: string | null;
  phone: string | null;
  researchInterests: string | null;
}) {
  const missingProfileFields = [
    !user.jobTitle && 'jobTitle',
    !user.institution && 'institution',
    !user.department && 'department',
  ].filter((field): field is string => Boolean(field));

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    jobTitle: user.jobTitle,
    institution: user.institution,
    department: user.department,
    phone: user.phone,
    researchInterests: user.researchInterests,
    status: user.status,
    profileComplete: missingProfileFields.length === 0,
    missingProfileFields,
  };
}

@ApiTags('account')
@ApiBearerAuth()
@Controller('api/v1/me')
export class MeController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accountDeletion: AccountDeletionService,
  ) {}

  @ApiOperation({
    summary: 'Return or provision the authenticated user profile',
  })
  @UseGuards(JwtAuthGuard)
  @Get()
  async getMe(@Req() req: AuthenticatedRequest) {
    const user = await this.usersService.findOrProvisionFromPrincipal(req.user);

    if (!user) {
      throw new NotFoundException('User could not be found or provisioned');
    }

    return profileResponse(user);
  }

  @ApiOperation({ summary: 'Update the authenticated user profile' })
  @UseGuards(JwtAuthGuard)
  @Patch()
  async updateMe(
    @Req() req: AuthenticatedRequest,
    @Body() input: UpdateProfileDto,
  ) {
    const user = await this.usersService.findOrProvisionFromPrincipal(req.user);
    if (!user) {
      throw new NotFoundException('User could not be found or provisioned');
    }
    const updated = await this.usersService.updateProfile(user.id, input);
    return profileResponse(updated);
  }

  @ApiOperation({
    summary: 'Permanently delete the authenticated account and its data',
  })
  @UseGuards(JwtAuthGuard)
  @SetMetadata('ownsRequestTransaction', true)
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMe(@Req() req: AuthenticatedRequest): Promise<void> {
    if (!hasRecentPasswordSignIn(req.user.amr)) {
      throw new ForbiddenException(
        'Confirm your current password before deleting your account.',
      );
    }
    const user = await this.usersService.findByExternalAuthId(req.user.sub);

    await this.accountDeletion.deleteAccount({
      id: user.id,
      externalAuthId: req.user.sub,
    });
  }
}
