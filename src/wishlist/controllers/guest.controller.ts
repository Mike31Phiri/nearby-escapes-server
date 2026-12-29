import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { WishlistService } from '../wishlist.service';

@ApiTags('Guest Saved Listings')
@ApiBearerAuth('access-token')
@Controller('saved')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('GUEST')
export class GuestSavedController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@CurrentUser() user: User, @Query('page') page?: number, @Query('limit') limit?: number) {
    return this.wishlist.getSavedListings(user.id, page, limit);
  }

  @Post('toggle')
  @HttpCode(HttpStatus.OK)
  toggle(@CurrentUser() user: User, @Body('listingId') listingId: string) {
    return this.wishlist.toggleSavedListing(user.id, listingId);
  }

  @Delete(':listingId')
  remove(@CurrentUser() user: User, @Param('listingId') listingId: string) {
    return this.wishlist.removeSavedListing(user.id, listingId);
  }
}
