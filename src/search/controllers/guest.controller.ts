import { Controller, Get, Query, VERSION_NEUTRAL, Version } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import {
  EscapeSearchDto,
  PackageSearchDto,
  StaySearchDto,
  TransportSearchDto,
} from '../dto/search-query.dto';
import { SearchService } from '../search.service';

@ApiTags('Search')
@Controller('search')
export class GuestSearchController {
  constructor(private readonly searchService: SearchService) {}

  @Public()
  @Version(['1', VERSION_NEUTRAL])
<<<<<<< HEAD
  @Get()
  @ApiOperation({ summary: 'Search active listings by category' })
  searchListings(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('escapes')
  @ApiOperation({ summary: 'Search active experiences' })
  searchExperiences(@Query() query: ExperienceSearchDto) {
    return this.searchService.searchExperiences(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
=======
>>>>>>> c655c15d9759c23b64339bdf5444f5842e5b2646
  @Get('stays')
  @ApiOperation({ summary: 'Search active stays' })
  searchStays(@Query() query: StaySearchDto) {
    return this.searchService.searchStays(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('escapes')
  @ApiOperation({ summary: 'Search active escapes' })
  searchEscapes(@Query() query: EscapeSearchDto) {
    return this.searchService.searchEscapes(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('transport')
  @ApiOperation({ summary: 'Search active transport' })
  searchTransport(@Query() query: TransportSearchDto) {
    return this.searchService.searchTransport(query);
  }

    @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('packages')
  @ApiOperation({ summary: 'Search published packages' })
  searchPackages(@Query() query: PackageSearchDto) {
    return this.searchService.searchPackages(query);
  }
}
