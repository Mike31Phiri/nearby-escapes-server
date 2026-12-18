import { AuthController } from './auth.controller';
import { IS_PUBLIC_KEY } from './decorators/public.decorator';

jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class NotificationsService {},
}));

describe('AuthController', () => {
  let auth: any;
  let config: any;
  let controller: AuthController;
  let response: any;
  const dto = { email: 'user@example.com', password: 'Password123!', name: 'User' };

  beforeEach(() => {
    auth = {
      register: jest.fn().mockResolvedValue({ token: 'jwt', user: { id: 'u1' }, message: 'registered' }),
      verifyEmail: jest.fn().mockResolvedValue({ success: true }),
      resendVerificationCode: jest.fn().mockResolvedValue({ message: 'sent' }),
      login: jest.fn().mockResolvedValue({ token: 'jwt', user: { id: 'u1' } }),
      logout: jest.fn().mockResolvedValue({ message: 'logged out' }),
      sanitize: jest.fn((user) => ({ id: user.id, role: 'customer' })),
      forgotPassword: jest.fn().mockResolvedValue({ message: 'accepted' }),
      resetPassword: jest.fn().mockResolvedValue({ message: 'reset' }),
    };
    config = { get: jest.fn().mockReturnValue('development') };
    controller = new AuthController(auth, config);
    response = { cookie: jest.fn(), clearCookie: jest.fn() };
  });

  it('registers customer and host accounts with fixed roles and sets the session cookie', async () => {
    await expect(controller.register(dto as any, response)).resolves.toMatchObject({ accessToken: 'jwt', user: { id: 'u1' } });
    expect(auth.register).toHaveBeenCalledWith(dto, 'CUSTOMER');
    expect(response.cookie).toHaveBeenCalledWith('access_token', 'jwt', expect.objectContaining({ httpOnly: true, secure: false, sameSite: 'lax' }));

    await controller.registerHost(dto as any, response);
    expect(auth.register).toHaveBeenLastCalledWith(dto, 'HOST');
    expect(response.cookie).toHaveBeenCalledTimes(2);
  });

  it('delegates email verification compatibility endpoints', async () => {
    await expect(controller.verifyEmail({} as any)).resolves.toEqual({ success: true });
    await expect(controller.resendVerification({} as any)).resolves.toEqual({ message: 'sent' });
    expect(auth.verifyEmail).toHaveBeenCalled();
    expect(auth.resendVerificationCode).toHaveBeenCalled();
  });

  it.each([
    ['login', 'CUSTOMER'],
    ['hostLogin', 'HOST'],
    ['adminLogin', 'ADMIN'],
  ] as const)('%s logs into only its configured portal', async (method, role) => {
    const result = await (controller[method] as any)(dto, response);
    expect(result).toMatchObject({ accessToken: 'jwt', user: { id: 'u1' } });
    expect(auth.login).toHaveBeenCalledWith(dto, role);
    expect(response.cookie).toHaveBeenCalledWith('access_token', 'jwt', expect.any(Object));
  });

  it('clears the cookie and delegates optional-user logout', async () => {
    await expect(controller.logout({ id: 'u1' } as any, response)).resolves.toEqual({ message: 'logged out' });
    expect(response.clearCookie).toHaveBeenCalledWith('access_token', { path: '/' });
    expect(auth.logout).toHaveBeenCalledWith('u1');
    await controller.logout(null, response);
    expect(auth.logout).toHaveBeenLastCalledWith(undefined);
  });

  it('returns a sanitized current user and delegates password recovery', async () => {
    expect(controller.me({ id: 'u1' } as any)).toEqual({ user: { id: 'u1', role: 'customer' } });
    await expect(controller.forgotPassword({ email: dto.email } as any)).resolves.toEqual({ message: 'accepted' });
    await expect(controller.resetPassword({ token: 'token' } as any)).resolves.toEqual({ message: 'reset' });
    expect(auth.sanitize).toHaveBeenCalledWith({ id: 'u1' });
    expect(auth.forgotPassword).toHaveBeenCalled();
    expect(auth.resetPassword).toHaveBeenCalled();
  });

  it('marks public auth routes explicitly', () => {
    for (const method of ['register', 'registerHost', 'verifyEmail', 'resendVerification', 'login', 'hostLogin', 'adminLogin', 'logout', 'forgotPassword', 'resetPassword']) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController.prototype[method])).toBe(true);
    }
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController.prototype.me)).toBeUndefined();
  });
});
