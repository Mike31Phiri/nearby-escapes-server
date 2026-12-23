import {
  Body,
  Controller,
  Get,
  Post,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  Header,
  GoneException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiBody,
  ApiResponse,
} from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from './guards/optional-jwt-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import type { User } from '@prisma/client';
import { Role } from '@prisma/client';

const COOKIE_NAME = 'access_token';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private config: ConfigService,
  ) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Register a customer account',
    description:
      'Creates a customer account without email verification. Returns a JWT and sets the access_token cookie.',
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 201,
    description: 'Account created and authenticated session started.',
    headers: {
      'Set-Cookie': {
        description: 'HttpOnly access_token session cookie.',
        schema: { type: 'string' },
      },
    },
    schema: {
      example: {
        accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…',
        user: {
          id: 'user-id',
          email: 'john@example.com',
          name: 'John Banda',
          role: 'customer',
        },
        message: 'Registration successful. Your account is ready to use.',
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Request validation failed.' })
  @ApiResponse({
    status: 409,
    description: 'An account with this email already exists.',
  })
  @ApiResponse({
    status: 429,
    description: 'Registration rate limit exceeded.',
  })
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: any,
  ) {
    return this.registerWithRole(dto, 'GUEST' as Role, res);
  }

  @Public()
  @Post('host/register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.GONE)
  @ApiOperation({ summary: 'Retired: apply through POST /host-applications' })
  @ApiBody({ type: RegisterDto })
  registerHost() {
    throw new GoneException('Direct host registration is disabled. Register as a guest, then submit POST /host-applications for admin review.');
  }

  @Public()
  @Post('verify-email')
  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Email verification (disabled)',
    description:
      'Compatibility endpoint. Email verification is disabled, so accounts do not need this step.',
  })
  @ApiBody({ type: VerifyEmailDto })
  @ApiResponse({
    status: 200,
    description: 'Verification remains disabled.',
    schema: {
      example: {
        success: true,
        message:
          'Email verification is disabled. Your account is ready to use.',
      },
    },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded.' })
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto);
  }

  @Public()
  @Post('resend-verification')
  @Throttle({ default: { limit: 3, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Resend verification email (disabled)',
    description:
      'Compatibility endpoint. It does not send an email because verification is disabled.',
  })
  @ApiBody({ type: ResendVerificationDto })
  @ApiResponse({
    status: 200,
    description: 'Verification remains disabled.',
    schema: { example: { message: 'Email verification is disabled.' } },
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded.' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerificationCode(dto);
  }

  @Public()
  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Login with email and password',
    description:
      'Returns a JWT as accessToken and sets the HttpOnly access_token cookie. Use the returned token with Swagger Authorize for bearer-authenticated endpoints.',
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: 200,
    description: 'Authenticated successfully.',
    headers: {
      'Set-Cookie': {
        description: 'HttpOnly access_token session cookie.',
        schema: { type: 'string' },
      },
    },
    schema: {
      example: {
        accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…',
        user: {
          id: 'user-id',
          email: 'john@example.com',
          name: 'John Banda',
          role: 'customer',
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Request validation failed.' })
  @ApiResponse({
    status: 401,
    description: 'Invalid credentials or suspended account.',
  })
  @ApiResponse({ status: 403, description: 'Account role does not match this portal.' })
  @ApiResponse({ status: 429, description: 'Login rate limit exceeded.' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: any) {
    return this.loginWithRole(dto, 'GUEST' as Role, res);
  }

  @Public()
  @Post('host/login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Host portal login' })
  @ApiBody({ type: LoginDto })
  async hostLogin(@Body() dto: LoginDto, @Res({ passthrough: true }) res: any) {
    return this.loginWithRole(dto, Role.HOST, res);
  }

  @Public()
  @Post('admin/login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin portal login' })
  @ApiBody({ type: LoginDto })
  async adminLogin(@Body() dto: LoginDto, @Res({ passthrough: true }) res: any) {
    return this.loginWithRole(dto, Role.ADMIN, res);
  }

  private async registerWithRole(dto: RegisterDto, role: Role, res: any) {
    const { token, user, message } = await this.authService.register(dto, role);
    this.setCookie(res, token);
    return { accessToken: token, user, message };
  }

  private async loginWithRole(dto: LoginDto, role: Role, res: any) {
    const { token, user } = await this.authService.login(dto, role);
    this.setCookie(res, token);
    return { user, accessToken: token };
  }

  @Public()
  @Post('logout')
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Logout',
    description:
      'Clears the access_token cookie. If an authenticated user is supplied, their current JWT is invalidated.',
  })
  @ApiResponse({
    status: 200,
    description: 'Session cleared.',
    schema: { example: { message: 'Logged out successfully' } },
  })
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  logout(
    @CurrentUser() user: User | null,
    @Res({ passthrough: true }) res: any,
  ) {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    return this.authService.logout(user?.id);
  }

  @Header(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, proxy-revalidate',
  )
  @Header('Pragma', 'no-cache')
  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get the authenticated user',
    description:
      'Requires the access_token cookie or an Authorization: Bearer token. Login returns accessToken for Swagger Authorize.',
  })
  @ApiResponse({
    status: 200,
    description: 'Current authenticated user.',
    schema: {
      example: {
        user: {
          id: 'user-id',
          email: 'john@example.com',
          name: 'John Banda',
          role: 'customer',
          roles: ['customer'],
          isVerified: true,
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Authentication is required or the token is invalid.',
  })
  me(@CurrentUser() user: User) {
    return { user: this.authService.sanitize(user) };
  }

  @Public()
  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Request a password reset',
    description:
      'Requests a reset email. The response is the same whether or not the email belongs to an account.',
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiResponse({
    status: 200,
    description: 'Reset request accepted.',
    schema: {
      example: { message: 'If this email exists, a reset link has been sent' },
    },
  })
  @ApiResponse({ status: 400, description: 'Request validation failed.' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded.' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Post('reset-password')
  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reset password using the emailed token',
    description:
      'The reset token expires after one hour and is invalidated after use.',
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiResponse({
    status: 200,
    description: 'Password reset successfully.',
    schema: { example: { message: 'Password reset successfully.' } },
  })
  @ApiResponse({
    status: 400,
    description: 'Token is invalid or expired, or request validation failed.',
  })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded.' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  private setCookie(res: any, token: string) {
    const isProd = this.config.get('NODE_ENV') === 'production';
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });
  }
}
