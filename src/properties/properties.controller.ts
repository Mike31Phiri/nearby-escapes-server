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
import { PropertiesService } from './properties.service';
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
} from './dto/catalogue.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('Listings')
@Controller('listings')
export class PropertiesController {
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
  @Get('transport-types')
  @ApiOperation({ summary: 'List transport types and their vehicle types' })
  getTransportTypes() {
    return this.propertiesService.getTransportTypes();
  }

  @Public()
  @Get('host/:hostId')
  @ApiOperation({ summary: 'Active listings for a host user' })
  findByHost(@Param('hostId') hostId: string) {
    return this.propertiesService.findByHost(hostId);
  }

  // ─── Partner read ──────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Get('my-properties')
  @ApiBearerAuth('access-token')
  myListings(@CurrentUser() user: any, @Query('status') status?: string) {
    return this.propertiesService.myListings(user, status);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Get('drafts')
  @ApiBearerAuth('access-token')
  drafts(@CurrentUser() user: any) {
    return this.propertiesService.findDrafts(user);
  }

  // ─── Partner write: listings and transport types ───────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post()
  @ApiBearerAuth('access-token')
  create(@CurrentUser() user: any, @Body() dto: CreateListingDto) {
    return this.propertiesService.create(user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post('transport-types')
  @ApiBearerAuth('access-token')
  createTransportType(@CurrentUser() user: any, @Body() dto: CreateTransportTypeDto) {
    return this.propertiesService.createTransportType(user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post('transport-types/:transportTypeId/vehicle-types')
  @ApiBearerAuth('access-token')
  addVehicleType(
    @CurrentUser() user: any,
    @Param('transportTypeId') transportTypeId: string,
    @Body() dto: CreateVehicleTypeDto,
  ) {
    return this.propertiesService.addVehicleType(transportTypeId, dto);
  }

  // ─── Stay catalogue ────────────────────────────────────────────────────────

  @Public()
  @Get(':id/stays')
  getStay(@Param('id') id: string) {
    return this.propertiesService.getStay(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/room-types')
  @ApiBearerAuth('access-token')
  addRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateRoomTypeDto,
  ) {
    return this.propertiesService.addRoomType(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/room-types/:roomTypeId')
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
  @Roles('HOST', 'ADMIN')
  @Delete(':id/room-types/:roomTypeId')
  @ApiBearerAuth('access-token')
  removeRoomType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
  ) {
    return this.propertiesService.removeRoomType(id, roomTypeId, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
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
  @Roles('HOST', 'ADMIN')
  @Post(':id/stay/rate-types')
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
  @Patch(':id/stay/rate-types/:rateTypeId')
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
  @Delete(':id/stay/rate-types/:rateTypeId')
  @ApiBearerAuth('access-token')
  removeStayRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
  ) {
    return this.propertiesService.removeStayRateType(id, rateTypeId, user);
  }

  // ─── Escape catalogue ──────────────────────────────────────────────────────

  @Public()
  @Get(':id/escape')
  getEscape(@Param('id') id: string) {
    return this.propertiesService.getEscape(id);
  }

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

  // ─── Transport catalogue ───────────────────────────────────────────────────

  @Public()
  @Get(':id/transport')
  getTransport(@Param('id') id: string) {
    return this.propertiesService.getTransport(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/transport/inventory')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Upsert transport departures' })
  setTransportInventory(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.propertiesService.setTransportInventory(id, user, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/transport/rate-types')
  @ApiBearerAuth('access-token')
  createTransportRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: CreateTransportRateTypeDto,
  ) {
    return this.propertiesService.createTransportRateType(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/transport/rate-types/:rateTypeId')
  @ApiBearerAuth('access-token')
  updateTransportRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
    @Body() dto: UpdateRateTypeDto,
  ) {
    return this.propertiesService.updateTransportRateType(id, rateTypeId, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/transport/rate-types/:rateTypeId')
  @ApiBearerAuth('access-token')
  removeTransportRateType(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('rateTypeId') rateTypeId: string,
  ) {
    return this.propertiesService.removeTransportRateType(id, rateTypeId, user);
  }

  // ─── Quote: price and availability ─────────────────────────────────────────

  @Public()
  @Get(':id/availability')
  @ApiOperation({ summary: 'Price and check availability for a listing' })
  quote(@Param('id') id: string, @Query() query: QuoteQueryDto) {
    return this.propertiesService.quote(id, query);
  }

  // ─── Listing detail and write ──────────────────────────────────────────────

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Listing detail with its catalogue rows' })
  findOne(@Param('id') id: string) {
    return this.propertiesService.findOne(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id')
  @ApiBearerAuth('access-token')
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingDto,
  ) {
    return this.propertiesService.update(id, user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/status')
  @ApiBearerAuth('access-token')
  updateStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingStatusDto,
  ) {
    return this.propertiesService.updateListingStatus(id, user, dto.status);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id')
  @ApiBearerAuth('access-token')
  remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.propertiesService.remove(id, user);
  }
}
