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
import {
  CreateEscapeRateTypeDto,
  CreateListingDto,
  CreateRoomTypeDto,
  CreateSlotDto,
  CreateStayRateTypeDto,
  CreateTransportRateTypeDto,
  CreateTransportTypeDto,
  CreateVehicleTypeDto,
  ListingQueryDto,
  QuoteQueryDto,
  UpdateListingDto,
  UpdateListingStatusDto,
  UpdateRateTypeDto,
  UpdateRoomTypeDto,
  UpdateSlotDto,
} from '../dto/catalogue.dto';
import { ListingsService } from '../listings.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
@ApiBearerAuth()
@ApiTags('Host Listings')
@Controller('host')
export class HostListingsController {
      constructor(private readonly listingsService: ListingsService) {}

  
  // Host create Listings

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Post()
  @ApiBearerAuth('access-token')
  create(@CurrentUser() user: any, @Body() dto: CreateListingDto) {
    return this.listingsService.create(user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Post('transport-type')
  @ApiBearerAuth('access-token')
  createTransportType(@CurrentUser() user: any, @Body() dto: CreateTransportTypeDto) {
    return this.listingsService.createTransportType(user, dto);
  }

 @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Post('vehicle-type')
  @ApiBearerAuth('access-token')
  addVehicleType(
    @CurrentUser() user: any,
    @Param('transportTypeId') transportTypeId: string,
    @Body() dto: CreateVehicleTypeDto,
  ) {
    return this.listingsService.addVehicleType(transportTypeId, dto);
  }

 // ─── Stay Create ────────────────────────────────────────────────────────


  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Post(':id/room-types')
  @ApiBearerAuth('access-token')
  addRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateRoomTypeDto,
  ) {
    return this.listingsService.addRoomType(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch('room-type')
  @ApiBearerAuth('access-token')
  updateRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
    @Body() dto: UpdateRoomTypeDto,
  ) {
    return this.propertiesService.updateRoomType(id, roomTypeId, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Delete('room-type')
  @ApiBearerAuth('access-token')
  removeRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
  ) {
    return this.propertiesService.removeRoomType(id, roomTypeId, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Put(':id/stay/inventory')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Upsert per-date room inventory rows' })
  setStayInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.propertiesService.setStayInventory(id, user, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Post('rate-type')
  @ApiBearerAuth('access-token')
  createStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateStayRateTypeDto,
  ) {
    return this.propertiesService.createStayRateType(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch('rate-type')
  @ApiBearerAuth('access-token')
  updateStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.propertiesService.updateStayRateType(id, rateTypeId, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete('rate-type')
  @ApiBearerAuth('access-token')
  removeStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
  ) {
    return this.propertiesService.removeStayRateType(id, rateTypeId, user);
  }

// ─── Escape Create ──────────────────────────────────────────────────────


  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/slots')
  @ApiBearerAuth('access-token')
  addSlot(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateSlotDto,
  ) {
    return this.propertiesService.addSlot(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/slots/:slotId')
  @ApiBearerAuth('access-token')
  updateSlot(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Body() dto: UpdateSlotDto,
  ) {
    return this.propertiesService.updateSlot(id, slotId, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/slots/:slotId')
  @ApiBearerAuth('access-token')
  removeSlot(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
  ) {
    return this.propertiesService.removeSlot(id, slotId, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/escape/inventory')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Upsert per-date escape slot inventory rows' })
  setEscapeInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.propertiesService.setEscapeInventory(id, user, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/escape/rate-types')
  @ApiBearerAuth('access-token')
  createEscapeRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateEscapeRateTypeDto,
  ) {
    return this.propertiesService.createEscapeRateType(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/escape/rate-types/:rateTypeId')
  @ApiBearerAuth('access-token')
  updateEscapeRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.propertiesService.updateEscapeRateType(id, rateTypeId, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/escape/rate-types/:rateTypeId')
  @ApiBearerAuth('access-token')
  removeEscapeRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
  ) {
    return this.propertiesService.removeEscapeRateType(id, rateTypeId, user);
  }

 // ─── Partner read ──────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Get('my-listings')
  @ApiBearerAuth('access-token')
  myListings(@CurrentUser() user: any, @Query('status') status?: string) {
    return this.propertiesService.myListings(user, status);
  }

  @Roles('HOST')
  @Get(':id/escape')
  getEscape(@Param('id') id: string) {
    return this.propertiesService.getEscape(id);
  }





}