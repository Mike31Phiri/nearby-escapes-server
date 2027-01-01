import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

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
    notifications = {
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
      sendVerificationCode: jest.fn().mockResolvedValue(undefined),
    };
    config = { get: jest.fn().mockReturnValue('http://localhost:3000') };
    service = new AuthService(prisma, jwt, notifications, config);
  });

  it('registers users with the requested portal role and sends a verification code', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u1', ...data }));
    await expect(service.register({ email: 'a@b.com', password: 'Password123!', name: 'Ada' } as any, Role.HOST))
      .resolves.toMatchObject({ user: { id: 'u1', role: 'host' }, message: expect.stringContaining('Registration successful') });
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: 'HOST', verificationStatus: 'PENDING', isVerified: false }),
    }));
    expect(notifications.sendVerificationCode).toHaveBeenCalledWith('a@b.com', 'Ada', expect.any(String));
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('defaults public registration to the guest role', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u2', ...data }));
    await service.register({ email: 'customer@example.com', password: 'Password123!', name: 'Customer' } as any);
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ role: 'GUEST' }) }));
  });

  it('rejects registering an existing verified email', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'existing', isVerified: true, verificationStatus: 'VERIFIED' });
    await expect(service.register({ email: 'a@b.com', password: 'Password123!', name: 'Ada' } as any))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('returns a generic answer for unknown emails and handles verification routes', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.forgotPassword({ email: 'none@example.com' } as any))
      .resolves.toMatchObject({ message: 'A reset link has been sent' });
    expect(notifications.sendPasswordReset).not.toHaveBeenCalled();

    await expect(service.resendVerificationCode({ email: 'none@example.com' } as any))
      .resolves.toMatchObject({ message: expect.stringContaining('verification') });
    await expect(service.verifyEmail({ email: 'none@example.com', code: '123456' } as any))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('authenticates only the requested portal role with a verified account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1', email: 'a@b.com', name: 'Ada', password: passwordHash,
      role: 'GUEST', isVerified: true, verificationStatus: 'VERIFIED',
      authTokenVersion: 2,
    });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, Role.GUEST))
      .resolves.toMatchObject({ token: 'jwt-token', user: { role: 'guest' } });
    expect(jwt.sign).toHaveBeenCalledWith(expect.objectContaining({ role: 'GUEST', authTokenVersion: 2 }));

    prisma.user.findUnique.mockResolvedValue({
      id: 'u1', email: 'a@b.com', name: 'Ada', password: passwordHash,
      role: 'HOST', isVerified: true, verificationStatus: 'VERIFIED',
      authTokenVersion: 2,
    });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, Role.GUEST))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects unverified, invalid, and suspended accounts at login', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1', email: 'a@b.com', name: 'Ada', password: passwordHash,
      role: 'GUEST', isVerified: false, verificationStatus: 'PENDING',
    });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, Role.GUEST))
      .rejects.toBeInstanceOf(UnauthorizedException);

    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.login({ email: 'x@y.com', password: 'x' } as any, Role.GUEST)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.user.findUnique.mockResolvedValue({ email: 'a@b.com', password: passwordHash, role: 'GUEST', isVerified: true });
    await expect(service.login({ email: 'a@b.com', password: 'wrong' } as any, Role.GUEST)).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.user.findUnique.mockResolvedValue({ email: 'a@b.com', password: passwordHash, role: 'GUEST', isVerified: false, verificationStatus: 'SUSPENDED' });
    await expect(service.login({ email: 'a@b.com', password: 'Password123!' } as any, Role.GUEST)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('invalidates a user token on logout and allows anonymous logout', async () => {
    await expect(service.logout('u1')).resolves.toMatchObject({ message: expect.any(String) });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { authTokenVersion: { increment: 1 } } });
    await service.logout();
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('creates a reset token and sends its link for a known email of the portal role', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com', name: 'Ada', role: 'GUEST' });
    prisma.user.update.mockResolvedValue({});
    await service.forgotPassword({ email: 'a@b.com' } as any, Role.GUEST);
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resetToken: expect.any(String), resetTokenExpiry: expect.any(Date) }) }));
    expect(notifications.sendPasswordReset).toHaveBeenCalledWith('a@b.com', 'Ada', expect.stringMatching(/^http:\/\/localhost:3000\/auth\/reset-password\?token=/));

    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com', name: 'Ada', role: 'HOST' });
    prisma.user.update.mockClear();
    await service.forgotPassword({ email: 'a@b.com' } as any, Role.GUEST);
    expect(prisma.user.update).not.toHaveBeenCalled();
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
  }, 30000);

  it('sanitizes secrets and creates JWT claims with a role', () => {
    const safe = service.sanitize({ id: 'h1', role: 'HOST', password: 'secret', resetToken: 'secret', isVerified: true, verificationStatus: 'VERIFIED' });
    expect(safe).toMatchObject({ id: 'h1', role: 'host', roles: ['guest', 'host'], isHostVerified: true });
    expect(safe).not.toHaveProperty('password');
    expect(service.signToken('u1', 'a@b.com', Role.ADMIN, 3)).toBe('jwt-token');
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'u1', email: 'a@b.com', role: 'ADMIN', authTokenVersion: 3 });
    expect(service.sanitize({ id: 'legacy' })).toMatchObject({ role: 'guest', roles: ['guest'], verificationStatus: 'PENDING' });
    service.signToken('u2', 'b@b.com', Role.GUEST);
    expect(jwt.sign).toHaveBeenLastCalledWith({ sub: 'u2', email: 'b@b.com', role: 'GUEST', authTokenVersion: 0 });
  });
});
