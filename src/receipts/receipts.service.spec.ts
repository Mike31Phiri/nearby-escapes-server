import { ConflictException, NotFoundException } from '@nestjs/common';
import { ReceiptsService } from './receipts.service';
import { ReceiptPayload } from './receipts.types';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

function payload(overrides: Partial<ReceiptPayload> = {}): ReceiptPayload {
  const service = new ReceiptsService({} as any, {} as any, {} as any);
  return {
    receiptNo: 'NE-RCT-2026-00042',
    bookingRef: 'NE-2026-00042',
    amount: 450000,
    currency: 'ZMW',
    amountUnit: 'ngwee',
    payment: {
      status: 'PAID_IN_FULL',
      method: 'MOBILE_MONEY',
      transactionId: 'TXN-123',
      paidAt: '2026-12-25T10:00:00.000Z',
      balanceDue: 0,
    },
    guestName: 'Ada Banda',
    guestEmail: 'ada@example.com',
    guestPhone: '+260970000000',
    guests: 2,
    propertyName: 'Riverbend Lodge',
    checkIn: '2026-12-28T10:00:00.000Z',
    checkOut: '2026-12-31T10:00:00.000Z',
    nights: 3,
    serviceDate: null,
    company: service.company(),
    ...overrides,
  };
}

function paidBooking() {
  return {
    id: 'b1',
    bookingRef: 'NE-2026-00042',
    amount: 450000,
    paymentStatus: 'PAID',
    customerName: 'Ada Banda',
    customerEmail: 'ada@example.com',
    guest: { name: 'Ada Banda', email: 'ada@example.com' },
    property: { title: 'Riverbend Lodge' },
    payment: { amount: 450000, method: 'MOBILE_MONEY', providerRef: 'TXN-1' },
    stayBooking: {
      checkIn: new Date('2026-12-28T10:00:00.000Z'),
      checkOut: new Date('2026-12-31T10:00:00.000Z'),
      guests: 2,
    },
    experienceBooking: null,
    transportBooking: null,
  };
}

