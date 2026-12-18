jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import { NotificationsController } from './notifications.controller';

describe('NotificationsController', () => {
  let calls: Record<string, jest.Mock>;
  let controller: NotificationsController;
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
    controller = new NotificationsController(service as any);
  });

  it('delegates paginated notifications and unread count reads', async () => {
    await controller.getNotifications(user, '2', '10', 'system', 'true');
    await controller.getUnreadCount(user);

    expect(calls.getUserNotifications).toHaveBeenCalledWith('u1', {
      page: 2,
      limit: 10,
      type: 'system',
      unreadOnly: true,
    });
    expect(calls.getUnreadCount).toHaveBeenCalledWith('u1');
  });

  it('delegates read, read-all, and dismiss actions', async () => {
    await controller.markRead(user, 'n1');
    await controller.markAllReadPost(user);
    await controller.markAllReadPatch(user);
    await controller.dismiss(user, 'n1');

    expect(calls.markAsRead).toHaveBeenCalledWith('u1', 'n1');
    expect(calls.markAllAsRead).toHaveBeenCalledTimes(2);
    expect(calls.markAllAsRead).toHaveBeenLastCalledWith('u1');
    expect(calls.deleteNotification).toHaveBeenCalledWith('u1', 'n1');
  });
});
