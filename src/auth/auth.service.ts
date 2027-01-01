import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ConfigService } from '@nestjs/config';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import * as bcrypt from 'bcrypt';
import { randomInt, randomUUID } from 'crypto';
import { Role } from '@prisma/client';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private notifications: NotificationsService,
    private config: ConfigService,
  ) {}

  private generateVerificationCode(): string {
    return randomInt(100000, 1000000).toString();
  }

  async register(dto: RegisterDto, role: Role = Role.GUEST) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing && (existing.isVerified || existing.verificationStatus === 'VERIFIED')) {
      throw new ConflictException('An account with this email already exists and is verified. Please log in.');
    }

    const hashed = await bcrypt.hash(dto.password, 10);
    const verificationCode = this.generateVerificationCode();
    const verificationCodeExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    
    let user;
    if (existing) {

      // User did not complete verification and returned to register again:
      // Overwrite current info except email, and issue a fresh verification code
      user = await this.prisma.user.update({
        where: { id: existing.id },
        data: {
          name: dto.name,
          password: hashed,
          phone: dto.phone || null,
          role,
          isVerified: false,
          verificationStatus: 'PENDING',
          verificationCode,
          verificationCodeExpiry,
        },
      });
    } else {
      user = await this.prisma.user.create({
        data: {
          email: dto.email,
          password: hashed,
          name: dto.name,
          phone: dto.phone || null,
          role,
          isVerified: false,
          verificationStatus: 'PENDING',
          verificationCode,
          verificationCodeExpiry,
        },
      });
    }
          
    // Send verification email only upon signing up / re-registering
    await this.notifications.sendVerificationCode(user.email, user.name, verificationCode);

    return {
      user: this.sanitize(user),
      message: existing
        ? 'Registration updated! A new 6-digit verification code has been sent to your email.'
        : 'Registration successful! A 6-digit verification code has been sent to your email.',
    };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user) {
      throw new BadRequestException('Invalid email or verification code');
    }

    if (user.isVerified) {
      return {
        success: true,
        message: 'Email is already verified. Please log in.',
      };
    }

    if (!user.verificationCode || user.verificationCode !== dto.code.trim()) {
      throw new BadRequestException('Invalid verification code');
    }

    if (!user.verificationCodeExpiry || user.verificationCodeExpiry < new Date()) {
      throw new BadRequestException('Verification code has expired. Please request a new code.');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationStatus: 'VERIFIED',
        verificationCode: null,
        verificationCodeExpiry: null,
      },
    });

    return {
      success: true,
      message: 'Email verified successfully!',
      token: this.signToken(
        updatedUser.id,
        updatedUser.email,
        updatedUser.role,
        updatedUser.authTokenVersion,
      ),
      user: this.sanitize(updatedUser),
    };
  }

  async resendVerificationCode(dto: ResendVerificationDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user) {
      return { message: 'If this account needs verification, a code has been sent.' };
    }

    if (user.isVerified) {
      return { message: 'If this account needs verification, a code has been sent.' };
    }

    const code = this.generateVerificationCode();
    const expiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verificationCode: code,
        verificationCodeExpiry: expiry,
      },
    });

    await this.notifications.sendVerificationCode(user.email, user.name, code);

    return { message: 'A new verification code has been sent to your email.' };
  }

  async login(dto: LoginDto, role?: Role) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user) throw new UnauthorizedException('Invalid email or password');

    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('Invalid email or password');
    if (
      role &&
      user.role !== role &&
      !(role === Role.ADMIN && user.role === Role.SUPER_ADMIN)
    ) {
      throw new ForbiddenException('Account role does not match this portal');
    }

    if (!user.isVerified || user.verificationStatus !== 'VERIFIED') {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Please verify your email address before logging in.',
        error: 'Unauthorized',
        isVerified: false,
        email: user.email,
      });
    }

    return {
      token: this.signToken(user.id, user.email, user.role, user.authTokenVersion),
      user: this.sanitize(user),
    };
  }

  async logout(userId?: string) {
    if (userId) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { authTokenVersion: { increment: 1 } },
      });
    }
    return { message: 'Logged out successfully' };
  }

  async forgotPassword(dto: ForgotPasswordDto, role?: Role) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (
      !user ||
      (role &&
        user.role !== role &&
        !(role === Role.ADMIN && user.role === Role.SUPER_ADMIN))
    ) {
      return { message: 'A reset link has been sent' };
    }

    const token = randomUUID();
    const expiry = new Date(Date.now() + 1000 * 60 * 60);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetToken: token, resetTokenExpiry: expiry },
    });

    const resetUrl = `${this.config.get('FRONTEND_URL') || 'http://localhost:3000'}/auth/reset-password?token=${token}`;
    await this.notifications.sendPasswordReset(user.email, user.name, resetUrl);

    return { message: 'A reset link has been sent' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { resetToken: dto.token } });
    if (!user) throw new BadRequestException('Invalid or expired reset token');
    if (!user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
      throw new BadRequestException('Reset token has expired, please request a new one');
    }

    const hashed = await bcrypt.hash(dto.password, 10);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashed,
        resetToken: null,
        resetTokenExpiry: null,
        authTokenVersion: { increment: 1 },
      },
    });

    return { message: 'Password reset successfully.' };
  }

  sanitize(user: any) {
    const {
      password,
      resetToken,
      resetTokenExpiry,
      verificationCode,
      verificationCodeExpiry,
      refreshToken,
      deletedAt,
      ...rest
    } = user;
    const role = (user.role || 'GUEST').toLowerCase();
    const isHost = role === 'host';

    return {
      ...rest,
      // Frontend expects roles: UserRole[] (array) where hosts retain guest booking capabilities
      roles: isHost ? ['guest', 'host'] : [role],
      role,
      isVerified: Boolean(user.isVerified),
      verificationStatus: user.verificationStatus || (user.isVerified ? 'VERIFIED' : 'PENDING'),
      isHostVerified:
        isHost && user.verificationStatus === 'VERIFIED',
    };
  }

  signToken(
    sub: string,
    email: string,
    role: Role,
    authTokenVersion = 0,
  ): string {
    return this.jwt.sign({ sub, email, role, authTokenVersion });
  }
}
