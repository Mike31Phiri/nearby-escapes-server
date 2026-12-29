import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { PolicyTypeEnum } from '../dto/policy.dto';
import { PoliciesService } from '../policies.service';

@ApiTags('Guest Policies')
@Controller('policies')
export class GuestPoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  @Public()
  @Get()
  list(@Query('type') type?: PolicyTypeEnum) {
    return this.policies.getPublishedPolicies(type);
  }

  @Public()
  @Get(':slug')
  get(@Param('slug') slug: string) {
    return this.policies.getPolicyBySlug(slug);
  }
}
