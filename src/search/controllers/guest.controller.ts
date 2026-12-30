import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { SearchQueryDto } from '../dto/search-query.dto';
import { SearchService } from '../search.service';

@ApiTags('Search')
@Controller('search')
export class GuestSearchController {
  constructor(private readonly search: SearchService) {}

  @Public()
  @Post()
  @ApiOperation({ summary: 'Search listings' })
  @ApiBody({ type: SearchDTO })
  search(@Body() data: SearchDTO) {
    return this.searchService.search(data);
  }

}
