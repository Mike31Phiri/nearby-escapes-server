import { UpdatePropertyPoliciesDto } from '../policies/dto/policy.dto';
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
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
  ApiConsumes,
} from '@nestjs/swagger';
import { FilesInterceptor } from '@nestjs/platform-express';
import { PropertiesService } from './properties.service';
import { CreatePropertyDto } from './dto/create-property.dto';
import {
  UpdatePropertyDto,
  UpdatePropertyPricingDto,
  UpdatePropertyPricingResponseDto,
} from './dto/update-property.dto';
import { CreateStayDto, UpdateStayDto } from './dto/create-stay.dto';
import {
  CreateExperienceDto,
  UpdateExperienceDto,
} from './dto/create-experience.dto';
import {
  CreateTransportDto,
  UpdateTransportDto,
} from './dto/create-transport.dto';
import { PropertiesQueryDto } from './dto/properties-query.dto';
import { RemoveImageDto, AddAmenityDto, AddRuleDto } from './dto/property-extras.dto';
import {
  CreatePropertyPolicyDto,
  UpdatePropertyPolicyDto,
  SetPropertyPoliciesDto,
} from './dto/property-policy.dto';
import {
  CreatePropertyTagDto,
  SetPropertyTagsDto,
  CreatePropertyRecommendationDto,
  SetPropertyRecommendationsDto,
  ListingFilterQueryDto,
} from './dto/property-tag-recommendation.dto';
import {
  AdjustInventoryDto,
  UpdateListingStatusDto,
  UpdateListingStatusResponseDto,
} from './dto/create-listing-unified.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { User } from '@prisma/client';
import { PropertyStatus } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import {
  CreateUnifiedListingDto,
} from './dto/create-listing-unified.dto';

const PROPERTY_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

export function propertyImageFileFilter(
  _request: unknown,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) {
  if (PROPERTY_IMAGE_MIMES.includes(file.mimetype)) {
    callback(null, true);
  } else {
    callback(
      new BadRequestException(`Unsupported image type: ${file.mimetype}`),
      false,
    );
  }
}