describe('ReceiptsService', () => {
  describe('buildReceiptNo', () => {
    const service = new ReceiptsService({} as any, {} as any, {} as any);

    it('adds the RCT marker to a booking reference', () => {
      expect(service.buildReceiptNo('NE-2026-00042')).toBe('NE-RCT-2026-00042');
    });

    it('keeps a reference that already has the marker', () => {
      expect(service.buildReceiptNo('NE-RCT-2026-00042')).toBe(
        'NE-RCT-2026-00042',
      );
    });

    it('falls back for empty references', () => {
      expect(service.buildReceiptNo('')).toBe('NE-RCT-000000');
      expect(service.buildReceiptNo('00042')).toBe('NE-RCT-00042');
    });
  });

  describe('payloads', () => {
    const service = new ReceiptsService({} as any, {} as any, {} as any);

    it('maps a paid stay booking to the receipt payload', () => {
      const result = service.buildBookingPayload({
        bookingRef: 'NE-2026-00042',
        amount: 450000,
        guest: {
          name: 'Ada Banda',
          email: 'ada@example.com',
          phone: '+260970000000',
        },
        property: { title: 'Riverbend Lodge' },
        payment: {
          amount: 450000,
          method: 'MTN Mobile Money',
          providerRef: 'TXN-123',
          paidAt: new Date('2026-12-25T10:00:00.000Z'),
        },
        stayBooking: {
          checkIn: new Date('2026-12-28T10:00:00.000Z'),
          checkOut: new Date('2026-12-31T10:00:00.000Z'),
          guests: 2,
        },
      });

      expect(result).toMatchObject({
        receiptNo: 'NE-RCT-2026-00042',
        bookingRef: 'NE-2026-00042',
        amount: 450000,
        currency: 'ZMW',
        guestName: 'Ada Banda',
        guestEmail: 'ada@example.com',
        guests: 2,
        propertyName: 'Riverbend Lodge',
        nights: 3,
        payment: {
          status: 'PAID_IN_FULL',
          method: 'MOBILE_MONEY',
          transactionId: 'TXN-123',
          balanceDue: 0,
        },
      });
      expect(result.company.name).toBe('Nearby Escapes Ltd');
    });

    it('marks a part payment and keeps the balance due in ngwee', () => {
      const result = service.buildBookingPayload({
        bookingRef: 'NE-2026-00043',
        amount: 100000,
        customerName: 'Walk In',
        experienceBooking: { date: '2027-01-04T10:00:00.000Z', guests: 4 },
        payment: { amount: 40000, method: 'card' },
      });

      expect(result.payment.status).toBe('PARTIAL');
      expect(result.payment.balanceDue).toBe(60000);
      expect(result.payment.method).toBe('CARD');
      expect(result.guestName).toBe('Walk In');
      expect(result.serviceDate).toBe('2027-01-04T10:00:00.000Z');
      expect(result.nights).toBeNull();
    });

    it('maps a package booking without stay dates', () => {
      const result = service.buildPackagePayload({
        bookingRef: 'NE-2026-00777',
        amount: 250000,
        guests: 3,
        startDate: new Date('2027-02-01T10:00:00.000Z'),
        guest: { name: 'Miso Phiri', email: 'miso@example.com' },
        package: { title: 'Victoria Falls Escape' },
        payment: { amount: 250000, method: 'Bank Transfer' },
      });

      expect(result.propertyName).toBe('Victoria Falls Escape');
      expect(result.receiptNo).toBe('NE-RCT-2026-00777');
      expect(result.nights).toBeNull();
      expect(result.checkOut).toBeNull();
      expect(result.serviceDate).toBeNull();
      expect(result.payment.status).toBe('PAID_IN_FULL');
    });
  });

  describe('generateReceipt', () => {
    const service = new ReceiptsService({} as any, {} as any, {} as any);

    it('builds the Travel Stay email and a real PDF', async () => {
      const receipt = await service.generateReceipt(payload());

      expect(receipt.filename).toBe('receipt-NE-2026-00042.pdf');
      expect(receipt.html).toContain('Travel Stay');
      expect(receipt.html).toContain('NE-RCT-2026-00042');
      expect(receipt.html).toContain('Riverbend Lodge');
      expect(receipt.html).toContain('Ada Banda');
      expect(receipt.html).toContain('K4,500.00');
      expect(Buffer.isBuffer(receipt.pdf)).toBe(true);
      expect(receipt.pdf.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('escapes HTML that comes from the booking', async () => {
      const receipt = await service.generateReceipt(
        payload({ guestName: '<script>bad()</script>' }),
      );
      expect(receipt.html).not.toContain('<script>bad()</script>');
      expect(receipt.html).toContain('&lt;script&gt;');
    });
  });

  describe('generateAndStoreBooking', () => {
    let prisma: any;
    let s3: any;
    let queue: any;
    let service: ReceiptsService;

    beforeEach(() => {
      prisma = {
        booking: { findUnique: jest.fn().mockResolvedValue(paidBooking()) },
        packageBooking: { findUnique: jest.fn() },
        receipt: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'r1', status: 'PENDING' }),
          update: jest.fn().mockResolvedValue({}),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      s3 = {
        upload: jest.fn().mockResolvedValue({
          url: 'https://cdn.example.com/receipts/NE-RCT-2026-00042.pdf',
          key: 'receipts/NE-RCT-2026-00042.pdf',
          bucket: 'bucket',
        }),
      };
      queue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };
      service = new ReceiptsService(prisma, s3, queue);
      jest.spyOn(service, 'generateReceipt').mockResolvedValue({
        receiptNo: 'NE-RCT-2026-00042',
        bookingRef: 'NE-2026-00042',
        filename: 'receipt-NE-2026-00042.pdf',
        html: '<p>receipt</p>',
        pdf: Buffer.from('%PDF-1.4 fake'),
      });
    });

    it('writes the receipt row with metadata before processing, then marks it AVAILABLE after the S3 upload', async () => {
      const result = await service.generateAndStoreBooking('b1');

      expect(result).toBe('AVAILABLE');
      expect(prisma.receipt.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          bookingId: 'b1',
          receiptNo: 'NE-RCT-2026-00042',
          bookingRef: 'NE-2026-00042',
          recipientEmail: 'ada@example.com',
          status: 'PENDING',
          metadata: expect.objectContaining({ amount: 450000, guestEmail: 'ada@example.com' }),
        }),
      });
      expect(service.generateReceipt).toHaveBeenCalledTimes(1);
      expect(s3.upload).toHaveBeenCalledWith(
        expect.any(Buffer),
        'receipt-NE-2026-00042.pdf',
        expect.objectContaining({
          folder: 'receipts',
          contentType: 'application/pdf',
          customKey: 'receipts/NE-RCT-2026-00042.pdf',
        }),
      );
      expect(prisma.receipt.update).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { id: 'r1' },
          data: expect.objectContaining({ status: 'PROCESSING', attempts: { increment: 1 } }),
        }),
      );
      expect(prisma.receipt.update).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: { id: 'r1' },
          data: expect.objectContaining({
            status: 'AVAILABLE',
            s3Key: 'receipts/NE-RCT-2026-00042.pdf',
            s3Url: 'https://cdn.example.com/receipts/NE-RCT-2026-00042.pdf',
            html: '<p>receipt</p>',
          }),
        }),
      );
    });

    it('marks the receipt FAILED when the S3 upload fails and throws for a retry', async () => {
      s3.upload.mockRejectedValue(new Error('S3 down'));

      await expect(service.generateAndStoreBooking('b1')).rejects.toThrow('S3 down');

      expect(prisma.receipt.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { id: 'r1' },
          data: expect.objectContaining({ status: 'FAILED', lastError: 'S3 down' }),
        }),
      );
    });

    it('skips a receipt that is already AVAILABLE', async () => {
      prisma.receipt.findUnique.mockResolvedValue({
        id: 'r1',
        status: 'AVAILABLE',
        s3Key: 'receipts/NE-RCT-2026-00042.pdf',
      });

      await expect(service.generateAndStoreBooking('b1')).resolves.toBe('AVAILABLE');
      expect(prisma.receipt.create).not.toHaveBeenCalled();
      expect(service.generateReceipt).not.toHaveBeenCalled();
      expect(s3.upload).not.toHaveBeenCalled();
    });

    it('skips a booking that is not paid', async () => {
      prisma.booking.findUnique.mockResolvedValue({ ...paidBooking(), paymentStatus: 'UNPAID' });

      await expect(service.generateAndStoreBooking('b1')).resolves.toBe('SKIPPED');
      expect(prisma.receipt.create).not.toHaveBeenCalled();
    });

    it('reuses an existing FAILED row for a retry', async () => {
      prisma.receipt.findUnique.mockResolvedValue({ id: 'r1', status: 'FAILED', s3Key: null });

      await expect(service.generateAndStoreBooking('b1')).resolves.toBe('AVAILABLE');
      expect(prisma.receipt.create).not.toHaveBeenCalled();
      expect(prisma.receipt.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'AVAILABLE' }),
        }),
      );
    });
  });

  describe('generateAndStorePackage', () => {
    let prisma: any;
    let s3: any;
    let queue: any;
    let service: ReceiptsService;

    beforeEach(() => {
      prisma = {
        booking: { findUnique: jest.fn() },
        packageBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'p1',
            bookingRef: 'NE-2026-00777',
            amount: 250000,
            guests: 2,
            startDate: new Date('2027-02-01T10:00:00.000Z'),
            paymentStatus: 'PAID',
            guest: { name: 'Miso Phiri', email: 'miso@example.com' },
            package: { title: 'Victoria Falls Escape' },
            payment: { amount: 250000, method: 'Bank Transfer' },
          }),
        },
        receipt: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'r2', status: 'PENDING' }),
          update: jest.fn().mockResolvedValue({}),
        },
      };
      s3 = {
        upload: jest.fn().mockResolvedValue({
          url: 'https://cdn.example.com/receipts/p.pdf',
          key: 'receipts/NE-RCT-2026-00777.pdf',
          bucket: 'bucket',
        }),
      };
      queue = { add: jest.fn() };
      service = new ReceiptsService(prisma, s3, queue);
      jest.spyOn(service, 'generateReceipt').mockResolvedValue({
        receiptNo: 'NE-RCT-2026-00777',
        bookingRef: 'NE-2026-00777',
        filename: 'receipt-NE-2026-00777.pdf',
        html: '<p>package</p>',
        pdf: Buffer.from('%PDF-1.4 fake'),
      });
    });

    it('writes a package receipt row and marks it AVAILABLE', async () => {
      await expect(service.generateAndStorePackage('p1')).resolves.toBe('AVAILABLE');

      expect(prisma.receipt.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          packageBookingId: 'p1',
          status: 'PENDING',
          recipientEmail: 'miso@example.com',
        }),
      });
      expect(s3.upload).toHaveBeenCalled();
      expect(prisma.receipt.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'AVAILABLE' }),
        }),
      );
    });
  });

  describe('admin actions', () => {
    let prisma: any;
    let queue: any;
    let service: ReceiptsService;

    beforeEach(() => {
      prisma = {
        receipt: {
          findUnique: jest.fn(),
          update: jest.fn().mockResolvedValue({ id: 'r1', status: 'PENDING' }),
          findMany: jest.fn().mockResolvedValue([]),
        },
      };
      queue = { add: jest.fn().mockResolvedValue({ id: 'job-2' }) };
      service = new ReceiptsService(prisma, {} as any, queue);
    });

    it('lists receipts and accepts only a valid status filter', async () => {
      await service.listReceipts('failed');
      expect(prisma.receipt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'FAILED' } }),
      );
      await service.listReceipts('bogus');
      expect(prisma.receipt.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });

    it('resets a failed receipt and adds a regeneration job with a new job id', async () => {
      prisma.receipt.findUnique.mockResolvedValue({
        id: 'r1',
        status: 'FAILED',
        bookingId: 'b1',
        packageBookingId: null,
      });

      const result = await service.regenerate('r1');

      expect(result).toMatchObject({ success: true, message: 'Receipt regeneration queued.' });
      expect(prisma.receipt.update).toHaveBeenCalledWith({
        where: { id: 'r1' },
        data: { status: 'PENDING', lastError: null, emailedAt: null },
      });
      expect(queue.add).toHaveBeenCalledWith(
        RECEIPT_GENERATION_JOB,
        { bookingId: 'b1' },
        { jobId: expect.stringContaining('receipt-regen-r1-') },
      );
    });

    it('queues a package receipt job for a package receipt row', async () => {
      prisma.receipt.findUnique.mockResolvedValue({
        id: 'r2',
        status: 'FAILED',
        bookingId: null,
        packageBookingId: 'p1',
      });

      await service.regenerate('r2');

      expect(queue.add).toHaveBeenCalledWith(
        PACKAGE_RECEIPT_GENERATION_JOB,
        { packageBookingId: 'p1' },
        expect.any(Object),
      );
    });

    it('rejects a missing receipt and one that is in progress', async () => {
      prisma.receipt.findUnique.mockResolvedValue(null);
      await expect(service.regenerate('missing')).rejects.toBeInstanceOf(NotFoundException);

      prisma.receipt.findUnique.mockResolvedValue({ id: 'r1', status: 'PROCESSING' });
      await expect(service.regenerate('r1')).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
