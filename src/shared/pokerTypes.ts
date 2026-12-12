export type HandStage =
  | 'WAITING'
  | 'PREFLOP'
  | 'FLOP'
  | 'TURN'
  | 'RIVER'
  | 'SHOWDOWN';

export type PlayerActionType = 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL_IN';

export interface PlayerStats {
  handsPlayed: number;
  handsWon: number;
  vpipCount: number;
  pfrCount: number;
  totalWagered: number;
  biggestPotWon: number;
  allInCount: number;
  foldCount: number;
  rebuys: number;
  stackHistory: number[];
}

export interface Player {
  id: string;
  name: string;
  seatIndex: number;
  stack: number;
  totalBuyIn: number;
  currentBet: number;
  totalHandBet: number;
  folded: boolean;
  allIn: boolean;
  sittingOut: boolean;
  inCurrentHand: boolean;
  hasActedThisRound: boolean;
  lastAction?: string;
  connected: boolean;
  isLocalGuest: boolean;
  avatarColor: string;
  stats: PlayerStats;
}

export interface SidePot {
  id: string;
  amount: number;
  eligiblePlayerIds: string[];
}

export interface HandEvent {
  id: string;
  handNumber: number;
  stage: HandStage;
  playerId?: string;
  playerName?: string;
  message: string;
  amount?: number;
  timestamp: number;
}

export interface TableSettings {
  smallBlind: number;
  bigBlind: number;
  ante: number;
  startingStack: number;
  chipValues: number[];
}

export interface RoomState {
  code: string;
  hostId: string;
  stage: HandStage;
  handNumber: number;
  players: Player[];
  dealerSeatIndex: number;
  smallBlindSeatIndex: number | null;
  bigBlindSeatIndex: number | null;
  activeTurnPlayerId: string | null;
  pot: number;
  sidePots: SidePot[];
  currentBet: number;
  minRaiseDelta: number;
  allInRunoutPending: boolean;
  settings: TableSettings;
  history: HandEvent[];
  lastWinnerBanner: {
    winners: { playerId: string; playerName: string; amount: number }[];
    handNumber: number;
  } | null;
  canUndo: boolean;
}

export type ClientMessage =
  | {
      type: 'CREATE_ROOM';
      playerName: string;
      playerId: string;
      settings?: Partial<TableSettings>;
    }
  | {
      type: 'JOIN_ROOM';
      roomCode: string;
      playerName: string;
      playerId: string;
    }
  | {
      type: 'RECONNECT_ROOM';
      roomCode: string;
      playerId: string;
    }
  | {
      type: 'LEAVE_ROOM';
    }
  | {
      type: 'CLOSE_ROOM';
    }
  | {
      type: 'START_HAND';
    }
  | {
      type: 'PLAYER_ACTION';
      targetPlayerId?: string;
      action: PlayerActionType;
      amount?: number;
    }
  | {
      type: 'ADVANCE_ALLIN_STAGE';
    }
  | {
      type: 'AWARD_POTS';
      potWinners: Record<string, string[]>;
    }
  | {
      type: 'UNDO_ACTION';
    }
  | {
      type: 'REBUY_PLAYER';
      targetPlayerId: string;
      amount: number;
    }
  | {
      type: 'ADD_LOCAL_GUEST';
      guestName: string;
    }
  | {
      type: 'REMOVE_PLAYER';
      targetPlayerId: string;
    }
  | {
      type: 'UPDATE_SETTINGS';
      settings: Partial<TableSettings>;
    }
  | {
      type: 'TOGGLE_SIT_OUT';
      targetPlayerId?: string;
    }
  | {
      type: 'PING';
    };

export type ServerMessage =
  | {
      type: 'ROOM_STATE';
      state: RoomState;
      yourPlayerId: string;
    }
  | {
      type: 'ERROR';
      message: string;
    }
  | {
      type: 'ROOM_LEFT';
    }
  | {
      type: 'PONG';
    };
