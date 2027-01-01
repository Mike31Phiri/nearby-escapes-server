jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => () => undefined,
  WorkerHost: class {},
}));

import { EinvoiceService } from './einvoice.service';
import { EinvoiceProcessor } from './einvoice.processor';
import {
  EINVOICE_CREATE_JOB,
  PACKAGE_EINVOICE_CREATE_JOB,
} from '../queues/queues.constants';

function paidBooking() {
  return {
    id: 'b1',
    bookingRef: 'NE-2026-00042',
    amount: 450000,
    currency: 'ZMW',
    paymentStatus: 'PAID',
    customerName: 'Ada Banda',
    customerEmail: 'ada@example.com',
    customerPhone: '+260977000000',
    guest: { name: 'Ada Banda', email: 'ada@example.com', phone: '+260977000000' },
    property: { title: 'Riverbend Lodge' },
    payment: { amount: 450000 },
    stayBooking: {
      checkIn: new Date('2026-12-28T10:00:00.000Z'),
      checkOut: new Date('2026-12-31T10:00:00.000Z'),
      guests: 2,
    },
    experienceBooking: null,
    transportBooking: null,
    invoice: null,
  };
}

describe('EinvoiceService', () => {
  let prisma: any;
  let zoho: any;
  let service: EinvoiceService;

  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn() },
      packageBooking: { findUnique: jest.fn() },
      invoice: { upsert: jest.fn().mockResolvedValue({}) },
      packageInvoice: { upsert: jest.fn().mockResolvedValue({}) },
    };
    zoho = {
      createInvoiceRecord: jest.fn().mockResolvedValue({
        success: true,
        invoice_id: 'i1',
        invoice_number: 'INV-1',
        invoice_url: 'https://zoho/i1',
      }),
    };
    service = new EinvoiceService(prisma, zoho);
  });

  it('creates a Zoho invoice and saves the Invoice row for a paid booking', async () => {
    prisma.booking.findUnique.mockResolvedValue(paidBooking());

    await service.createBookingInvoice('b1');

    expect(zoho.createInvoiceRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingRef: 'NE-2026-00042',
        amount: 450000,
        guestEmail: 'ada@example.com',
        propertyName: 'Riverbend Lodge',
        guests: 2,
      }),
    );
    expect(prisma.invoice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bookingId: 'b1' },
        create: expect.objectContaining({
          bookingId: 'b1',
          provider: 'zoho',
          providerId: 'i1',
          invoiceNumber: 'INV-1',
          invoiceUrl: 'https://zoho/i1',
        }),
      }),
    );
  });

  it('skips a booking that is not paid or not found', async () => {
    prisma.booking.findUnique.mockResolvedValue({
      ...paidBooking(),
      paymentStatus: 'PENDING',
    });
    await service.createBookingInvoice('b1');
    prisma.booking.findUnique.mockResolvedValue(null);
    await service.createBookingInvoice('missing');

    expect(zoho.createInvoiceRecord).not.toHaveBeenCalled();
    expect(prisma.invoice.upsert).not.toHaveBeenCalled();
  });

  it('skips a booking that already has an invoice', async () => {
    prisma.booking.findUnique.mockResolvedValue({
      ...paidBooking(),
      invoice: { id: 'inv1' },
    });

    await service.createBookingInvoice('b1');

    expect(zoho.createInvoiceRecord).not.toHaveBeenCalled();
    expect(prisma.invoice.upsert).not.toHaveBeenCalled();
  });

  it('throws when Zoho fails so the job can retry', async () => {
    prisma.booking.findUnique.mockResolvedValue(paidBooking());
    zoho.createInvoiceRecord.mockResolvedValue({
      success: false,
      error: 'api failed',
    });

    await expect(service.createBookingInvoice('b1')).rejects.toThrow('api failed');
    expect(prisma.invoice.upsert).not.toHaveBeenCalled();
  });

  it('creates a Zoho invoice and saves the PackageInvoice row for a paid package', async () => {
    prisma.packageBooking.findUnique.mockResolvedValue({
      id: 'p1',
      bookingRef: 'PKG-1',
      amount: 900000,
      currency: 'ZMW',
      paymentStatus: 'PAID',
      guests: 3,
      startDate: new Date('2027-01-10T00:00:00.000Z'),
      customerName: 'Ada Banda',
      customerEmail: 'ada@example.com',
      customerPhone: '+260977000000',
      guest: { name: 'Ada Banda', email: 'ada@example.com', phone: '+260977000000' },
      package: { title: 'Luangwa Escape' },
      payment: { amount: 900000 },
      invoice: null,
    });

    await service.createPackageInvoice('p1');

    expect(zoho.createInvoiceRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingRef: 'PKG-1',
        amount: 900000,
        propertyName: 'Luangwa Escape',
        guests: 3,
      }),
    );
    expect(prisma.packageInvoice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { packageBookingId: 'p1' },
        create: expect.objectContaining({
          packageBookingId: 'p1',
          provider: 'zoho',
          providerId: 'i1',
          invoiceNumber: 'INV-1',
        }),
      }),
    );
  });
});

describe('EinvoiceProcessor', () => {
  let einvoice: any;
  let processor: EinvoiceProcessor;

  beforeEach(() => {
    einvoice = {
      createBookingInvoice: jest.fn().mockResolvedValue(undefined),
      createPackageInvoice: jest.fn().mockResolvedValue(undefined),
    };
    processor = new EinvoiceProcessor(einvoice);
  });

  it('handles the booking e-invoice job', async () => {
    await processor.process({
      name: EINVOICE_CREATE_JOB,
      data: { bookingId: 'b1' },
    } as any);
    expect(einvoice.createBookingInvoice).toHaveBeenCalledWith('b1');
  });

  it('handles the package e-invoice job', async () => {
    await processor.process({
      name: PACKAGE_EINVOICE_CREATE_JOB,
      data: { packageBookingId: 'p1' },
    } as any);
    expect(einvoice.createPackageInvoice).toHaveBeenCalledWith('p1');
  });

  it('ignores other job names', async () => {
    await processor.process({ name: 'other', data: {} } as any);
    expect(einvoice.createBookingInvoice).not.toHaveBeenCalled();
    expect(einvoice.createPackageInvoice).not.toHaveBeenCalled();
  });
});
