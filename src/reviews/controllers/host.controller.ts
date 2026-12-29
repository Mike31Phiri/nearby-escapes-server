import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { ReviewsService } from '../reviews.service';

@ApiTags('Host Reviews')
@ApiBearerAuth('access-token')
@Controller('host/reviews')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('property/:propertyId')
  @ApiOperation({ summary: 'Reviews for a property' })
  findByProperty(@Param('propertyId') propertyId: string) {
    return this.reviews.findByProperty(propertyId);
  }
}
