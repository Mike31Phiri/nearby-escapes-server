import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { ZohoService } from '../zoho/zoho.service';
import { NotificationsService } from '../notifications/notifications.service';
import { INVOICE_EVENTS_QUEUE } from '../queues/queues.constants';

@Processor(INVOICE_EVENTS_QUEUE)
export class InvoiceEventsProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly zoho: ZohoService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  async process(job: Job<{ bookingId: string }>): Promise<void> {
    if (job.name === 'generate-package-invoice') {
      await this.processPackageInvoice((job.data as any).packageBookingId);
      return;
    }
    if (job.name !== 'generate-invoice') return;
    const booking = await this.prisma.booking.findUnique({
      where: { id: job.data.bookingId },
      include: {
        guest: true,
        property: true,
        payment: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (
      !booking ||
      booking.status !== 'CONFIRMED' ||
      booking.paymentStatus !== 'PAID'
    ) {
      return;
    }

    const existing = await this.prisma.invoice.findUnique({
      where: { bookingId: booking.id },
    });
    if (existing?.providerId) {
      await this.notifications.enqueueInvoiceReadyNotification(booking.id);
      await this.notifications.enqueueInvoiceEmail({
        bookingId: booking.id,
        invoiceNumber: existing.invoiceNumber || undefined,
        invoiceUrl: existing.invoiceUrl || undefined,
      });
      return;
    }

    const result = await this.zoho.createInvoiceRecord({
      bookingRef: booking.bookingRef,
      amount: booking.amount,
      currency: booking.currency || 'ZMW',
      guestEmail: booking.guest.email,
      guestName: booking.guest.name,
      guestPhone: booking.guest.phone,
      propertyName: booking.property.name,
      checkIn: booking.stayBooking?.checkIn,
      checkOut: booking.stayBooking?.checkOut,
      serviceDate:
        booking.experienceBooking?.date || booking.transportBooking?.date,
      guests:
        booking.stayBooking?.guests ??
        booking.experienceBooking?.guests ??
        booking.transportBooking?.seats,
    });
    if (!result.success || !result.invoice_id) {
      throw new Error(result.error || 'Invoice provider did not return an invoice ID');
    }

    const invoice = await this.prisma.invoice.upsert({
      where: { bookingId: booking.id },
      create: {
        bookingId: booking.id,
        provider: 'ZOHO',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number,
        invoiceUrl: result.invoice_url,
      },
      update: {
        provider: 'ZOHO',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number,
        invoiceUrl: result.invoice_url,
        status: 'GENERATED',
      },
    });
    await this.notifications.enqueueInvoiceReadyNotification(booking.id);
    await this.notifications.enqueueInvoiceEmail({
      bookingId: booking.id,
      invoiceNumber: invoice.invoiceNumber || undefined,
      invoiceUrl: invoice.invoiceUrl || undefined,
    });
  }

  private async processPackageInvoice(packageBookingId: string) {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { id: packageBookingId },
      include: { guest: true, package: true, payment: true },
    });
    if (!booking || booking.status !== 'CONFIRMED' || booking.paymentStatus !== 'PAID') return;

    const existing = await this.prisma.packageInvoice.findUnique({
      where: { packageBookingId },
    });
    if (existing?.providerId) {
      await this.notifications.enqueuePackageInvoiceReadyNotification(
        packageBookingId,
        existing.invoiceNumber || undefined,
      );
      return;
    }

    const result = await this.zoho.createInvoiceRecord({
      bookingRef: booking.bookingRef,
      amount: booking.amount,
      currency: booking.currency || 'ZMW',
      guestEmail: booking.guest.email,
      guestName: booking.guest.name,
      guestPhone: booking.guest.phone,
      propertyName: `Package: ${booking.package.title}`,
      checkIn: booking.startDate,
      guests: booking.guests,
    });
    if (!result.success || !result.invoice_id) {
      throw new Error(result.error || 'Invoice provider did not return an invoice ID');
    }

    const invoice = await this.prisma.packageInvoice.upsert({
      where: { packageBookingId },
      create: {
        packageBookingId,
        provider: 'ZOHO',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number,
        invoiceUrl: result.invoice_url,
      },
      update: {
        provider: 'ZOHO',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number,
        invoiceUrl: result.invoice_url,
        status: 'GENERATED',
      },
    });
    await this.notifications.enqueuePackageInvoiceReadyNotification(
      packageBookingId,
      invoice.invoiceNumber || undefined,
    );
  }
}
