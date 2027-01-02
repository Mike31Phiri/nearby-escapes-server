import { BadRequestException } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import {
  BOOKING_PAID_EVENT,
  PACKAGE_PAYMENT_FAILED_EVENT,
  PAYMENT_FAILED_EVENT,
  PAYMENT_LATE_EVENT,
  PAYMENT_REFUNDED_EVENT,
} from '../outbox/outbox.service';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

describe('PaymentsService', () => {
  let prisma: any;
  let tx: any;
  let dpo: any;
  let airtel: any;
  let mtn: any;
  let eskrow: any;
  let packages: any;
  let bookings: any;
  let service: PaymentsService;
  const user = {
    id: 'u1',
    email: 'u@example.com',
    role: 'CUSTOMER',
  } as any;
  const dto = (provider: string) =>
    ({
      provider,
      bookingRef: 'NE-1',
      amount: 10000,
      currency: 'ZMW',
      customer: { name: 'Ada', phone: '0977123456', email: 'ada@example.com' },
      listing: { id: 'l1', name: 'Stay', type: 'stay' },
      details: { guests: 1 },
    }) as any;
  const target = {
    booking: { id: 'b1', guestId: 'u1', amount: 10000, currency: 'ZMW' },
    packageBooking: null,
    amount: 10000,
    currency: 'ZMW',
  };

  beforeEach(() => {
    tx = {
      booking: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          bookingRef: 'NE-1',
          guestId: 'u1',
          hostId: 'h1',
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          property: { title: 'Riverbend Lodge' },
        }),
      },
      payment: {
        findUniqueOrThrow: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      packagePayment: {
        findUniqueOrThrow: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      packageBooking: {
        findUnique: jest.fn().mockResolvedValue({
          bookingRef: 'NE-P1',
          guestId: 'u1',
          package: { title: 'Victoria Falls Escape' },
        }),
      },
      notification: {
        create: jest.fn().mockResolvedValue({}),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      booking: { update: jest.fn().mockResolvedValue({}) },
      payment: { findFirst: jest.fn(), upsert: jest.fn().mockResolvedValue({}) },
      packagePayment: {
        findFirst: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    dpo = {
      createPaymentToken: jest.fn().mockResolvedValue({ success: true, transToken: 't1' }),
      resolvePaymentTarget: jest.fn().mockResolvedValue(target),
      verifyToken: jest.fn(),
    };
    airtel = {
      initiate: jest
        .fn()
        .mockResolvedValue({ providerRef: 'a1', message: 'Approve the Airtel Money prompt on your phone.' }),
    };
    mtn = {
      initiate: jest
        .fn()
        .mockResolvedValue({ providerRef: 'm1', message: 'Approve the MTN MoMo prompt on your phone.' }),
    };
    eskrow = {
      initiate: jest.fn().mockResolvedValue({
        providerRef: 'e1',
        paymentUrl: 'https://pay.eskrow.test/e1',
        message: 'Continue on the Eskrow payment page to finish the payment.',
      }),
    };
    packages = { confirmPaid: jest.fn().mockResolvedValue(undefined) };
    bookings = { rebookExistingBooking: jest.fn().mockResolvedValue({ success: true }) };
    service = new PaymentsService(
      { get: jest.fn().mockReturnValue('') } as any,
      prisma,
      dpo,
      airtel,
      mtn,
      eskrow,
      packages,
      bookings,
    );
    jest.clearAllMocks();
  });

  describe('initiate', () => {
    it('delegates a DPO choice to the DPO service', async () => {
      await expect(service.initiate(user, dto('dpo'))).resolves.toEqual({
        success: true,
        transToken: 't1',
      });
      expect(dpo.createPaymentToken).toHaveBeenCalledWith(
        user,
        expect.objectContaining({ provider: 'dpo' }),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['airtel', 'AIRTEL', 'a1'],
      ['Airtel Money', 'AIRTEL', 'a1'],
      ['mtn momo', 'MTN', 'm1'],
      ['eskrow', 'ESKROW', 'e1'],
    ])('starts %s on the chosen gateway and saves its reference in one transaction', async (input, name, ref) => {
      tx.payment.findUnique.mockResolvedValue({ id: 'pay1', status: 'UNPAID' });
      const result = await service.initiate(user, dto(input));
      expect(result).toEqual(
        expect.objectContaining({ success: true, provider: name, providerRef: ref }),
      );
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.booking.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { transToken: ref },
      });
      expect(tx.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'pay1' },
          data: expect.objectContaining({ provider: name, providerRef: ref, status: 'UNPAID' }),
        }),
      );
    });

    it('keeps a paid payment unchanged when the guest starts again', async () => {
      tx.payment.findUnique.mockResolvedValue({ id: 'pay1', status: 'PAID' });
      await service.initiate(user, dto('airtel'));
      expect(tx.payment.update).not.toHaveBeenCalled();
      expect(tx.booking.update).toHaveBeenCalled();
    });

    it('creates the payment row when an old booking has none', async () => {
      tx.payment.findUnique.mockResolvedValue(null);
      await service.initiate(user, dto('mtn'));
      expect(tx.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ bookingId: 'b1', provider: 'MTN', providerRef: 'm1' }),
        }),
      );
    });

    it('rejects an unknown provider', async () => {
      await expect(service.initiate(user, dto('paypal'))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('turns a gateway error into a bad request and writes no reference', async () => {
      airtel.initiate.mockRejectedValue(new Error('gateway down'));
      await expect(service.initiate(user, dto('airtel'))).rejects.toThrow(
        'Payment initialization failed: gateway down',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('settleCallback', () => {
    it('rejects a payload without a token', async () => {
      await expect(service.settleCallback({})).rejects.toBeInstanceOf(BadRequestException);
    });

    it('ignores a token that matches no payment', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);
      prisma.packagePayment.findFirst.mockResolvedValue(null);
      await expect(
        service.settleCallback({ transToken: 'unknown', status: 'SUCCESSFUL' }),
      ).resolves.toBeUndefined();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('writes the paid payment, the confirmed booking, the notifications and the outbox row in one transaction', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
      tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });

      await service.settleCallback({ transToken: 't1', status: 'SUCCESSFUL' });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'PAID' }) }),
      );
      expect(tx.booking.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'b1',
            status: { notIn: ['FAILED', 'CANCELLED', 'EXPIRED'] },
          }),
          data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'PAID' }),
        }),
      );
      expect(tx.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({ userId: 'u1', type: 'BOOKING_CONFIRMED' }),
          expect.objectContaining({ userId: 'h1', type: 'BOOKING_CONFIRMED' }),
        ],
      });
      expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
      expect(tx.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: BOOKING_PAID_EVENT, aggregateId: 'b1' }),
      });
    });

    it('marks the payment late when the timeout cron already failed the booking', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
      tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });
      tx.booking.updateMany.mockResolvedValue({ count: 0 });
      tx.booking.findUnique.mockResolvedValue({
        bookingRef: 'NE-1',
        guestId: 'u1',
        hostId: 'h1',
        status: 'FAILED',
        paymentStatus: 'UNPAID',
        property: { title: 'Riverbend Lodge' },
      });

      await service.settleCallback({ transToken: 't1', status: 'SUCCESSFUL' });

      expect(tx.payment.update).toHaveBeenCalledWith({
        where: { id: 'pay1' },
        data: expect.objectContaining({
          bookingId: null,
          originalBookingId: 'b1',
          reconciliationStatus: 'LATE_UNMATCHED',
        }),
      });
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'u1', type: 'SYSTEM' }),
        }),
      );
      expect(tx.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: PAYMENT_LATE_EVENT, aggregateId: 'b1' }),
      });
    });

    it('writes the failed payment, its notification and the outbox row', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
      tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });

      await service.settleCallback({ transToken: 't1', status: 'FAILED' });

      expect(tx.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }),
      );
      expect(tx.booking.updateMany).not.toHaveBeenCalled();
      expect(tx.notification.create).toHaveBeenCalledTimes(1);
      expect(tx.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ eventType: PAYMENT_FAILED_EVENT, aggregateId: 'b1' }),
      });
    });

    it('ignores a duplicate callback for a paid payment', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
      tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'PAID', bookingId: 'b1' });

      await service.settleCallback({ transToken: 't1', status: 'SUCCESSFUL' });

      expect(tx.payment.update).not.toHaveBeenCalled();
      expect(tx.notification.createMany).not.toHaveBeenCalled();
      expect(tx.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('confirms a paid package booking and writes the guest notification in one transaction', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);
      prisma.packagePayment.findFirst.mockResolvedValue({ id: 'pp1', packageBookingId: 'pb1' });
      tx.packagePayment.findUniqueOrThrow.mockResolvedValue({ id: 'pp1', status: 'UNPAID' });

      await service.settleCallback({ transToken: 't1', status: 'SUCCESSFUL' });

      expect(packages.confirmPaid).toHaveBeenCalledWith('pb1', expect.any(Date), tx);
      expect(tx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'u1', type: 'BOOKING_CONFIRMED' }),
        }),
      );
    });

    it('records a failed package payment without calling confirmPaid', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);
      prisma.packagePayment.findFirst.mockResolvedValue({ id: 'pp1', packageBookingId: 'pb1' });
      tx.packagePayment.findUniqueOrThrow.mockResolvedValue({ id: 'pp1', status: 'UNPAID' });

      await service.settleCallback({ transToken: 't1', status: 'FAILED' });

      expect(packages.confirmPaid).not.toHaveBeenCalled();
      expect(tx.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          eventType: PACKAGE_PAYMENT_FAILED_EVENT,
          aggregateId: 'pb1',
        }),
      });
    });

    it('ignores a duplicate package callback', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);
      prisma.packagePayment.findFirst.mockResolvedValue({ id: 'pp1', packageBookingId: 'pb1' });
      tx.packagePayment.findUniqueOrThrow.mockResolvedValue({ id: 'pp1', status: 'PAID' });

      await service.settleCallback({ transToken: 't1', status: 'SUCCESSFUL' });

      expect(packages.confirmPaid).not.toHaveBeenCalled();
    });
  });

  describe('late payment reconciliation', () => {
    const latePayment = {
      id: 'pay-late',
      status: 'PAID',
      bookingId: null,
      originalBookingId: 'b1',
      reconciliationStatus: 'LATE_UNMATCHED',
      amount: 10000,
    };

    it('rebooks a late payment on its failed booking through the booking service', async () => {
      prisma.payment.findUnique = jest.fn().mockResolvedValue(latePayment);

      await expect(service.rebookLatePayment('pay-late', 'admin-1')).resolves.toEqual({ success: true });

      expect(bookings.rebookExistingBooking).toHaveBeenCalledWith('b1', 'pay-late', 'admin-1');
    });

    it('rejects a payment that is not waiting for reconciliation', async () => {
      prisma.payment.findUnique = jest.fn().mockResolvedValue({
        ...latePayment,
        reconciliationStatus: 'RECONCILED',
      });

      await expect(service.rebookLatePayment('pay-late', 'admin-1')).rejects.toMatchObject({
        status: 409,
      });
      expect(bookings.rebookExistingBooking).not.toHaveBeenCalled();
    });

    it('refunds a late payment, updates the booking, writes one guest notice and one outbox row', async () => {
      prisma.payment.findUnique = jest.fn().mockResolvedValue(latePayment);
      tx.payment.findUniqueOrThrow.mockResolvedValue(latePayment);
      tx.payment.updateMany.mockResolvedValue({ count: 1 });
      tx.booking.findUnique.mockResolvedValue({
        id: 'b1',
        bookingRef: 'NE-1',
        guestId: 'u1',
        status: 'FAILED',
        paymentStatus: 'UNPAID',
      });

      await expect(
        service.refundLatePayment('pay-late', 'admin-1', 'Hold expired'),
      ).resolves.toMatchObject({
        success: true,
        paymentId: 'pay-late',
        bookingId: 'b1',
        bookingRef: 'NE-1',
        status: 'REFUNDED',
        paymentStatus: 'REFUNDED',
        refundAmount: 10000,
      });

      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'pay-late',
          status: 'PAID',
          bookingId: null,
          reconciliationStatus: 'LATE_UNMATCHED',
        },
        data: expect.objectContaining({
          status: 'REFUNDED',
          reconciliationStatus: 'REFUNDED',
          reconciledBy: 'admin-1',
        }),
      });
      expect(tx.booking.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { paymentStatus: 'REFUNDED', refundAmount: 10000 },
      });
      expect(tx.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'u1',
          type: 'SYSTEM',
          title: 'Late payment refunded — NE-1',
          metadata: expect.objectContaining({ paymentId: 'pay-late', refundAmount: 10000, reason: 'Hold expired' }),
        }),
      });
      expect(tx.outboxEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          eventType: PAYMENT_REFUNDED_EVENT,
          aggregateId: 'b1',
        }),
      });
    });

    it('rejects a second refund when the payment already changed', async () => {
      prisma.payment.findUnique = jest.fn().mockResolvedValue(latePayment);
      tx.payment.findUniqueOrThrow.mockResolvedValue({ ...latePayment, status: 'REFUNDED' });

      await expect(service.refundLatePayment('pay-late', 'admin-1')).rejects.toMatchObject({
        status: 409,
      });
      expect(tx.payment.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('verifyDpoPayment', () => {
    it('settles a completed verification as a successful callback', async () => {
      dpo.verifyToken.mockResolvedValue({
        completed: true,
        bookingRef: 'NE-1',
        transToken: 't1',
        result: { result: '000' },
      });
      const settle = jest.spyOn(service, 'settleCallback').mockResolvedValue(undefined);

      const result = await service.verifyDpoPayment('t1', user);

      expect(settle).toHaveBeenCalledWith(
        expect.objectContaining({ transToken: 't1', status: 'SUCCESSFUL' }),
      );
      expect(result).toMatchObject({ success: true, status: 'completed', bookingRef: 'NE-1' });
    });

    it('settles a failed verification as a failed callback', async () => {
      dpo.verifyToken.mockResolvedValue({
        completed: false,
        bookingRef: 'NE-1',
        transToken: 't1',
        result: { result: '900' },
      });
      const settle = jest.spyOn(service, 'settleCallback').mockResolvedValue(undefined);

      const result = await service.verifyDpoPayment('t1', user);

      expect(settle).toHaveBeenCalledWith(
        expect.objectContaining({ transToken: 't1', status: 'FAILED' }),
      );
      expect(result).toMatchObject({ success: false, status: 'failed' });
    });
  });
});
