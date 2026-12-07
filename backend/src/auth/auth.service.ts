import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { col, fn, where } from 'sequelize';
import { User } from '../db/models/user.model';
import { RoomService } from '../rooms/room.service';

export interface AuthUserDto {
  id: string;
  username: string;
  createdAt: Date;
}

export interface RegisterResult {
  token: string;
  user: AuthUserDto;
}

export interface LoginResult {
  token: string;
  user: AuthUserDto;
  activeRoom: { roomCode: string; status: 'waiting' | 'active' } | null;
}

/**
 * Provides password hashing, credential verification, and JWT issuance.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly roomService: RoomService,
  ) {}

  async register(rawUsername: string, rawPassword: string): Promise<RegisterResult> {
    const username = (rawUsername || '').trim();
    const password = rawPassword || '';

    if (username.length < 3 || username.length > 30 || !/^[a-zA-Z0-9_]+$/.test(username)) {
      throw new BadRequestException(
        'Username must be 3-30 characters using letters, numbers, or underscores',
      );
    }

    if (password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }

    const existing = await User.findOne({
      where: where(fn('LOWER', col('username')), username.toLowerCase()),
    });
    if (existing) {
      throw new ConflictException('Username is already taken');
    }

    const password_hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, password_hash });

    const token = this.signToken(user);
    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.created_at,
      },
    };
  }

  async login(rawUsername: string, rawPassword: string): Promise<LoginResult> {
    const username = (rawUsername || '').trim();
    const password = rawPassword || '';

    if (!username || !password) {
      throw new BadRequestException('Username and password are required');
    }

    const user = await User.findOne({
      where: where(fn('LOWER', col('username')), username.toLowerCase()),
    });
    if (!user) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const token = this.signToken(user);
    const activeRoom = this.roomService.findActiveRoomByUserId(user.id);

    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.created_at,
      },
      activeRoom,
    };
  }

  private signToken(user: User): string {
    return this.jwtService.sign({ sub: user.id, username: user.username });
  }
}
