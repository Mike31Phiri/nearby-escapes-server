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
import { SearchQueryDto } from '../dto/search-query.dto';
import { SearchDTO } from '../dto/search.dto';
import { SearchService } from '../search.service';

@ApiTags('Search')
@Controller('search')
export class GuestSearchController {
  constructor(private readonly searchService: SearchService) {}

  @Public()
  @Version(['1', VERSION_NEUTRAL])
  @Get()
  @ApiOperation({ summary: 'Search active listings' })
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
