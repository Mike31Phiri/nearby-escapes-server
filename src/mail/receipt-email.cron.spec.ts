jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import { ReceiptEmailCron } from './receipt-email.cron';

function availableReceipt(overrides: Record<string, any> = {}) {
  return {
    id: 'r1',
    bookingRef: 'NE-2026-00042',
    receiptNo: 'NE-RCT-2026-00042',
    subject: 'Your receipt for Riverbend Lodge (NE-2026-00042)',
    filename: 'receipt-NE-2026-00042.pdf',
    html: '<p>receipt</p>',
    s3Key: 'receipts/NE-RCT-2026-00042.pdf',
    recipientEmail: 'ada@example.com',
    ...overrides,
  };
}

describe('ReceiptEmailCron', () => {
  let prisma: any;
  let s3: any;
  let mail: any;
  let cron: ReceiptEmailCron;

  beforeEach(() => {
    prisma = {
      receipt: {
        findMany: jest.fn().mockResolvedValue([availableReceipt()]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    s3 = {
      download: jest.fn().mockResolvedValue({
        buffer: Buffer.from('%PDF-1.4'),
        contentType: 'application/pdf',
      }),
    };
    mail = { sendReceiptEmail: jest.fn().mockResolvedValue(undefined) };
    cron = new ReceiptEmailCron(prisma, s3, mail);
  });

  it('looks only for AVAILABLE receipts that were not emailed', async () => {
    await cron.sendAvailableReceipts();

    expect(prisma.receipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'AVAILABLE',
          emailedAt: null,
          emailAttempts: { lt: 5 },
        }),
      }),
    );
  });

  it('claims the row, fetches the PDF from S3 and emails the guest', async () => {
    await cron.sendAvailableReceipts();

    expect(prisma.receipt.updateMany).toHaveBeenCalledWith({
      where: { id: 'r1', emailedAt: null },
      data: { emailedAt: expect.any(Date) },
    });
    expect(s3.download).toHaveBeenCalledWith('receipts/NE-RCT-2026-00042.pdf');
    expect(mail.sendReceiptEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Your receipt for Riverbend Lodge (NE-2026-00042)',
      '<p>receipt</p>',
      {
        filename: 'receipt-NE-2026-00042.pdf',
        content: Buffer.from('%PDF-1.4'),
        contentType: 'application/pdf',
      },
    );
  });

  it('does nothing when another run already claimed the row', async () => {
    prisma.receipt.updateMany.mockResolvedValue({ count: 0 });

    await cron.sendAvailableReceipts();

    expect(s3.download).not.toHaveBeenCalled();
    expect(mail.sendReceiptEmail).not.toHaveBeenCalled();
  });

  it('releases the claim and records the error when the email send fails', async () => {
    mail.sendReceiptEmail.mockRejectedValue(new Error('smtp down'));

    await cron.sendAvailableReceipts();

    expect(prisma.receipt.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'r1' },
      data: {
        emailedAt: null,
        emailAttempts: { increment: 1 },
        emailLastError: 'smtp down',
      },
    });
  });

  it('releases the claim when the S3 download fails', async () => {
    s3.download.mockRejectedValue(new Error('S3 missing'));

    await cron.sendAvailableReceipts();

    expect(mail.sendReceiptEmail).not.toHaveBeenCalled();
    expect(prisma.receipt.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ emailedAt: null, emailLastError: 'S3 missing' }),
      }),
    );
  });
});
