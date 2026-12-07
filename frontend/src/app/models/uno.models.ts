export type CardColor = 'RED' | 'YELLOW' | 'GREEN' | 'BLUE' | 'WILD';

export type CardValue =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'SKIP'
  | 'REVERSE'
  | 'DRAW_TWO'
  | 'WILD'
  | 'WILD_DRAW_FOUR';

export interface Card {
  id: string;
  color: CardColor;
  value: CardValue;
}

export interface User {
  id: string;
  username: string;
  createdAt: string;
}

export interface ActiveRoom {
  roomCode: string;
  status: 'waiting' | 'active';
}

export interface AuthResponse {
  user: User;
  activeRoom: ActiveRoom | null;
}

export interface LobbyPlayer {
  userId: string;
  username: string;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyState {
  roomCode: string;
  hostUserId: string;
  status: 'waiting' | 'active' | 'finished';
  players: LobbyPlayer[];
}

export interface GamePlayerSummary {
  userId: string;
  username: string;
  cardCount: number;
  connected: boolean;
  isHost: boolean;
}

export interface GameResult {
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
  cardValue?: CardValue;
  chosenColor?: CardColor;
  drawCount?: number;
}

export interface GameStateView {
  roomCode: string;
  hostUserId: string;
  status: 'active' | 'finished';
  myUserId: string;
  myHand: Card[];
  players: GamePlayerSummary[];
  topDiscard: Card | null;
  activeColor: CardColor;
  direction: 1 | -1;
  currentTurnUserId: string | null;
  drawPileCount: number;
  drawnPlayableCardId: string | null;
  unoVulnerableUserIds: string[];
  lastEvent: string | null;
  lastAction: GameActionInfo | null;
  result: GameResult | null;
  rematchVotes: string[];
}

export interface GameHistoryPlayer {
  userId: string;
  username: string;
  result: 'won' | 'lost' | 'cancelled';
  cardsRemaining: number;
}

export interface GameHistoryItem {
  gameId: string;
  roomCode: string;
  status: 'completed' | 'forfeit' | 'cancelled';
  durationSeconds: number;
  finishedAt: string;
  winnerUsername: string | null;
  myResult: 'won' | 'lost' | 'cancelled';
  myCardsRemaining: number;
  players: GameHistoryPlayer[];
}

export interface UserStats {
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  winPercentage: number;
}

export interface PaginatedHistoryResponse {
  items: GameHistoryItem[];
  total: number;
  page: number;
  limit: number;
}
