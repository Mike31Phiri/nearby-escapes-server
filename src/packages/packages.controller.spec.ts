jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
}));
jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class {},
}));

import { PackagesController } from './packages.controller';

describe('PackagesController', () => {
  let calls: Record<string, jest.Mock>;
  let controller: PackagesController;
  const user = { id: 'admin1', role: 'ADMIN' } as any;
  const dto = { title: 'Lake and Falls' } as any;

  beforeEach(() => {
    calls = {};
    const service = new Proxy(
      {},
      {
        get: (_target, key: string) => {
          calls[key] ||= jest.fn().mockResolvedValue({ method: key });
          return calls[key];
        },
      },
    );
    controller = new PackagesController(service as any);
  });

  it('delegates public catalog and package reads', async () => {
    await expect(controller.list()).resolves.toEqual({
      method: 'listPublished',
    });
    await expect(controller.findOne('lake-and-falls')).resolves.toEqual({
      method: 'findPublished',
    });

    expect(calls.listPublished).toHaveBeenCalledTimes(1);
    expect(calls.findPublished).toHaveBeenCalledWith('lake-and-falls');
  });

  it('delegates authenticated package booking reads and hold release', async () => {
    await controller.getBooking(user, 'NEP-2026-000001');
    await controller.releaseHold(user, 'NEP-2026-000001');

    expect(calls.findBooking).toHaveBeenCalledWith(
      'NEP-2026-000001',
      'admin1',
      'ADMIN',
    );
    expect(calls.releaseHold).toHaveBeenCalledWith(
      'NEP-2026-000001',
      'admin1',
    );
  });

  it('delegates guest and anonymous package bookings', async () => {
    await controller.book(user, 'lake-and-falls', dto);
    await controller.book(null, 'lake-and-falls', dto);

    expect(calls.book).toHaveBeenNthCalledWith(
      1,
      'admin1',
      'lake-and-falls',
      dto,
    );
    expect(calls.book).toHaveBeenNthCalledWith(
      2,
      undefined,
      'lake-and-falls',
      dto,
    );
  });

  it('delegates administrator package management operations', async () => {
    await controller.create(user, dto);
    await controller.update('p1', dto);
    await controller.publish('p1');
    await controller.unpublish('p1');
    await controller.remove('p1');

    expect(calls.create).toHaveBeenCalledWith('admin1', dto);
    expect(calls.update).toHaveBeenCalledWith('p1', dto);
    expect(calls.publish).toHaveBeenCalledWith('p1');
    expect(calls.unpublish).toHaveBeenCalledWith('p1');
    expect(calls.remove).toHaveBeenCalledWith('p1');
  });
});
