import { Controller, Get, Query, VERSION_NEUTRAL, Version } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { SearchQueryDto } from '../dto/search-query.dto';
import { SearchService } from '../search.service';

@ApiTags('Search')
@Controller('search')
export class GuestSearchController {
  constructor(private readonly search: SearchService) {}

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get()
  @ApiOperation({ summary: 'Search active listings' })
  searchListings(@Query() query: SearchQueryDto) {
    return this.search.search(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('discover')
  @ApiOperation({ summary: 'Discover active listings by type and city' })
  discover(@Query() query: SearchQueryDto) {
    return this.search.discover(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('transport-types')
  @ApiOperation({ summary: 'List transport types and vehicle types' })
  transportTypes() {
    return this.search.getTransportTypes();
  }
}
