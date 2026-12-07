import { Body, Controller, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { AuthService, LoginResult, RegisterResult } from './auth.service';

const IS_PROD = process.env.NODE_ENV === 'production';

const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  sameSite: IS_PROD ? 'none' : 'lax',
  secure: IS_PROD,
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

interface AuthCredentialsBody {
  username: string;
  password: string;
}

@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(
    @Body() body: AuthCredentialsBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegisterResult> {
    const { token, user } = await this.authService.register(body?.username, body?.password);
    res.cookie('access_token', token, COOKIE_OPTIONS);
    return { user, token };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: AuthCredentialsBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResult> {
    const { token, user, activeRoom } = await this.authService.login(
      body?.username,
      body?.password,
    );
    res.cookie('access_token', token, COOKIE_OPTIONS);
    return { user, activeRoom, token };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Res({ passthrough: true }) res: Response): { ok: boolean } {
    res.clearCookie('access_token', {
      httpOnly: true,
      sameSite: IS_PROD ? 'none' : 'lax',
      secure: IS_PROD,
      path: '/',
    });
    return { ok: true };
  }
}
