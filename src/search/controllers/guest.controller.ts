import { Controller, Get, Query } from '@nestjs/common';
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
  @Get('stays')
  @ApiOperation({ summary: 'Search active stays' })
  searchStays(@Query() query: StaySearchDto) {
    return this.searchService.searchStays(query);
  }

  @Public()
  @Get('escapes')
  @ApiOperation({ summary: 'Search active escapes' })
  searchEscapes(@Query() query: EscapeSearchDto) {
    return this.searchService.searchEscapes(query);
  }

  @Public()
  @Get('transport')
  @ApiOperation({ summary: 'Search active transport' })
  searchTransport(@Query() query: TransportSearchDto) {
    return this.searchService.searchTransport(query);
  }

    @Public()
  @Get('packages')
  @ApiOperation({ summary: 'Search published packages' })
  searchPackages(@Query() query: PackageSearchDto) {
    return this.searchService.searchPackages(query);
  }
}
