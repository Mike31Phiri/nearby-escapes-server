import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { ListingsService } from '../listings.service';

@ApiTags('Listings')
@Controller('listings')
export class GuestListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get a published listing' })
  findOne(@Param('id') id: string) {
    return this.listings.findPublishedById(id);
  }
}
