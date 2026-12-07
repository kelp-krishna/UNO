import { Injectable } from '@nestjs/common';
import { Card, CardColor, CardValue, GameState, Player } from './uno.types';

@Injectable()
export class UnoService {
  private games = new Map<string, GameState>();

  createGame(roomCode: string, playerIds: string[]): GameState {
    if (playerIds.length < 2 || playerIds.length > 10) {
      throw new Error('UNO requires 2 to 10 players');
    }

    const deck = this.shuffle(this.buildDeck());
    const players: Player[] = playerIds.map((id) => ({
      id,
      hand: deck.splice(0, 7),
    }));

    // Pick a non-Wild starting card for the initial discard pile
    const firstNonWildIndex = deck.findIndex((c) => c.color !== CardColor.WILD);
    const startCard = deck.splice(firstNonWildIndex >= 0 ? firstNonWildIndex : 0, 1)[0];

    const game: GameState = {
      roomCode,
      players,
      drawPile: deck,
      discardPile: [startCard],
      currentPlayerIndex: 0,
      direction: 1,
      activeColor: startCard.color,
      drawnPlayableCardId: null,
      unoVulnerablePlayerIds: [],
      winnerId: null,
    };

    this.games.set(roomCode, game);
    return game;
  }

  getGame(roomCode: string): GameState | undefined {
    return this.games.get(roomCode);
  }

  deleteGame(roomCode: string): void {
    this.games.delete(roomCode);
  }

  playCard(
    roomCode: string,
    playerId: string,
    cardId: string,
    chosenColor?: CardColor,
  ): { game: GameState; playedCard: Card; affectedPlayerId: string | null } {
    const game = this.requireActiveGame(roomCode);
    const currentPlayer = game.players[game.currentPlayerIndex];

    if (currentPlayer.id !== playerId) {
      throw new Error('Not your turn');
    }

    if (game.drawnPlayableCardId && game.drawnPlayableCardId !== cardId) {
      throw new Error('You can only play the drawn card or pass');
    }

    const cardIndex = currentPlayer.hand.findIndex((c) => c.id === cardId);
    if (cardIndex === -1) {
      throw new Error('Card not in hand');
    }

    const card = currentPlayer.hand[cardIndex];
    const topDiscard = game.discardPile[game.discardPile.length - 1];

    if (!this.isPlayable(card, topDiscard, game.activeColor)) {
      throw new Error('Card cannot be played on current discard');
    }

    if (card.color === CardColor.WILD) {
      const validColors = [CardColor.RED, CardColor.YELLOW, CardColor.GREEN, CardColor.BLUE];
      if (!chosenColor || !validColors.includes(chosenColor)) {
        throw new Error('Must choose a valid color for a Wild card');
      }
    }

    currentPlayer.hand.splice(cardIndex, 1);
    game.discardPile.push(card);
    game.activeColor = card.color === CardColor.WILD ? chosenColor! : card.color;
    game.drawnPlayableCardId = null;
    game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== playerId);

    if (currentPlayer.hand.length === 0) {
      let affectedPlayerId: string | null = null;
      if (card.value === CardValue.DRAW_TWO) {
        affectedPlayerId = this.giveCardsToNextPlayer(game, 2);
      } else if (card.value === CardValue.WILD_DRAW_FOUR) {
        affectedPlayerId = this.giveCardsToNextPlayer(game, 4);
      }
      game.winnerId = playerId;
      return { game, playedCard: card, affectedPlayerId };
    }

    if (currentPlayer.hand.length === 1) {
      game.unoVulnerablePlayerIds.push(playerId);
    }

    let affectedPlayerId: string | null = null;
    const nextPlayerId = this.getNextPlayerId(game);

