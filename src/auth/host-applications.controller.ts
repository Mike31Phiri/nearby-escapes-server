import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from './decorators/current-user.decorator';
import { Roles } from './decorators/roles.decorator';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { CreateHostApplicationDto } from './dto/create-host-application.dto';
import { ReviewHostApplicationDto } from './dto/review-host-application.dto';
import { HostApplicationsService } from './host-applications.service';
import { S3Service } from '../uploads/s3.service';
import { MalwareScannerService } from '../uploads/malware-scanner.service';

const HOST_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

@ApiTags('Auth')
@ApiBearerAuth('access-token')
@Controller('auth/host-applications')
export class HostApplicationsController {
  constructor(
    private readonly applications: HostApplicationsService,
    private readonly s3: S3Service,
    private readonly malwareScanner: MalwareScannerService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Post('documents')
  @UseInterceptors(
    FilesInterceptor('files', 5, {
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (_request, file, callback) => {
        if (HOST_DOCUMENT_MIMES.has(file.mimetype)) return callback(null, true);
        return callback(
          new BadRequestException('Documents must be PDF, JPEG, or PNG files.'),
          false,
        );
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload documents for a host application',
    description:
      'Upload PACRA, TPIN, operating-license, insurance, or other business documents before submitting the application. Maximum five files, 10 MB each.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Uploaded files and owner-scoped object keys.',
    schema: {
      example: {
        documents: [
          {
            originalFileName: 'pacra-certificate.pdf',
            key: 'host-applications/user-id/uuid.pdf',
            mimeType: 'application/pdf',
            size: 248123,
          },
        ],
      },
    },
  })
  async uploadDocuments(
    @CurrentUser() user: User,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    if (!files?.length)
      throw new BadRequestException('Upload at least one document.');
    if (!this.s3.isEnabled()) {
      throw new BadRequestException('Document storage is not configured.');
    }

    const documents: Array<{
      originalFileName: string;
      key: string;
      mimeType: string;
      size: number;
    }> = [];
    for (const file of files) {
      this.malwareScanner.validateBuffer(
        file.buffer,
        file.mimetype,
        file.originalname,
      );
      const uploaded = await this.s3.upload(file.buffer, file.originalname, {
        folder: `host-applications/${user.id}`,
        contentType: file.mimetype,
      });
      documents.push({
        originalFileName: file.originalname,
        key: uploaded.key,
        mimeType: file.mimetype,
        size: file.size,
      });
    }
    return { documents };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Post()
  @ApiOperation({
    summary: 'Submit a host application',
    description:
      'Submits business identity, PACRA/TPIN and operational documents, and one or more business locations for admin review. Approval changes the account role to HOST.',
  })
  @ApiBody({ type: CreateHostApplicationDto })
  @ApiResponse({
    status: 201,
    description: 'Application submitted as PENDING.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid data or document key not owned by this applicant.',
  })
  @ApiResponse({
    status: 409,
    description: 'A pending application already exists.',
  })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 403, description: 'Only guest accounts may apply.' })
  submit(@CurrentUser() user: User, @Body() dto: CreateHostApplicationDto) {
    return this.applications.submit(user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  @ApiOperation({ summary: 'Get my host application and its review status' })
  @ApiResponse({
    status: 200,
    description: 'The caller’s applications, newest first.',
  })
  listMine(@CurrentUser() user: User) {
    return this.applications.listMine(user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Get()
  @ApiOperation({ summary: 'List host applications for admin review' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
  })
  @ApiResponse({
    status: 200,
    description:
      'Up to 100 applications with business documents and locations.',
  })
  @ApiResponse({ status: 403, description: 'Admin role required.' })
  listForReview(@Query('status') status?: string) {
    return this.applications.listForReview(status);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Patch(':applicationId/review')
  @ApiOperation({
    summary: 'Approve or reject a pending host application',
    description:
      'Approving an application changes the applicant role to HOST in the same database transaction.',
  })
  @ApiBody({ type: ReviewHostApplicationDto })
  @ApiResponse({ status: 200, description: 'Application reviewed.' })
  @ApiResponse({ status: 404, description: 'Application not found.' })
  @ApiResponse({
    status: 409,
    description: 'Application has already been reviewed.',
  })
  @ApiResponse({ status: 403, description: 'Admin role required.' })
  review(
    @CurrentUser() reviewer: User,
    @Param('applicationId') applicationId: string,
    @Body() dto: ReviewHostApplicationDto,
  ) {
    return this.applications.review(applicationId, reviewer.id, dto);
  }
}
