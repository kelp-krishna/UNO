import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Op } from 'sequelize';
import { GamePlayer } from '../db/models/game-player.model';
import { Game } from '../db/models/game.model';
import { User } from '../db/models/user.model';
import { RoomService } from '../rooms/room.service';

export interface UserMeResponse {
  user: {
    id: string;
    username: string;
    createdAt: Date;
  };
  activeRoom: { roomCode: string; status: 'waiting' | 'active' } | null;
}

export interface GameHistoryPlayerDto {
  userId: string;
  username: string;
  result: 'won' | 'lost' | 'cancelled';
  cardsRemaining: number;
}

export interface GameHistoryItemDto {
  gameId: string;
  roomCode: string;
  status: 'completed' | 'forfeit' | 'cancelled';
  durationSeconds: number;
  finishedAt: Date;
  winnerUsername: string | null;
  myResult: 'won' | 'lost' | 'cancelled';
  myCardsRemaining: number;
  players: GameHistoryPlayerDto[];
}

export interface PaginatedHistoryResponse {
  items: GameHistoryItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface UserStatsResponse {
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  winPercentage: number;
}

interface GamePlayerWithGame extends GamePlayer {
  game: Game & { winner?: User | null };
}

interface GamePlayerWithUser extends GamePlayer {
  user?: User | null;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * Queries persisted player profile, paginated match history, and aggregate statistics.
 */
@Injectable()
export class UsersService {
  constructor(private readonly roomService: RoomService) {}

  async getMe(userId: string): Promise<UserMeResponse> {
    const user = await User.findByPk(userId, {
      attributes: ['id', 'username', 'created_at'],
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const activeRoom = this.roomService.findActiveRoomByUserId(user.id);
    return {
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.created_at,
      },
      activeRoom,
    };
  }

  async getHistory(
    userId: string,
    rawPage: number = 1,
    rawLimit: number = DEFAULT_PAGE_SIZE,
  ): Promise<PaginatedHistoryResponse> {
    const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), MAX_PAGE_SIZE)
        : DEFAULT_PAGE_SIZE;
    const offset = (page - 1) * limit;

    const { rows, count } = await GamePlayer.findAndCountAll({
      where: { user_id: userId },
      include: [
        {
          model: Game,
          as: 'game',
          required: true,
          attributes: [
            'id',
            'room_code',
            'status',
            'duration_seconds',
            'finished_at',
            'winner_user_id',
          ],
          include: [
            {
              model: User,
              as: 'winner',
              attributes: ['id', 'username'],
            },
          ],
        },
      ],
      order: [[{ model: Game, as: 'game' }, 'finished_at', 'DESC']],
      limit,
      offset,
    });

    const myEntries = rows as GamePlayerWithGame[];
    if (myEntries.length === 0) {
      return { items: [], total: count, page, limit };
    }

    const gameIds = myEntries.map((entry) => entry.game.id);
    const allParticipants = (await GamePlayer.findAll({
      where: { game_id: { [Op.in]: gameIds } },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'username'],
        },
      ],
    })) as GamePlayerWithUser[];

    const participantsByGame = new Map<string, GameHistoryPlayerDto[]>();
    for (const row of allParticipants) {
      const list = participantsByGame.get(row.game_id) ?? [];
      list.push({
        userId: row.user_id,
        username: row.user?.username ?? 'Player',
        result: row.result,
        cardsRemaining: row.cards_remaining,
      });
      participantsByGame.set(row.game_id, list);
    }

    const items: GameHistoryItemDto[] = myEntries.map((entry) => ({
      gameId: entry.game.id,
      roomCode: entry.game.room_code,
      status: entry.game.status,
      durationSeconds: entry.game.duration_seconds,
      finishedAt: entry.game.finished_at,
      winnerUsername: entry.game.winner?.username ?? null,
      myResult: entry.result,
      myCardsRemaining: entry.cards_remaining,
      players: participantsByGame.get(entry.game.id) ?? [],
    }));

    return { items, total: count, page, limit };
  }

  async getStats(userId: string): Promise<UserStatsResponse> {
    const rows = await GamePlayer.findAll({
      where: { user_id: userId },
      attributes: ['result'],
      include: [
        {
          model: Game,
          as: 'game',
          required: true,
          where: { status: { [Op.in]: ['completed', 'forfeit'] } },
          attributes: [],
        },
      ],
    });

    const gamesPlayed = rows.length;
    const gamesWon = rows.filter((row) => row.result === 'won').length;
    const gamesLost = gamesPlayed - gamesWon;
    const winPercentage = gamesPlayed > 0 ? Math.round((gamesWon / gamesPlayed) * 100) : 0;

    return {
      gamesPlayed,
      gamesWon,
      gamesLost,
      winPercentage,
    };
  }
}
