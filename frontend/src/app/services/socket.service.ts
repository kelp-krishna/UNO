import { Injectable, signal } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { CardColor, GameStateView, LobbyState } from '@app/models/uno.models';
import { environment } from '@env/environment';

export interface JoinRoomAck {
  ok: boolean;
  status?: 'waiting' | 'active' | 'finished';
  message?: string;
}

@Injectable({ providedIn: 'root' })
export class SocketService {
  readonly closedReason = signal<string | null>(null);
  readonly connected = signal(false);
  readonly gameState = signal<GameStateView | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly lobbyState = signal<LobbyState | null>(null);

  private activeRoomCode: string | null = null;
  private socket: Socket | null = null;

  connect(): void {
    if (this.socket?.connected) {
      return;
    }

    if (!this.socket) {
      this.socket = io(environment.apiUrl, {
        withCredentials: true,
        autoConnect: false,
        auth: (cb) => {
          cb({ token: sessionStorage.getItem('access_token') });
        },
      });

      this.socket.on('connect', () => {
        this.connected.set(true);
        if (this.activeRoomCode) {
          void this.joinRoom(this.activeRoomCode);
        }
      });

      this.socket.on('disconnect', () => {
        this.connected.set(false);
      });

      this.socket.on('lobby:state', (state: LobbyState) => {
        this.lobbyState.set(state);
      });

      this.socket.on('game:state', (state: GameStateView) => {
        this.gameState.set(state);
      });

      this.socket.on('room:closed', (payload: { roomCode: string; reason: string }) => {
        this.closedReason.set(payload.reason || 'Room closed');
        this.activeRoomCode = null;
        this.lobbyState.set(null);
        this.gameState.set(null);
      });

      this.socket.on('error', (err: { code?: string; message?: string }) => {
        this.lastError.set(err?.message || 'Unexpected socket error');
      });
    }

    this.socket.connect();
  }

  disconnect(): void {
    this.activeRoomCode = null;
    this.connected.set(false);
    this.lobbyState.set(null);
    this.gameState.set(null);
    this.lastError.set(null);
    this.closedReason.set(null);
    if (this.socket) {
      this.socket.disconnect();
      this.socket.removeAllListeners();
      this.socket = null;
    }
  }

  setActiveRoom(roomCode: string | null): void {
    this.activeRoomCode = roomCode ? roomCode.toUpperCase() : null;
  }

  clearError(): void {
    this.lastError.set(null);
  }

  joinRoom(roomCode: string): Promise<JoinRoomAck> {
    this.connect();
    const code = roomCode.trim().toUpperCase();
    this.closedReason.set(null);

    return new Promise((resolve) => {
      const sock = this.socket!;
      const emitJoin = () => {
        sock.emit('room:join', { roomCode: code }, (ack: JoinRoomAck) => {
          resolve(ack ?? { ok: false, message: 'No response from server' });
        });
      };

      if (sock.connected) {
        emitJoin();
      } else {
        sock.once('connect', emitJoin);
        sock.once('connect_error', () => {
          resolve({ ok: false, message: 'Socket connection failed' });
        });
      }
    });
  }

  leaveRoom(roomCode: string): void {
    const code = roomCode.trim().toUpperCase();
    this.activeRoomCode = null;
    this.lobbyState.set(null);
    this.gameState.set(null);
    this.socket?.emit('room:leave', { roomCode: code });
  }

  setReady(roomCode: string, ready: boolean): void {
    this.socket?.emit('player:ready', { roomCode: roomCode.toUpperCase(), ready });
  }

  startGame(roomCode: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:start', { roomCode: roomCode.toUpperCase() });
  }

  playCard(roomCode: string, cardId: string, chosenColor?: CardColor): void {
    this.lastError.set(null);
    this.socket?.emit('game:play-card', {
      roomCode: roomCode.toUpperCase(),
      cardId,
      chosenColor,
    });
  }

  drawCard(roomCode: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:draw-card', { roomCode: roomCode.toUpperCase() });
  }

  passTurn(roomCode: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:pass-turn', { roomCode: roomCode.toUpperCase() });
  }

  declareUno(roomCode: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:declare-uno', { roomCode: roomCode.toUpperCase() });
  }

  catchUno(roomCode: string, targetUserId: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:catch-uno', {
      roomCode: roomCode.toUpperCase(),
      targetUserId,
    });
  }

  voteRematch(roomCode: string): void {
    this.lastError.set(null);
    this.socket?.emit('game:rematch', { roomCode: roomCode.toUpperCase() });
  }
}
