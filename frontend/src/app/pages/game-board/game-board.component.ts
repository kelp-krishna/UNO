import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { Card, CardColor, CardValue, GameActionInfo } from '@app/models/uno.models';
import { AuthService } from '@app/services/auth.service';
import { SocketService } from '@app/services/socket.service';

interface ActionBanner {
  seq: number;
  text: string;
  tone: 'penalty' | 'skip' | 'reverse' | 'wild' | 'draw';
}

/**
 * Interactive multiplayer UNO game board managing card play, animations, UNO calls, and modals.
 */
@Component({
  selector: 'app-game-board',
  templateUrl: './game-board.component.html',
  styleUrl: './game-board.component.css',
})
export class GameBoardComponent implements OnInit, OnDestroy {
  readonly actionBanner = signal<ActionBanner | null>(null);
  readonly authService = inject(AuthService);
  readonly dealingCards = signal(false);
  readonly hitBadgeText = signal<string | null>(null);
  readonly hitTargetUserId = signal<string | null>(null);
  readonly joinError = signal<string | null>(null);
  readonly newlyArrivedIds = signal<Set<string>>(new Set());
  readonly pendingWildCardId = signal<string | null>(null);
  readonly showLeaveConfirm = signal(false);
  readonly socketService = inject(SocketService);
  readonly wildColors: readonly CardColor[] = ['RED', 'YELLOW', 'GREEN', 'BLUE'];

  roomCode = '';

  readonly gameState = this.socketService.gameState;

  readonly canDeclareUno = computed(() => {
    const gs = this.gameState();
    return Boolean(gs && gs.status === 'active' && gs.unoVulnerableUserIds.includes(gs.myUserId));
  });

  readonly isMyTurn = computed(() => {
    const gs = this.gameState();
    return Boolean(gs && gs.status === 'active' && gs.currentTurnUserId === gs.myUserId);
  });

  readonly canPassTurn = computed(() => {
    const gs = this.gameState();
    return Boolean(this.isMyTurn() && gs?.drawnPlayableCardId);
  });

  readonly currentTurnUsername = computed(() => {
    const gs = this.gameState();
    if (!gs || !gs.currentTurnUserId) return '';
    return gs.players.find((p) => p.userId === gs.currentTurnUserId)?.username ?? 'Player';
  });

  readonly discardAnimKey = computed(() => {
    const gs = this.gameState();
    if (!gs?.topDiscard) return 'none';
    const seq = gs.lastAction?.type === 'PLAY' ? gs.lastAction.seq : 0;
    return `${gs.topDiscard.id}_${seq}`;
  });

  readonly hasVotedRematch = computed(() => {
    const gs = this.gameState();
    if (!gs) return false;
    return gs.rematchVotes.includes(gs.myUserId);
  });

  readonly leaveWarningMessage = computed(() => {
    const gs = this.gameState();
    if (!gs || gs.status !== 'active') return '';
    const others = gs.players.filter((p) => p.userId !== gs.myUserId);
    if (others.length <= 1) {
      const oppName = others[0]?.username || 'your opponent';
      return `If you leave now, you will forfeit the match and ${oppName} will win immediately.`;
    }
    return `If you leave now, you will forfeit your hand and drop out of this ${gs.players.length}-player match. The remaining players will continue without you.`;
  });

  readonly opponents = computed(() => {
    const gs = this.gameState();
    if (!gs) return [];
    return gs.players.filter((p) => p.userId !== gs.myUserId);
  });

  readonly vulnerableOpponent = computed(() => {
    const gs = this.gameState();
    if (!gs || gs.status !== 'active') return null;
    const targetId = gs.unoVulnerableUserIds.find((id) => id !== gs.myUserId);
    if (!targetId) return null;
    return gs.players.find((p) => p.userId === targetId) ?? null;
  });

