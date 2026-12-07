import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PaginatedHistoryResponse,
  UserMeResponse,
  UsersService,
  UserStatsResponse,
} from './users.service';

@Controller('api/users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getMe(@Req() req: AuthenticatedRequest): Promise<UserMeResponse> {
    return this.usersService.getMe(req.user.id);
  }

  @Get('me/history')
  getHistory(
    @Req() req: AuthenticatedRequest,
    @Query('page') rawPage?: string,
    @Query('limit') rawLimit?: string,
  ): Promise<PaginatedHistoryResponse> {
    const page = Number.parseInt(rawPage || '1', 10);
    const limit = Number.parseInt(rawLimit || '20', 10);
    return this.usersService.getHistory(req.user.id, page, limit);
  }

  @Get('me/stats')
  getStats(@Req() req: AuthenticatedRequest): Promise<UserStatsResponse> {
    return this.usersService.getStats(req.user.id);
  }
}
