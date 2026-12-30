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
  @Get('stays')
  @ApiOperation({ summary: 'Search active stays' })
  searchStays(@Query() query: SearchQueryDto) {
    return this.search.search({ ...query, type: 'STAY' });
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('escapes')
  @ApiOperation({ summary: 'Search active escapes' })
  searchEscapes(@Query() query: SearchQueryDto) {
    return this.search.search({ ...query, type: 'ESCAPE' });
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('transport')
  @ApiOperation({ summary: 'Search active transport' })
  searchTransport(@Query() query: SearchQueryDto) {
    return this.search.search({ ...query, type: 'TRANSPORT' });
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('packages')
  @ApiOperation({ summary: 'Search published packages' })
  searchPackages(@Query() query: SearchQueryDto) {
    return this.search.search({ ...query, type: 'PACKAGE' });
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
