import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PayoutStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePayoutDto, ResolvePayoutDto } from './dto/payout.dto';

@Injectable()
export class PayoutsService {
  constructor(private readonly prisma: PrismaService) {}

  hostList(hostId: string) {
    return this.prisma.payout.findMany({
      where: { hostId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async hostGet(hostId: string, id: string) {
    const payout = await this.prisma.payout.findFirst({ where: { id, hostId } });
    if (!payout) throw new NotFoundException('Payout not found');
    return payout;
  }

  adminList() {
    return this.prisma.payout.findMany({
      orderBy: { createdAt: 'desc' },
      include: { host: true, booking: true },
    });
  }

  adminCreate(dto: CreatePayoutDto) {
    return this.prisma.payout.create({
      data: {
        hostId: dto.hostId,
        amount: dto.amount,
        commission: dto.commission,
        netAmount: dto.netAmount,
        period: dto.period,
        method: dto.method,
        destinationDetails: dto.destinationDetails,
        bookingRefs: dto.bookingRefs ?? [],
        bookingId: dto.bookingId,
        status: PayoutStatus.PENDING,
      },
    });
  }

  async adminApprove(id: string) {
    const payout = await this.requireStatus(id, PayoutStatus.PENDING);
    return this.prisma.payout.update({
      where: { id: payout.id },
      data: { status: PayoutStatus.PROCESSING, requestedAt: new Date() },
    });
  }

  async adminReject(id: string) {
    const payout = await this.requireStatus(id, PayoutStatus.PENDING);
    return this.prisma.payout.update({
      where: { id: payout.id },
      data: { status: PayoutStatus.FAILED, processedAt: new Date() },
    });
  }

  async adminResolve(id: string, dto: ResolvePayoutDto) {
    const payout = await this.requireStatus(id, PayoutStatus.FAILED);
    return this.prisma.payout.update({
      where: { id: payout.id },
      data: {
        status: PayoutStatus.PENDING,
        processedAt: null,
        providerDetails: dto.note ? { resolutionNote: dto.note } : undefined,
      },
    });
  }

  async adminMarkPaid(id: string) {
    const payout = await this.requireStatus(id, PayoutStatus.PROCESSING);
    return this.prisma.payout.update({
      where: { id: payout.id },
      data: { status: PayoutStatus.PAID, processedAt: new Date() },
    });
  }

  private async requireStatus(id: string, status: PayoutStatus) {
    const payout = await this.prisma.payout.findUnique({ where: { id } });
    if (!payout) throw new NotFoundException('Payout not found');
    if (payout.status !== status) {
      throw new BadRequestException(`Payout must be ${status} to perform this action`);
    }
    return payout;
  }
}
