import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UpdateDisputeDto } from '../dto/update-dispute.dto';
import { DisputesService } from '../disputes.service';

@ApiTags('Admin Disputes')
@ApiBearerAuth('access-token')
@Controller('admin/disputes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminDisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Get()
  findAll(@Query('page') page?: string, @Query('limit') limit?: string, @Query('status') status?: string) {
    return this.disputes.findAll(page ? +page : 1, limit ? +limit : 20, status);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateDisputeDto) {
    return this.disputes.update(id, dto);
  }
}
