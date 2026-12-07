import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { AuthService } from '@app/services/auth.service';
import { SocketService } from '@app/services/socket.service';

/**
 * Displays waiting-room players, ready statuses, and host controls before match start.
 */
@Component({
  selector: 'app-room-lobby',
  templateUrl: './room-lobby.component.html',
  styleUrl: './room-lobby.component.css',
})
export class RoomLobbyComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  readonly copied = signal(false);
  readonly joinError = signal<string | null>(null);
  readonly socketService = inject(SocketService);

  readonly lobby = this.socketService.lobbyState;
  readonly myUserId = computed(() => this.authService.currentUser()?.id ?? '');

  readonly canStart = computed(() => {
    const state = this.lobby();
    if (!state || state.players.length < 2 || state.players.length > 10) return false;
    return state.players.every((p) => p.isHost || p.ready);
  });

  readonly isHost = computed(() => {
    const state = this.lobby();
    return Boolean(state && state.hostUserId === this.myUserId());
  });

  readonly myReady = computed(() => {
    const state = this.lobby();
    const me = state?.players.find((p) => p.userId === this.myUserId());
    return Boolean(me?.ready);
  });

  private copyTimerSub: Subscription | null = null;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private roomCode = '';

  constructor() {
    effect(() => {
      const gs = this.socketService.gameState();
      if (gs && gs.roomCode === this.roomCode && gs.status === 'active') {
        void this.router.navigate(['/game', this.roomCode]);
      }
    });

    effect(() => {
      const reason = this.socketService.closedReason();
      if (reason) {
        void this.router.navigate(['/home']);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    this.roomCode = (this.route.snapshot.paramMap.get('roomCode') || '').toUpperCase();
    if (!this.roomCode) {
      await this.router.navigate(['/home']);
      return;
    }

    this.socketService.setActiveRoom(this.roomCode);
    const ack = await this.socketService.joinRoom(this.roomCode);
    if (!ack.ok) {
      this.socketService.setActiveRoom(null);
      this.joinError.set(ack.message || 'Unable to join room');
      return;
    }

    if (ack.status === 'active' || ack.status === 'finished') {
      await this.router.navigate(['/game', this.roomCode]);
    }
  }

  ngOnDestroy(): void {
    this.copyTimerSub?.unsubscribe();
    // Only clear activeRoom if we are not transitioning directly to /game/:roomCode
    if (!this.router.url.startsWith(`/game/${this.roomCode}`)) {
      this.socketService.setActiveRoom(null);
    }
  }

  copyCode(code: string): void {
    void navigator.clipboard?.writeText(code);
    this.copied.set(true);
    this.copyTimerSub?.unsubscribe();
    this.copyTimerSub = timer(1500).subscribe(() => {
      this.copied.set(false);
    });
  }

  goHome(): void {
    this.socketService.setActiveRoom(null);
    void this.router.navigate(['/home']);
  }

  leaveRoom(): void {
    this.socketService.leaveRoom(this.roomCode);
    this.authService.clearActiveRoom();
    void this.router.navigate(['/home']);
  }

  startGame(): void {
    this.socketService.startGame(this.roomCode);
  }

  toggleReady(): void {
    this.socketService.setReady(this.roomCode, !this.myReady());
  }
}
