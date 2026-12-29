import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { WishlistService } from '../wishlist.service';

@ApiTags('Admin Saved Listings')
@ApiBearerAuth('access-token')
@Controller('admin/saved')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminSavedController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@CurrentUser() user: User, @Query('page') page?: number, @Query('limit') limit?: number) {
    return this.wishlist.getSavedListings(user.id, page, limit);
  }

  @Post('toggle')
  toggle(@CurrentUser() user: User, @Body('listingId') listingId: string) {
    return this.wishlist.toggleSavedListing(user.id, listingId);
  }

  @Delete(':listingId')
  remove(@CurrentUser() user: User, @Param('listingId') listingId: string) {
    return this.wishlist.removeSavedListing(user.id, listingId);
  }
}
