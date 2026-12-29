import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreateReviewDto } from '../dto/create-review.dto';
import { ReviewsService } from '../reviews.service';

@ApiTags('Guest Reviews')
@Controller('reviews')
export class GuestReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get('property/:propertyId')
  findByProperty(@Param('propertyId') propertyId: string) {
    return this.reviews.findByProperty(propertyId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Post()
  @ApiBearerAuth('access-token')
  create(@CurrentUser() user: User, @Body() dto: CreateReviewDto) {
    return this.reviews.create(user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Get('user')
  @ApiBearerAuth('access-token')
  findByUser(@CurrentUser() user: User) {
    return this.reviews.findByUser(user.id);
  }
}
