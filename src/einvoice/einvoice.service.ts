import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutInvoiceData, ZohoService } from '../zoho/zoho.service';

/**
 * E-invoice service. It builds the invoice from one paid booking or package
 * booking, asks Zoho to create the invoice, then writes the result to the
 * Invoice or PackageInvoice table.
 */
@Injectable()
export class EinvoiceService {
  private readonly logger = new Logger(EinvoiceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly zoho: ZohoService,
  ) {}

  async createBookingInvoice(bookingId: string): Promise<void> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        guest: true,
        property: true,
        payment: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        invoice: true,
      },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping e-invoice for booking ${bookingId}: not paid or not found.`,
      );
      return;
    }
    if (booking.invoice) {
      this.logger.debug(`Booking ${bookingId} already has an invoice.`);
      return;
    }

    const stay = booking.stayBooking;
    const data: CheckoutInvoiceData = {
      bookingRef: booking.bookingRef,
      amount: booking.payment?.amount || booking.amount,
      currency: booking.currency || 'ZMW',
      guestEmail: booking.customerEmail || booking.guest?.email || null,
      guestName: booking.customerName || booking.guest?.name || 'Guest',
      guestPhone: booking.customerPhone || booking.guest?.phone || null,
      propertyName: booking.property?.title || 'Nearby Escapes',
      checkIn: stay?.checkIn ?? null,
      checkOut: stay?.checkOut ?? null,
      serviceDate:
        booking.experienceBooking?.date ?? booking.transportBooking?.date ?? null,
      guests:
        stay?.guests ??
        booking.experienceBooking?.guests ??
        booking.transportBooking?.seats ??
        1,
    };

    const result = await this.zoho.createInvoiceRecord(data);
    if (!result.success || !result.invoice_id) {
      throw new Error(result.error || 'Zoho invoice creation failed');
    }

    await this.prisma.invoice.upsert({
      where: { bookingId },
      create: {
        bookingId,
        provider: 'zoho',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number ?? null,
        invoiceUrl: result.invoice_url ?? null,
        status: 'GENERATED',
      },
      update: {
        provider: 'zoho',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number ?? null,
        invoiceUrl: result.invoice_url ?? null,
        status: 'GENERATED',
      },
    });
    this.logger.log(
      `Invoice ${result.invoice_number ?? result.invoice_id} saved for booking ${bookingId}.`,
    );
  }

  async createPackageInvoice(packageBookingId: string): Promise<void> {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { id: packageBookingId },
      include: { guest: true, package: true, payment: true, invoice: true },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping package e-invoice for ${packageBookingId}: not paid or not found.`,
      );
      return;
    }
    if (booking.invoice) {
      this.logger.debug(
        `Package booking ${packageBookingId} already has an invoice.`,
      );
      return;
    }

    const data: CheckoutInvoiceData = {
      bookingRef: booking.bookingRef,
      amount: booking.payment?.amount || booking.amount,
      currency: booking.currency || 'ZMW',
      guestEmail: booking.guest?.email || booking.customerEmail || null,
      guestName: booking.guest?.name || booking.customerName || 'Guest',
      guestPhone: booking.guest?.phone || booking.customerPhone || null,
      propertyName: booking.package?.title || 'Nearby Escapes Package',
      checkIn: booking.startDate,
      checkOut: null,
      serviceDate: null,
      guests: booking.guests ?? 1,
    };

    const result = await this.zoho.createInvoiceRecord(data);
    if (!result.success || !result.invoice_id) {
      throw new Error(result.error || 'Zoho invoice creation failed');
    }

    await this.prisma.packageInvoice.upsert({
      where: { packageBookingId },
      create: {
        packageBookingId,
        provider: 'zoho',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number ?? null,
        invoiceUrl: result.invoice_url ?? null,
        status: 'GENERATED',
      },
      update: {
        provider: 'zoho',
        providerId: result.invoice_id,
        invoiceNumber: result.invoice_number ?? null,
        invoiceUrl: result.invoice_url ?? null,
        status: 'GENERATED',
      },
    });
    this.logger.log(
      `Package invoice ${result.invoice_number ?? result.invoice_id} saved for ${packageBookingId}.`,
    );
  }
}
