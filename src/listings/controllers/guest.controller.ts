import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PropertiesService } from '../listings.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { ListingQueryDto } from '../dto/catalogue.dto';


@ApiBearerAuth 
@ApiOperation({ summary: 'Listings' })
@ApiTags('Listings')
@Controller('listings')
export class GuestListingsController {
  constructor(private readonly propertiesService: PropertiesService) {} 



 // ─── Public read ───────────────────────────────────────────────────────────

  @Public()
  @Get()
  @ApiOperation({ summary: 'List active listings' })
  list(@Query() query: ListingQueryDto) {
    return this.propertiesService.list(query);
  }

  @Public()
  @Get('discover')
  @ApiOperation({ summary: 'Discover active listings by type and city' })
  discover(@Query() query: ListingQueryDto) {
    return this.propertiesService.list(query);
  }

  @Public()
  @Get('transport-type')
  @ApiOperation({ summary: 'List transport types and their vehicle types' })
  getTransportTypes() {
    return this.propertiesService.getTransportTypes();
  }

  // Stays Read
 @Public()
  @Get(':id/stays')
  getStay(@Param('id') id: string) {
    return this.propertiesService.getStay(id);
  }






}