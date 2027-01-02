import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Prisma, ReceiptStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../uploads/s3.service';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';
import {
  GeneratedReceipt,
  RECEIPT_COMPANY,
  ReceiptCompany,
  ReceiptPayload,
} from './receipts.types';
import { nightsBetween } from './receipts.format';
import { renderReceiptEmailHtml } from './receipt.template';
import { renderReceiptPdf } from './receipt-pdf';

interface ReceiptPaymentSource {
  amount?: number | null;
  method?: string | null;
  providerRef?: string | null;
  paidAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

interface ReceiptBookingSource {
  bookingRef: string;
  amount: number;
  currency?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  guest?: { name?: string | null; email?: string | null; phone?: string | null } | null;
  property?: { title?: string | null } | null;
  payment?: ReceiptPaymentSource | null;
  stayBooking?: {
    checkIn?: Date | string | null;
    checkOut?: Date | string | null;
    guests?: number | null;
  } | null;
  experienceBooking?: {
    date?: Date | string | null;
    guests?: number | null;
  } | null;
  transportBooking?: {
    date?: Date | string | null;
    seats?: number | null;
  } | null;
}

interface ReceiptPackageBookingSource {
  bookingRef: string;
  amount: number;
  currency?: string | null;
  guests?: number | null;
  startDate?: Date | string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  guest?: { name?: string | null; email?: string | null; phone?: string | null } | null;
  package?: { title?: string | null } | null;
  payment?: ReceiptPaymentSource | null;
}

const RECEIPT_STATUSES: ReceiptStatus[] = [
  'PENDING',
  'PROCESSING',
  'AVAILABLE',
  'FAILED',
];

/**
 * Receipt service.
 * Builds the receipt HTML and PDF, writes the Receipt row before work starts,
 * uploads the PDF to S3 and sets the row AVAILABLE or FAILED. The email cron
 * in the mail module sends each AVAILABLE row once.
 */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    @InjectQueue(RECEIPT_EVENTS_QUEUE) private readonly receiptQueue: Queue,
  ) {}

  company(): ReceiptCompany {
    return RECEIPT_COMPANY;
  }

  buildReceiptNo(bookingRef: string): string {
    const ref = (bookingRef || '').trim();
    if (!ref) return 'NE-RCT-000000';
    if (ref.includes('-RCT-')) return ref;
    const parts = ref.split('-');
    if (parts.length >= 2) {
      return `${parts[0]}-RCT-${parts.slice(1).join('-')}`;
    }
    return `NE-RCT-${ref}`;
  }

  private normaliseMethod(method?: string | null): string | null {
    const raw = (method || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase();
    if (upper.includes('MOBILE')) return 'MOBILE_MONEY';
    if (upper.includes('CARD') || upper.includes('VISA') || upper.includes('MASTER')) {
      return 'CARD';
    }
    if (upper.includes('BANK')) return 'BANK_TRANSFER';
    if (upper.includes('CASH')) return 'CASH';
    return upper.replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || null;
  }

  private toIso(value?: Date | string | null): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  private paymentInfo(
    totalAmount: number,
    payment?: ReceiptPaymentSource | null,
  ): ReceiptPayload['payment'] {
    const paidAmount =
      typeof payment?.amount === 'number' && payment.amount > 0
        ? payment.amount
        : totalAmount;
    const balanceDue = Math.max(totalAmount - paidAmount, 0);
    return {
      status: balanceDue === 0 ? 'PAID_IN_FULL' : 'PARTIAL',
      method: this.normaliseMethod(payment?.method),
      transactionId: payment?.providerRef || null,
      paidAt: this.toIso(payment?.paidAt ?? payment?.updatedAt),
      balanceDue,
    };
  }

  buildBookingPayload(booking: ReceiptBookingSource): ReceiptPayload {
    const stay = booking.stayBooking;
    const checkIn = stay?.checkIn ?? null;
    const checkOut = stay?.checkOut ?? null;
    const serviceDate =
      booking.experienceBooking?.date ?? booking.transportBooking?.date ?? null;
    const payment = this.paymentInfo(booking.amount, booking.payment);
    return {
      receiptNo: this.buildReceiptNo(booking.bookingRef),
      bookingRef: booking.bookingRef,
      amount: booking.payment?.amount || booking.amount,
      currency: booking.currency || 'ZMW',
      amountUnit: 'ngwee',
      payment,
      guestName: booking.customerName || booking.guest?.name || 'Guest',
      // The email the guest sent on the booking wins. A guest without an
      // account has only that email, so the receipt must go there.
      guestEmail: booking.customerEmail || booking.guest?.email || null,
      guestPhone: booking.customerPhone || booking.guest?.phone || null,
      guests:
        stay?.guests ??
        booking.experienceBooking?.guests ??
        booking.transportBooking?.seats ??
        1,
      propertyName: booking.property?.title || 'Nearby Escapes',
      checkIn: this.toIso(checkIn),
      checkOut: this.toIso(checkOut),
      nights: nightsBetween(checkIn, checkOut),
      serviceDate: this.toIso(serviceDate),
      company: this.company(),
    };
  }

  buildPackagePayload(booking: ReceiptPackageBookingSource): ReceiptPayload {
    const payment = this.paymentInfo(booking.amount, booking.payment);
    return {
      receiptNo: this.buildReceiptNo(booking.bookingRef),
      bookingRef: booking.bookingRef,
      amount: booking.payment?.amount || booking.amount,
      currency: booking.currency || 'ZMW',
      amountUnit: 'ngwee',
      payment,
      guestName: booking.guest?.name || booking.customerName || 'Guest',
      guestEmail: booking.guest?.email || booking.customerEmail || null,
      guestPhone: booking.guest?.phone || booking.customerPhone || null,
      guests: booking.guests ?? 1,
      propertyName: booking.package?.title || 'Nearby Escapes Package',
      checkIn: this.toIso(booking.startDate),
      checkOut: null,
      nights: null,
      serviceDate: null,
      company: this.company(),
    };
  }

  /** Build the receipt email HTML and PDF from a receipt payload. */
  async generateReceipt(payload: ReceiptPayload): Promise<GeneratedReceipt> {
    const html = renderReceiptEmailHtml(payload);
    const pdf = await renderReceiptPdf(payload);
    return {
      receiptNo: payload.receiptNo,
      bookingRef: payload.bookingRef,
      filename: `receipt-${payload.bookingRef}.pdf`,
      html,
      pdf,
    };
  }

  private metadata(payload: ReceiptPayload) {
    return {
      amount: payload.amount,
      currency: payload.currency,
      guestEmail: payload.guestEmail,
      guestName: payload.guestName,
      propertyName: payload.propertyName,
      bookingRef: payload.bookingRef,
    } as Prisma.InputJsonValue;
  }

  /**
   * Receipt worker path for one paid booking.
   * 1. Writes the Receipt row with metadata (status PENDING) before work.
   * 2. Builds the HTML and PDF.
   * 3. Uploads the PDF to S3.
   * 4. Sets the row AVAILABLE with the S3 key and URL, or FAILED on error.
   * A row that is already AVAILABLE is skipped, so a repeated job adds nothing.
   */
  async generateAndStoreBooking(
    bookingId: string,
  ): Promise<ReceiptStatus | 'SKIPPED'> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        guest: true,
        property: true,
        payment: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping receipt for booking ${bookingId}: not paid or not found.`,
      );
      return 'SKIPPED';
    }

    const payload = this.buildBookingPayload(booking);
    const subject = `Your receipt for ${payload.propertyName} (${payload.bookingRef})`;
    const row = await this.ensureReceiptRow('bookingId', bookingId, payload, subject);
    if (row.status === 'AVAILABLE' && row.s3Key) return row.status;

    await this.prisma.receipt.update({
      where: { id: row.id },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        lastError: null,
        recipientEmail: payload.guestEmail,
        recipientName: payload.guestName,
        subject,
        metadata: this.metadata(payload),
      },
    });

    try {
      const generated = await this.generateReceipt(payload);
      const upload = await this.s3.upload(generated.pdf, generated.filename, {
        folder: 'receipts',
        contentType: 'application/pdf',
        customKey: `receipts/${payload.receiptNo}.pdf`,
      });
      await this.prisma.receipt.update({
        where: { id: row.id },
        data: {
          status: 'AVAILABLE',
          s3Key: upload.key,
          s3Url: upload.url,
          filename: generated.filename,
          html: generated.html,
          lastError: null,
        },
      });
      this.logger.log(`Receipt ${payload.receiptNo} uploaded to S3.`);
      return 'AVAILABLE';
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unknown receipt error';
      await this.prisma.receipt.update({
        where: { id: row.id },
        data: { status: 'FAILED', lastError: message.slice(0, 500) },
      });
      this.logger.error(
        `Receipt ${payload.receiptNo} failed: ${message}`,
      );
      throw err;
    }
  }

  /** Receipt worker path for one paid package booking. */
  async generateAndStorePackage(
    packageBookingId: string,
  ): Promise<ReceiptStatus | 'SKIPPED'> {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { id: packageBookingId },
      include: { guest: true, package: true, payment: true },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping package receipt for ${packageBookingId}: not paid or not found.`,
      );
      return 'SKIPPED';
    }

    const payload = this.buildPackagePayload(booking);
    const subject = `Your receipt for ${payload.propertyName} (${payload.bookingRef})`;
    const row = await this.ensureReceiptRow(
      'packageBookingId',
      packageBookingId,
      payload,
      subject,
    );
    if (row.status === 'AVAILABLE' && row.s3Key) return row.status;

    await this.prisma.receipt.update({
      where: { id: row.id },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        lastError: null,
        recipientEmail: payload.guestEmail,
        recipientName: payload.guestName,
        subject,
        metadata: this.metadata(payload),
      },
    });

    try {
      const generated = await this.generateReceipt(payload);
      const upload = await this.s3.upload(generated.pdf, generated.filename, {
        folder: 'receipts',
        contentType: 'application/pdf',
        customKey: `receipts/${payload.receiptNo}.pdf`,
      });
      await this.prisma.receipt.update({
        where: { id: row.id },
        data: {
          status: 'AVAILABLE',
          s3Key: upload.key,
          s3Url: upload.url,
          filename: generated.filename,
          html: generated.html,
          lastError: null,
        },
      });
      this.logger.log(`Package receipt ${payload.receiptNo} uploaded to S3.`);
      return 'AVAILABLE';
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unknown receipt error';
      await this.prisma.receipt.update({
        where: { id: row.id },
        data: { status: 'FAILED', lastError: message.slice(0, 500) },
      });
      this.logger.error(
        `Package receipt ${payload.receiptNo} failed: ${message}`,
      );
      throw err;
    }
  }

  /**
   * Finds the one receipt row for a booking, or writes it before processing.
   * The unique index on bookingId (or packageBookingId) stops a second row.
   */
  private async ensureReceiptRow(
    key: 'bookingId' | 'packageBookingId',
    id: string,
    payload: ReceiptPayload,
    subject: string,
  ) {
    const existing = await this.prisma.receipt.findUnique({
      where: key === 'bookingId' ? { bookingId: id } : { packageBookingId: id },
    });
    if (existing) return existing;

    try {
      return await this.prisma.receipt.create({
        data: {
          ...(key === 'bookingId' ? { bookingId: id } : { packageBookingId: id }),
          receiptNo: payload.receiptNo,
          bookingRef: payload.bookingRef,
          recipientEmail: payload.guestEmail,
          recipientName: payload.guestName,
          subject,
          filename: `receipt-${payload.bookingRef}.pdf`,
          status: 'PENDING',
          metadata: this.metadata(payload),
        },
      });
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const raced = await this.prisma.receipt.findUnique({
          where:
            key === 'bookingId' ? { bookingId: id } : { packageBookingId: id },
        });
        if (raced) return raced;
      }
      throw err;
    }
  }

  /** Admin list of receipts, newest first, with an optional status filter. */
  async listReceipts(status?: string) {
    const where =
      status && (RECEIPT_STATUSES as string[]).includes(status.toUpperCase())
        ? { status: status.toUpperCase() as ReceiptStatus }
        : {};
    return this.prisma.receipt.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Admin regeneration. It resets the row and adds one receipt job with a new
   * job id, so BullMQ runs the work again. A row already in progress conflicts.
   */
  async regenerate(id: string) {
    const row = await this.prisma.receipt.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Receipt not found');
    if (row.status === 'PROCESSING') {
      throw new ConflictException('Receipt is already in progress.');
    }
    const updated = await this.prisma.receipt.update({
      where: { id },
      data: { status: 'PENDING', lastError: null, emailedAt: null },
    });
    const isPackage = Boolean(row.packageBookingId);
    await this.receiptQueue.add(
      isPackage ? PACKAGE_RECEIPT_GENERATION_JOB : RECEIPT_GENERATION_JOB,
      isPackage
        ? { packageBookingId: row.packageBookingId }
        : { bookingId: row.bookingId },
      { jobId: `receipt-regen-${row.id}-${Date.now()}` },
    );
    return {
      success: true,
      message: 'Receipt regeneration queued.',
      data: updated,
    };
  }
}
