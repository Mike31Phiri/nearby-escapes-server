jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import { GuestNotificationsController } from './controllers/guest.controller';

describe('Notifications controllers', () => {
  let calls: Record<string, jest.Mock>;
  let controller: GuestNotificationsController;
  const user = { id: 'u1' } as any;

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
    controller = new GuestNotificationsController(service as any);
  });

  it('delegates paginated notifications and unread count reads', async () => {
    await controller.getAll(user, '2', '10', 'system', 'true');
    await controller.unreadCount(user);

    expect(calls.getUserNotifications).toHaveBeenCalledWith('u1', {
      page: 2,
      limit: 10,
      type: 'system',
      unreadOnly: true,
    });
    expect(calls.getUnreadCount).toHaveBeenCalledWith('u1');
  });

  it('opens the server-sent events stream for the signed-in user', () => {
    controller.stream(user);

    expect(calls.stream).toHaveBeenCalledWith('u1');
  });

  it('delegates read, read-all, and dismiss actions', async () => {
    await controller.markRead(user, 'n1');
    await controller.markAllRead(user);
    await controller.dismiss(user, 'n1');

    expect(calls.markAsRead).toHaveBeenCalledWith('u1', 'n1');
    expect(calls.markAllAsRead).toHaveBeenCalledWith('u1');
    expect(calls.deleteNotification).toHaveBeenCalledWith('u1', 'n1');
  });
});
