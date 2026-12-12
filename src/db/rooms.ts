import { eq, lt } from 'drizzle-orm';
import type { InternalRoom } from '../server/pokerEngine.ts';
import { db } from './index.ts';
import { pokerRoomPlayers, pokerRooms, type RoomInternalMeta } from './schema.ts';

export interface PersistedRoomRecord {
  room: InternalRoom;
  hostUid: string;
}

export async function saveRoomToDb(
  room: InternalRoom,
  hostUid: string,
  playerUidMap: Map<string, string>
): Promise<void> {
  try {
    const internalMeta: RoomInternalMeta = {
      undoStack: room.undoStack,
      vpipTracked: Array.from(room.vpipTracked),
      pfrTracked: Array.from(room.pfrTracked),
    };
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .insert(pokerRooms)
        .values({
          code: room.state.code,
          hostUid,
          hostPlayerId: room.state.hostId,
          stage: room.state.stage,
          handNumber: room.state.handNumber,
          pot: room.state.pot,
          stateJson: room.state,
          internalJson: internalMeta,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: pokerRooms.code,
          set: {
            hostPlayerId: room.state.hostId,
            stage: room.state.stage,
            handNumber: room.state.handNumber,
            pot: room.state.pot,
            stateJson: room.state,
            internalJson: internalMeta,
            updatedAt: now,
          },
        });

      // Replace seat snapshot rows cleanly so kicked/removed players are deleted too
      await tx
        .delete(pokerRoomPlayers)
        .where(eq(pokerRoomPlayers.roomCode, room.state.code));

      if (room.state.players.length > 0) {
        await tx.insert(pokerRoomPlayers).values(
          room.state.players.map((p) => ({
            roomCode: room.state.code,
            playerId: p.id,
            userUid: playerUidMap.get(p.id) ?? (p.id === room.state.hostId ? hostUid : null),
            playerName: p.name,
            seatIndex: p.seatIndex,
            stack: p.stack,
            totalBuyIn: p.totalBuyIn,
            handsPlayed: p.stats.handsPlayed,
            handsWon: p.stats.handsWon,
            isLocalGuest: p.isLocalGuest,
            connected: p.connected,
            updatedAt: now,
          }))
        );
      }
    });
  } catch (error) {
    console.error('Database saveRoomToDb failed:', error);
    throw new Error('No se pudo guardar el estado de la mesa.', { cause: error });
  }
}

export async function loadRoomFromDb(
  code: string
): Promise<PersistedRoomRecord | null> {
  try {
    const cleanCode = code.toUpperCase().trim();
    const rows = await db
      .select()
      .from(pokerRooms)
      .where(eq(pokerRooms.code, cleanCode))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const internal = row.internalJson;
    const room: InternalRoom = {
      state: row.stateJson,
      undoStack: (internal?.undoStack ?? []) as InternalRoom['undoStack'],
      vpipTracked: new Set(internal?.vpipTracked ?? []),
      pfrTracked: new Set(internal?.pfrTracked ?? []),
      lastUpdatedAt: row.updatedAt ? row.updatedAt.getTime() : Date.now(),
    };

    return { room, hostUid: row.hostUid };
  } catch (error) {
    console.error('Database loadRoomFromDb failed:', error);
    throw new Error('No se pudo consultar la mesa.', { cause: error });
  }
}

export async function deleteRoomFromDb(code: string): Promise<void> {
  try {
    const cleanCode = code.toUpperCase().trim();
    // ON DELETE CASCADE automatically removes all poker_room_players rows for this room
    await db.delete(pokerRooms).where(eq(pokerRooms.code, cleanCode));
  } catch (error) {
    console.error('Database deleteRoomFromDb failed:', error);
    throw new Error('No se pudo eliminar la mesa cerrada.', { cause: error });
  }
}

export async function pruneIdleRoomsFromDb(cutoff: Date): Promise<void> {
  try {
    await db.delete(pokerRooms).where(lt(pokerRooms.updatedAt, cutoff));
  } catch (error) {
    console.error('Database pruneIdleRoomsFromDb failed:', error);
  }
}
