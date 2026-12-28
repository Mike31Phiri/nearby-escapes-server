import { ReceiptsService } from './receipts.service';
import { ReceiptPayload } from './receipts.types';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

function payload(overrides: Partial<ReceiptPayload> = {}): ReceiptPayload {
  const service = new ReceiptsService({} as any);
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

describe('ReceiptsService', () => {
  let notifications: { sendReceiptEmail: jest.Mock };
  let service: ReceiptsService;

  beforeEach(() => {
    notifications = { sendReceiptEmail: jest.fn().mockResolvedValue(undefined) };
    service = new ReceiptsService(notifications as any);
  });

  describe('buildReceiptNo', () => {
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

  describe('buildBookingPayload', () => {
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
        amountUnit: 'ngwee',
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
      expect(result.guests).toBe(4);
      expect(result.serviceDate).toBe('2027-01-04T10:00:00.000Z');
      expect(result.nights).toBeNull();
    });
  });

  describe('buildPackagePayload', () => {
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
    it('builds the Travel Stay email and a real PDF', async () => {
      const receipt = await service.generateReceipt(payload());

      expect(receipt.filename).toBe('receipt-NE-2026-00042.pdf');
      expect(receipt.html).toContain('Travel Stay');
      expect(receipt.html).toContain('NE-RCT-2026-00042');
      expect(receipt.html).toContain('Riverbend Lodge');
      expect(receipt.html).toContain('Ada Banda');
      expect(receipt.html).toContain('Lodging');
      expect(receipt.html).toContain('Subtotal');
      expect(receipt.html).toContain('Total paid');
      expect(receipt.html).toContain('K4,500.00');

      expect(Buffer.isBuffer(receipt.pdf)).toBe(true);
      expect(receipt.pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(receipt.pdf.length).toBeGreaterThan(1000);
    });

    it('escapes HTML that comes from the booking', async () => {
      const receipt = await service.generateReceipt(
        payload({ guestName: '<script>bad()</script>' }),
      );
      expect(receipt.html).not.toContain('<script>bad()</script>');
      expect(receipt.html).toContain('&lt;script&gt;');
    });
  });

  describe('sendReceipt', () => {
    it('emails the receipt with the PDF attached', async () => {
      await service.sendReceipt(payload());

      expect(notifications.sendReceiptEmail).toHaveBeenCalledTimes(1);
      const [to, subject, html, attachment] =
        notifications.sendReceiptEmail.mock.calls[0];
      expect(to).toBe('ada@example.com');
      expect(subject).toBe('Your receipt for Riverbend Lodge (NE-2026-00042)');
      expect(html).toContain('Travel Stay');
      expect(attachment.filename).toBe('receipt-NE-2026-00042.pdf');
      expect(Buffer.isBuffer(attachment.content)).toBe(true);
    });

    it('does not email when the guest has no email address', async () => {
      const receipt = await service.sendReceipt(
        payload({ guestEmail: null, guestPhone: '+260970000000' }),
      );
      expect(notifications.sendReceiptEmail).not.toHaveBeenCalled();
      expect(receipt.pdf.subarray(0, 5).toString()).toBe('%PDF-');
    });
  });
});
