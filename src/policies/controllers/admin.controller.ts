import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import {
  CreatePolicyDto,
  CreatePolicyVersionDto,
  PolicyTypeEnum,
  UpdatePolicyDto,
} from '../dto/policy.dto';
import { PoliciesService } from '../policies.service';

@ApiTags('Admin Policies')
@ApiBearerAuth('access-token')
@Controller('admin/policies')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminPoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  @Get()
  list(
    @Query('type') type?: PolicyTypeEnum,
    @Query('search') search?: string,
    @Query('isPublished') isPublished?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.policies.getAdminPolicies({
      type,
      search,
      isPublished:
        isPublished === undefined ? undefined : isPublished === 'true',
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post()
  create(@Body() dto: CreatePolicyDto, @CurrentUser() user: User) {
    return this.policies.createPolicy(dto, user.id);
  }

  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.policies.getAdminPolicyById(slug);
  }

  @Patch(':slug')
  update(
    @Param('slug') slug: string,
    @Body() dto: UpdatePolicyDto,
    @CurrentUser() user: User,
  ) {
    return this.policies.updatePolicyBySlugOrId(slug, dto, user.id);
  }

  @Post(':slug/versions')
  createVersion(
    @Param('slug') slug: string,
    @Body() dto: CreatePolicyVersionDto,
    @CurrentUser() user: User,
  ) {
    return this.policies.createVersion(slug, dto, user.id);
  }

  @Patch(':slug/publish')
  publish(
    @Param('slug') slug: string,
    @Body('isPublished') isPublished?: boolean,
  ) {
    return this.policies.setPublishStatus(slug, isPublished ?? true);
  }

  @Delete(':slug')
  remove(@Param('slug') slug: string) {
    return this.policies.deletePolicy(slug);
  }
}
