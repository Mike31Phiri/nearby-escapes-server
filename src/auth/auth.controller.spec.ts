import { Role } from '@prisma/client';
import { AdminAuthController } from './controllers/admin.controller';
import { GuestAuthController } from './controllers/guest.controller';
import { HostAuthController } from './controllers/host.controller';

describe('Auth controllers', () => {
  let auth: any;
  let config: any;
  let response: any;
  const dto = { email: 'user@example.com', password: 'Password123!', name: 'User' };

  beforeEach(() => {
    auth = {
      register: jest.fn().mockResolvedValue({ user: { id: 'u1' }, message: 'registered' }),
      login: jest.fn().mockResolvedValue({ token: 'jwt', user: { id: 'u1' } }),
      verifyEmail: jest.fn().mockResolvedValue({ success: true }),
      resendVerificationCode: jest.fn().mockResolvedValue({ message: 'sent' }),
      forgotPassword: jest.fn().mockResolvedValue({ message: 'accepted' }),
      resetPassword: jest.fn().mockResolvedValue({ message: 'reset' }),
    };
    config = { get: jest.fn().mockReturnValue('development') };
    response = { cookie: jest.fn(), clearCookie: jest.fn() };
  });

  it('registers guest and host accounts under their own portal role', async () => {
    const guest = new GuestAuthController(auth, config);
    const host = new HostAuthController(auth, config);

    await expect(guest.register(dto as any)).resolves.toMatchObject({ user: { id: 'u1' } });
    expect(auth.register).toHaveBeenCalledWith(dto, Role.GUEST);

    await host.register(dto as any);
    expect(auth.register).toHaveBeenLastCalledWith(dto, Role.HOST);
  });

  it('logs into only the portal of each controller and sets the cookie', async () => {
    const guest = new GuestAuthController(auth, config);
    const host = new HostAuthController(auth, config);
    const admin = new AdminAuthController(auth, config);

    await expect(guest.login(dto as any, response)).resolves.toEqual({
      user: { id: 'u1' },
      accessToken: 'jwt',
    });
    expect(auth.login).toHaveBeenCalledWith(dto, Role.GUEST);
    expect(response.cookie).toHaveBeenCalledWith(
      'access_token',
      'jwt',
      expect.objectContaining({ httpOnly: true, secure: false, sameSite: 'lax' }),
    );

    await host.login(dto as any, response);
    expect(auth.login).toHaveBeenLastCalledWith(dto, Role.HOST);

    await admin.login(dto as any, response);
    expect(auth.login).toHaveBeenLastCalledWith(dto, Role.ADMIN);
    expect(response.cookie).toHaveBeenCalledTimes(3);
  });

  it('delegates verification, recovery and admin regain access', async () => {
    const guest = new GuestAuthController(auth, config);
    const host = new HostAuthController(auth, config);
    const admin = new AdminAuthController(auth, config);

    await expect(guest.verifyEmail({} as any)).resolves.toEqual({ success: true });
    await expect(guest.resendVerification({} as any)).resolves.toEqual({ message: 'sent' });
    await guest.forgotPassword({ email: dto.email } as any);
    await host.forgotPassword({ email: dto.email } as any);
    await admin.regainAccess({ email: dto.email } as any);
    await guest.resetPassword({ token: 'token' } as any);

    expect(auth.verifyEmail).toHaveBeenCalled();
    expect(auth.resendVerificationCode).toHaveBeenCalled();
    expect(auth.forgotPassword).toHaveBeenNthCalledWith(1, { email: dto.email }, Role.GUEST);
    expect(auth.forgotPassword).toHaveBeenNthCalledWith(2, { email: dto.email }, Role.HOST);
    expect(auth.forgotPassword).toHaveBeenNthCalledWith(3, { email: dto.email }, Role.ADMIN);
    expect(auth.resetPassword).toHaveBeenCalled();
  });
});
