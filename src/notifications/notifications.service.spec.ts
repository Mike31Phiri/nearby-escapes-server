import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let prisma: any;
  let mail: any;
  let service: NotificationsService;
  const config = {
    get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
  } as any;

  beforeEach(() => {
    prisma = {
      notification: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      booking: { findUnique: jest.fn() },
      packageBooking: { findUnique: jest.fn() },
    };
    mail = { send: jest.fn().mockResolvedValue(undefined) };
    service = new NotificationsService(config, prisma, mail);
  });

  it('persists notifications with default action labels and tolerates persistence failures', async () => {
    prisma.notification.create.mockResolvedValue({ id: 'n1' });
    await expect(
      service.push('u1', 'BOOKING_CONFIRMED' as any, 'Title', 'Body'),
    ).resolves.toEqual({ id: 'n1' });
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'u1', actionLabel: 'View Trip Receipt' }),
      }),
    );
    prisma.notification.create.mockRejectedValue(new Error('db down'));
    await expect(
      service.push('u1', 'SYSTEM' as any, 'Title', 'Body'),
    ).resolves.toBeUndefined();
  });

  it('delivers each pending notification once and marks it delivered', async () => {
    prisma.notification.findMany.mockResolvedValue([
      {
        id: 'n1',
        type: 'BOOKING_CONFIRMED',
        title: 'Booking Confirmed',
        description: 'Paid',
        createdAt: new Date('2027-01-02T10:00:00.000Z'),
        isRead: false,
      },
    ]);
    prisma.notification.updateMany.mockResolvedValue({ count: 1 });

    const first = await service.deliverPending('u1');
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ id: 'n1', type: 'booking_confirmed' });
    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1', deliveredAt: null, deletedAt: null },
      }),
    );
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', deliveredAt: null },
      data: { deliveredAt: expect.any(Date) },
    });

    // Another stream already claimed the row, so this call sends nothing.
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.deliverPending('u1')).resolves.toEqual([]);
  });

  it('returns paginated notifications and unread counts', async () => {
    const createdAt = new Date();
    prisma.notification.findMany.mockResolvedValue([
      {
        id: 'n1',
        type: 'SYSTEM',
        title: 'Hi',
        description: 'Text',
        createdAt,
        isRead: false,
      },
    ]);
    prisma.notification.count.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    await expect(
      service.getUserNotifications('u1', {
        page: 0,
        limit: 0,
        unreadOnly: true,
        type: 'system',
      }),
    ).resolves.toMatchObject({
      meta: { page: 1, limit: 1, total: 3, unreadCount: 2 },
      data: [{ id: 'n1', type: 'system', read: false }],
    });
    prisma.notification.count.mockResolvedValue(2);
    await expect(service.getUnreadCount('u1')).resolves.toEqual({
      success: true,
      unreadCount: 2,
    });
  });

  it('marks one or all notifications read and rejects missing IDs', async () => {
    prisma.notification.findFirst.mockResolvedValue({ id: 'n1' });
    prisma.notification.count.mockResolvedValue(1);
    prisma.notification.updateMany.mockResolvedValue({ count: 2 });
    await expect(service.markAsRead('u1', 'n1')).resolves.toMatchObject({
      data: { id: 'n1', unreadCount: 1 },
    });
    await expect(service.markAllAsRead('u1')).resolves.toMatchObject({
      data: { markedCount: 2, unreadCount: 0 },
    });
    prisma.notification.findFirst.mockResolvedValue(null);
    await expect(service.markAsRead('u1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.deleteNotification('u1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('soft deletes an existing notification', async () => {
    prisma.notification.findFirst.mockResolvedValue({ id: 'n1' });
    await expect(service.deleteNotification('u1', 'n1')).resolves.toMatchObject({
      data: { deletedId: 'n1' },
    });
    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'n1' },
        data: { deletedAt: expect.any(Date) },
      }),
    );
  });

  it('skips processors when the corresponding booking does not exist', async () => {
    prisma.booking.findUnique.mockResolvedValue(null);
    prisma.packageBooking.findUnique.mockResolvedValue(null);
    await service.processPackageBookingPaid('p1');
    await service.processPackagePaymentFailed('p1');
    await service.processPackageLatePayment('p1');
    await service.processPackageHoldExpired('p1');
    await service.processLatePayment('b1');
    await service.processPaymentFailed('b1');
    await service.processHoldExpired('b1');
    await service.processBookingCreated('b1');
    await service.processBookingConfirmed('b1');
    await service.processBookingCancelled('b1', 'guest');
    await service.processBookingStatusUpdated('b1', 'CONFIRMED');
    await service.processBookingCheckedIn('b1');
    await service.processBookingCheckedOut('b1');
  });

  it('builds and dispatches legacy email notifications in development mode', async () => {
    await service.sendVerificationCode('a@b.com', 'Ada', '123456');
    await service.sendPasswordReset('a@b.com', 'Ada', 'https://reset');
    await service.sendBookingPending('a@b.com', 'Ada', 'R1');
    await service.sendBookingStatusUpdate('a@b.com', 'Ada', 'R1', 'CONFIRMED');
    await service.sendHostBookingRequest('h@b.com', 'Host', 'R1', 'Ada');
    await service.sendCancellationConfirmation('a@b.com', 'Ada', 'R1', 100);
    await service.sendPaymentReceipt('a@b.com', 'Ada', 'R1', 10000);
    await service.sendPaymentFailedNotification('a@b.com', 'Ada', 'R1');
    await expect(service.sendTestEmail('admin@b.com', 'test')).resolves.toMatchObject({
      success: true,
    });
    expect(mail.send).toHaveBeenCalledTimes(7);
  });

  it('notifies both parties when a booking is created or confirmed', async () => {
    const push = jest.spyOn(service, 'push').mockResolvedValue(undefined);
    const booking = {
      guestUserId: 'g1',
      guestEmail: 'g@example.com',
      guestName: 'Guest',
      hostUserId: 'h1',
      hostEmail: 'h@example.com',
      hostName: 'Host',
      bookingRef: 'R1',
      listingId: 'l1',
      listingName: 'Cabin',
      checkIn: '2027-01-01',
      checkOut: '2027-01-02',
      guests: 2,
      amountZMW: 10000,
    };
    await service.onBookingCreated(booking);
    await service.onBookingConfirmed(booking);
    expect(push).toHaveBeenCalledTimes(4);
    expect(mail.send).toHaveBeenCalledTimes(4);
  });

  it('notifies parties about cancellation, payouts, reviews, and listing decisions', async () => {
    const push = jest.spyOn(service, 'push').mockResolvedValue(undefined);
    await service.onBookingCancelled({
      guestUserId: 'g1',
      guestEmail: 'g@x.com',
      guestName: 'Guest',
      hostUserId: 'h1',
      hostEmail: 'h@x.com',
      hostName: 'Host',
      bookingRef: 'R1',
      listingId: 'l1',
      listingName: 'Cabin',
      refundAmountNgwee: 0,
      cancelledBy: 'guest',
    });
    await service.onPayoutCleared({
      hostUserId: 'h1',
      hostEmail: 'h@x.com',
      hostName: 'Host',
      bookingRef: 'R1',
      payoutRef: 'P1',
      amountZMW: 10000,
      method: 'Mobile money',
    });
    await service.onReviewReceived({
      hostUserId: 'h1',
      hostEmail: 'h@x.com',
      hostName: 'Host',
      listingId: 'l1',
      listingSlug: 'cabin',
      rating: 5,
      reviewText: 'Great stay',
      guestName: 'Guest',
    });
    await service.onListingStatusChanged({
      hostUserId: 'h1',
      hostEmail: 'h@x.com',
      hostName: 'Host',
      listingId: 'l1',
      listingName: 'Cabin',
      approved: false,
      reason: 'Fix photo',
    });
    expect(push).toHaveBeenCalledTimes(5);
    expect(mail.send).toHaveBeenCalledTimes(5);
  });
});
