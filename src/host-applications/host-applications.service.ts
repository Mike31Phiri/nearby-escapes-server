import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHostApplicationDto, ReviewHostApplicationDto, UpdateHostApplicationDto } from './dto/host-application.dto';
import { S3Service } from '../uploads/s3.service';
import { MalwareScannerService } from '../uploads/malware-scanner.service';

@Injectable()
export class HostApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly malwareScanner: MalwareScannerService,
  ) {}

  async create(applicantId: string, dto: CreateHostApplicationDto, files: Express.Multer.File[]) {
    const user = await this.prisma.user.findUnique({ where: { id: applicantId } });
    if (!user || user.deletedAt) throw new NotFoundException('Applicant account not found');
    if (user.role !== 'GUEST') {
      throw new BadRequestException('Only guest accounts can apply to become hosts');
    }
    if (files.length > 0 && !this.s3.isEnabled()) {
      throw new ServiceUnavailableException('Document storage is not configured');
    }

    const uploaded: Array<{ key: string; type: string; name: string; originalFileName: string; mimeType: string; size: number }> = [];
    try {
      for (const [index, file] of files.entries()) {
        this.malwareScanner.validateBuffer(file.buffer, file.mimetype, file.originalname);
        const stored = await this.s3.upload(file.buffer, file.originalname, {
          folder: `host-applications/${applicantId}`,
          contentType: file.mimetype,
        });
        uploaded.push({
          key: stored.key,
          type: dto.documentTypes?.[index] || 'OTHER',
          name: file.originalname,
          originalFileName: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
        });
      }

      return await this.prisma.hostApplication.create({
        data: {
          applicantId,
          businessName: dto.businessName,
          businessType: dto.businessType,
          businessRegistrationNumber: dto.businessRegistrationNumber,
          taxIdentificationNumber: dto.taxIdentificationNumber,
          registeredAddress: dto.registeredAddress,
          contactPhone: dto.contactPhone,
          businessDescription: dto.businessDescription,
          locations: dto.locations as Prisma.InputJsonValue | undefined,
          documents: uploaded as Prisma.InputJsonValue,
        },
        select: {
          id: true,
          applicantId: true,
          businessName: true,
          businessType: true,
          businessRegistrationNumber: true,
          taxIdentificationNumber: true,
          registeredAddress: true,
          contactPhone: true,
          businessDescription: true,
          locations: true,
          status: true,
          reviewNotes: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    } catch (error: any) {
      if (uploaded.length) await this.s3.deleteMany(uploaded.map((file) => file.key));
      if (error?.code === 'P2002') {
        throw new ConflictException('You already have a pending host application');
      }
      throw error;
    }
  }

  async getMine(applicantId: string) {
    return this.prisma.hostApplication.findMany({
      where: { applicantId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        applicantId: true,
        businessName: true,
        businessType: true,
        businessRegistrationNumber: true,
        taxIdentificationNumber: true,
        registeredAddress: true,
        contactPhone: true,
        businessDescription: true,
        locations: true,
        status: true,
        reviewNotes: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async findOne(id: string, viewerId: string, viewerRole: string) {
    const application = await this.prisma.hostApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException('Host application not found');
    const isAdmin = viewerRole === 'ADMIN' || viewerRole === 'SUPER_ADMIN';
    if (!isAdmin && application.applicantId !== viewerId) {
      throw new NotFoundException('Host application not found');
    }
    if (isAdmin) {
      const documents = await this.adminDocuments(application.id, application.documents);
      return { ...application, documents };
    }
    const { documents: _documents, ...applicantView } = application;
    return applicantView;
  }

  async update(id: string, actorId: string, actorRole: string, dto: UpdateHostApplicationDto) {
    const application = await this.prisma.hostApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException('Host application not found');
    const isAdmin = actorRole === 'ADMIN' || actorRole === 'SUPER_ADMIN';
    if (!isAdmin && application.applicantId !== actorId) {
      throw new NotFoundException('Host application not found');
    }
    if (application.status !== 'PENDING') {
      throw new ConflictException('Only pending host applications can be edited');
    }

    return this.prisma.hostApplication.update({
      where: { id },
      data: {
        businessName: dto.businessName,
        businessType: dto.businessType,
        businessRegistrationNumber: dto.businessRegistrationNumber,
        taxIdentificationNumber: dto.taxIdentificationNumber,
        registeredAddress: dto.registeredAddress,
        contactPhone: dto.contactPhone,
        businessDescription: dto.businessDescription,
        locations: dto.locations as Prisma.InputJsonValue | undefined,
      },
      select: {
        id: true,
        applicantId: true,
        businessName: true,
        businessType: true,
        businessRegistrationNumber: true,
        taxIdentificationNumber: true,
        registeredAddress: true,
        contactPhone: true,
        businessDescription: true,
        locations: true,
        status: true,
        reviewNotes: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async remove(id: string, actorId: string, actorRole: string) {
    const application = await this.prisma.hostApplication.findUnique({ where: { id } });
    if (!application) throw new NotFoundException('Host application not found');
    const isAdmin = actorRole === 'ADMIN' || actorRole === 'SUPER_ADMIN';
    if (!isAdmin && application.applicantId !== actorId) {
      throw new NotFoundException('Host application not found');
    }
    if (application.status !== 'PENDING') {
      throw new ConflictException('Only pending host applications can be deleted');
    }

    const documents = Array.isArray(application.documents) ? application.documents : [];
    await this.prisma.hostApplication.delete({ where: { id } });
    await this.s3.deleteMany(documents.map((document: any) => document.key).filter(Boolean));
    return { id, deleted: true };
  }

  async findAll(status?: 'PENDING' | 'APPROVED' | 'REJECTED') {
    const applications = await this.prisma.hostApplication.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        applicant: {
          select: { id: true, name: true, email: true, phone: true, role: true },
        },
        reviewedBy: { select: { id: true, name: true, email: true } },
      },
    });
    return Promise.all(applications.map(async (application) => ({
      ...application,
      documents: await this.adminDocuments(application.id, application.documents),
    })));
  }

  private async adminDocuments(applicationId: string, documentsValue: Prisma.JsonValue | null) {
    const documents = Array.isArray(documentsValue) ? documentsValue : [];
    return documents.map((document: any, index: number) => ({
      type: document.type,
      name: document.name,
      originalFileName: document.originalFileName,
      mimeType: document.mimeType,
      size: document.size,
      downloadUrl: `/api/host-applications/${applicationId}/documents/${index}`,
    }));
  }

  async getAdminDocument(applicationId: string, index: number) {
    const application = await this.prisma.hostApplication.findUnique({
      where: { id: applicationId },
      select: { documents: true },
    });
    if (!application) throw new NotFoundException('Host application not found');
    const documents = Array.isArray(application.documents) ? application.documents : [];
    const document = documents[index] as any;
    if (!document?.key) throw new NotFoundException('Application document not found');
    const downloaded = await this.s3.download(document.key);
    return {
      ...downloaded,
      mimeType: document.mimeType || downloaded.contentType,
      originalFileName: document.originalFileName || document.name || 'application-document',
    };
  }

  async review(id: string, reviewerId: string, dto: ReviewHostApplicationDto) {
    return this.prisma.$transaction(async (tx) => {
      const application = await tx.hostApplication.findUnique({ where: { id } });
      if (!application) throw new NotFoundException('Host application not found');
      if (application.status !== 'PENDING') {
        throw new ConflictException('This host application has already been reviewed');
      }

      if (dto.status === 'APPROVED') {
        await tx.user.update({
          where: { id: application.applicantId },
          data: { role: 'HOST', authTokenVersion: { increment: 1 } },
        });
      }
      return tx.hostApplication.update({
        where: { id },
        data: {
          status: dto.status,
          reviewNotes: dto.reviewNotes,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
        },
        include: {
          applicant: { select: { id: true, name: true, email: true, role: true } },
        },
      });
    });
  }
}
