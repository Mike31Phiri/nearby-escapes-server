import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  VERSION_NEUTRAL,
  Version,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import {
  EscapeSearchDto,
  PackageSearchDto,
  SearchQueryDto,
  StaySearchDto,
  TransportSearchDto,
} from '../dto/search-query.dto';
import { SearchDTO } from '../dto/search.dto';
import { SearchService } from '../search.service';

@ApiTags('Search')
@Controller('search')
export class GuestSearchController {
  constructor(private readonly searchService: SearchService) {}

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get()
  @ApiOperation({ summary: 'Search active listings by category' })
  searchListings(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }

  @Public()
  @Post()
  @ApiOperation({ summary: 'Search listings with filters' })
  @ApiBody({ type: SearchDTO })
  search(@Body() data: SearchDTO) {
    return this.searchService.search(data);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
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

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('discover')
  @ApiOperation({ summary: 'Discover active listings by type and city' })
  discover(@Query() query: SearchQueryDto) {
    return this.searchService.discover(query);
  }

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get('transport-types')
  @ApiOperation({ summary: 'List transport types and vehicle types' })
  transportTypes() {
    return this.searchService.getTransportTypes();
  }
}
