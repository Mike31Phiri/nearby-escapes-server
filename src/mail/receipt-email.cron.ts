import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../uploads/s3.service';
import { MailService } from './mail.service';

const MAX_EMAIL_ATTEMPTS = 5;

/**
 * Receipt email cron. It checks the Receipt table for rows with status
 * AVAILABLE that were not emailed yet. It fetches the PDF from S3 and sends
 * it to the guest. The row is claimed with emailedAt before the send, so two
 * runs never email the same receipt twice. A failed send releases the claim
 * and records the error for the next run or for admin regeneration.
 */
@Injectable()
export class ReceiptEmailCron {
  private readonly logger = new Logger(ReceiptEmailCron.name);
  private sending = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly mail: MailService,
  ) {}

  @Cron('*/10 * * * * *', { name: 'receipt-email-delivery' })
  async sendAvailableReceipts(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      const rows = await this.prisma.receipt.findMany({
        where: {
          status: 'AVAILABLE',
          emailedAt: null,
          recipientEmail: { not: null },
          s3Key: { not: null },
          emailAttempts: { lt: MAX_EMAIL_ATTEMPTS },
        },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      for (const row of rows) {
        await this.deliver(row);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`Receipt email cron failed: ${message}`);
    } finally {
      this.sending = false;
    }
  }

  private async deliver(row: {
    id: string;
    bookingRef: string;
    receiptNo: string;
    subject: string | null;
    filename: string | null;
    html: string | null;
    s3Key: string | null;
    recipientEmail: string | null;
  }): Promise<void> {
    if (!row.s3Key || !row.recipientEmail) return;

    // Claim the row. A second cron run or worker sees emailedAt and skips it.
    const claim = await this.prisma.receipt.updateMany({
      where: { id: row.id, emailedAt: null },
      data: { emailedAt: new Date() },
    });
    if (claim.count !== 1) return;

    try {
      const { buffer } = await this.s3.download(row.s3Key);
      const subject =
        row.subject || `Your receipt for ${row.bookingRef} | Nearby Escapes`;
      const html =
        row.html ||
        `<p>Your receipt <strong>${row.receiptNo}</strong> for booking <strong>${row.bookingRef}</strong> is attached.</p>`;
      await this.mail.sendReceiptEmail(row.recipientEmail, subject, html, {
        filename: row.filename || `receipt-${row.bookingRef}.pdf`,
        content: buffer,
        contentType: 'application/pdf',
      });
      await this.prisma.receipt.update({
        where: { id: row.id },
        data: { emailLastError: null },
      });
      this.logger.log(`Receipt ${row.receiptNo} emailed to ${row.recipientEmail}.`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown email error';
      await this.prisma.receipt.updateMany({
        where: { id: row.id },
        data: {
          emailedAt: null,
          emailAttempts: { increment: 1 },
          emailLastError: message.slice(0, 500),
        },
      });
      this.logger.error(
        `Receipt ${row.receiptNo} email failed: ${message}`,
      );
    }
  }
}