  private bannerTimerSub: Subscription | null = null;
  private dealTimerSub: Subscription | null = null;
  private hasSeenInitialHand = false;
  private lastActionSeq = 0;
  private newCardsTimerSub: Subscription | null = null;
  private prevHandIds = new Set<string>();
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  constructor() {
    effect(() => {
      const gs = this.gameState();
      if (!gs) return;

      if (gs.status === 'finished') {
        this.pendingWildCardId.set(null);
        this.showLeaveConfirm.set(false);
      }

      if (!gs.lastAction && !this.hasSeenInitialHand && gs.status === 'active') {
        this.triggerDealAnimation(gs.myHand.length);
      } else if (!gs.lastAction && this.lastActionSeq !== 0) {
        this.lastActionSeq = 0;
        this.hasSeenInitialHand = false;
        this.newlyArrivedIds.set(new Set());
        this.actionBanner.set(null);
        this.hitTargetUserId.set(null);
        this.hitBadgeText.set(null);
        this.triggerDealAnimation(gs.myHand.length);
      }

      this.detectNewCards(gs.myHand, gs.lastAction);

      if (gs.lastAction && gs.lastAction.seq !== this.lastActionSeq) {
        this.lastActionSeq = gs.lastAction.seq;
        this.triggerActionFeedback(gs.lastAction, gs.myUserId);
      }
    });

    effect(() => {
      const reason = this.socketService.closedReason();
      if (reason) {
        this.authService.clearActiveRoom();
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
      this.joinError.set(ack.message || 'Unable to join game');
      return;
    }

    if (ack.status === 'waiting') {
      await this.router.navigate(['/lobby', this.roomCode]);
    }
  }

  ngOnDestroy(): void {
    this.dealTimerSub?.unsubscribe();
    this.newCardsTimerSub?.unsubscribe();
    this.bannerTimerSub?.unsubscribe();
    this.socketService.setActiveRoom(null);
  }

  cancelLeaveRoom(): void {
    this.showLeaveConfirm.set(false);
  }

  cancelWildColor(): void {
    this.pendingWildCardId.set(null);
  }

  catchUno(targetUserId: string): void {
    this.socketService.catchUno(this.roomCode, targetUserId);
  }

  chooseWildColor(color: CardColor): void {
    const cardId = this.pendingWildCardId();
    if (!cardId) return;
    this.pendingWildCardId.set(null);
    this.socketService.playCard(this.roomCode, cardId, color);
  }

  confirmLeaveRoom(): void {
    this.showLeaveConfirm.set(false);
    this.socketService.leaveRoom(this.roomCode);
    this.authService.clearActiveRoom();
    void this.router.navigate(['/home']);
  }

  declareUno(): void {
    this.socketService.declareUno(this.roomCode);
  }

  drawCard(): void {
    if (!this.isMyTurn() || this.canPassTurn()) return;
    this.pendingWildCardId.set(null);
    this.socketService.drawCard(this.roomCode);
  }

  formatCardValue(value: CardValue): string {
    switch (value) {
      case 'SKIP':
        return 'SKIP';
      case 'REVERSE':
        return 'REV';
      case 'DRAW_TWO':
        return '+2';
      case 'WILD':
        return 'WILD';
      case 'WILD_DRAW_FOUR':
        return '+4';
      default:
        return value;
    }
  }

  goHome(): void {
    this.socketService.setActiveRoom(null);
    this.authService.clearActiveRoom();
    void this.router.navigate(['/home']);
  }

  isCardPlayable(card: Card): boolean {
    const gs = this.gameState();
    if (!gs || !this.isMyTurn() || !gs.topDiscard) return false;
    if (gs.drawnPlayableCardId) {
      return card.id === gs.drawnPlayableCardId;
    }
    return (
      card.color === 'WILD' || card.color === gs.activeColor || card.value === gs.topDiscard.value
    );
  }

  isNewCard(cardId: string): boolean {
    return this.newlyArrivedIds().has(cardId);
  }

  isOpponentVulnerable(userId: string): boolean {
    const gs = this.gameState();
    return Boolean(gs && gs.status === 'active' && gs.unoVulnerableUserIds.includes(userId));
  }

  leaveRoom(): void {
    const gs = this.gameState();
    if (gs?.status === 'active') {
      this.showLeaveConfirm.set(true);
      return;
    }
    this.confirmLeaveRoom();
  }

  logout(): void {
    void this.authService.logout();
  }

  onCardClick(card: Card): void {
    if (!this.isMyTurn() || !this.isCardPlayable(card)) return;

    if (card.color === 'WILD') {
      this.pendingWildCardId.set(card.id);
      return;
    }

    this.socketService.playCard(this.roomCode, card.id);
  }

  passTurn(): void {
    if (!this.canPassTurn()) return;
    this.pendingWildCardId.set(null);
    this.socketService.passTurn(this.roomCode);
  }

  voteRematch(): void {
    this.socketService.voteRematch(this.roomCode);
  }

  private detectNewCards(hand: Card[], lastAction: GameActionInfo | null): void {
    const currentIds = new Set(hand.map((c) => c.id));

    if (!this.hasSeenInitialHand || !lastAction) {
      this.prevHandIds = currentIds;
      this.hasSeenInitialHand = true;
      return;
    }

    const addedIds = hand.filter((c) => !this.prevHandIds.has(c.id)).map((c) => c.id);
    this.prevHandIds = currentIds;

    if (addedIds.length > 0) {
      this.newlyArrivedIds.set(new Set(addedIds));
      this.newCardsTimerSub?.unsubscribe();
      this.newCardsTimerSub = timer(3500).subscribe(() => {
        this.newlyArrivedIds.set(new Set());
      });
    }
  }

  private triggerActionFeedback(action: GameActionInfo, myUserId: string): void {
    const actorLabel = action.actorUserId === myUserId ? 'You' : action.actorUsername;
    const targetLabel =
      action.targetUserId === myUserId ? 'You' : action.targetUsername || 'Player';
    let banner: ActionBanner | null = null;
    let badge: string | null = null;

    if (action.type === 'PASS') {
      banner = { seq: action.seq, text: `${actorLabel} passed`, tone: 'draw' };
    } else if (action.type === 'CATCH_UNO') {
      banner = {
        seq: action.seq,
        text: `${actorLabel} caught ${targetLabel} without UNO! (+2)`,
        tone: 'penalty',
      };
      badge = '+2';
    } else if (action.type === 'DRAW' && action.drawCount) {
      banner = { seq: action.seq, text: `${actorLabel} drew a card`, tone: 'draw' };
    } else if (action.cardValue === 'WILD_DRAW_FOUR') {
      banner = {
        seq: action.seq,
        text: `+4 CARDS → ${targetLabel}! (Color: ${action.chosenColor})`,
        tone: 'penalty',
      };
      badge = '+4';
    } else if (action.cardValue === 'DRAW_TWO') {
      banner = { seq: action.seq, text: `+2 CARDS → ${targetLabel}!`, tone: 'penalty' };
      badge = '+2';
    } else if (action.cardValue === 'SKIP') {
      banner = { seq: action.seq, text: `${targetLabel} skipped!`, tone: 'skip' };
      badge = 'SKIP';
    } else if (action.cardValue === 'REVERSE') {
      banner = {
        seq: action.seq,
        text: action.targetUserId ? `Reversed! ${targetLabel} skipped` : 'Direction Reversed!',
        tone: 'reverse',
      };
    } else if (action.cardValue === 'WILD') {
      banner = {
        seq: action.seq,
        text: `Color changed to ${action.chosenColor}`,
        tone: 'wild',
      };
    }

    this.actionBanner.set(banner);
    this.hitTargetUserId.set(badge ? action.targetUserId : null);
    this.hitBadgeText.set(badge);

    this.bannerTimerSub?.unsubscribe();
    if (banner || badge) {
      this.bannerTimerSub = timer(2800).subscribe(() => {
        this.actionBanner.set(null);
        this.hitTargetUserId.set(null);
        this.hitBadgeText.set(null);
      });
    }
  }

  private triggerDealAnimation(cardCount: number): void {
    this.dealingCards.set(true);
    this.dealTimerSub?.unsubscribe();
    const duration = Math.max(800, cardCount * 110 + 450);
    this.dealTimerSub = timer(duration).subscribe(() => {
      this.dealingCards.set(false);
    });
  }
}
