import type {
  HandEvent,
  HandStage,
  Player,
  PlayerActionType,
  RoomState,
  SidePot,
  TableSettings,
} from '../shared/pokerTypes.ts';

const AVATAR_COLORS = [
  '#0F766E',
  '#1D4ED8',
  '#B45309',
  '#BE123C',
  '#4338CA',
  '#047857',
  '#7C2D12',
  '#0369A1',
  '#6D28D9',
];

export const DEFAULT_SETTINGS: TableSettings = {
  smallBlind: 10,
  bigBlind: 20,
  ante: 0,
  startingStack: 1000,
  chipValues: [5, 25, 50, 100, 500],
};

interface UndoSnapshot {
  state: RoomState;
  vpipTracked: string[];
  pfrTracked: string[];
}

export interface InternalRoom {
  state: RoomState;
  undoStack: UndoSnapshot[];
  vpipTracked: Set<string>;
  pfrTracked: Set<string>;
  lastUpdatedAt: number;
}

function cloneState<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function makeId(prefix = 'ev'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function pushEvent(
  state: RoomState,
  message: string,
  extra?: { playerId?: string; playerName?: string; amount?: number }
): void {
  const event: HandEvent = {
    id: makeId('ev'),
    handNumber: state.handNumber,
    stage: state.stage,
    playerId: extra?.playerId,
    playerName: extra?.playerName,
    message,
    amount: extra?.amount,
    timestamp: Date.now(),
  };
  state.history = [event, ...state.history].slice(0, 80);
}

export function createRoom(
  code: string,
  hostId: string,
  hostName: string,
  settingsOverride?: Partial<TableSettings>
): InternalRoom {
  const settings: TableSettings = {
    ...DEFAULT_SETTINGS,
    ...settingsOverride,
    chipValues:
      settingsOverride?.chipValues && settingsOverride.chipValues.length > 0
        ? settingsOverride.chipValues
        : computeDefaultChips(settingsOverride?.bigBlind ?? DEFAULT_SETTINGS.bigBlind),
  };

  const hostPlayer: Player = {
    id: hostId,
    name: hostName.trim().slice(0, 20) || 'Anfitrión',
    seatIndex: 0,
    stack: settings.startingStack,
    totalBuyIn: settings.startingStack,
    currentBet: 0,
    totalHandBet: 0,
    folded: false,
    allIn: false,
    sittingOut: false,
    inCurrentHand: false,
    hasActedThisRound: false,
    connected: true,
    isLocalGuest: false,
    avatarColor: AVATAR_COLORS[0],
    stats: {
      handsPlayed: 0,
      handsWon: 0,
      vpipCount: 0,
      pfrCount: 0,
      totalWagered: 0,
      biggestPotWon: 0,
      allInCount: 0,
      foldCount: 0,
      rebuys: 0,
      stackHistory: [settings.startingStack],
    },
  };

  const state: RoomState = {
    code,
    hostId,
    stage: 'WAITING',
    handNumber: 0,
    players: [hostPlayer],
    dealerSeatIndex: 0,
    smallBlindSeatIndex: null,
    bigBlindSeatIndex: null,
    activeTurnPlayerId: null,
    pot: 0,
    sidePots: [],
    currentBet: 0,
    minRaiseDelta: settings.bigBlind,
    allInRunoutPending: false,
    settings,
    history: [],
    lastWinnerBanner: null,
    canUndo: false,
  };

  pushEvent(state, `${hostPlayer.name} creó la mesa`, {
    playerId: hostPlayer.id,
    playerName: hostPlayer.name,
  });

  return {
    state,
    undoStack: [],
    vpipTracked: new Set(),
    pfrTracked: new Set(),
    lastUpdatedAt: Date.now(),
  };
}

export function computeDefaultChips(bigBlind: number): number[] {
  if (bigBlind <= 10) return [1, 5, 25, 50, 100];
  if (bigBlind <= 20) return [5, 25, 50, 100, 500];
  if (bigBlind <= 50) return [10, 25, 50, 250, 1000];
  if (bigBlind <= 100) return [25, 50, 100, 500, 2500];
  return [50, 100, 250, 1000, 5000];
}

function getNextSeatIndex(players: Player[]): number {
  const used = new Set(players.map((p) => p.seatIndex));
  for (let i = 0; i < 9; i++) {
    if (!used.has(i)) return i;
  }
  return players.length;
}

export function joinOrReconnectPlayer(
  room: InternalRoom,
  playerId: string,
  playerName: string,
  isLocalGuest = false
): { ok: true; player: Player } | { ok: false; error: string } {
  const { state } = room;
  const existing = state.players.find((p) => p.id === playerId);
  if (existing) {
    existing.connected = true;
    if (playerName.trim()) {
      existing.name = playerName.trim().slice(0, 20);
    }
    room.lastUpdatedAt = Date.now();
    return { ok: true, player: existing };
  }

  if (state.players.length >= 9) {
    return { ok: false, error: 'La mesa está llena (máximo 9 jugadores).' };
  }

  const cleanName = playerName.trim().slice(0, 20) || `Jugador ${state.players.length + 1}`;
  const seatIndex = getNextSeatIndex(state.players);
  const newPlayer: Player = {
    id: playerId,
    name: cleanName,
    seatIndex,
    stack: state.settings.startingStack,
    totalBuyIn: state.settings.startingStack,
    currentBet: 0,
    totalHandBet: 0,
    folded: false,
    allIn: false,
    sittingOut: false,
    inCurrentHand: false,
    hasActedThisRound: false,
    connected: !isLocalGuest,
    isLocalGuest,
    avatarColor: AVATAR_COLORS[seatIndex % AVATAR_COLORS.length],
    stats: {
      handsPlayed: 0,
      handsWon: 0,
      vpipCount: 0,
      pfrCount: 0,
      totalWagered: 0,
      biggestPotWon: 0,
      allInCount: 0,
      foldCount: 0,
      rebuys: 0,
      stackHistory: [state.settings.startingStack],
    },
  };

  state.players.push(newPlayer);
  state.players.sort((a, b) => a.seatIndex - b.seatIndex);
  pushEvent(
    state,
    isLocalGuest
      ? `${newPlayer.name} se sumó como jugador presencial`
      : `${newPlayer.name} se unió a la mesa`,
    { playerId: newPlayer.id, playerName: newPlayer.name }
  );
  room.lastUpdatedAt = Date.now();
  return { ok: true, player: newPlayer };
}

function getSortedPlayers(state: RoomState): Player[] {
  return [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
}

function findNextEligiblePlayer(
  players: Player[],
  afterSeatIndex: number,
  predicate: (p: Player) => boolean
): Player | null {
  const sorted = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const after = sorted.filter((p) => p.seatIndex > afterSeatIndex && predicate(p));
  if (after.length > 0) return after[0];
  const wrapped = sorted.filter((p) => p.seatIndex <= afterSeatIndex && predicate(p));
  return wrapped.length > 0 ? wrapped[0] : null;
}

function saveUndoSnapshot(room: InternalRoom): void {
  const snapshot: UndoSnapshot = {
    state: cloneState(room.state),
    vpipTracked: Array.from(room.vpipTracked),
    pfrTracked: Array.from(room.pfrTracked),
  };
  // Only keep 1 turn in the undo stack
  room.undoStack = [snapshot];
  room.state.canUndo = true;
}

export function canPlayerUndo(state: RoomState, requesterId: string): boolean {
  if (!state.canUndo || !state.activeTurnPlayerId) return false;
  if (
    state.stage === 'WAITING' ||
    state.stage === 'SHOWDOWN' ||
    state.allInRunoutPending
  ) {
    return false;
  }
  const activePlayer = state.players.find((p) => p.id === state.activeTurnPlayerId);
  if (!activePlayer) return false;
  const isHost = state.hostId === requesterId;
  return (
    activePlayer.id === requesterId ||
    (isHost && (activePlayer.isLocalGuest || !activePlayer.connected))
  );
}

export function undoLastAction(
  room: InternalRoom,
  requesterId?: string
): { ok: true } | { ok: false; error: string } {
  if (!room.state.canUndo || room.undoStack.length === 0) {
    return { ok: false, error: 'No hay acciones para deshacer.' };
  }
  if (requesterId && !canPlayerUndo(room.state, requesterId)) {
    return {
      ok: false,
      error: 'Solo el jugador siguiente en turno puede deshacer la jugada anterior.',
    };
  }
  const snap = room.undoStack[room.undoStack.length - 1];
  if (!snap) {
    return { ok: false, error: 'No hay acciones para deshacer.' };
  }
  if (
    requesterId &&
    snap.state.activeTurnPlayerId === requesterId &&
    room.state.activeTurnPlayerId === requesterId
  ) {
    return { ok: false, error: 'No puedes deshacer tu propia jugada.' };
  }
  // Preserve current connection flags so live sockets don't flicker offline
  const connMap = new Map(room.state.players.map((p) => [p.id, p.connected]));
  room.state = snap.state;
  room.state.players.forEach((p) => {
    if (connMap.has(p.id)) {
      p.connected = connMap.get(p.id)!;
    }
  });
  room.vpipTracked = new Set(snap.vpipTracked);
  room.pfrTracked = new Set(snap.pfrTracked);
  // Strictly 1 undo allowed; clear stack and disable further undo
  room.undoStack = [];
  room.state.canUndo = false;
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

function postForcedChips(player: Player, amount: number, state: RoomState): number {
  const actual = Math.min(player.stack, amount);
  player.stack -= actual;
  player.currentBet += actual;
  player.totalHandBet += actual;
  player.stats.totalWagered += actual;
  state.pot += actual;
  if (player.stack === 0) {
    player.allIn = true;
  }
  return actual;
}

export function startNewHand(room: InternalRoom): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (state.stage !== 'WAITING') {
    return { ok: false, error: 'Ya hay una mano en curso.' };
  }

  const eligible = getSortedPlayers(state).filter((p) => !p.sittingOut && p.stack > 0);
  if (eligible.length < 2) {
    return { ok: false, error: 'Se necesitan al menos 2 jugadores con fichas para iniciar.' };
  }

  room.undoStack = [];
  room.vpipTracked.clear();
  room.pfrTracked.clear();
  state.canUndo = false;
  state.lastWinnerBanner = null;
  state.allInRunoutPending = false;
  state.handNumber += 1;
  state.pot = 0;
  state.sidePots = [];
  state.currentBet = 0;
  state.minRaiseDelta = state.settings.bigBlind;

  // Reset all players
  for (const p of state.players) {
    p.currentBet = 0;
    p.totalHandBet = 0;
    p.folded = false;
    p.allIn = false;
    p.hasActedThisRound = false;
    p.lastAction = undefined;
    p.inCurrentHand = !p.sittingOut && p.stack > 0;
    if (p.inCurrentHand) {
      p.stats.handsPlayed += 1;
    }
  }

  // Rotate dealer button clockwise (on hand 1 keep first eligible or rotate from current)
  let dealerPlayer: Player;
  if (state.handNumber === 1) {
    const existingDealer = eligible.find((p) => p.seatIndex === state.dealerSeatIndex);
    dealerPlayer = existingDealer ?? eligible[0];
  } else {
    dealerPlayer =
      findNextEligiblePlayer(eligible, state.dealerSeatIndex, () => true) ?? eligible[0];
  }
  state.dealerSeatIndex = dealerPlayer.seatIndex;

  // Determine SB & BB
  let sbPlayer: Player;
  let bbPlayer: Player;
  if (eligible.length === 2) {
    // Heads-up: Dealer is Small Blind
    sbPlayer = dealerPlayer;
    bbPlayer =
      findNextEligiblePlayer(eligible, sbPlayer.seatIndex, () => true) ?? eligible[0];
  } else {
    sbPlayer =
      findNextEligiblePlayer(eligible, dealerPlayer.seatIndex, () => true) ?? eligible[0];
    bbPlayer =
      findNextEligiblePlayer(eligible, sbPlayer.seatIndex, () => true) ?? eligible[0];
  }

  state.smallBlindSeatIndex = sbPlayer.seatIndex;
  state.bigBlindSeatIndex = bbPlayer.seatIndex;
  state.stage = 'PREFLOP';

  // Post Antes if configured
  if (state.settings.ante > 0) {
    for (const p of eligible) {
      const antePaid = postForcedChips(p, state.settings.ante, state);
      if (antePaid > 0) {
        p.currentBet = 0; // Ante goes directly to pot, not counted toward call match
      }
    }
  }

  // Post Blinds
  const sbPosted = postForcedChips(sbPlayer, state.settings.smallBlind, state);
  sbPlayer.lastAction = `SB ${sbPosted}`;
  const bbPosted = postForcedChips(bbPlayer, state.settings.bigBlind, state);
  bbPlayer.lastAction = `BB ${bbPosted}`;

  state.currentBet = Math.max(sbPlayer.currentBet, bbPlayer.currentBet, state.settings.bigBlind);
  state.sidePots = computeSidePots(state.players);

  pushEvent(state, `Mano #${state.handNumber} iniciada · Repartidor: ${dealerPlayer.name}`);

  // Determine first to act Preflop (left of BB, or SB in heads-up)
  const canAct = state.players.filter((p) => p.inCurrentHand && !p.folded && !p.allIn);
  if (canAct.length <= 1) {
    state.allInRunoutPending = true;
    state.activeTurnPlayerId = null;
  } else {
    const firstActor =
      findNextEligiblePlayer(
        state.players,
        bbPlayer.seatIndex,
        (p) => p.inCurrentHand && !p.folded && !p.allIn
      ) ?? null;
    state.activeTurnPlayerId = firstActor?.id ?? null;
  }

  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

export function computeSidePots(players: Player[]): SidePot[] {
  const contributors = players.filter((p) => p.totalHandBet > 0);
  if (contributors.length === 0) return [];

  const nonFoldedBets = Array.from(
    new Set(contributors.filter((p) => !p.folded).map((p) => p.totalHandBet))
  ).sort((a, b) => a - b);

  if (nonFoldedBets.length === 0) return [];

  const rawPots: { amount: number; eligiblePlayerIds: string[] }[] = [];
  let prevCap = 0;

  for (const cap of nonFoldedBets) {
    let potAmount = 0;
    for (const p of contributors) {
      const slice = Math.max(0, Math.min(p.totalHandBet, cap) - prevCap);
      potAmount += slice;
    }
    const eligible = contributors
      .filter((p) => !p.folded && p.totalHandBet >= cap)
      .map((p) => p.id);

    if (potAmount > 0 && eligible.length > 0) {
      const prev = rawPots[rawPots.length - 1];
      if (
        prev &&
        prev.eligiblePlayerIds.length === eligible.length &&
        prev.eligiblePlayerIds.every((id, idx) => id === eligible[idx])
      ) {
        prev.amount += potAmount;
      } else {
        rawPots.push({ amount: potAmount, eligiblePlayerIds: eligible });
      }
    }
    prevCap = cap;
  }

  // Handle any uncalled excess from folded players above max non-folded bet
  let excess = 0;
  for (const p of contributors) {
    if (p.totalHandBet > prevCap) {
      excess += p.totalHandBet - prevCap;
    }
  }
  if (excess > 0 && rawPots.length > 0) {
    rawPots[rawPots.length - 1].amount += excess;
  }

  return rawPots.map((p, idx) => ({
    id: `pot_${idx}`,
    amount: p.amount,
    eligiblePlayerIds: p.eligiblePlayerIds,
  }));
}

export function handlePlayerAction(
  room: InternalRoom,
  actorId: string,
  action: PlayerActionType,
  amount?: number
): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (state.stage === 'WAITING' || state.stage === 'SHOWDOWN') {
    return { ok: false, error: 'No hay una ronda de apuestas activa.' };
  }
  if (state.allInRunoutPending) {
    return { ok: false, error: 'Todos están All-In. Avanza la etapa de cartas.' };
  }
  if (state.activeTurnPlayerId !== actorId) {
    return { ok: false, error: 'No es el turno de este jugador.' };
  }

  const player = state.players.find((p) => p.id === actorId);
  if (!player || !player.inCurrentHand || player.folded || player.allIn) {
    return { ok: false, error: 'Jugador no válido para actuar.' };
  }

  const toCall = Math.max(0, state.currentBet - player.currentBet);

  // Validate action before saving undo
  if (action === 'CHECK' && toCall > 0) {
    return { ok: false, error: `No puedes pasar; debes igualar ${toCall}.` };
  }
  if (action === 'CALL' && toCall === 0) {
    action = 'CHECK';
  }

  const prevUndoStack = [...room.undoStack];
  const prevCanUndo = room.state.canUndo;
  saveUndoSnapshot(room);

  if (action === 'FOLD') {
    player.folded = true;
    player.hasActedThisRound = true;
    player.lastAction = 'Se retiró';
    player.stats.foldCount += 1;
    pushEvent(state, `${player.name} se retiró`, {
      playerId: player.id,
      playerName: player.name,
    });
  } else if (action === 'CHECK') {
    player.hasActedThisRound = true;
    player.lastAction = 'Pasó';
    pushEvent(state, `${player.name} pasó`, {
      playerId: player.id,
      playerName: player.name,
    });
  } else if (action === 'CALL') {
    const paid = Math.min(player.stack, toCall);
    player.stack -= paid;
    player.currentBet += paid;
    player.totalHandBet += paid;
    player.stats.totalWagered += paid;
    state.pot += paid;
    player.hasActedThisRound = true;

    if (state.stage === 'PREFLOP' && !room.vpipTracked.has(player.id)) {
      room.vpipTracked.add(player.id);
      player.stats.vpipCount += 1;
    }

    if (player.stack === 0) {
      player.allIn = true;
      player.stats.allInCount += 1;
      player.lastAction = `All-In ${player.currentBet}`;
      pushEvent(state, `${player.name} fue All-In igualando`, {
        playerId: player.id,
        playerName: player.name,
        amount: paid,
      });
    } else {
      player.lastAction = `Igualó ${paid}`;
      pushEvent(state, `${player.name} igualó ${paid}`, {
        playerId: player.id,
        playerName: player.name,
        amount: paid,
      });
    }
  } else if (action === 'ALL_IN') {
    const pushAmount = player.stack;
    const newTotalStreetBet = player.currentBet + pushAmount;
    const isRaise = newTotalStreetBet > state.currentBet;
    const raiseDelta = newTotalStreetBet - state.currentBet;

    player.stack = 0;
    player.currentBet = newTotalStreetBet;
    player.totalHandBet += pushAmount;
    player.stats.totalWagered += pushAmount;
    state.pot += pushAmount;
    player.allIn = true;
    player.hasActedThisRound = true;
    player.stats.allInCount += 1;
    player.lastAction = `All-In ${newTotalStreetBet}`;

    if (state.stage === 'PREFLOP') {
      if (!room.vpipTracked.has(player.id)) {
        room.vpipTracked.add(player.id);
        player.stats.vpipCount += 1;
      }
      if (isRaise && !room.pfrTracked.has(player.id)) {
        room.pfrTracked.add(player.id);
        player.stats.pfrCount += 1;
      }
    }

    if (isRaise) {
      if (raiseDelta >= state.minRaiseDelta) {
        state.minRaiseDelta = raiseDelta;
      }
      state.currentBet = newTotalStreetBet;
      for (const other of state.players) {
        if (other.id !== player.id && other.inCurrentHand && !other.folded && !other.allIn) {
          other.hasActedThisRound = false;
        }
      }
    }

    pushEvent(state, `${player.name} fue All-In (${newTotalStreetBet})`, {
      playerId: player.id,
      playerName: player.name,
      amount: pushAmount,
    });
  } else if (action === 'BET' || action === 'RAISE') {
    const requestedTotalBet = Math.floor(amount ?? 0);
    const maxTotalBet = player.currentBet + player.stack;

    // Interpret `amount` as the total street bet for this player
    const targetBet = Math.min(maxTotalBet, Math.max(requestedTotalBet, state.currentBet));
    const chipsToPut = targetBet - player.currentBet;

    if (chipsToPut <= 0) {
      room.undoStack = prevUndoStack;
      room.state.canUndo = prevCanUndo;
      return { ok: false, error: 'El monto de apuesta debe ser mayor a tu apuesta actual.' };
    }

    const isOpeningBet = state.currentBet === 0;
    const minValidTarget = isOpeningBet
      ? state.settings.bigBlind
      : state.currentBet + state.minRaiseDelta;

    if (targetBet < minValidTarget && targetBet < maxTotalBet) {
      room.undoStack = prevUndoStack;
      room.state.canUndo = prevCanUndo;
      return {
        ok: false,
        error: `La apuesta mínima es ${minValidTarget} (o All-In por ${maxTotalBet}).`,
      };
    }

    const raiseDelta = targetBet - state.currentBet;
    if (raiseDelta >= state.minRaiseDelta) {
      state.minRaiseDelta = raiseDelta;
    }

    player.stack -= chipsToPut;
    player.currentBet = targetBet;
    player.totalHandBet += chipsToPut;
    player.stats.totalWagered += chipsToPut;
    state.pot += chipsToPut;
    player.hasActedThisRound = true;

    if (state.stage === 'PREFLOP') {
      if (!room.vpipTracked.has(player.id)) {
        room.vpipTracked.add(player.id);
        player.stats.vpipCount += 1;
      }
      if (!room.pfrTracked.has(player.id)) {
        room.pfrTracked.add(player.id);
        player.stats.pfrCount += 1;
      }
    }

    if (targetBet > state.currentBet) {
      state.currentBet = targetBet;
      for (const other of state.players) {
        if (other.id !== player.id && other.inCurrentHand && !other.folded && !other.allIn) {
          other.hasActedThisRound = false;
        }
      }
    }

    if (player.stack === 0) {
      player.allIn = true;
      player.stats.allInCount += 1;
      player.lastAction = `All-In ${targetBet}`;
      pushEvent(state, `${player.name} fue All-In (${targetBet})`, {
        playerId: player.id,
        playerName: player.name,
        amount: chipsToPut,
      });
    } else if (isOpeningBet) {
      player.lastAction = `Apostó ${targetBet}`;
      pushEvent(state, `${player.name} apostó ${targetBet}`, {
        playerId: player.id,
        playerName: player.name,
        amount: chipsToPut,
      });
    } else {
      player.lastAction = `Subió a ${targetBet}`;
      pushEvent(state, `${player.name} subió a ${targetBet}`, {
        playerId: player.id,
        playerName: player.name,
        amount: chipsToPut,
      });
    }
  }

  state.sidePots = computeSidePots(state.players);
  advanceAfterAction(room, player.seatIndex);

  const currentStage = state.stage as HandStage;
  const nextTurnId = state.activeTurnPlayerId;
  const hasDistinctNextPlayer =
    currentStage !== 'WAITING' &&
    currentStage !== 'SHOWDOWN' &&
    !state.allInRunoutPending &&
    Boolean(nextTurnId) &&
    nextTurnId !== actorId;

  if (!hasDistinctNextPlayer) {
    room.undoStack = [];
    state.canUndo = false;
  }

  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

function finishHandWithSingleWinner(room: InternalRoom, winner: Player): void {
  const { state } = room;
  const totalWon = state.pot;
  winner.stack += totalWon;
  winner.stats.handsWon += 1;
  if (totalWon > winner.stats.biggestPotWon) {
    winner.stats.biggestPotWon = totalWon;
  }

  for (const p of state.players) {
    if (p.inCurrentHand) {
      p.stats.stackHistory.push(p.stack);
      if (p.stats.stackHistory.length > 40) {
        p.stats.stackHistory.shift();
      }
    }
    p.currentBet = 0;
    p.totalHandBet = 0;
    p.inCurrentHand = false;
    p.folded = false;
    p.allIn = false;
    p.hasActedThisRound = false;
  }

  state.lastWinnerBanner = {
    winners: [{ playerId: winner.id, playerName: winner.name, amount: totalWon }],
    handNumber: state.handNumber,
  };
  pushEvent(state, `${winner.name} ganó el pozo de ${totalWon}`, {
    playerId: winner.id,
    playerName: winner.name,
    amount: totalWon,
  });

  state.pot = 0;
  state.sidePots = [];
  state.currentBet = 0;
  state.stage = 'WAITING';
  state.activeTurnPlayerId = null;
  state.allInRunoutPending = false;
}

function advanceAfterAction(room: InternalRoom, lastActorSeatIndex: number): void {
  const { state } = room;
  const activeNotFolded = state.players.filter((p) => p.inCurrentHand && !p.folded);

  // Everyone else folded -> instant win
  if (activeNotFolded.length === 1) {
    finishHandWithSingleWinner(room, activeNotFolded[0]);
    return;
  }

  const canActPlayers = activeNotFolded.filter((p) => !p.allIn);

  const roundComplete =
    canActPlayers.length === 0 ||
    (canActPlayers.length === 1 && canActPlayers[0].currentBet === state.currentBet) ||
    canActPlayers.every((p) => p.hasActedThisRound && p.currentBet === state.currentBet);

  if (!roundComplete) {
    const nextActor = findNextEligiblePlayer(
      state.players,
      lastActorSeatIndex,
      (p) => p.inCurrentHand && !p.folded && !p.allIn
    );
    state.activeTurnPlayerId = nextActor?.id ?? null;
    return;
  }

  // Round is complete! Move to next street
  moveToNextStage(room);
}

const NEXT_STAGE: Record<HandStage, HandStage> = {
  WAITING: 'PREFLOP',
  PREFLOP: 'FLOP',
  FLOP: 'TURN',
  TURN: 'RIVER',
  RIVER: 'SHOWDOWN',
  SHOWDOWN: 'WAITING',
};

export function moveToNextStage(room: InternalRoom): void {
  const { state } = room;
  for (const p of state.players) {
    p.currentBet = 0;
    p.hasActedThisRound = false;
    if (!p.folded && !p.allIn) {
      p.lastAction = undefined;
    }
  }
  state.currentBet = 0;
  state.minRaiseDelta = state.settings.bigBlind;
  state.sidePots = computeSidePots(state.players);

  const nextStage = NEXT_STAGE[state.stage];
  state.stage = nextStage;

  if (nextStage === 'SHOWDOWN') {
    state.activeTurnPlayerId = null;
    state.allInRunoutPending = false;
    pushEvent(state, 'Showdown — Seleccionar ganador con cartas físicas');
    return;
  }

  const stageLabels: Record<string, string> = {
    FLOP: 'Flop (3 cartas boca arriba)',
    TURN: 'Turn (4.ª carta boca arriba)',
    RIVER: 'River (5.ª carta boca arriba)',
  };
  if (stageLabels[nextStage]) {
    pushEvent(state, stageLabels[nextStage]);
  }

  const canActPlayers = state.players.filter(
    (p) => p.inCurrentHand && !p.folded && !p.allIn
  );

  if (canActPlayers.length <= 1) {
    state.activeTurnPlayerId = null;
    state.allInRunoutPending = true;
    return;
  }

  state.allInRunoutPending = false;
  const firstPostflop = findNextEligiblePlayer(
    state.players,
    state.dealerSeatIndex,
    (p) => p.inCurrentHand && !p.folded && !p.allIn
  );
  state.activeTurnPlayerId = firstPostflop?.id ?? null;
}

export function advanceAllInStage(room: InternalRoom): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (!state.allInRunoutPending) {
    return { ok: false, error: 'No hay una corrida All-In pendiente.' };
  }
  room.undoStack = [];
  state.canUndo = false;
  moveToNextStage(room);
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

export function awardPots(
  room: InternalRoom,
  potWinners: Record<string, string[]>
): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (state.stage !== 'SHOWDOWN') {
    return { ok: false, error: 'La mano debe estar en Showdown para repartir el pozo.' };
  }

  const pots = state.sidePots.length > 0 ? state.sidePots : [{
    id: 'pot_0',
    amount: state.pot,
    eligiblePlayerIds: state.players.filter((p) => p.inCurrentHand && !p.folded).map((p) => p.id),
  }];

  for (const pot of pots) {
    const chosen = potWinners[pot.id];
    if (!chosen || chosen.length === 0) {
      return { ok: false, error: 'Debes seleccionar al menos un ganador para cada pozo.' };
    }
    for (const id of chosen) {
      if (!pot.eligiblePlayerIds.includes(id)) {
        return { ok: false, error: 'Jugador seleccionado no es elegible para este pozo.' };
      }
    }
  }

  room.undoStack = [];
  state.canUndo = false;

  const payouts = new Map<string, number>();
  for (const pot of pots) {
    const winners = potWinners[pot.id];
    const share = Math.floor(pot.amount / winners.length);
    const remainder = pot.amount - share * winners.length;
    winners.forEach((winnerId, idx) => {
      const bonus = idx === 0 ? remainder : 0;
      payouts.set(winnerId, (payouts.get(winnerId) ?? 0) + share + bonus);
    });
  }

  const bannerWinners: { playerId: string; playerName: string; amount: number }[] = [];
  for (const [playerId, wonAmount] of payouts.entries()) {
    const player = state.players.find((p) => p.id === playerId);
    if (player) {
      player.stack += wonAmount;
      player.stats.handsWon += 1;
      if (wonAmount > player.stats.biggestPotWon) {
        player.stats.biggestPotWon = wonAmount;
      }
      bannerWinners.push({ playerId: player.id, playerName: player.name, amount: wonAmount });
      pushEvent(state, `${player.name} ganó ${wonAmount}`, {
        playerId: player.id,
        playerName: player.name,
        amount: wonAmount,
      });
    }
  }

  for (const p of state.players) {
    if (p.inCurrentHand) {
      p.stats.stackHistory.push(p.stack);
      if (p.stats.stackHistory.length > 40) {
        p.stats.stackHistory.shift();
      }
    }
    p.currentBet = 0;
    p.totalHandBet = 0;
    p.inCurrentHand = false;
    p.folded = false;
    p.allIn = false;
    p.hasActedThisRound = false;
    p.lastAction = undefined;
  }

  state.lastWinnerBanner = {
    winners: bannerWinners,
    handNumber: state.handNumber,
  };
  state.pot = 0;
  state.sidePots = [];
  state.currentBet = 0;
  state.stage = 'WAITING';
  state.activeTurnPlayerId = null;
  state.allInRunoutPending = false;
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

export function rebuyPlayer(
  room: InternalRoom,
  targetPlayerId: string,
  amount: number
): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  const player = state.players.find((p) => p.id === targetPlayerId);
  if (!player) return { ok: false, error: 'Jugador no encontrado.' };
  if (amount <= 0) return { ok: false, error: 'Monto inválido.' };
  if (state.stage !== 'WAITING' && player.inCurrentHand && !player.folded) {
    return { ok: false, error: 'Espera a que termine la mano para recomprar.' };
  }

  const cleanAmount = Math.floor(amount);
  player.stack += cleanAmount;
  player.totalBuyIn += cleanAmount;
  player.stats.rebuys += 1;
  player.stats.stackHistory.push(player.stack);
  pushEvent(state, `${player.name} recompró ${cleanAmount} fichas`, {
    playerId: player.id,
    playerName: player.name,
    amount: cleanAmount,
  });
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

export function updateSettings(
  room: InternalRoom,
  partial: Partial<TableSettings>
): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (state.stage !== 'WAITING') {
    return { ok: false, error: 'Solo se pueden cambiar ciegas entre manos.' };
  }
  const sb = Math.max(1, Math.floor(partial.smallBlind ?? state.settings.smallBlind));
  const bb = Math.max(sb * 2, Math.floor(partial.bigBlind ?? state.settings.bigBlind));
  const ante = Math.max(0, Math.floor(partial.ante ?? state.settings.ante));
  const startingStack = Math.max(bb * 5, Math.floor(partial.startingStack ?? state.settings.startingStack));
  const chipValues =
    partial.chipValues && partial.chipValues.length >= 2
      ? partial.chipValues
      : computeDefaultChips(bb);

  state.settings = { smallBlind: sb, bigBlind: bb, ante, startingStack, chipValues };
  state.minRaiseDelta = bb;
  pushEvent(state, `Ciegas actualizadas a ${sb}/${bb}${ante > 0 ? ` (Ante ${ante})` : ''}`);
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}

export function getDealerPlayer(state: RoomState): Player | undefined {
  return state.players.find((p) => p.seatIndex === state.dealerSeatIndex);
}

export function getNextHandDealerPlayer(state: RoomState): Player | undefined {
  const eligible = getSortedPlayers(state).filter(
    (p) => !p.sittingOut && p.stack > 0
  );
  if (eligible.length === 0) return getDealerPlayer(state);
  if (state.handNumber === 0) {
    return (
      eligible.find((p) => p.seatIndex === state.dealerSeatIndex) ?? eligible[0]
    );
  }
  return (
    findNextEligiblePlayer(eligible, state.dealerSeatIndex, () => true) ??
    eligible[0]
  );
}

export function canControlDealerActions(
  state: RoomState,
  playerId: string
): boolean {
  const isHost = state.hostId === playerId;
  const dealer = getDealerPlayer(state);
  if (!dealer) return isHost;
  if (dealer.id === playerId) return true;
  if (isHost && (dealer.isLocalGuest || !dealer.connected)) return true;
  return false;
}

export function canStartNextHand(
  state: RoomState,
  playerId: string
): boolean {
  const isHost = state.hostId === playerId;
  const nextDealer = getNextHandDealerPlayer(state);
  if (!nextDealer) return isHost;
  if (nextDealer.id === playerId) return true;
  if (isHost && (nextDealer.isLocalGuest || !nextDealer.connected)) return true;
  return false;
}

export function removePlayerFromRoom(
  room: InternalRoom,
  targetPlayerId: string
): { ok: true } | { ok: false; error: string } {
  const { state } = room;
  if (state.stage !== 'WAITING') {
    return { ok: false, error: 'Espera a terminar la mano para quitar un jugador.' };
  }
  if (targetPlayerId === state.hostId) {
    return { ok: false, error: 'El anfitrión no puede eliminarse a sí mismo.' };
  }
  const removed = state.players.find((p) => p.id === targetPlayerId);
  if (!removed) {
    return { ok: false, error: 'Jugador no encontrado.' };
  }
  state.players = state.players.filter((p) => p.id !== targetPlayerId);
  if (removed.seatIndex === state.dealerSeatIndex && state.players.length > 0) {
    const nextDealer =
      findNextEligiblePlayer(state.players, removed.seatIndex, () => true) ??
      getSortedPlayers(state)[0];
    state.dealerSeatIndex = nextDealer.seatIndex;
  }
  room.lastUpdatedAt = Date.now();
  return { ok: true };
}
