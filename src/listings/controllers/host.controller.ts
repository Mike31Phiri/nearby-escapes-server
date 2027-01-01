import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import {
  CreateEscapeInventoryDto,
  CreateEscapeRateTypeDto,
  CreateListingDto,
  CreateRoomTypeDto,
  CreateSlotDto,
  CreateStayInventoryDto,
  CreateStayRateTypeDto,
  CreateTransportInventoryDto,
  CreateTransportRateTypeDto,
  UpdateEscapeInventoryDto,
  UpdateListingDto,
  UpdateListingStatusDto,
  UpdateRateTypeDto,
  UpdateRoomTypeDto,
  UpdateSlotDto,
  UpdateStayInventoryDto,
  UpdateTransportDetailsDto,
  UpdateTransportInventoryDto,
} from '../dto/catalogue.dto';
import { ListingsService } from '../listings.service';

@ApiTags('Host Listings')
@ApiBearerAuth('access-token')
@Controller('host/listings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  list(@CurrentUser() user: any, @Query('status') status?: string) {
    return this.listings.myListings(user, status);
  }

  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.listings.findMyListing(id, user);
  }

  @Post()
  @ApiOperation({ summary: 'Create a DRAFT listing (root row)' })
  create(@CurrentUser() user: any, @Body() dto: CreateListingDto) {
    return this.listings.create(user, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingDto,
  ) {
    return this.listings.update(id, user, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingStatusDto,
  ) {
    return this.listings.updateMyListingStatus(id, user, dto.status);
  }

  // ---------- STAY chain: roomTypes -> inventory -> rateTypes ----------

  @Post(':id/stay/room-types')
  @ApiOperation({ summary: 'Create a room type on a stay listing' })
  createRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateRoomTypeDto,
  ) {
    return this.listings.createRoomType(id, user, dto);
  }

  @Patch(':id/stay/room-types/:roomTypeId')
  @ApiOperation({ summary: 'Patch a room type on a stay listing' })
  updateRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
    @Body() dto: UpdateRoomTypeDto,
  ) {
    return this.listings.updateRoomType(id, user, roomTypeId, dto);
  }

  @Post(':id/stay/inventory')
  @ApiOperation({ summary: 'Create a stay inventory row for one date' })
  createStayInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateStayInventoryDto,
  ) {
    return this.listings.createStayInventory(id, user, dto);
  }

  @Patch(':id/stay/inventory/:inventoryId')
  @ApiOperation({ summary: 'Patch a stay inventory row' })
  updateStayInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('inventoryId') inventoryId: string,
    @Body() dto: UpdateStayInventoryDto,
  ) {
    return this.listings.updateStayInventory(id, user, inventoryId, dto);
  }

  @Post(':id/stay/rates')
  @ApiOperation({ summary: 'Create a stay rate type' })
  createStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateStayRateTypeDto,
  ) {
    return this.listings.createStayRateType(id, user, dto);
  }

  @Patch(':id/stay/rates/:rateId')
  @ApiOperation({ summary: 'Patch a stay rate type' })
  updateStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateId') rateId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.listings.updateStayRateType(id, user, rateId, dto);
  }

  // ---------- ESCAPE chain: slots -> inventory -> rateTypes ----------

  @Post(':id/escape/slots')
  @ApiOperation({ summary: 'Create a slot on an escape listing' })
  createSlot(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateSlotDto,
  ) {
    return this.listings.createSlot(id, user, dto);
  }

  @Patch(':id/escape/slots/:slotId')
  @ApiOperation({ summary: 'Patch a slot on an escape listing' })
  updateSlot(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Body() dto: UpdateSlotDto,
  ) {
    return this.listings.updateSlot(id, user, slotId, dto);
  }

  @Post(':id/escape/inventory')
  @ApiOperation({ summary: 'Create an escape inventory row for one date' })
  createEscapeInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateEscapeInventoryDto,
  ) {
    return this.listings.createEscapeInventory(id, user, dto);
  }

  @Patch(':id/escape/inventory/:inventoryId')
  @ApiOperation({ summary: 'Patch an escape inventory row' })
  updateEscapeInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('inventoryId') inventoryId: string,
    @Body() dto: UpdateEscapeInventoryDto,
  ) {
    return this.listings.updateEscapeInventory(id, user, inventoryId, dto);
  }

  @Post(':id/escape/rates')
  @ApiOperation({ summary: 'Create an escape rate type' })
  createEscapeRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateEscapeRateTypeDto,
  ) {
    return this.listings.createEscapeRateType(id, user, dto);
  }

  @Patch(':id/escape/rates/:rateId')
  @ApiOperation({ summary: 'Patch an escape rate type' })
  updateEscapeRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateId') rateId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.listings.updateEscapeRateType(id, user, rateId, dto);
  }

  // ---------- TRANSPORT chain: transport -> inventory -> rateTypes ----------

  @Patch(':id/transport')
  @ApiOperation({ summary: 'Patch the transport row of a transport listing' })
  updateTransport(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateTransportDetailsDto,
  ) {
    return this.listings.updateTransport(id, user, dto);
  }

  @Post(':id/transport/inventory')
  @ApiOperation({ summary: 'Create a transport departure row' })
  createTransportInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateTransportInventoryDto,
  ) {
    return this.listings.createTransportInventory(id, user, dto);
  }

  @Patch(':id/transport/inventory/:inventoryId')
  @ApiOperation({ summary: 'Patch a transport inventory row' })
  updateTransportInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('inventoryId') inventoryId: string,
    @Body() dto: UpdateTransportInventoryDto,
  ) {
    return this.listings.updateTransportInventory(id, user, inventoryId, dto);
  }

  @Post(':id/transport/rates')
  @ApiOperation({ summary: 'Create a transport rate type' })
  createTransportRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateTransportRateTypeDto,
  ) {
    return this.listings.createTransportRateType(id, user, dto);
  }

  @Patch(':id/transport/rates/:rateId')
  @ApiOperation({ summary: 'Patch a transport rate type' })
  updateTransportRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateId') rateId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.listings.updateTransportRateType(id, user, rateId, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.listings.remove(id, user);
  }
}
