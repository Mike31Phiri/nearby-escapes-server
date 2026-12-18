import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

jest.mock('../notifications/notifications.service', () => ({
  NotificationsService: class NotificationsService {},
}));

describe('AuthService', () => {
  let prisma: any;
  let jwt: any;
  let notifications: any;
  let config: any;
  let service: AuthService;
  let passwordHash: string;

  beforeAll(async () => { passwordHash = await bcrypt.hash('Password123!', 4); });
  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() } };
    jwt = { sign: jest.fn().mockReturnValue('jwt-token') };
    notifications = { sendPasswordReset: jest.fn().mockResolvedValue(undefined) };
    config = { get: jest.fn().mockReturnValue('http://localhost:3000') };
    service = new AuthService(prisma, jwt, notifications, config);
  });

  it('registers users with the requested portal role and issues a role claim', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u1', ...data, authTokenVersion: 0 }));
    await expect(service.register({ email: 'a@b.com', password: 'Password123!', name: 'Ada' } as any, 'HOST' as Role))
      .resolves.toMatchObject({ token: 'jwt-token', user: { role: 'host' } });
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ role: 'HOST', verificationStatus: 'VERIFIED' }) }));
    expect(jwt.sign).toHaveBeenCalledWith(expect.objectContaining({ sub: 'u1', email: 'a@b.com', role: 'HOST', authTokenVersion: 0 }));
  });

  it('defaults public registration to the customer role', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u2', ...data, authTokenVersion: 0 }));
    await service.register({ email: 'customer@example.com', password: 'Password123!', name: 'Customer' } as any);
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ role: 'CUSTOMER' }) }));
  });

  it('rejects registering an existing email', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(service.register({ email: 'a@b.com' } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns the compatibility messages for disabled email verification', async () => {
    await expect(service.verifyEmail({} as any)).resolves.toMatchObject({ success: true });
    await expect(service.resendVerificationCode({} as any)).resolves.toMatchObject({ message: expect.stringContaining('disabled') });
  });

  it('authenticates only the requested portal role and upgrades verified state', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1', email: 'a@b.com', name: 'Ada', password: passwordHash,
      role: 'CUSTOMER', isVerified: false, verificationStatus: 'PENDING',
      authTokenVersion: 2,
    });
    prisma.user.update.mockResolvedValue({
      id: 'u1', email: 'a@b.com', name: 'Ada', role: 'CUSTOMER', isVerified: true,
      verificationStatus: 'VERIFIED', authTokenVersion: 2,
    });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, 'CUSTOMER' as Role))
      .resolves.toMatchObject({ token: 'jwt-token', user: { role: 'customer' } });
    expect(jwt.sign).toHaveBeenCalledWith(expect.objectContaining({ role: 'CUSTOMER', authTokenVersion: 2 }));
  });

  it('rejects invalid credentials, portal mismatch, and suspended users', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.login({ email: 'x@y.com', password: 'x' } as any, 'CUSTOMER' as Role)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.user.findUnique.mockResolvedValue({ email: 'a@b.com', password: passwordHash, role: 'CUSTOMER' });
    await expect(service.login({ email: 'a@b.com', password: 'wrong' } as any, 'CUSTOMER' as Role)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.user.findUnique.mockResolvedValue({ email: 'a@b.com', password: passwordHash, role: 'HOST' });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, 'CUSTOMER' as Role)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValue({ email: 'a@b.com', password: passwordHash, role: 'CUSTOMER', verificationStatus: 'SUSPENDED' });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, 'CUSTOMER' as Role)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('does not rewrite an account already verified at login', async () => {
    const user = {
      id: 'u1', email: 'a@b.com', name: 'Ada', password: passwordHash,
      role: 'CUSTOMER', isVerified: true, verificationStatus: 'VERIFIED', authTokenVersion: 0,
    };
    prisma.user.findUnique.mockResolvedValue(user);
    await expect(service.login({ email: user.email, password: 'Password123!' } as any, 'CUSTOMER' as Role))
      .resolves.toMatchObject({ user: { role: 'customer' } });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('invalidates a user token on logout and allows anonymous logout', async () => {
    await expect(service.logout('u1')).resolves.toMatchObject({ message: expect.any(String) });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { authTokenVersion: { increment: 1 } } });
    await service.logout();
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('returns an indistinguishable password reset response for unknown email', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.forgotPassword({ email: 'none@example.com' } as any)).resolves.toMatchObject({ message: expect.stringContaining('If this email exists') });
    expect(notifications.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('creates a reset token and sends its link for a known email', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com', name: 'Ada' });
    prisma.user.update.mockResolvedValue({});
    config.get.mockReturnValue(undefined);
    await service.forgotPassword({ email: 'a@b.com' } as any);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resetToken: expect.any(String), resetTokenExpiry: expect.any(Date) }) }));
    expect(notifications.sendPasswordReset).toHaveBeenCalledWith('a@b.com', 'Ada', expect.stringMatching(/^http:\/\/localhost:3000\/auth\/reset-password\?token=/));
  });

  it('rejects invalid or expired reset tokens and resets a valid password', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.resetPassword({ token: 'bad' } as any)).rejects.toThrow('Invalid or expired');
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', resetTokenExpiry: new Date(Date.now() - 1000) });
    await expect(service.resetPassword({ token: 'expired', password: 'NewPassword1!' } as any)).rejects.toThrow('expired');
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', resetTokenExpiry: null });
    await expect(service.resetPassword({ token: 'no-expiry', password: 'NewPassword1!' } as any)).rejects.toThrow('expired');
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', resetTokenExpiry: new Date(Date.now() + 60000) });
    await expect(service.resetPassword({ token: 'valid', password: 'NewPassword1!' } as any)).resolves.toMatchObject({ message: expect.stringContaining('successfully') });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resetToken: null, authTokenVersion: { increment: 1 } }) }));
  });

  it('sanitizes secrets and creates JWT claims with a role', () => {
    const safe = service.sanitize({ id: 'h1', role: 'HOST', password: 'secret', resetToken: 'secret', isVerified: true, verificationStatus: 'VERIFIED' });
    expect(safe).toMatchObject({ id: 'h1', role: 'host', roles: ['customer', 'host'], isHostVerified: true });
    expect(safe).not.toHaveProperty('password');
    expect(service.signToken('u1', 'a@b.com', 'ADMIN' as Role, 3)).toBe('jwt-token');
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'u1', email: 'a@b.com', role: 'ADMIN', authTokenVersion: 3 });
    expect(service.sanitize({ id: 'legacy' })).toMatchObject({ role: 'customer', roles: ['customer'], verificationStatus: 'PENDING' });
    service.signToken('u2', 'b@b.com', 'CUSTOMER' as Role);
    expect(jwt.sign).toHaveBeenLastCalledWith({ sub: 'u2', email: 'b@b.com', role: 'CUSTOMER', authTokenVersion: 0 });
  });
});
