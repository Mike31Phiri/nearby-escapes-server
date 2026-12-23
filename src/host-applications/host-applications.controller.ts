import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import type { Response } from 'express';
import { FilesInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateHostApplicationDto, ReviewHostApplicationDto, UpdateHostApplicationDto } from './dto/host-application.dto';
import { HostApplicationsService } from './host-applications.service';

@ApiTags('Host Applications')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('host-applications')
export class HostApplicationsController {
  constructor(private readonly applications: HostApplicationsService) {}

  @Post()
  @Roles('GUEST')
  @UseGuards(RolesGuard)
  @UseInterceptors(FilesInterceptor('documents', 10, {
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_request, file, callback) => {
      if (['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(null, true);
      } else {
        callback(new BadRequestException(`Unsupported document type: ${file.mimetype}`), false);
      }
    },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Apply for host access and upload supporting documents' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['businessName', 'businessType', 'registeredAddress'],
      properties: {
        businessName: { type: 'string' },
        businessType: { type: 'string' },
        businessRegistrationNumber: { type: 'string' },
        taxIdentificationNumber: { type: 'string' },
        registeredAddress: { type: 'string' },
        contactPhone: { type: 'string' },
        businessDescription: { type: 'string' },
        locations: { type: 'string', description: 'JSON array; each location includes name, address, latitude, and longitude.' },
        documentTypes: { type: 'string', description: 'JSON array with one type for each documents file.' },
        documents: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  create(
    @CurrentUser() user: User,
    @Body() dto: CreateHostApplicationDto,
    @UploadedFiles() files: Express.Multer.File[] = [],
  ) {
    if (dto.documentTypes && dto.documentTypes.length !== files.length) {
      throw new BadRequestException('documentTypes must contain one value for each uploaded documents file');
    }
    return this.applications.create(user.id, dto, files);
  }

  @Get('me')
  @Roles('GUEST', 'HOST')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get my host applications' })
  getMine(@CurrentUser() user: User) {
    return this.applications.getMine(user.id);
  }

  @Get(':id')
  @Roles('GUEST', 'HOST', 'ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get one host application; only admins receive document details' })
  findOne(@Param('id') id: string, @CurrentUser() user: User) {
    return this.applications.findOne(id, user.id, user.role);
  }

  @Patch(':id')
  @Roles('GUEST', 'ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update a pending host application' })
  update(
    @Param('id') id: string,
    @CurrentUser() user: User,
    @Body() dto: UpdateHostApplicationDto,
  ) {
    return this.applications.update(id, user.id, user.role, dto);
  }

  @Delete(':id')
  @Roles('GUEST', 'ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Delete a pending host application' })
  remove(@Param('id') id: string, @CurrentUser() user: User) {
    return this.applications.remove(id, user.id, user.role);
  }

  @Get()
  @Roles('ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'List host applications for admin review' })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'APPROVED', 'REJECTED'] })
  findAll(@Query('status') status?: 'PENDING' | 'APPROVED' | 'REJECTED') {
    return this.applications.findAll(status);
  }

  @Get(':id/documents/:index')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Download a host application document (admin only)' })
  async downloadDocument(
    @Param('id') id: string,
    @Param('index') index: string,
    @Res() response: Response,
  ) {
    const documentIndex = Number.parseInt(index, 10);
    if (!Number.isInteger(documentIndex) || documentIndex < 0) {
      throw new BadRequestException('Invalid document index');
    }
    const document = await this.applications.getAdminDocument(id, documentIndex);
    response.setHeader('Content-Type', document.mimeType);
    response.setHeader('Content-Disposition', `attachment; filename="${document.originalFileName.replace(/["\r\n]/g, '_')}"`);
    response.setHeader('Cache-Control', 'private, no-store');
    return response.send(document.buffer);
  }

  @Patch(':id/review')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Approve or reject a host application' })
  review(
    @Param('id') id: string,
    @CurrentUser() reviewer: User,
    @Body() dto: ReviewHostApplicationDto,
  ) {
    return this.applications.review(id, reviewer.id, dto);
  }
}