    if (card.value === CardValue.REVERSE) {
      game.direction = (game.direction * -1) as 1 | -1;
      if (game.players.length === 2) {
        affectedPlayerId = nextPlayerId;
        this.advanceTurn(game, 2);
      } else {
        this.advanceTurn(game, 1);
      }
    } else if (card.value === CardValue.SKIP) {
      affectedPlayerId = nextPlayerId;
      this.advanceTurn(game, 2);
    } else if (card.value === CardValue.DRAW_TWO) {
      affectedPlayerId = this.giveCardsToNextPlayer(game, 2);
      this.advanceTurn(game, 2);
    } else if (card.value === CardValue.WILD_DRAW_FOUR) {
      affectedPlayerId = this.giveCardsToNextPlayer(game, 4);
      this.advanceTurn(game, 2);
    } else {
      this.advanceTurn(game, 1);
    }

    return { game, playedCard: card, affectedPlayerId };
  }

  drawCard(
    roomCode: string,
    playerId: string,
  ): { game: GameState; drawnCard: Card | null; canPlayDrawn: boolean } {
    const game = this.requireActiveGame(roomCode);
    const currentPlayer = game.players[game.currentPlayerIndex];

    if (currentPlayer.id !== playerId) {
      throw new Error('Not your turn');
    }

    if (game.drawnPlayableCardId) {
      throw new Error('Already drew a card; play it or pass');
    }

    game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== playerId);

    const drawnCard = this.drawFromPile(game);
    const topDiscard = game.discardPile[game.discardPile.length - 1];

    if (drawnCard) {
      currentPlayer.hand.push(drawnCard);
      if (topDiscard && this.isPlayable(drawnCard, topDiscard, game.activeColor)) {
        game.drawnPlayableCardId = drawnCard.id;
        return { game, drawnCard, canPlayDrawn: true };
      }
    }

    this.advanceTurn(game, 1);
    return { game, drawnCard, canPlayDrawn: false };
  }

  passTurn(roomCode: string, playerId: string): GameState {
    const game = this.requireActiveGame(roomCode);
    const currentPlayer = game.players[game.currentPlayerIndex];

    if (currentPlayer.id !== playerId) {
      throw new Error('Not your turn');
    }

    if (!game.drawnPlayableCardId) {
      throw new Error('Must draw a card before passing');
    }

    game.drawnPlayableCardId = null;
    this.advanceTurn(game, 1);
    return game;
  }

  declareUno(roomCode: string, playerId: string): GameState {
    const game = this.requireActiveGame(roomCode);
    const player = game.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error('Player not in game');
    }

    if (game.unoVulnerablePlayerIds.includes(playerId)) {
      game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== playerId);
      return game;
    }

    throw new Error('Can only declare UNO when down to 1 card');
  }

  catchUno(roomCode: string, catcherId: string, targetUserId: string): GameState {
    const game = this.requireActiveGame(roomCode);
    const catcher = game.players.find((p) => p.id === catcherId);
    const target = game.players.find((p) => p.id === targetUserId);

    if (!catcher || !target) {
      throw new Error('Player not in game');
    }

    if (!game.unoVulnerablePlayerIds.includes(targetUserId) || catcherId === targetUserId) {
      throw new Error('No UNO violation to catch');
    }

    for (let i = 0; i < 2; i++) {
      const card = this.drawFromPile(game);
      if (card) {
        target.hand.push(card);
      }
    }

    game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== targetUserId);
    return game;
  }

  removePlayer(roomCode: string, playerId: string): { game: GameState; cardsRemaining: number } {
    const game = this.games.get(roomCode);
    if (!game) {
      throw new Error('Game not found');
    }

    const index = game.players.findIndex((p) => p.id === playerId);
    if (index === -1) {
      throw new Error('Player not in game');
    }

    const [removed] = game.players.splice(index, 1);
    const cardsRemaining = removed.hand.length;

    if (removed.hand.length > 0) {
      game.drawPile.push(...removed.hand);
      game.drawPile = this.shuffle(game.drawPile);
    }

    game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== playerId);
    if (index === game.currentPlayerIndex) {
      game.drawnPlayableCardId = null;
    }

    if (game.players.length === 0) {
      game.currentPlayerIndex = 0;
    } else if (index < game.currentPlayerIndex) {
      game.currentPlayerIndex -= 1;
    } else if (game.currentPlayerIndex >= game.players.length) {
      game.currentPlayerIndex = 0;
    }

    if (game.players.length === 1) {
      game.winnerId = game.players[0].id;
    }

    return { game, cardsRemaining };
  }

  private requireActiveGame(roomCode: string): GameState {
    const game = this.games.get(roomCode);
    if (!game) {
      throw new Error('Game not found');
    }
    if (game.winnerId) {
      throw new Error('Game has already ended');
    }
    return game;
  }

  private isPlayable(card: Card, topDiscard: Card, activeColor: CardColor): boolean {
    return (
      card.color === CardColor.WILD || card.color === activeColor || card.value === topDiscard.value
    );
  }

  private advanceTurn(game: GameState, steps: number): void {
    const len = game.players.length;
    if (len === 0) return;
    game.currentPlayerIndex =
      (((game.currentPlayerIndex + game.direction * steps) % len) + len) % len;
  }

  private getNextPlayerId(game: GameState): string | null {
    const len = game.players.length;
    if (len === 0) return null;
    const nextIdx = (((game.currentPlayerIndex + game.direction) % len) + len) % len;
    return game.players[nextIdx]?.id ?? null;
  }

  private giveCardsToNextPlayer(game: GameState, count: number): string | null {
    const len = game.players.length;
    if (len === 0) return null;
    const nextIdx = (((game.currentPlayerIndex + game.direction) % len) + len) % len;
    const target = game.players[nextIdx];
    for (let i = 0; i < count; i++) {
      const card = this.drawFromPile(game);
      if (card) {
        target.hand.push(card);
      }
    }
    game.unoVulnerablePlayerIds = game.unoVulnerablePlayerIds.filter((id) => id !== target.id);
    return target.id;
  }

  private drawFromPile(game: GameState): Card | null {
    if (game.drawPile.length === 0) {
      if (game.discardPile.length <= 1) {
        return null;
      }
      const topCard = game.discardPile.pop()!;
      const recycled = game.discardPile.splice(0);
      game.discardPile = [topCard];
      game.drawPile = this.shuffle(recycled);
    }

    const card = game.drawPile.pop();
    if (card !== undefined && card !== null) {
      return card;
    } else {
      return null;
    }
  }

  private buildDeck(): Card[] {
    const deck: Card[] = [];
    const colors = [CardColor.RED, CardColor.YELLOW, CardColor.GREEN, CardColor.BLUE];
    const duplicatedValues = [
      CardValue.ONE,
      CardValue.TWO,
      CardValue.THREE,
      CardValue.FOUR,
      CardValue.FIVE,
      CardValue.SIX,
      CardValue.SEVEN,
      CardValue.EIGHT,
      CardValue.NINE,
      CardValue.SKIP,
      CardValue.REVERSE,
      CardValue.DRAW_TWO,
    ];

    for (const color of colors) {
      deck.push({ id: `${color}_${CardValue.ZERO}_0`, color, value: CardValue.ZERO });
      for (const value of duplicatedValues) {
        deck.push({ id: `${color}_${value}_0`, color, value });
        deck.push({ id: `${color}_${value}_1`, color, value });
      }
    }

    for (let i = 0; i < 4; i++) {
      deck.push({
        id: `WILD_${CardValue.WILD}_${i}`,
        color: CardColor.WILD,
        value: CardValue.WILD,
      });
      deck.push({
        id: `WILD_${CardValue.WILD_DRAW_FOUR}_${i}`,
        color: CardColor.WILD,
        value: CardValue.WILD_DRAW_FOUR,
      });
    }

    return deck;
  }

  private shuffle(cards: Card[]): Card[] {
    const copy = [...cards];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
}
