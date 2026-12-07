import { Inject, Injectable, Logger } from '@nestjs/common';
import { Sequelize } from 'sequelize';
import { SEQUELIZE_TOKEN } from '../db/database.module';
import { GamePlayer } from '../db/models/game-player.model';
import { Game } from '../db/models/game.model';
import { UnoService } from '../uno/uno.service';
import { GameState } from '../uno/uno.types';

export interface RoomSeat {
  userId: string;
  username: string;
  socketId: string | null;
  ready: boolean;
  connected: boolean;
  disconnectTimer: NodeJS.Timeout | null;
  turnAutoPassTimer: NodeJS.Timeout | null;
}

export interface ForfeitedPlayer {
  userId: string;
  cardsRemaining: number;
}

export interface GameResultSummary {
  winnerUserId: string;
  winnerUsername: string;
  status: 'completed' | 'forfeit';
  durationSeconds: number;
}

export interface GameActionInfo {
  seq: number;
  type: 'PLAY' | 'DRAW' | 'PASS' | 'CATCH_UNO';
  actorUserId: string;
  actorUsername: string;
  targetUserId: string | null;
  targetUsername: string | null;
  cardValue?: string;
  chosenColor?: string;
  drawCount?: number;
}

export interface RoomSession {
  roomCode: string;
  hostUserId: string;
  status: 'waiting' | 'active' | 'finished';
  seats: Map<string, RoomSeat>;
  forfeitedPlayers: ForfeitedPlayer[];
  rematchVotes: Set<string>;
  startedAt: Date | null;
  isPersisted: boolean;
  lastEvent: string | null;
  lastAction: GameActionInfo | null;
  actionSeq: number;
  result: GameResultSummary | null;
}

@Injectable()
export class RoomService {
  private readonly logger = new Logger(RoomService.name);
  private readonly rooms = new Map<string, RoomSession>();

  constructor(
    private readonly unoService: UnoService,
    @Inject(SEQUELIZE_TOKEN) private readonly sequelize: Sequelize,
  ) {}

  createRoom(hostUserId: string, hostUsername: string): RoomSession {
    const roomCode = this.generateRoomCode();
    const seats = new Map<string, RoomSeat>();

    const hostSeat: RoomSeat = {
      userId: hostUserId,
      username: hostUsername,
      socketId: null,
      ready: true,
      connected: false,
      disconnectTimer: null,
      turnAutoPassTimer: null,
    };

    // Clean room if host never connects via socket after REST creation
    hostSeat.disconnectTimer = setTimeout(() => {
      const currentRoom = this.rooms.get(roomCode);
      if (currentRoom && currentRoom.status === 'waiting' && !hostSeat.connected) {
        this.deleteRoom(roomCode);
      }
    }, 15000);

    seats.set(hostUserId, hostSeat);

    const session: RoomSession = {
      roomCode,
      hostUserId,
      status: 'waiting',
      seats,
      forfeitedPlayers: [],
      rematchVotes: new Set<string>(),
      startedAt: null,
      isPersisted: false,
      lastEvent: null,
      lastAction: null,
      actionSeq: 0,
      result: null,
    };

    this.rooms.set(roomCode, session);
    return session;
  }

  getRoom(roomCode: string): RoomSession | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  findActiveRoomByUserId(
    userId: string,
  ): { roomCode: string; status: 'waiting' | 'active' } | null {
    for (const room of this.rooms.values()) {
      if ((room.status === 'waiting' || room.status === 'active') && room.seats.has(userId)) {
        return { roomCode: room.roomCode, status: room.status };
      }
    }
    return null;
  }

  findRoomByUserId(userId: string): RoomSession | null {
    for (const room of this.rooms.values()) {
      if (room.seats.has(userId)) {
        return room;
      }
    }
    return null;
  }

  clearSeatTimers(seat: RoomSeat): void {
    if (seat.disconnectTimer) {
      clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = null;
    }
    if (seat.turnAutoPassTimer) {
      clearTimeout(seat.turnAutoPassTimer);
      seat.turnAutoPassTimer = null;
    }
  }

  clearAllRoomTimers(room: RoomSession): void {
    for (const seat of room.seats.values()) {
      this.clearSeatTimers(seat);
    }
  }

  transferHostIfNeeded(room: RoomSession, leavingUserId: string): void {
    if (room.hostUserId !== leavingUserId || room.seats.size === 0) {
      return;
    }
    const nextHost = room.seats.values().next().value as RoomSeat;
    room.hostUserId = nextHost.userId;
    if (room.status === 'waiting') {
      nextHost.ready = true;
    }
  }

  deleteRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (room) {
      this.clearAllRoomTimers(room);
      this.rooms.delete(roomCode);
    }
    this.unoService.deleteGame(roomCode);
  }

  async persistMatch(
    room: RoomSession,
    game: GameState,
    status: 'completed' | 'forfeit' | 'cancelled',
  ): Promise<void> {
    if (room.isPersisted) {
      return;
    }
    if (status !== 'cancelled' && !game.winnerId) {
      return;
    }
    room.isPersisted = true;
    this.clearAllRoomTimers(room);

    const finishedAt = new Date();
    const startedAt = room.startedAt ?? finishedAt;
    const durationSeconds = Math.max(
      0,
      Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000),
    );

    room.status = 'finished';
    if (status === 'cancelled') {
      room.result = null;
    } else {
      const winnerUsername = room.seats.get(game.winnerId!)?.username ?? 'Winner';
      room.result = {
        winnerUserId: game.winnerId!,
        winnerUsername,
        status,
        durationSeconds,
      };
    }

    const seenUserIds = new Set<string>();
    const playerRows: Array<{
      game_id: string;
      user_id: string;
      result: 'won' | 'lost' | 'cancelled';
      cards_remaining: number;
    }> = [];

    try {
      await this.sequelize.transaction(async (transaction) => {
        const createdGame = await Game.create(
          {
            room_code: room.roomCode,
            winner_user_id: status === 'cancelled' ? null : game.winnerId!,
            status,
            started_at: startedAt,
            finished_at: finishedAt,
            duration_seconds: durationSeconds,
          },
          { transaction },
        );

        for (const player of game.players) {
          if (seenUserIds.has(player.id)) continue;
          seenUserIds.add(player.id);
          playerRows.push({
            game_id: createdGame.id,
            user_id: player.id,
            result:
              status === 'cancelled' ? 'cancelled' : player.id === game.winnerId ? 'won' : 'lost',
            cards_remaining: player.hand.length,
          });
        }

        for (const forfeited of room.forfeitedPlayers) {
          if (seenUserIds.has(forfeited.userId)) continue;
          seenUserIds.add(forfeited.userId);
          playerRows.push({
            game_id: createdGame.id,
            user_id: forfeited.userId,
            result: status === 'cancelled' ? 'cancelled' : 'lost',
            cards_remaining: forfeited.cardsRemaining,
          });
        }

        await GamePlayer.bulkCreate(playerRows, { transaction });
      });
    } catch (err: unknown) {
      this.logger.error('Failed to persist match', err instanceof Error ? err.stack : String(err));
    }
  }

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    do {
      code = '';
      for (let i = 0; i < 6; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }
}
