import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PoliciesService } from './policies.service';
import { PolicyTypeEnum } from './dto/policy.dto';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('Policies')
@Controller('policies')
export class PoliciesController {
  constructor(private readonly policiesService: PoliciesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List all published platform policies (Public)' })
  @ApiQuery({ name: 'type', enum: PolicyTypeEnum, required: false })
  getPublished(@Query('type') type?: PolicyTypeEnum) {
    return this.policiesService.getPublishedPolicies(type);
  }

  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'Get published policy content by slug (Public)' })
  getBySlug(@Param('slug') slug: string) {
    return this.policiesService.getPolicyBySlug(slug);
  }
}