@ApiTags('Listings')
@Controller(['listings', 'properties'])
export class PropertiesController {
  constructor(
    private readonly propertiesService: PropertiesService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post()
  @ApiOperation({ summary: 'Create a property with its type-specific details' })
  @ApiResponse({ status: 201, description: 'Returns the complete listing detail, including images and type-specific units.' })
  @ApiBearerAuth('access-token')
  async createUnified(
    @CurrentUser() user: User,
    @Body() dto: CreateUnifiedListingDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.createUnifiedListing(host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post('unified')
  @ApiOperation({ summary: 'Alias for creating a complete listing with type-specific details' })
  @ApiBearerAuth('access-token')
  createUnifiedAlias(@CurrentUser() user: User, @Body() dto: CreateUnifiedListingDto) {
    return this.propertiesService.createUnifiedListing(user.id, dto);
  }

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Search and filter properties',
  })
  findAll(@Query() query: PropertiesQueryDto) {
    return this.propertiesService.searchProperties(query);
  }

  @Public()
  @Get('tags/available')
  @ApiOperation({
    summary:
      'Get all distinct tags grouped by category for filter pills and chips',
  })
  getAvailableTags() {
    return this.propertiesService.getAllAvailableTags();
  }

  @Public()
  @Get('discover')
  @ApiOperation({
    summary:
      'Filter and discover properties using tags, category, amenities, activity, trip type, or recommendations',
  })
  filterProperties(@Query() query: ListingFilterQueryDto) {
    return this.propertiesService.filterByTags(query);
  }

  @Public()
  @Get('sample-images')
  @ApiOperation({
    summary:
      'Get sample/stock image URLs stored in DB for API testing and mock listing creation',
  })
  getSampleImages(
    @Query('category') category?: string,
    @Query('limit') limit?: string,
  ) {
    return this.propertiesService.getSampleImages(
      category,
      limit ? parseInt(limit, 10) : undefined,
    );
  }

  @Public()
  @Get('units/:unitType/:unitId/tags')
  @ApiOperation({
    summary: 'Get tags for a specific Stay, Experience, or Transport unit',
  })
  getUnitTags(
    @Param('unitType') unitType: 'stay' | 'experience' | 'transport',
    @Param('unitId') unitId: string,
  ) {
    return this.propertiesService.getTags(unitType, unitId);
  }

  @Public()
  @Get('units/:unitType/:unitId/recommendations')
  @ApiOperation({
    summary:
      'Get recommendations for a specific Stay, Experience, or Transport unit',
  })
  getUnitRecommendations(
    @Param('unitType') unitType: 'stay' | 'experience' | 'transport',
    @Param('unitId') unitId: string,
  ) {
    return this.propertiesService.getRecommendations(unitType, unitId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Get('drafts')
  @ApiOperation({
    summary: 'Get all draft listings for the authenticated host',
  })
  @ApiBearerAuth('access-token')
  async getMyDrafts(@CurrentUser() user: User) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.findDraftsByHost(host.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Get('drafts/:id')
  @ApiOperation({
    summary:
      'Get a specific draft listing for the authenticated host (wizard resume)',
  })
  @ApiBearerAuth('access-token')
  async getMyDraftById(@CurrentUser() user: User, @Param('id') id: string) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.findDraftById(id, host.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Get('my-properties')
  @ApiOperation({
    summary:
      'All properties owned by the authenticated host (can filter ?status=ACTIVE or DRAFT)',
  })
  @ApiBearerAuth('access-token')
  async getMyProperties(
    @CurrentUser() user: User,
    @Query('status') status?: PropertyStatus,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.findByHost(host.id, status);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post('draft')
  @ApiOperation({ summary: 'Save new listing as draft (Save & Exit)' })
  @ApiBearerAuth('access-token')
  async saveDraft(@CurrentUser() user: User, @Body() dto: CreatePropertyDto) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.saveDraft(host.id, dto);
  }

  @Public()
  @Get('host/:hostId')
  @ApiOperation({
    summary:
      'Public listings for a host profile (GUESTS ONLY — strictly ACTIVE listings)',
  })
  findByHost(@Param('hostId') hostId: string) {
    return this.propertiesService.findByHost(hostId, PropertyStatus.ACTIVE);
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Single property detail with all units',
  })
  findOne(@Param('id') id: string) {
    return this.propertiesService.findOneFromDb(id);
  }

  @Public()
  @Get(':id/tags')
  @ApiOperation({ summary: 'All tags for a property' })
  getPropertyTags(@Param('id') id: string) {
    return this.propertiesService.getTags('property', id);
  }

  @Public()
  @Get(':id/recommendations')
  @ApiOperation({ summary: 'All curated recommendations for a property' })
  getPropertyRecommendations(@Param('id') id: string) {
    return this.propertiesService.getRecommendations('property', id);
  }

  // ── WRITE PATH: Properties (Business master entity) ─────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post('business')
  @ApiOperation({ summary: 'Create a property business brand' })
  @ApiBearerAuth('access-token')
  async create(@CurrentUser() user: User, @Body() dto: CreatePropertyDto) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.createProperty(host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id')
  @ApiOperation({ summary: 'Update property master entity' })
  @ApiBearerAuth('access-token')
  async update(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.update(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/draft')
  @ApiOperation({
    summary: 'Update an existing draft listing (Save & Exit step)',
  })
  @ApiBearerAuth('access-token')
  async updateDraft(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateDraft(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/status')
  @ApiOperation({
    summary:
      'Update property status (active, draft, paused, archived, inactive)',
  })
  @ApiResponse({ status: 200, type: UpdateListingStatusResponseDto })
  @ApiBearerAuth('access-token')
  async updateStatus(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdateListingStatusDto,
  ): Promise<UpdateListingStatusResponseDto> {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateListingStatus(id, host.id, dto.status);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/inventory')
  @ApiOperation({
    summary: 'Adjust property inventory count (increase / decrease / set)',
  })
  @ApiBearerAuth('access-token')
  async adjustInventory(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: AdjustInventoryDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.adjustInventoryCount(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/pricing')
  @ApiOperation({
    summary:
      'Update master property pricing table (persists historical bookings)',
  })
  @ApiBearerAuth('access-token')
  async updatePricing(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyPricingDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updatePropertyPricing(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/wizard/step/:step')
  @ApiOperation({
    summary: 'Save stage data when host clicks Next in listing wizard',
  })
  @ApiBearerAuth('access-token')
  async saveWizardStep(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('step') step: string,
    @Body() payload: any,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.saveWizardStep(
      id,
      host.id,
      parseInt(step, 10),
      payload,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/publish')
  @ApiOperation({
    summary: 'Publish a draft listing (validates completeness and activates)',
  })
  @ApiBearerAuth('access-token')
  async publish(@CurrentUser() user: User, @Param('id') id: string) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.publishListing(id, host.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete property' })
  @ApiBearerAuth('access-token')
  async remove(@CurrentUser() user: User, @Param('id') id: string) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.remove(id, host.id);
  }

  // ── STAYS UNITS (Rooms / chalets / flats under a STAY property) ─────────────

  @Public()
  @Get(':id/stays')
  @ApiOperation({ summary: 'List all stay units for a property' })
  listStays(@Param('id') id: string) {
    return this.propertiesService.listStays(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/stays')
  @ApiOperation({ summary: 'Add a room/chalet/unit to a STAY property' })
  @ApiBearerAuth('access-token')
  async addStay(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreateStayDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addStay(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/stays/:stayId')
  @ApiOperation({ summary: 'Update a room/chalet/unit' })
  @ApiBearerAuth('access-token')
  async updateStay(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('stayId') stayId: string,
    @Body() dto: UpdateStayDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateStay(id, stayId, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/stays/:stayId')
  @ApiOperation({ summary: 'Remove a room/chalet/unit' })
  @ApiBearerAuth('access-token')
  async removeStay(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('stayId') stayId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeStay(id, stayId, host.id);
  }

  // ── EXPERIENCE UNITS (Packages / tours under an EXPERIENCE property) ─────────

  @Public()
  @Get(':id/experiences')
  @ApiOperation({ summary: 'List all experience packages for a property' })
  listExperiences(@Param('id') id: string) {
    return this.propertiesService.listExperiences(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/experiences')
  @ApiOperation({ summary: 'Add a tour/package to an EXPERIENCE property' })
  @ApiBearerAuth('access-token')
  async addExperience(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreateExperienceDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addExperience(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/experiences/:experienceId')
  @ApiOperation({ summary: 'Update an experience package' })
  @ApiBearerAuth('access-token')
  async updateExperience(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('experienceId') experienceId: string,
    @Body() dto: UpdateExperienceDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateExperience(
      id,
      experienceId,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/experiences/:experienceId')
  @ApiOperation({ summary: 'Remove an experience package' })
  @ApiBearerAuth('access-token')
  async removeExperience(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('experienceId') experienceId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeExperience(id, experienceId, host.id);
  }

  // ── TRANSPORT UNITS (Routes / vehicles under a TRANSPORT property) ──────────

  @Public()
  @Get(':id/transport')
  @ApiOperation({ summary: 'List all transport routes for a property' })
  listTransports(@Param('id') id: string) {
    return this.propertiesService.listTransports(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/transport')
  @ApiOperation({ summary: 'Add a route to a TRANSPORT property' })
  @ApiBearerAuth('access-token')
  async addTransport(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreateTransportDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addTransport(id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch(':id/transport/:transportId')
  @ApiOperation({ summary: 'Update a transport route' })
  @ApiBearerAuth('access-token')
  async updateTransport(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('transportId') transportId: string,
    @Body() dto: UpdateTransportDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateTransport(
      id,
      transportId,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/transport/:transportId')
  @ApiOperation({ summary: 'Remove a transport route' })
  @ApiBearerAuth('access-token')
  async removeTransport(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('transportId') transportId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeTransport(id, transportId, host.id);
  }

  // ── IMAGES, AMENITIES, RULES ────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/images')
  @UseInterceptors(
    FilesInterceptor('files', 10, {
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: propertyImageFileFilter,
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload images directly to a property' })
  @ApiBearerAuth('access-token')
  async addImages(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.uploadPropertyImages(id, host.id, files);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/images')
  @ApiOperation({ summary: 'Remove image from property' })
  @ApiBearerAuth('access-token')
  async removeImage(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: RemoveImageDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeImage(id, host.id, dto.imageUrl);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/amenities')
  @ApiOperation({ summary: 'Add dynamic amenity to property' })
  @ApiBearerAuth('access-token')
  async addAmenity(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: AddAmenityDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addAmenity(id, host.id, dto.name, dto.icon);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/amenities/:amenityId')
  @ApiOperation({ summary: 'Remove amenity from property' })
  @ApiBearerAuth('access-token')
  async removeAmenity(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('amenityId') amenityId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeAmenity(id, host.id, amenityId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/rules')
  @ApiOperation({ summary: 'Add rule to property' })
  @ApiBearerAuth('access-token')
  async addRule(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: AddRuleDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addRule(id, host.id, dto.rule);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete(':id/rules/:ruleId')
  @ApiOperation({ summary: 'Remove rule from property' })
  @ApiBearerAuth('access-token')
  async removeRule(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('ruleId') ruleId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeRule(id, host.id, ruleId);
  }

  // ── LISTING POLICIES ────────────────────────────────────────────────────────
  // Policies are scoped to unit types: stays, experiences, transport.
  // Policies are returned automatically on GET /properties/:id via fullInclude.

  // ─ STAYS policies ─

  @Public()
  @Get(':id/stays/:stayId/policies')
  @ApiOperation({ summary: 'Get all policies for a stay unit (public)' })
  getStayPolicies(@Param('stayId') stayId: string) {
    return this.propertiesService.getUnitPolicies('stay', stayId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/stays/:stayId/policies')
  @ApiOperation({ summary: 'Add a policy to a stay unit' })
  @ApiBearerAuth('access-token')
  async addStayPolicy(
    @CurrentUser() user: User,
    @Param('stayId') stayId: string,
    @Body() dto: CreatePropertyPolicyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addUnitPolicy(
      'stay',
      stayId,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/stays/:stayId/policies')
  @ApiOperation({
    summary: 'Bulk-replace all policies for a stay unit (PUT = full replace)',
  })
  @ApiBearerAuth('access-token')
  async setStayPolicies(
    @CurrentUser() user: User,
    @Param('stayId') stayId: string,
    @Body() dto: SetPropertyPoliciesDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setUnitPolicies(
      'stay',
      stayId,
      host.id,
      dto,
    );
  }

  // ─ EXPERIENCES policies ─

  @Public()
  @Get(':id/experiences/:experienceId/policies')
  @ApiOperation({ summary: 'Get all policies for an experience unit (public)' })
  getExperiencePolicies(@Param('experienceId') experienceId: string) {
    return this.propertiesService.getUnitPolicies(
      'experience',
      experienceId,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/experiences/:experienceId/policies')
  @ApiOperation({ summary: 'Add a policy to an experience unit' })
  @ApiBearerAuth('access-token')
  async addExperiencePolicy(
    @CurrentUser() user: User,
    @Param('experienceId') experienceId: string,
    @Body() dto: CreatePropertyPolicyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addUnitPolicy(
      'experience',
      experienceId,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/experiences/:experienceId/policies')
  @ApiOperation({
    summary:
      'Bulk-replace all policies for an experience unit (PUT = full replace)',
  })
  @ApiBearerAuth('access-token')
  async setExperiencePolicies(
    @CurrentUser() user: User,
    @Param('experienceId') experienceId: string,
    @Body() dto: SetPropertyPoliciesDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setUnitPolicies(
      'experience',
      experienceId,
      host.id,
      dto,
    );
  }

  // ─ TRANSPORT policies ─

  @Public()
  @Get(':id/transport/:transportId/policies')
  @ApiOperation({ summary: 'Get all policies for a transport unit (public)' })
  getTransportPolicies(@Param('transportId') transportId: string) {
    return this.propertiesService.getUnitPolicies('transport', transportId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/transport/:transportId/policies')
  @ApiOperation({ summary: 'Add a policy to a transport unit' })
  @ApiBearerAuth('access-token')
  async addTransportPolicy(
    @CurrentUser() user: User,
    @Param('transportId') transportId: string,
    @Body() dto: CreatePropertyPolicyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addUnitPolicy(
      'transport',
      transportId,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/transport/:transportId/policies')
  @ApiOperation({
    summary:
      'Bulk-replace all policies for a transport unit (PUT = full replace)',
  })
  @ApiBearerAuth('access-token')
  async setTransportPolicies(
    @CurrentUser() user: User,
    @Param('transportId') transportId: string,
    @Body() dto: SetPropertyPoliciesDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setUnitPolicies(
      'transport',
      transportId,
      host.id,
      dto,
    );
  }

  // ─ Shared single-policy edit/delete (works for all unit types) ─

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Patch('policies/:policyId')
  @ApiOperation({ summary: 'Update a single property policy' })
  @ApiBearerAuth('access-token')
  async updatePropertyPolicy(
    @CurrentUser() user: User,
    @Param('policyId') policyId: string,
    @Body() dto: UpdatePropertyPolicyDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updateUnitPolicy(policyId, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete('policies/:policyId')
  @ApiOperation({ summary: 'Delete a single property policy' })
  @ApiBearerAuth('access-token')
  async removePropertyPolicy(
    @CurrentUser() user: User,
    @Param('policyId') policyId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeUnitPolicy(policyId, host.id);
  }

  // ── TAGS & RECOMMENDATIONS MANAGEMENT ───────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/tags')
  @ApiOperation({ summary: 'Add a tag to a property' })
  @ApiBearerAuth('access-token')
  async addPropertyTag(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreatePropertyTagDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addTag('property', id, host.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/tags')
  @ApiOperation({ summary: 'Bulk replace all tags on a property' })
  @ApiBearerAuth('access-token')
  async setPropertyTags(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: SetPropertyTagsDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setTags('property', id, host.id, dto.tags);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete('tags/:tagId')
  @ApiOperation({ summary: 'Delete a tag' })
  @ApiBearerAuth('access-token')
  async removeTag(@CurrentUser() user: User, @Param('tagId') tagId: string) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeTag(tagId, host.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/recommendations')
  @ApiOperation({ summary: 'Add a recommendation to a property' })
  @ApiBearerAuth('access-token')
  async addPropertyRecommendation(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreatePropertyRecommendationDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.addRecommendation(
      'property',
      id,
      host.id,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/recommendations')
  @ApiOperation({ summary: 'Bulk replace all recommendations on a property' })
  @ApiBearerAuth('access-token')
  async setPropertyRecommendations(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: SetPropertyRecommendationsDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setRecommendations(
      'property',
      id,
      host.id,
      dto.recommendations,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Delete('recommendations/:recId')
  @ApiOperation({ summary: 'Delete a recommendation' })
  @ApiBearerAuth('access-token')
  async removeRecommendation(
    @CurrentUser() user: User,
    @Param('recId') recId: string,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.removeRecommendation(recId, host.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put('units/:unitType/:unitId/tags')
  @ApiOperation({
    summary:
      'Bulk replace tags on a specific unit (stay, experience, or transport)',
  })
  @ApiBearerAuth('access-token')
  async setUnitTags(
    @CurrentUser() user: User,
    @Param('unitType') unitType: 'stay' | 'experience' | 'transport',
    @Param('unitId') unitId: string,
    @Body() dto: SetPropertyTagsDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setTags(unitType, unitId, host.id, dto.tags);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put('units/:unitType/:unitId/recommendations')
  @ApiOperation({ summary: 'Bulk replace recommendations on a specific unit' })
  @ApiBearerAuth('access-token')
  async setUnitRecommendations(
    @CurrentUser() user: User,
    @Param('unitType') unitType: 'stay' | 'experience' | 'transport',
    @Param('unitId') unitId: string,
    @Body() dto: SetPropertyRecommendationsDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.setRecommendations(
      unitType,
      unitId,
      host.id,
      dto.recommendations,
    );
  }

  @Public()
  @Get(':id/policies')
  @ApiOperation({ summary: 'Public: Fetch Property Policies' })
  async getPropertyPolicies(@Param('id') id: string) {
    return this.propertiesService.getPropertyPolicies(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Put(':id/policies')
  @ApiOperation({ summary: 'Host: Update Property Policies' })
  @ApiBearerAuth('access-token')
  async updatePropertyPolicies(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdatePropertyPoliciesDto,
  ) {
    const host = await this.getPropertyActor(user);
    return this.propertiesService.updatePropertyPolicies(id, host.id, dto);
  }

  private async getPropertyActor(user: User): Promise<{ id: string }> {
    return user;
  }

}
