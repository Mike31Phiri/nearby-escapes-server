import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HostApplicationStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHostApplicationDto } from './dto/create-host-application.dto';
import { ReviewHostApplicationDto } from './dto/review-host-application.dto';

@Injectable()
export class HostApplicationsService {
  constructor(private readonly prisma: PrismaService) {}

  async submit(applicantId: string, dto: CreateHostApplicationDto) {
    const applicant = await this.prisma.user.findUnique({
      where: { id: applicantId },
      select: { id: true, role: true },
    });
    if (!applicant) throw new NotFoundException('Applicant not found.');
    if (applicant.role !== Role.GUEST) {
      throw new ForbiddenException(
        'Only guest accounts can apply to become hosts.',
      );
    }

    const pending = await this.prisma.hostApplication.findFirst({
      where: { applicantId, status: HostApplicationStatus.PENDING },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException(
        'You already have a pending host application.',
      );
    }

    const expectedKeyPrefix = `host-applications/${applicantId}/`;
    if (
      dto.documents.some(
        (document) => !document.key.startsWith(expectedKeyPrefix),
      )
    ) {
      throw new BadRequestException(
        'Each submitted document must have been uploaded through your host application account.',
      );
    }

    try {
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
          documents: {
            create: dto.documents.map((document) => ({
              type: document.type as Prisma.HostApplicationDocumentCreateWithoutApplicationInput['type'],
              name: document.name,
              originalFileName: document.originalFileName,
              objectKey: document.key,
              mimeType: document.mimeType,
              size: document.size,
            })),
          },
          locations: {
            create: dto.locations,
          },
        },
        include: { documents: true, locations: true },
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          'You already have a pending host application.',
        );
      }
      throw error;
    }
  }

  listMine(applicantId: string) {
    return this.prisma.hostApplication.findMany({
      where: { applicantId },
      include: { documents: true, locations: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listForReview(status?: string) {
    if (
      status &&
      !Object.values(HostApplicationStatus).includes(
        status as HostApplicationStatus,
      )
    ) {
      throw new BadRequestException(
        'Status must be PENDING, APPROVED, or REJECTED.',
      );
    }

    return this.prisma.hostApplication.findMany({
      where: status ? { status: status as HostApplicationStatus } : undefined,
      include: {
        documents: true,
        locations: true,
        applicant: {
          select: { id: true, name: true, email: true, phone: true },
        },
        reviewer: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  }

  async review(
    applicationId: string,
    reviewerId: string,
    dto: ReviewHostApplicationDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const application = await tx.hostApplication.findUnique({
        where: { id: applicationId },
        select: { id: true, applicantId: true, status: true },
      });
      if (!application)
        throw new NotFoundException('Host application not found.');
      if (application.status !== HostApplicationStatus.PENDING) {
        throw new ConflictException(
          'This host application has already been reviewed.',
        );
      }

      const now = new Date();
      const updated = await tx.hostApplication.updateMany({
        where: { id: applicationId, status: HostApplicationStatus.PENDING },
        data: {
          status: dto.status as HostApplicationStatus,
          reviewNotes: dto.reviewNotes,
          reviewedById: reviewerId,
          reviewedAt: now,
          updatedAt: now,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException(
          'This host application has already been reviewed.',
        );
      }

      if (dto.status === 'APPROVED') {
        await tx.user.update({
          where: { id: application.applicantId },
          data: {
            role: Role.HOST,
            isVerified: true,
            verificationStatus: 'VERIFIED',
          },
        });
      }

      return tx.hostApplication.findUniqueOrThrow({
        where: { id: applicationId },
        include: {
          documents: true,
          locations: true,
          applicant: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
            },
          },
          reviewer: { select: { id: true, name: true, email: true } },
        },
      });
    });
  }
}
