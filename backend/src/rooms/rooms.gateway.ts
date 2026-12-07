import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { extractErrorMessage } from '../common/error.util';
import { UnoService } from '../uno/uno.service';
import { CardColor, CardValue } from '../uno/uno.types';
import { RoomSeat, RoomService, RoomSession } from './room.service';

interface SocketUser {
  id: string;
  username: string;
}

function parseCookie(cookieHeader: string, name: string): string | null {
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN,
    credentials: true,
  },
})
export class RoomsGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly roomService: RoomService,
    private readonly unoService: UnoService,
    private readonly jwtService: JwtService,
  ) {}

  afterInit(server: Server): void {
    // Authenticate every Socket.IO handshake using token from auth payload or cookie
    server.use((socket, next) => {
      try {
        const authToken = socket.handshake.auth?.token as string | undefined;
        const cookieHeader = socket.handshake.headers.cookie || '';
        const token = authToken || parseCookie(cookieHeader, 'access_token');
        if (!token) {
          return next(new Error('Unauthorized'));
        }
        const payload = this.jwtService.verify<{ sub: string; username: string }>(token);
        socket.data.user = { id: payload.sub, username: payload.username } as SocketUser;
        next();
      } catch {
        next(new Error('Unauthorized'));
      }
    });
  }

  handleDisconnect(client: Socket): void {
    const user = client.data?.user as SocketUser | undefined;
    if (!user) return;

    const room = this.roomService.findRoomByUserId(user.id);
    if (!room) return;

    const seat = room.seats.get(user.id);
    if (!seat) return;

    // Stale Socket Guard: ignore late disconnect from an older tab after fast refresh
    if (seat.socketId !== client.id) return;

    if (room.status === 'finished') {
      // Remove disconnected post-game players immediately so rematch is never blocked
      this.roomService.clearSeatTimers(seat);
      room.seats.delete(user.id);
      room.rematchVotes.delete(user.id);
      this.roomService.transferHostIfNeeded(room, user.id);

      if (room.seats.size < 2 || !this.hasConnectedPlayer(room)) {
        this.server.to(room.roomCode).emit('room:closed', {
          roomCode: room.roomCode,
          reason: 'All other players left the room.',
        });
        this.roomService.deleteRoom(room.roomCode);
      } else {
        this.emitGameStateToRoom(room);
      }
      return;
    }

    seat.connected = false;
    seat.socketId = null;

    if (room.status === 'waiting') {
      this.emitLobbyState(room);
      // 5 timer absorbs page refreshes without destroying the room
      seat.disconnectTimer = setTimeout(() => {
        seat.disconnectTimer = null;
        if (room.status !== 'waiting' || seat.connected) return;

        room.seats.delete(user.id);
        this.roomService.transferHostIfNeeded(room, user.id);
        if (room.seats.size === 0) {
          this.roomService.deleteRoom(room.roomCode);
        } else {
          this.emitLobbyState(room);
        }
      }, 5000);
      return;
    }

    if (room.status === 'active') {
      this.emitGameStateToRoom(room);
      this.scheduleTurnAutoPassIfDisconnected(room);
      seat.disconnectTimer = setTimeout(() => {
        void this.handleActiveDisconnectTimeout(room, seat);
      }, 45000);
    }
  }

  @SubscribeMessage('room:join')
  handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): { ok: boolean; status?: RoomSession['status']; message?: string } {
    const user = client.data.user as SocketUser;
    const roomCode = payload?.roomCode?.trim().toUpperCase();
    if (!roomCode) {
      return { ok: false, message: 'Room code is required' };
    }

    const room = this.roomService.getRoom(roomCode);
    if (!room) {
      return { ok: false, message: 'Room not found' };
    }

    const existingSeat = room.seats.get(user.id);
    if (existingSeat) {
      this.roomService.clearSeatTimers(existingSeat);
      existingSeat.socketId = client.id;
      existingSeat.connected = true;
      void client.join(room.roomCode);

      if (room.status === 'waiting') {
        this.emitLobbyState(room);
      } else {
        this.emitGameStateToRoom(room);
      }
      return { ok: true, status: room.status };
    }

    const activeOther = this.roomService.findActiveRoomByUserId(user.id);
    if (activeOther && activeOther.roomCode !== room.roomCode) {
      return { ok: false, message: `You are already in room ${activeOther.roomCode}` };
    }

    if (room.status !== 'waiting') {
      return { ok: false, message: 'Game has already started' };
    }

    if (room.seats.size >= 10) {
      return { ok: false, message: 'Room is full (max 10 players)' };
    }

    const newSeat: RoomSeat = {
      userId: user.id,
      username: user.username,
      socketId: client.id,
      ready: false,
      connected: true,
      disconnectTimer: null,
      turnAutoPassTimer: null,
    };

    room.seats.set(user.id, newSeat);
    void client.join(room.roomCode);
    this.emitLobbyState(room);
    return { ok: true, status: room.status };
  }

  @SubscribeMessage('room:leave')
  async handleLeaveRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): Promise<void> {
    const user = client.data.user as SocketUser;
    const roomCode = payload?.roomCode?.trim().toUpperCase();
    if (!roomCode) return;

    const room = this.roomService.getRoom(roomCode);
    if (!room) return;

    const seat = room.seats.get(user.id);
    if (!seat) return;

    this.roomService.clearSeatTimers(seat);
    await client.leave(room.roomCode);
    room.seats.delete(user.id);
    room.rematchVotes.delete(user.id);
    this.roomService.transferHostIfNeeded(room, user.id);

    if (room.status === 'waiting') {
      if (room.seats.size === 0) {
        this.roomService.deleteRoom(room.roomCode);
      } else {
        this.emitLobbyState(room);
      }
      return;
    }

    if (room.status === 'active') {
      try {
        const { game, cardsRemaining } = this.unoService.removePlayer(room.roomCode, user.id);
        room.forfeitedPlayers.push({ userId: user.id, cardsRemaining });
        room.lastEvent = `${user.username} left the game.`;

        if (!this.hasConnectedPlayer(room)) {
          await this.roomService.persistMatch(room, game, 'cancelled');
          this.roomService.deleteRoom(room.roomCode);
          return;
        }

        if (game.winnerId) {
          await this.roomService.persistMatch(room, game, 'forfeit');
        } else {
          this.scheduleTurnAutoPassIfDisconnected(room);
        }
        this.emitGameStateToRoom(room);
      } catch {
        if (room.seats.size === 0) {
          this.roomService.deleteRoom(room.roomCode);
        }
      }
      return;
    }

    if (room.status === 'finished') {
      if (room.seats.size < 2 || !this.hasConnectedPlayer(room)) {
        this.server.to(room.roomCode).emit('room:closed', {
          roomCode: room.roomCode,
          reason: 'All other players left the room.',
        });
        this.roomService.deleteRoom(room.roomCode);
      } else {
        this.emitGameStateToRoom(room);
      }
    }
  }

  @SubscribeMessage('player:ready')
  handlePlayerReady(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string; ready: boolean },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'waiting') return;

    const seat = room.seats.get(user.id);
    if (!seat) return;

    seat.ready = room.hostUserId === user.id ? true : Boolean(payload.ready);
    this.emitLobbyState(room);
  }

  @SubscribeMessage('game:start')
  handleStartGame(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room) {
      client.emit('error', { code: 'ROOM_ERROR', message: 'Room not found' });
      return;
    }

    if (room.hostUserId !== user.id) {
      client.emit('error', { code: 'ROOM_ERROR', message: 'Only the host can start the game' });
      return;
    }

    if (room.status !== 'waiting') {
      client.emit('error', { code: 'ROOM_ERROR', message: 'Game already started' });
      return;
    }

    if (room.seats.size < 2 || room.seats.size > 10) {
      client.emit('error', { code: 'ROOM_ERROR', message: 'Need 2 to 10 players to start' });
      return;
    }

    for (const seat of room.seats.values()) {
      if (seat.userId !== room.hostUserId && !seat.ready) {
        client.emit('error', { code: 'ROOM_ERROR', message: 'All players must be ready' });
        return;
      }
    }

    try {
      this.roomService.clearAllRoomTimers(room);
      const playerIds = Array.from(room.seats.keys());
      this.unoService.createGame(room.roomCode, playerIds);
      room.status = 'active';
      room.startedAt = new Date();
      room.isPersisted = false;
      room.forfeitedPlayers = [];
      room.rematchVotes.clear();
      room.result = null;
      room.actionSeq = 0;
      room.lastAction = null;
      room.lastEvent = 'Game started.';
      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'GAME_ERROR',
        message: extractErrorMessage(err, 'Failed to start game'),
      });
    }
  }

  @SubscribeMessage('game:play-card')
  async handlePlayCard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string; cardId: string; chosenColor?: CardColor },
  ): Promise<void> {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'active') {
      client.emit('error', { code: 'GAME_ERROR', message: 'Active game not found' });
      return;
    }

    try {
      const { game, playedCard, affectedPlayerId } = this.unoService.playCard(
        room.roomCode,
        user.id,
        payload.cardId,
        payload.chosenColor,
      );

      const seat = room.seats.get(user.id);
      if (seat?.turnAutoPassTimer) {
        clearTimeout(seat.turnAutoPassTimer);
        seat.turnAutoPassTimer = null;
      }

      const targetUsername = affectedPlayerId
        ? (room.seats.get(affectedPlayerId)?.username ?? 'Player')
        : null;
      const colorLabel =
        playedCard.color === CardColor.WILD ? payload.chosenColor || 'WILD' : playedCard.color;
      const drawCount =
        playedCard.value === CardValue.WILD_DRAW_FOUR
          ? 4
          : playedCard.value === CardValue.DRAW_TWO
            ? 2
            : undefined;

      room.actionSeq += 1;
      room.lastAction = {
        seq: room.actionSeq,
        type: 'PLAY',
        actorUserId: user.id,
        actorUsername: user.username,
        targetUserId: affectedPlayerId,
        targetUsername,
        cardValue: playedCard.value,
        chosenColor: colorLabel,
        drawCount,
      };

      if (playedCard.value === CardValue.WILD_DRAW_FOUR && targetUsername) {
        room.lastEvent = `${user.username} hit ${targetUsername} with +4 (${colorLabel})!`;
      } else if (playedCard.value === CardValue.DRAW_TWO && targetUsername) {
        room.lastEvent = `${user.username} hit ${targetUsername} with +2!`;
      } else if (playedCard.value === CardValue.SKIP && targetUsername) {
        room.lastEvent = `${user.username} skipped ${targetUsername}!`;
      } else if (playedCard.value === CardValue.REVERSE) {
        room.lastEvent = targetUsername
          ? `${user.username} reversed & skipped ${targetUsername}!`
          : `${user.username} reversed direction!`;
      } else if (playedCard.color === CardColor.WILD) {
        room.lastEvent = `${user.username} played WILD → ${colorLabel}!`;
      } else {
        room.lastEvent = `${user.username} played ${colorLabel} ${playedCard.value}.`;
      }

      if (game.winnerId) {
        await this.roomService.persistMatch(room, game, 'completed');
      } else {
        this.scheduleTurnAutoPassIfDisconnected(room);
      }

      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'INVALID_MOVE',
        message: extractErrorMessage(err, 'Cannot play card'),
      });
    }
  }

  @SubscribeMessage('game:draw-card')
  handleDrawCard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'active') {
      client.emit('error', { code: 'GAME_ERROR', message: 'Active game not found' });
      return;
    }

    try {
      const { drawnCard, canPlayDrawn } = this.unoService.drawCard(room.roomCode, user.id);
      const seat = room.seats.get(user.id);
      if (seat?.turnAutoPassTimer) {
        clearTimeout(seat.turnAutoPassTimer);
        seat.turnAutoPassTimer = null;
      }

      room.actionSeq += 1;
      room.lastAction = {
        seq: room.actionSeq,
        type: 'DRAW',
        actorUserId: user.id,
        actorUsername: user.username,
        targetUserId: user.id,
        targetUsername: user.username,
        drawCount: drawnCard ? 1 : 0,
      };
      room.lastEvent = canPlayDrawn
        ? `${user.username} drew a card (may play or pass).`
        : `${user.username} drew a card.`;
      this.scheduleTurnAutoPassIfDisconnected(room);
      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'INVALID_MOVE',
        message: extractErrorMessage(err, 'Cannot draw card'),
      });
    }
  }

  @SubscribeMessage('game:pass-turn')
  handlePassTurn(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'active') {
      client.emit('error', { code: 'GAME_ERROR', message: 'Active game not found' });
      return;
    }

    try {
      this.unoService.passTurn(room.roomCode, user.id);
      const seat = room.seats.get(user.id);
      if (seat?.turnAutoPassTimer) {
        clearTimeout(seat.turnAutoPassTimer);
        seat.turnAutoPassTimer = null;
      }

      room.actionSeq += 1;
      room.lastAction = {
        seq: room.actionSeq,
        type: 'PASS',
        actorUserId: user.id,
        actorUsername: user.username,
        targetUserId: null,
        targetUsername: null,
      };
      room.lastEvent = `${user.username} passed their turn.`;
      this.scheduleTurnAutoPassIfDisconnected(room);
      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'INVALID_MOVE',
        message: extractErrorMessage(err, 'Cannot pass turn'),
      });
    }
  }

  @SubscribeMessage('game:declare-uno')
  handleDeclareUno(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'active') {
      client.emit('error', { code: 'GAME_ERROR', message: 'Active game not found' });
      return;
    }

    try {
      this.unoService.declareUno(room.roomCode, user.id);
      room.lastEvent = `${user.username} called UNO!`;
      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'UNO_ERROR',
        message: extractErrorMessage(err, 'Cannot call UNO'),
      });
    }
  }

  @SubscribeMessage('game:catch-uno')
  handleCatchUno(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string; targetUserId: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'active') {
      client.emit('error', { code: 'GAME_ERROR', message: 'Active game not found' });
      return;
    }

    try {
      this.unoService.catchUno(room.roomCode, user.id, payload.targetUserId);
      const targetName = room.seats.get(payload.targetUserId)?.username || 'Player';
      room.actionSeq += 1;
      room.lastAction = {
        seq: room.actionSeq,
        type: 'CATCH_UNO',
        actorUserId: user.id,
        actorUsername: user.username,
        targetUserId: payload.targetUserId,
        targetUsername: targetName,
        drawCount: 2,
      };
      room.lastEvent = `${user.username} caught ${targetName} without calling UNO! (+2 cards)`;
      this.emitGameStateToRoom(room);
    } catch (err: unknown) {
      client.emit('error', {
        code: 'UNO_ERROR',
        message: extractErrorMessage(err, 'Cannot catch UNO'),
      });
    }
  }

  @SubscribeMessage('game:rematch')
  handleRematch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomCode: string },
  ): void {
    const user = client.data.user as SocketUser;
    const room = this.roomService.getRoom(payload?.roomCode || '');
    if (!room || room.status !== 'finished') {
      client.emit('error', { code: 'ROOM_ERROR', message: 'Match is not finished' });
      return;
    }

    if (!room.seats.has(user.id)) return;

    room.rematchVotes.add(user.id);
    const remainingIds = Array.from(room.seats.keys());

    if (remainingIds.length >= 2 && remainingIds.every((id) => room.rematchVotes.has(id))) {
      this.roomService.clearAllRoomTimers(room);
      room.isPersisted = false;
      room.forfeitedPlayers = [];
      room.rematchVotes.clear();
      room.result = null;
      room.actionSeq = 0;
      room.lastAction = null;
      room.startedAt = new Date();
      room.status = 'active';
      room.lastEvent = 'Rematch started.';
      this.unoService.createGame(room.roomCode, remainingIds);
    }

    this.emitGameStateToRoom(room);
  }

  private async handleActiveDisconnectTimeout(room: RoomSession, seat: RoomSeat): Promise<void> {
    seat.disconnectTimer = null;
    if (room.status !== 'active' || seat.connected) return;

    // Save as cancelled in history if all players disconnected, then clean up room
    if (!this.hasConnectedPlayer(room)) {
      const game = this.unoService.getGame(room.roomCode);
      if (game) {
        await this.roomService.persistMatch(room, game, 'cancelled');
      }
      this.roomService.deleteRoom(room.roomCode);
      return;
    }

    this.roomService.clearSeatTimers(seat);
    room.seats.delete(seat.userId);
    this.roomService.transferHostIfNeeded(room, seat.userId);

    try {
      const { game, cardsRemaining } = this.unoService.removePlayer(room.roomCode, seat.userId);
      room.forfeitedPlayers.push({ userId: seat.userId, cardsRemaining });
      room.lastEvent = `${seat.username} disconnected and forfeited.`;

      if (room.seats.size < 2 || game.winnerId) {
        await this.roomService.persistMatch(room, game, 'forfeit');
      } else {
        this.scheduleTurnAutoPassIfDisconnected(room);
      }
      this.emitGameStateToRoom(room);
    } catch {
      if (room.seats.size === 0) {
        this.roomService.deleteRoom(room.roomCode);
      }
    }
  }

  private hasConnectedPlayer(room: RoomSession): boolean {
    for (const seat of room.seats.values()) {
      if (seat.connected) {
        return true;
      }
    }
    return false;
  }

  private scheduleTurnAutoPassIfDisconnected(room: RoomSession): void {
    if (room.status !== 'active') return;
    const game = this.unoService.getGame(room.roomCode);
    if (!game || game.winnerId) return;

    const currentPlayer = game.players[game.currentPlayerIndex];
    if (!currentPlayer) return;

    const seat = room.seats.get(currentPlayer.id);
    if (!seat || seat.connected || seat.turnAutoPassTimer) return;

    // Auto-draw after 15s on a disconnected player's turn so others are not blocked
    seat.turnAutoPassTimer = setTimeout(() => {
      seat.turnAutoPassTimer = null;
      if (room.status !== 'active' || seat.connected) return;
      const latest = this.unoService.getGame(room.roomCode);
      if (!latest || latest.winnerId) return;
      if (latest.players[latest.currentPlayerIndex]?.id !== seat.userId) return;

      if (latest.drawnPlayableCardId) {
        this.unoService.passTurn(room.roomCode, seat.userId);
      } else {
        const { drawnCard, canPlayDrawn } = this.unoService.drawCard(room.roomCode, seat.userId);
        if (canPlayDrawn) {
          this.unoService.passTurn(room.roomCode, seat.userId);
        }
        room.actionSeq += 1;
        room.lastAction = {
          seq: room.actionSeq,
          type: 'DRAW',
          actorUserId: seat.userId,
          actorUsername: seat.username,
          targetUserId: seat.userId,
          targetUsername: seat.username,
          drawCount: drawnCard ? 1 : 0,
        };
      }
      room.lastEvent = `${seat.username} timed out and drew a card.`;
      this.scheduleTurnAutoPassIfDisconnected(room);
      this.emitGameStateToRoom(room);
    }, 15000);
  }

  private emitLobbyState(room: RoomSession): void {
    const players = Array.from(room.seats.values()).map((seat) => ({
      userId: seat.userId,
      username: seat.username,
      ready: seat.ready,
      connected: seat.connected,
      isHost: seat.userId === room.hostUserId,
    }));

    this.server.to(room.roomCode).emit('lobby:state', {
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      status: room.status,
      players,
    });
  }

  private emitGameStateToRoom(room: RoomSession): void {
    const game = this.unoService.getGame(room.roomCode);
    if (!game) return;

    const playersSummary = game.players.map((player) => {
      const seat = room.seats.get(player.id);
      return {
        userId: player.id,
        username: seat?.username ?? 'Player',
        cardCount: player.hand.length,
        connected: seat?.connected ?? false,
        isHost: room.hostUserId === player.id,
      };
    });

    const topDiscard = game.discardPile[game.discardPile.length - 1] ?? null;
    const currentTurnUserId = game.players[game.currentPlayerIndex]?.id ?? null;
    const rematchVotes = Array.from(room.rematchVotes);

    // Emit individualized state per socket so each player only receives their own hand
    for (const seat of room.seats.values()) {
      if (!seat.connected || !seat.socketId) continue;

      const gamePlayer = game.players.find((p) => p.id === seat.userId);
      this.server.to(seat.socketId).emit('game:state', {
        roomCode: room.roomCode,
        hostUserId: room.hostUserId,
        status: room.status,
        myUserId: seat.userId,
        myHand: gamePlayer ? gamePlayer.hand : [],
        players: playersSummary,
        topDiscard,
        activeColor: game.activeColor,
        direction: game.direction,
        currentTurnUserId,
        drawPileCount: game.drawPile.length,
        drawnPlayableCardId: seat.userId === currentTurnUserId ? game.drawnPlayableCardId : null,
        unoVulnerableUserIds: game.unoVulnerablePlayerIds,
        lastEvent: room.lastEvent,
        lastAction: room.lastAction,
        result: room.result,
        rematchVotes,
      });
    }
  }
}
