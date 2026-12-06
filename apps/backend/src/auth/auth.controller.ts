import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import type { LoginRequest, LoginResponse, MeResponse } from '@gamification/shared';
import type { Request, Response } from 'express';
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  getClearAuthCookieOptions,
} from './auth.constants';
import { AuthService, type LoginResult } from './auth.service';
import { JwtAuthGuard, type AuthenticatedRequest } from './jwt-auth.guard';
import { getClientIp } from './client-ip';
import { LoginRateLimiter, loginRateLimitKey } from './login-rate-limiter';
import { TokenService } from './token.service';

function readAuthCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawToken = cookies?.[AUTH_COOKIE_NAME];
  return typeof rawToken === 'string' && rawToken.length > 0 ? rawToken : undefined;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
    private readonly loginRateLimiter: LoginRateLimiter,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    // HTML forms cannot send JSON cross-site without a CORS preflight, which blocks login CSRF.
    if (!req.is('application/json')) {
      throw new UnsupportedMediaTypeException('Content-Type must be application/json');
    }

    const body = req.body as Partial<Record<keyof LoginRequest, unknown>> | undefined;
    if (typeof body?.login !== 'string' || typeof body.password !== 'string') {
      throw new BadRequestException('login and password must be strings');
    }

    const { token, user } = await this.loginWithRateLimit(body.login, body.password, req, res);

    const previousToken = readAuthCookie(req);
    if (previousToken) {
      await this.tokenService.revokeToken(previousToken);
    }

    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    return { user };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async me(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const user = req.user ? await this.authService.findSessionUser(req.user.sub) : null;
    if (!user) {
      res.clearCookie(AUTH_COOKIE_NAME, getClearAuthCookieOptions());
      throw new UnauthorizedException('Session is no longer valid');
    }

    return { user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    const rawToken = readAuthCookie(req);

    if (rawToken) {
      await this.tokenService.revokeToken(rawToken);
    }

    res.clearCookie(AUTH_COOKIE_NAME, getClearAuthCookieOptions());
    return { ok: true };
  }

  /**
   * Brute-force protection (SCRUM-63): after 5 failed attempts for the same login and IP,
   * that pair is locked for 60 s. Further attempts get 429 with Retry-After, even with the
   * right password, until the lockout ends. A successful sign-in clears only its own key.
   */
  private async loginWithRateLimit(
    login: string,
    password: string,
    req: Request,
    res: Response,
  ): Promise<LoginResult> {
    const key = loginRateLimitKey(login, await getClientIp(req));

    const decision = this.loginRateLimiter.consume(key);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new HttpException(
        'Too many login attempts, try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    try {
      const result = await this.authService.login(login, password);
      this.loginRateLimiter.reset(key);
      return result;
    } catch (error) {
      // Only a rejected password counts; a LDAP outage or a bug says nothing about the guess.
      if (!(error instanceof UnauthorizedException)) {
        this.loginRateLimiter.release(key, decision.reservationId);
      }
      throw error;
    }
  }
}
