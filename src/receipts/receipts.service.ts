import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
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

/**
 * Receipt generation service.
 * Accepts a ReceiptPayload, builds the HTML email receipt and a PDF copy with pdfkit.
 */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(private readonly mail: MailService) {}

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

  /** Generate the receipt and email it to the guest with the PDF attached. */
  async sendReceipt(payload: ReceiptPayload): Promise<GeneratedReceipt> {
    const receipt = await this.generateReceipt(payload);
    if (!payload.guestEmail) {
      this.logger.warn(
        `Receipt ${payload.receiptNo} generated but no guest email is available to send it.`,
      );
      return receipt;
    }
    await this.mail.sendReceiptEmail(
      payload.guestEmail,
      `Your receipt for ${payload.propertyName} (${payload.bookingRef})`,
      receipt.html,
      { filename: receipt.filename, content: receipt.pdf },
    );
    return receipt;
  }
}
