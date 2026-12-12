import {
  doc,
  type DocumentData,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createRoom as engineCreateRoom,
  generateRoomCode,
  type InternalRoom,
} from '../server/pokerEngine';
import type { RoomState, TableSettings } from '../shared/pokerTypes';
import { db, handleFirestoreError, OperationType } from './firebase';

export class RoomBusinessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoomBusinessError';
  }
}

function stripUndefined<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function buildUpdatePayload(room: InternalRoom) {
  const cleanState = stripUndefined({
    ...room.state,
    history: room.state.history.slice(0, 50),
    players: room.state.players.map((p) => ({
      ...p,
      stats: {
        ...p.stats,
        stackHistory: p.stats.stackHistory.slice(-40),
      },
    })),
  });

  const cleanUndo = stripUndefined(room.undoStack.slice(-10));
  const cleanVpip = Array.from(room.vpipTracked).slice(0, 12);
  const cleanPfr = Array.from(room.pfrTracked).slice(0, 12);

  return {
    hostId: cleanState.hostId,
    stage: cleanState.stage,
    handNumber: cleanState.handNumber,
    players: cleanState.players,
    dealerSeatIndex: cleanState.dealerSeatIndex,
    smallBlindSeatIndex: cleanState.smallBlindSeatIndex,
    bigBlindSeatIndex: cleanState.bigBlindSeatIndex,
    activeTurnPlayerId: cleanState.activeTurnPlayerId,
    pot: cleanState.pot,
    sidePots: cleanState.sidePots,
    currentBet: cleanState.currentBet,
    minRaiseDelta: cleanState.minRaiseDelta,
    allInRunoutPending: cleanState.allInRunoutPending,
    settings: cleanState.settings,
    history: cleanState.history,
    lastWinnerBanner: cleanState.lastWinnerBanner,
    canUndo: cleanState.canUndo,
    undoStack: cleanUndo,
    vpipTracked: cleanVpip,
    pfrTracked: cleanPfr,
    updatedAt: serverTimestamp(),
  };
}

export function docToInternalRoom(data: DocumentData): InternalRoom {
  const state: RoomState = {
    code: data.code,
    hostId: data.hostId,
    stage: data.stage,
    handNumber: data.handNumber,
    players: data.players ?? [],
    dealerSeatIndex: data.dealerSeatIndex ?? 0,
    smallBlindSeatIndex: data.smallBlindSeatIndex ?? null,
    bigBlindSeatIndex: data.bigBlindSeatIndex ?? null,
    activeTurnPlayerId: data.activeTurnPlayerId ?? null,
    pot: data.pot ?? 0,
    sidePots: data.sidePots ?? [],
    currentBet: data.currentBet ?? 0,
    minRaiseDelta: data.minRaiseDelta ?? 0,
    allInRunoutPending: Boolean(data.allInRunoutPending),
    settings: data.settings,
    history: data.history ?? [],
    lastWinnerBanner: data.lastWinnerBanner ?? null,
    canUndo: Boolean(data.canUndo),
  };

  return {
    state,
    undoStack: (data.undoStack ?? []) as InternalRoom['undoStack'],
    vpipTracked: new Set<string>(data.vpipTracked ?? []),
    pfrTracked: new Set<string>(data.pfrTracked ?? []),
    lastUpdatedAt: Date.now(),
  };
}

function isPermissionOrNetworkFirestoreError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message.includes('Missing or insufficient permissions') ||
    err.message.includes('permission-denied')
  );
}

export async function createFirestoreRoom(
  playerId: string,
  playerName: string,
  settings?: Partial<TableSettings>
): Promise<RoomState> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRoomCode();
    const path = `rooms/${code}`;
    const roomRef = doc(db, 'rooms', code);

    try {
      const created = await runTransaction(db, async (tx) => {
        const existing = await tx.get(roomRef);
        if (existing.exists()) {
          return null;
        }
        const room = engineCreateRoom(code, playerId, playerName, settings);
        const updateFields = buildUpdatePayload(room);
        tx.set(roomRef, {
          code: room.state.code,
          ...updateFields,
          createdAt: serverTimestamp(),
        });
        return room.state;
      });
      if (created) return created;
    } catch (err) {
      if (isPermissionOrNetworkFirestoreError(err)) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      throw err;
    }
  }
  throw new RoomBusinessError('No se pudo generar un código de mesa único.');
}

export async function mutateFirestoreRoom(
  roomCode: string,
  mutator: (room: InternalRoom) => { ok: true } | { ok: false; error: string }
): Promise<RoomState> {
  const cleanCode = roomCode.toUpperCase().trim();
  const path = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new RoomBusinessError(`No se encontró la mesa "${cleanCode}".`);
      }
      const room = docToInternalRoom(snap.data());
      const res = mutator(room);
      if (!res.ok) {
        throw new RoomBusinessError(res.error);
      }
      tx.update(roomRef, buildUpdatePayload(room));
      return room.state;
    });
  } catch (err) {
    if (err instanceof RoomBusinessError) throw err;
    if (isPermissionOrNetworkFirestoreError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    throw err;
  }
}

export async function reconnectFirestoreRoom(
  roomCode: string,
  playerId: string
): Promise<RoomState | null> {
  const cleanCode = roomCode.toUpperCase().trim();
  const path = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const room = docToInternalRoom(snap.data());
      const existing = room.state.players.find((p) => p.id === playerId);
      if (!existing) return null;
      existing.connected = true;
      tx.update(roomRef, buildUpdatePayload(room));
      return room.state;
    });
  } catch (err) {
    if (isPermissionOrNetworkFirestoreError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    throw err;
  }
}

export async function leaveFirestoreRoom(
  roomCode: string,
  playerId: string
): Promise<void> {
  const cleanCode = roomCode.toUpperCase().trim();
  const path = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const room = docToInternalRoom(snap.data());
      const player = room.state.players.find((p) => p.id === playerId);
      if (player) player.connected = false;

      const anyConnectedHuman = room.state.players.some(
        (p) => !p.isLocalGuest && p.connected
      );
      if (!anyConnectedHuman) {
        tx.delete(roomRef);
      } else {
        tx.update(roomRef, buildUpdatePayload(room));
      }
    });
  } catch (err) {
    if (isPermissionOrNetworkFirestoreError(err)) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    throw err;
  }
}

export async function closeFirestoreRoom(
  roomCode: string,
  playerId: string
): Promise<void> {
  const cleanCode = roomCode.toUpperCase().trim();
  const path = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const room = docToInternalRoom(snap.data());
      if (room.state.hostId !== playerId) {
        throw new RoomBusinessError('Solo el anfitrión puede cerrar la mesa.');
      }
      tx.delete(roomRef);
    });
  } catch (err) {
    if (err instanceof RoomBusinessError) throw err;
    if (isPermissionOrNetworkFirestoreError(err)) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    throw err;
  }
}

export function subscribeFirestoreRoom(
  roomCode: string,
  onRoomUpdate: (room: RoomState | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const cleanCode = roomCode.toUpperCase().trim();
  const path = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  return onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        onRoomUpdate(null);
        return;
      }
      const internal = docToInternalRoom(snap.data());
      onRoomUpdate(internal.state);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}
