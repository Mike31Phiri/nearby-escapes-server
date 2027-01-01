import { GuestAuthController } from './controllers/guest.controller';
import { HostAuthController } from './controllers/host.controller';
import { AdminAuthController } from './controllers/admin.controller';

describe('Current auth controllers', () => {
  let auth: Record<string, jest.Mock>;
  let config: { get: jest.Mock };
  let guest: GuestAuthController;
  let host: HostAuthController;
  let admin: AdminAuthController;
  const dto = { email: 'guest@example.com', password: 'Password123!' };
  const response = { cookie: jest.fn() };

  beforeEach(() => {
    auth = {
      register: jest.fn().mockResolvedValue({ id: 'u1' }),
      login: jest.fn().mockResolvedValue({
        token: 'jwt',
        user: { id: 'u1', role: 'GUEST' },
      }),
      verifyEmail: jest.fn().mockResolvedValue({ success: true }),
      resendVerificationCode: jest.fn().mockResolvedValue({ success: true }),
      forgotPassword: jest.fn().mockResolvedValue({ success: true }),
      resetPassword: jest.fn().mockResolvedValue({ success: true }),
    };
    config = { get: jest.fn().mockReturnValue('development') };
    guest = new GuestAuthController(auth as any, config as any);
    host = new HostAuthController(auth as any, config as any);
    admin = new AdminAuthController(auth as any, config as any);
  });

  it('delegates guest registration and login with the guest role', async () => {
    await guest.register(dto as any);
    await guest.login(dto as any, response as any);
    expect(auth.register).toHaveBeenCalledWith(dto, 'GUEST');
    expect(auth.login).toHaveBeenCalledWith(dto, 'GUEST');
    expect(response.cookie).toHaveBeenCalled();
  });

  it('delegates host registration and login with the host role', async () => {
    await host.register(dto as any);
    await host.login(dto as any, response as any);
    expect(auth.register).toHaveBeenCalledWith(dto, 'HOST');
    expect(auth.login).toHaveBeenCalledWith(dto, 'HOST');
  });

  it('delegates admin login and regain-access with the admin role', async () => {
    await admin.login(dto as any, response as any);
    await admin.regainAccess(dto as any);
    expect(auth.login).toHaveBeenCalledWith(dto, 'ADMIN');
    expect(auth.forgotPassword).toHaveBeenCalledWith(dto, 'ADMIN');
  });

  it('delegates guest verification and password recovery endpoints', async () => {
    await guest.verifyEmail(dto as any);
    await guest.resendVerification(dto as any);
    await guest.forgotPassword(dto as any);
    await guest.resetPassword(dto as any);
    expect(auth.verifyEmail).toHaveBeenCalledWith(dto);
    expect(auth.resendVerificationCode).toHaveBeenCalledWith(dto);
    expect(auth.forgotPassword).toHaveBeenCalledWith(dto, 'GUEST');
    expect(auth.resetPassword).toHaveBeenCalledWith(dto);
  });

  it('delegates host verification and password recovery endpoints', async () => {
    await host.verifyEmail(dto as any);
    await host.resendVerification(dto as any);
    await host.forgotPassword(dto as any);
    await host.resetPassword(dto as any);
    expect(auth.verifyEmail).toHaveBeenCalledWith(dto);
    expect(auth.resendVerificationCode).toHaveBeenCalledWith(dto);
    expect(auth.forgotPassword).toHaveBeenCalledWith(dto, 'HOST');
    expect(auth.resetPassword).toHaveBeenCalledWith(dto);
  });
});
